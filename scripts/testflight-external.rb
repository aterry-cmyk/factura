# Sets Loro up for TestFlight testers outside the team, through Apple's App Store Connect API.
# Run by .github/workflows/testflight-external.yml (the key lives in GitHub's secrets, never here).
#
#   inspect  prints what Apple has today: the app, its tester groups, whether the review details and
#            the texts exist, and the latest builds with their state. Changes nothing.
#   prepare  makes the outside-testers group with a public link, writes the texts testers see (what
#            Loro is, what to test), and gives Apple's reviewer a contact and, if asked, a login.
#   submit   puts the newest build in that group and sends it to Apple's beta review.
#
# Nothing personal is printed: names, phone, email and the reviewer's password go only to Apple.
require "openssl"; require "json"; require "net/http"; require "base64"; require "securerandom"

BUNDLE = "com.loroai.app"
GROUP = "Probadores Loro"
SITE = "https://factura-eight.vercel.app"
action = ENV.fetch("ACTION", "inspect")

key_id = ENV.fetch("ASC_KEY_ID"); issuer = ENV.fetch("ASC_ISSUER_ID")
key = OpenSSL::PKey.read(File.read(File.expand_path("~/.appstoreconnect/private_keys/AuthKey_#{key_id}.p8")))
b64 = ->(s) { Base64.urlsafe_encode64(s, padding: false) }
head = b64.(JSON.generate({ alg: "ES256", kid: key_id, typ: "JWT" }))
body = b64.(JSON.generate({ iss: issuer, iat: Time.now.to_i, exp: Time.now.to_i + 900, aud: "appstoreconnect-v1" }))
der = key.sign(OpenSSL::Digest.new("SHA256"), "#{head}.#{body}")
# Apple wants the two numbers of the signature side by side, 32 bytes each.
r, s = OpenSSL::ASN1.decode(der).value.map { |n| n.value.to_s(2).rjust(32, "\x00".b) }
TOKEN = "#{head}.#{body}.#{b64.(r + s)}"

def call(method, path, payload = nil)
  uri = URI("https://api.appstoreconnect.apple.com#{path}")
  klass = { get: Net::HTTP::Get, post: Net::HTTP::Post, patch: Net::HTTP::Patch }.fetch(method)
  req = klass.new(uri)
  req["Authorization"] = "Bearer #{TOKEN}"
  if payload then req["Content-Type"] = "application/json"; req.body = JSON.generate(payload) end
  res = Net::HTTP.start(uri.host, uri.port, use_ssl: true) { |h| h.request(req) }
  [res.code.to_i, (JSON.parse(res.body) rescue {})]
end
def why(json)
  (json["errors"] || []).map { |e| e["detail"] || e["title"] }.compact.join(" · ")
end
def ok!(what, code, json, *good)
  good = [200, 201, 204] if good.empty?
  abort "#{what}: Apple answered #{code}: #{why(json)}" unless good.include?(code)
  puts "#{what}: done"
end
filled = ->(v) { v.to_s.strip.empty? ? "missing" : "set" }

code, found = call(:get, "/v1/apps?filter%5BbundleId%5D=#{BUNDLE}&limit=5")
app = (found["data"] || []).find { |a| a.dig("attributes", "bundleId") == BUNDLE }
abort "Apple didn't return the app (HTTP #{code}): #{why(found)}" unless app
app_id = app["id"]
puts "App: #{app.dig("attributes", "name")} (#{BUNDLE}), main language #{app.dig("attributes", "primaryLocale")}"

_, groups = call(:get, "/v1/apps/#{app_id}/betaGroups?limit=50")
groups = groups["data"] || []
group = groups.find { |g| g.dig("attributes", "name") == GROUP }
_, builds = call(:get, "/v1/builds?filter%5Bapp%5D=#{app_id}&sort=-uploadedDate&limit=5&include=buildBetaDetail")
details = (builds["included"] || []).select { |i| i["type"] == "buildBetaDetails" }.to_h { |d| [d["id"], d["attributes"]] }
builds = builds["data"] || []
newest = builds.find { |b| b.dig("attributes", "processingState") == "VALID" && !b.dig("attributes", "expired") }
_, review = call(:get, "/v1/apps/#{app_id}/betaAppReviewDetail")
review = review["data"]
_, locs = call(:get, "/v1/apps/#{app_id}/betaAppLocalizations?limit=50")
locs = locs["data"] || []

