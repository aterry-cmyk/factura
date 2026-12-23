#!/usr/bin/env bash
# Loro's Telnyx key (texts and WhatsApp on Loro's number). Asks for each one (typing hidden), tests it, saves it to the
# Vercel project "factura" (production) and redeploys. Nothing is printed or written to disk.
# Press Enter to skip one you don't have yet; run it again later for the rest.
set -uo pipefail
cd "$(dirname "$0")/.."
SCOPE=aterry-5943s-projects
SAVED=0
AZ_REGION=""
check() {
  case "$1" in
    AZURE_SPEECH_REGION)
      [[ "$2" =~ ^[a-z0-9]+$ ]] || { echo "  ✗ Write the region in small letters with no spaces, e.g. eastus. Not saved."; return 1; }
      AZ_REGION="$2"; echo "  ✓ looks right";;
    AZURE_SPEECH_KEY)
      [ -n "$AZ_REGION" ] || { echo "  ✗ Give the region first. Not saved."; return 1; }
      local code; code=$(curl -s -o /dev/null -w '%{http_code}' -X POST -H "Content-Length: 0" -H "Ocp-Apim-Subscription-Key: $2" "https://$AZ_REGION.api.cognitive.microsoft.com/sts/v1.0/issueToken")
      [ "$code" = 200 ] || { echo "  ✗ Azure refused this key for region $AZ_REGION (HTTP $code). Check you copied KEY 1 and the Location/Region of the same Speech resource. Not saved."; return 1; }
      echo "  ✓ Azure accepted the key";;
    OPENAI_API_KEY)
      local code; code=$(curl -s -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $2" https://api.openai.com/v1/models)
      [ "$code" = 200 ] || { echo "  ✗ OpenAI refused this key (HTTP $code). Not saved."; return 1; }
      echo "  ✓ OpenAI accepted the key";;
    TELNYX_API_KEY)
      local code; code=$(curl -s -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $2" "https://api.telnyx.com/v2/phone_numbers?page%5Bsize%5D=1")
      [ "$code" = 200 ] || { echo "  ✗ Telnyx refused this key (HTTP $code). Copy the key itself (starts with KEY). Not saved."; return 1; }
      echo "  ✓ Telnyx accepted the key";;
    TELNYX_PUBLIC_KEY)
      [ "$(printf '%s' "$2" | base64 -d 2>/dev/null | wc -c | tr -d ' ')" = 32 ] || { echo "  ✗ That isn't Telnyx's public key (Keys & Credentials → Public Key). Not saved."; return 1; }
      echo "  ✓ looks right";;
    TELNYX_WHATSAPP_NUMBER)
      [[ "$2" =~ ^\+[1-9][0-9]{7,14}$ ]] || { echo "  ✗ Write it as +1 and the 10 digits, e.g. +17035550100. Not saved."; return 1; }
      echo "  ✓ looks right";;
  esac
  return 0
}
ask() {
  local name="$1" help="$2" value
  printf '\n%s\n  %s\n  Paste and press Enter (hidden), or just Enter to skip: ' "$name" "$help"
  IFS= read -rs value; echo
  value="$(printf '%s' "$value" | sed $'s/\x1b\\[20[01]~//g' | LC_ALL=C tr -d '[:cntrl:][:space:]')"
  [ -z "$value" ] && { echo "  skipped"; return; }
  check "$name" "$value" || return
  vercel env rm "$name" production --yes --scope "$SCOPE" >/dev/null 2>&1
  if printf '%s' "$value" | vercel env add "$name" production --scope "$SCOPE" >/dev/null 2>&1; then echo "  ✓ saved"; SAVED=1; else echo "  ✗ couldn't save it (is the Vercel CLI signed in?)"; fi
}
# Loro's number (+1 650 912 4856) and Telnyx's public key are already saved.
# "bash scripts/set-secrets.sh openai" asks for the OpenAI key (Loro's ears and voice);
# "bash scripts/set-secrets.sh azure" for Azure Speech (the backup voice).
# Saves one value as-is (already checked).
put() {
  vercel env rm "$1" production --yes --scope "$SCOPE" >/dev/null 2>&1
  if printf '%s' "$2" | vercel env add "$1" production --scope "$SCOPE" >/dev/null 2>&1; then echo "  ✓ saved $1"; SAVED=1; else echo "  ✗ couldn't save $1 (is the Vercel CLI signed in?)"; fi
}