if action == "inspect"
  puts "\nTester groups:"
  groups.each do |g|
    a = g["attributes"]
    puts "- #{a["name"]}: #{a["isInternalGroup"] ? "team (internal)" : "outside testers"}#{a["publicLinkEnabled"] ? ", public link on" : ""}"
  end
  puts "  (none)" if groups.empty?
  puts "\nLatest builds:"
  builds.each do |b|
    a = b["attributes"]; d = details[b["id"]] || {}
    puts "- build #{a["version"]}: #{a["processingState"]}#{a["expired"] ? ", expired" : ""}; team testing #{d["internalBuildState"] || "?"}; outside testing #{d["externalBuildState"] || "?"}"
  end
  ra = review&.dig("attributes") || {}
  puts "\nFor Apple's reviewer: contact name #{filled.(ra["contactFirstName"])}, phone #{filled.(ra["contactPhone"])}, email #{filled.(ra["contactEmail"])}, a login #{ra["demoAccountRequired"] ? filled.(ra["demoAccountName"]) : "not asked for"}"
  # Does the login Apple's reviewer has still open the live app? Only yes or no is printed.
  if ra["demoAccountRequired"] && !ra["demoAccountName"].to_s.empty?
    uri = URI("#{SITE}/api/login")
    req = Net::HTTP::Post.new(uri, "Content-Type" => "application/json")
    req.body = JSON.generate({ email: ra["demoAccountName"], password: ra["demoAccountPassword"].to_s })
    res = Net::HTTP.start(uri.host, uri.port, use_ssl: true) { |h| h.request(req) }
    puts "The reviewer's login on the live site: #{res.code.to_i == 200 ? "works" : "does NOT work (the site answered #{res.code})"}; it is #{ra["demoAccountName"].to_s.include?("@") ? "an email" : "not an email"}"
  end
  puts "\nTexts testers see:"
  locs.each { |l| a = l["attributes"]; puts "- #{a["locale"]}: description #{filled.(a["description"])}, feedback email #{filled.(a["feedbackEmail"])}, privacy link #{filled.(a["privacyPolicyUrl"])}" }
  puts "  (none)" if locs.empty?
  exit
end

if action == "prepare"
  first = ENV["CONTACT_FIRST"].to_s.strip; last = ENV["CONTACT_LAST"].to_s.strip
  phone = ENV["CONTACT_PHONE"].to_s.strip; email = ENV["CONTACT_EMAIL"].to_s.strip
  # What Apple already has is kept; what is typed here replaces it.
  had = review&.dig("attributes") || {}
  feedback = email.empty? ? (locs.map { |l| l.dig("attributes", "feedbackEmail").to_s }.find { |e| !e.empty? } || had["contactEmail"].to_s) : email
  missing = { "first name" => first.empty? && had["contactFirstName"].to_s.empty?, "last name" => last.empty? && had["contactLastName"].to_s.empty?,
              "phone" => phone.empty? && had["contactPhone"].to_s.empty?, "email" => feedback.empty? }.select { |_, v| v }.keys
  abort "prepare needs the reviewer's contact: #{missing.join(", ")}." unless missing.empty?

  unless group
    code, made = call(:post, "/v1/betaGroups", { data: { type: "betaGroups",
      attributes: { name: GROUP, publicLinkEnabled: true, publicLinkLimitEnabled: true, publicLinkLimit: 200, feedbackEnabled: true },
      relationships: { app: { data: { type: "apps", id: app_id } } } } })
    ok!("Outside-testers group \"#{GROUP}\"", code, made)
    group = made["data"]
  else
    puts "Outside-testers group \"#{GROUP}\": already there"
  end

  texts = {
    "es-MX" => "Loro AI es el asistente de facturas para contratistas. Dile a Loro el trabajo con tu voz (para quién, qué hiciste y cuánto cobras) y él te arma la factura o el estimado con redacción profesional. Tú la revisas y nada se le envía a tu cliente hasta que tú digas.",
    "en-US" => "Loro AI is the invoicing assistant for contractors. Tell Loro the job out loud (who it's for, what you did and what you charge) and he writes the invoice or estimate in professional wording. You review it, and nothing reaches your client until you say so.",
  }
  texts.each do |locale, description|
    attrs = { description: description, feedbackEmail: feedback, marketingUrl: SITE, privacyPolicyUrl: "#{SITE}/privacy" }
    have = locs.find { |l| l.dig("attributes", "locale") == locale }
    code, out = have ? call(:patch, "/v1/betaAppLocalizations/#{have["id"]}", { data: { type: "betaAppLocalizations", id: have["id"], attributes: attrs } })
                     : call(:post, "/v1/betaAppLocalizations", { data: { type: "betaAppLocalizations", attributes: attrs.merge(locale: locale), relationships: { app: { data: { type: "apps", id: app_id } } } } })
    # A language the app isn't listed in is skipped, not fatal.
    puts [200, 201].include?(code) ? "Testers' text (#{locale}): done" : "Testers' text (#{locale}): skipped (#{why(out)})"
  end

  attrs = { contactFirstName: first, contactLastName: last, contactPhone: phone, contactEmail: email }.reject { |_, v| v.empty? }
  attrs.merge!(notes: "Loro AI makes invoices and estimates for contractors by voice. Sign in with \"Continuar con correo\" (Continue with email) using the login provided. Phone sign-in texts a code to US/Canada numbers; Sign in with Apple also works. The microphone and speech recognition permissions are used to dictate a job. Language: Spanish by default, English with the switch on the first screen.")
  if ENV["REVIEW_LOGIN"] == "create"
    # Registered under the reviewer contact Apple already has, unless other details were typed here.
    email = had["contactEmail"].to_s.strip if email.empty?
    phone = had["contactPhone"].to_s.strip if phone.empty?
    abort "Making the reviewer's login needs an email and a phone: Apple has none on file and none was typed." if email.empty? || phone.empty?
    # The site takes US and Canada cells: ten digits, or eleven starting with 1.
    digits = phone.gsub(/\D/, "")
    abort "The reviewer contact's phone isn't a US or Canada number, so the site won't take it: type one in this run." unless digits.length == 10 || (digits.length == 11 && digits.start_with?("1"))
    # A login only Apple's reviewer uses. Its password is made here, goes to Apple and is never shown.
    password = "Lr#{SecureRandom.alphanumeric(14)}7x"
    puts "::add-mask::#{password}"
    name, domain = email.split("@", 2)
    login = "#{name.sub(/\+.*/, "")}+applereview#{Time.now.strftime("%m%d%H%M")}@#{domain}"
    puts "::add-mask::#{login}"
    uri = URI("#{SITE}/api/signup")
    req = Net::HTTP::Post.new(uri, "Content-Type" => "application/json")
    req.body = JSON.generate({ name: "Apple Review", email: login, password: password, lang: "en",
      profile: { company: "Loro Demo Painting", phone: phone, plan: "invoicing", whatsapp: false } })
    res = Net::HTTP.start(uri.host, uri.port, use_ssl: true) { |h| h.request(req) }
    abort "The reviewer's login couldn't be made (the site answered #{res.code}: #{(JSON.parse(res.body)["error"] rescue "?")})." unless res.code.to_i == 200
    puts "Reviewer's login: made on the live site"
    attrs.merge!(demoAccountName: login, demoAccountPassword: password, demoAccountRequired: true)
  end
  abort "Apple has no review details record for this app yet." unless review
  code, out = call(:patch, "/v1/betaAppReviewDetails/#{review["id"]}", { data: { type: "betaAppReviewDetails", id: review["id"], attributes: attrs } })
  ok!("Contact#{attrs[:demoAccountRequired] ? " and login" : ""} for Apple's reviewer", code, out)
  link = group.dig("attributes", "publicLink")
  puts "\nPublic link for testers (works once Apple approves a build): #{link}" if link
  exit
end

if action == "submit"
  abort "Run prepare first: the outside-testers group doesn't exist." unless group
  abort "No processed build to send." unless newest
  number = newest.dig("attributes", "version")
  notes = {
    "es-MX" => "Qué probar: 1) Entra con tu teléfono, con Apple o con tu correo. 2) Toca el micrófono y dile a Loro un trabajo: para quién, qué hiciste y cuánto cobras. 3) Revisa la factura y envíala. 4) Platica con Loro: dile gracias o pregúntale algo. 5) Si algo falla, cuéntanos en Más → Soporte.",
    "en-US" => "What to test: 1) Sign in with your phone, with Apple or with your email. 2) Tap the microphone and tell Loro a job: who it's for, what you did and what you charge. 3) Review the invoice and send it. 4) Talk to Loro: say thanks or ask him something. 5) If something breaks, tell us in Más → Soporte.",
  }
  _, have = call(:get, "/v1/builds/#{newest["id"]}/betaBuildLocalizations?limit=50")
  have = have["data"] || []
  notes.each do |locale, text|
    old = have.find { |l| l.dig("attributes", "locale") == locale }
    code, out = old ? call(:patch, "/v1/betaBuildLocalizations/#{old["id"]}", { data: { type: "betaBuildLocalizations", id: old["id"], attributes: { whatsNew: text } } })
                    : call(:post, "/v1/betaBuildLocalizations", { data: { type: "betaBuildLocalizations", attributes: { locale: locale, whatsNew: text }, relationships: { build: { data: { type: "builds", id: newest["id"] } } } } })
    puts [200, 201].include?(code) ? "\"What to test\" (#{locale}): done" : "\"What to test\" (#{locale}): skipped (#{why(out)})"
  end
  code, out = call(:post, "/v1/betaGroups/#{group["id"]}/relationships/builds", { data: [{ type: "builds", id: newest["id"] }] })
  ok!("Build #{number} added to \"#{GROUP}\"", code, out, 204, 200, 409)
  code, out = call(:post, "/v1/betaAppReviewSubmissions", { data: { type: "betaAppReviewSubmissions", relationships: { build: { data: { type: "builds", id: newest["id"] } } } } })
  if code == 201 then puts "Build #{number}: sent to Apple's beta review (usually a day or less)."
  elsif code == 409 || code == 422 then puts "Build #{number}: Apple says it is already in review or approved (#{why(out)})."
  else abort "Sending build #{number} to review: Apple answered #{code}: #{why(out)}" end
  link = group.dig("attributes", "publicLink")
  puts "Public link for testers: #{link}" if link
  exit
end

abort "Unknown action #{action}"