# "bash scripts/set-secrets.sh push": the Apple push key (.p8) for iPhone notifications, read from Downloads.
push_key() {
  local p8 id team
  # The newest AuthKey_….p8 in Downloads that isn't the App Store Connect key used for builds.
  p8=$(ls -t ~/Downloads/AuthKey_*.p8 2>/dev/null | grep -v AuthKey_6MWV436KNZ | head -1)
  [ -n "$p8" ] || { echo "No new AuthKey_….p8 in Downloads. Download the push key from developer.apple.com first."; exit 1; }
  id=$(basename "$p8" .p8 | sed 's/^AuthKey_//')
  echo "Found the push key $id."
  team="${2:-}"
  [ -n "$team" ] || read -rp "Team ID (developer.apple.com/account → Membership details, 10 letters/numbers): " team
  # A pasted value carries the terminal's invisible paste markers: keep only the letters and numbers.
  team=$(printf '%s' "$team" | sed $'s/\x1b\\[20[01]~//g' | LC_ALL=C tr -cd 'A-Za-z0-9' | tr '[:lower:]' '[:upper:]')
  [[ "$team" =~ ^[A-Z0-9]{10}$ ]] || { echo "  ✗ That Team ID doesn't look right. Nothing saved."; exit 1; }
  # Ask Apple with a made-up phone: "BadDeviceToken" means Apple accepted the key.
  local answer
  answer=$(KEY_FILE="$p8" KID="$id" TEAM="$team" node -e '
    const fs=require("fs"),c=require("crypto"),h2=require("http2");
    const b=(x)=>Buffer.from(x).toString("base64url");
    const head=b(JSON.stringify({alg:"ES256",kid:process.env.KID})), claim=b(JSON.stringify({iss:process.env.TEAM,iat:Math.floor(Date.now()/1000)}));
    const sig=c.sign("sha256",Buffer.from(head+"."+claim),{key:c.createPrivateKey(fs.readFileSync(process.env.KEY_FILE)),dsaEncoding:"ieee-p1363"});
    const s=h2.connect("https://api.push.apple.com"); s.on("error",e=>{console.log("error "+e.message);process.exit()});
    const r=s.request({":method":"POST",":path":"/3/device/"+"0".repeat(64),authorization:"bearer "+head+"."+claim+"."+b(sig),"apns-topic":"com.loroai.app","apns-push-type":"alert"});
    let d="";r.on("data",x=>d+=x);r.on("end",()=>{console.log(d);s.close()});r.end(JSON.stringify({aps:{alert:"test"}}));' 2>&1)
  case "$answer" in
    *BadDeviceToken*) echo "  ✓ Apple accepted the key";;
    *) echo "  ✗ Apple refused it ($answer). Check the Team ID and that the key has Apple Push Notifications ticked. Nothing saved."; exit 1;;
  esac
  put APNS_KEY_P8 "$(cat "$p8")"
  put APNS_KEY_ID "$id"
  put APNS_TEAM_ID "$team"
  put APNS_TOPIC "com.loroai.app"
}

# "bash scripts/set-secrets.sh resend": the Resend key. Picks the verified domain, turns on open tracking
# when the domain allows it, and connects Resend's delivered/opened/bounced reports to Loro.
resend_key() {
  local key domains domain did hook secret
  printf '\nRESEND_API_KEY\n  resend.com → API Keys → Create API Key, Full access (starts with re_)\n  Paste and press Enter (hidden): '
  IFS= read -rs key; echo
  key="$(printf '%s' "$key" | sed $'s/\x1b\\[20[01]~//g' | LC_ALL=C tr -d '[:cntrl:][:space:]')"
  domains=$(curl -s -H "Authorization: Bearer $key" "https://api.resend.com/domains?limit=100")
  printf '%s' "$domains" | grep -q '"data"' || { echo "  ✗ Resend refused this key, or it isn't a Full access key. Nothing saved."; exit 1; }
  read -r domain did <<<"$(printf '%s' "$domains" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const v=(JSON.parse(s).data||[]).find(d=>d.status==="verified");console.log(v?v.name+" "+v.id:"")})')"
  [ -n "$domain" ] || { echo "  ✗ No verified domain in Resend yet. Finish the domain's DNS records there, then run this again. Nothing saved."; exit 1; }
  echo "  ✓ Resend accepted the key · sending from $domain"
  curl -s -o /dev/null -X PATCH -H "Authorization: Bearer $key" -H "Content-Type: application/json" -d '{"open_tracking":true}' "https://api.resend.com/domains/$did"
  hook=$(curl -s -X POST -H "Authorization: Bearer $key" -H "Content-Type: application/json" \
    -d '{"endpoint":"https://factura-eight.vercel.app/api/email/webhook","events":["email.delivered","email.opened","email.clicked","email.bounced","email.complained"]}' \
    https://api.resend.com/webhooks)
  secret=$(printf '%s' "$hook" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{console.log(JSON.parse(s).signing_secret||"")}catch{console.log("")}})')
  put RESEND_API_KEY "$key"
  put EMAIL_FROM "Loro AI <facturas@$domain>"
  if [ -n "$secret" ]; then put RESEND_WEBHOOK_SECRET "$secret"; else echo "  ✗ Couldn't connect Resend's reports (opened/bounced). Emails still send; tell Claude."; fi
}

if [ "${1:-}" = "push" ]; then
  push_key "$@"
elif [ "${1:-}" = "resend" ]; then
  resend_key
elif [ "${1:-}" = "openai" ]; then
  ask OPENAI_API_KEY       "platform.openai.com → API keys → Create new secret key (starts with sk-)"
elif [ "${1:-}" = "azure" ]; then
  ask AZURE_SPEECH_REGION  "Azure portal → your Speech resource → Keys and Endpoint → Location/Region (e.g. eastus)"
  ask AZURE_SPEECH_KEY     "Azure portal → the same Speech resource → Keys and Endpoint → KEY 1"
else
  ask TELNYX_API_KEY       "Telnyx portal → Account Settings → API Keys → Create API Key (starts with KEY)"
fi
if [ "$SAVED" = 1 ]; then
  echo; echo "Redeploying Loro…"
  # Rebuild the version that's live now, so it picks up the new keys. Never upload this Mac's folder:
  # it can hold work that isn't approved yet (that happened on Dec 23).
  LIVE=$(vercel inspect https://factura-eight.vercel.app --scope "$SCOPE" 2>&1 | grep -oE 'https://factura-[a-z0-9]+-aterry-5943s-projects\.vercel\.app' | head -1)
  if [ -n "$LIVE" ] && vercel redeploy "$LIVE" --target production --scope "$SCOPE" >/dev/null 2>&1; then echo "✓ Live at https://factura-eight.vercel.app"; else echo "✗ Redeploy failed; tell Claude."; fi
fi
echo; echo "Done. Tell Claude it's in, and Claude checks the rest."
