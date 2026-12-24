import CoreGraphics
import Foundation
import LoroKit
import LoroOnboarding

// Checks for sign-up and the business questions: each step's rule, what gets sent, where the
// server's errors send the person, the fixed lists, and the logo file. Called from main.swift.

/// Call this from main.swift. Some checks wait on the stand-in server, so this turns the main run
/// loop until they finish; it returns only when every check has run.
func onboardingChecks() {
  final class Flag: @unchecked Sendable { var done = false }
  let flag = Flag()
  Task { @MainActor in
    await runOnboardingChecks()
    flag.done = true
  }
  while !flag.done { RunLoop.main.run(mode: .default, before: Date(timeIntervalSinceNow: 0.01)) }
}

@MainActor
private func runOnboardingChecks() async {
  let es = Lang.es
  let day = { (s: String) in Dates.day(s)! }
  let today = day("2026-12-23")

  // MARK: Sign-up, step by step

  var a = SignupAnswers()
  check(Signup.problem(.name, a) == "name_missing", "an empty name stops the first step")
  a.name = "J"
  check(Signup.problem(.name, a) == "name_missing", "one letter isn't a name (web: more than 1 character)")
  a.name = "  Jo "
  check(Signup.problem(.name, a) == nil, "two letters are")
  check(!Signup.hasAnswer(.name, SignupAnswers()) && Signup.hasAnswer(.name, a), "Next wakes up once something is typed")

  check(Signup.problem(.birthday, a, today: today) == nil, "the birthday can be skipped")
  a.birthday = "1988-03-09"
  check(Signup.problem(.birthday, a, today: today) == nil, "a real birthday passes")
  a.birthday = "1899-12-31"
  check(Signup.problem(.birthday, a, today: today) == "birthday_invalid", "before 1900 is refused")
  a.birthday = "2010-12-28"
  check(Signup.problem(.birthday, a, today: today) == "birthday_invalid", "under 16 today is refused, though the web's field would allow it")
  a.birthday = "1988-02-30"
  check(Signup.problem(.birthday, a, today: today) == "birthday_invalid", "a day that doesn't exist is refused")
  a.birthday = "1988-03-09"

  let range = Signup.birthdayRange(today: today)
  check(Signup.iso(range.lowerBound) == "1900-01-01", "the wheel starts at 1900")
  check(Signup.iso(range.upperBound) == "2010-12-23", "the wheel ends 16 years ago today")
  check(Signup.iso(Signup.birthdayRange(today: day("2030-06-01")).upperBound) == "2010-12-31", "and never past the web's last day")
  check(range.contains(day(Signup.birthdayStart)), "the wheel's starting day is inside its range")
  check(Signup.iso(day("1990-06-15")) == "1990-06-15", "a day survives the round trip")

  check(Signup.problem(.company, a) == "company_missing", "the business needs a name")
  a.company = "Pintura Hernández LLC"
  check(Signup.problem(.company, a) == nil, "a business name passes")

  for (phone, ok) in [("", false), ("555-0123", false), ("(703) 555-0123", true), ("+1 703 555 0123", true), ("27035550123", false), ("7035550123", true)] {
    a.phone = phone
    check((Signup.problem(.phone, a) == nil) == ok, "cell \(phone.isEmpty ? "(empty)" : phone) \(ok ? "passes" : "is refused")")
  }
  a.phone = "(703) 555-0123"

  a.email = "jose@pintura"
  a.password = "pintura2026"
  check(Signup.problem(.account, a) == "invalid_email", "an email without an ending is caught")
  a.email = "jose@pinturahernandez.com"
  check(Signup.problem(.account, a) == nil, "a good email and password pass")
  for (password, code) in [("corta1", "password_short"), ("solamenteletras", "password_weak"), ("1234567890", "password_weak"), (String(repeating: "a1", count: 101), "password_long"), ("contraseña9", nil as String?)] {
    check(Signup.passwordProblem(password) == code, "password rule: \(code ?? "fine")")
  }
  check(!Signup.hasAnswer(.account, SignupAnswers(email: "a@b.co")), "the account step waits for both fields")

  check(Signup.problem(.plan, a) == nil && a.plan == "invoicing", "Invoicing is picked to begin with")
  a.plan = "enterprise"
  check(Signup.problem(.plan, a) == "plan_invalid", "a plan that doesn't exist is refused")
  a.plan = "crm"

  // What is sent
  let body = Signup.body(a, lang: .en, whatsapp: true)
  check(body.name == "Jo" && body.email == "jose@pinturahernandez.com" && body.password == "pintura2026" && body.lang == .en, "the body carries the trimmed name, the email, the password and the language")
  check(body.profile == .init(birthday: "1988-03-09", phone: "(703) 555-0123", company: "Pintura Hernández LLC", plan: "crm", whatsapp: true), "and the profile as answered")
  var skipped = a
  skipped.birthday = nil
  check(Signup.body(skipped, lang: es, whatsapp: false).profile.birthday == nil, "a skipped birthday is sent as nothing")
  if let json = try? JSONSerialization.jsonObject(with: JSONEncoder().encode(body)) as? [String: Any], let profile = json["profile"] as? [String: Any] {
    check(json["lang"] as? String == "en" && profile["plan"] as? String == "crm" && profile["whatsapp"] as? Bool == true, "the JSON has the web's field names")
  } else {
    check(false, "the sign-up body encodes")
  }

  // Where the server's codes send the person (SignupWizard's stepFor)
  let owners: [(String, SignupStep?)] = [
    ("name_missing", .name), ("birthday_invalid", .birthday), ("company_missing", .company), ("phone_invalid", .phone),
    ("invalid_email", .account), ("email_taken", .account), ("password_short", .account), ("password_weak", .account), ("password_long", .account),
    ("plan_invalid", .plan), ("too_many", nil), ("offline", nil), ("signup_failed", nil),
  ]
  for (code, step) in owners { check(Signup.step(forError: code) == step, "\(code) belongs to \(step.map { "\($0)" } ?? "no step")") }
  check(Signup.field(forError: "email_taken") == .email && Signup.field(forError: "password_weak") == .password && Signup.field(forError: "too_many") == nil, "errors go under the right field, or under none")

  // Typing a phone
  check(Signup.phoneAsTyped("7035550123") == "(703) 555-0123", "ten digits are shaped")
  check(Signup.phoneAsTyped("70355") == "(703) 55", "and so is a number on its way")
  check(Signup.phoneAsTyped("17035550123") == "+1 (703) 555-0123", "a leading 1 is the country code")
  check(Signup.phoneAsTyped("abc") == "abc" && Signup.phoneAsTyped("703555012345") == "703555012345", "anything else is left as typed")
  check(Phone.valid(Signup.phoneAsTyped("17035550123")) && Phone.valid(Signup.phoneAsTyped("7035550123")), "a shaped number is still a valid number")

  // The model: moving, errors, the server
  let model = SignupModel(service: SampleService(), lang: es, today: today)
  check(model.step == .name && !model.next() && model.errorCode == "name_missing", "Next on an empty name stays and says why")
  check(model.error(under: .name) == "Escribe tu nombre." && model.note == nil, "in words, under the name")
  model.answers = a
  check(model.errorCode == nil, "typing clears the error")
  check(model.next() && model.step == .birthday && model.back() && model.step == .name && !model.back(), "forward, back, and out at the first step")
  check(model.mood(for: .name) == .attentive && model.mood(for: .birthday) == .curious && model.mood(for: .plan) == .excited, "Loro's mood follows the question")
  var moods: [LoroMood] = []
  for s in SignupStep.allCases { moods.append(model.mood(for: s)) }
  check(zip(moods, moods.dropFirst()).allSatisfy { $0 != $1 }, "no two sign-up steps in a row share a mood")

  let taken = SignupModel(service: SampleService(failWith: APIError(code: "email_taken", status: 409)), lang: es, step: .whatsapp, answers: a, today: today)
  let made = await taken.finish(whatsapp: true)
  check(!made && taken.step == .account && taken.emailTaken && taken.error(under: .email) != nil && !taken.busy, "email_taken goes back to the account step, under the email")
  check(taken.mood(for: .account) == .sorry, "and Loro is sorry about it")

  let closed = SignupModel(service: SampleService(failWith: APIError(code: "invite_needed", status: 403)), lang: es, step: .whatsapp, answers: a, today: today)
  _ = await closed.finish(whatsapp: false)
  check(closed.inviteOnly && closed.errorCode == nil, "invite_needed shows the invite-only screen, not an error line")

  let offline = SignupModel(service: SampleService(failWith: .offline), lang: es, step: .whatsapp, answers: a, today: today)
  _ = await offline.finish(whatsapp: false)
  check(offline.step == .whatsapp && offline.note == "No hay conexión. Revisa tu internet e intenta otra vez.", "no connection stays on the last step and says so")

  var bad = a
  bad.phone = "555"
  let caught = SignupModel(service: SampleService(), lang: es, step: .whatsapp, answers: bad, today: today)
  let sent = await caught.finish(whatsapp: true)
  check(!sent && caught.step == .phone && caught.errorCode == "phone_invalid", "a bad answer is caught before anything is sent")

  let fine = SignupModel(service: SampleService(), lang: es, step: .whatsapp, answers: a, today: today)
  let created = await fine.finish(whatsapp: true)
  check(created && fine.errorCode == nil, "a good set of answers creates the account")

  // MARK: The fixed lists

  // The plans: no free one to pick; both start with the 14-day trial (the server's SIGNUP_PLANS).
  check(PlanOption.all.map(\.id) == ["invoicing", "crm"] && PlanOption.all.map(\.price) == ["$49", "$250"], "two plans, at the web's prices, and no free one")
  check(PlanOption.find("free") == nil && Signup.problem(.plan, SignupAnswers(plan: "free")) == "plan_invalid", "\"free\" is no longer something to pick")
  check(PlanOption.defaultId == "invoicing" && SignupAnswers().plan == "invoicing" && Signup.problem(.plan, SignupAnswers()) == nil, "Invoicing is picked to begin with")
  check(PlanOption.all.allSatisfy { $0.perksEs.count == 3 && $0.perksEn.count == 3 }, "three lines each, in both languages")
  check(PlanOption.all.filter(\.popular).map(\.id) == ["invoicing"], "Invoicing is the popular one")
  check(PlanOption.trialDays == 14 && PlanOption.invoicing.offer(es) == "14 días gratis, luego $49 al mes" && PlanOption.crm.offer(es) == "14 días gratis, luego $250 al mes", "each plan says the trial and the price after it")
  check(PlanOption.invoicing.offer(.en) == "14 days free, then $49 a month" && PlanOption.crm.offer(.en) == "14 days free, then $250 a month", "and in English")
  check(PlanOption.trialNote(es) == "Sin tarjeta. Al terminar la prueba, el equipo de Loro activa tu plan; el pago con tarjeta todavía no está en la app.", "the note under the plans, as the contract words it")
  check(PlanOption.trialNote(.en).hasPrefix("No card needed.") && PlanOption.trialNote(.en).contains("card payments aren't in the app yet"), "the note in English")
  do {
    var picked = SignupAnswers(name: "José Hernández", company: "Pintura Hernández LLC", phone: "(301) 555-0199", email: "jose@pinturahernandez.com", password: "pintura2026")
    check(Signup.body(picked, lang: es, whatsapp: false).profile.plan == "invoicing", "the body carries the plan picked to begin with")
    picked.plan = "crm"
    check(Signup.body(picked, lang: es, whatsapp: false).profile.plan == "crm", "and the other one when he picks it")
    let service = SampleService()
    let model = SignupModel(service: service, lang: es, step: .whatsapp, answers: picked, today: today)
    _ = await model.finish(whatsapp: false)
    check(service.lastSignup?.profile.plan == "crm", "what reaches the server is the picked plan, never \"free\"")
  }
  // The terms and the privacy page
  check(LegalPage.terms.path(es) == "/terms" && LegalPage.terms.path(.en) == "/terms?lang=en", "the terms page, in the person's language")
  check(LegalPage.privacy.path(es) == "/privacy" && LegalPage.privacy.path(.en) == "/privacy?lang=en" && DoorLinks.terms(.en) == "/terms?lang=en", "the privacy page too")
  check(LegalPage.terms.linkWords(es) == "Términos" && LegalPage.privacy.linkWords(es) == "Política de privacidad" && LegalPage.privacy.linkWords(.en) == "Privacy Policy", "the words that are the links")
  check(Places.states.count == 52 && Set(Places.states.map(\.code)).count == 52 && Places.state("PR") != nil && Places.state("DC") != nil, "50 states, DC and Puerto Rico, no repeats")
  check(Places.countries.count == 14 && Places.countries.first?.code == "US" && Places.country("MX")?.es == "México", "14 countries, the US first")
  check(Places.search(Places.states, "new", lang: es).map(\.code) == ["NH", "NJ", "NM", "NY"], "searching states by name")
  check(Places.search(Places.states, " md ", lang: es).map(\.code) == ["MD"], "or by code")
  check(Places.search(Places.countries, "mexico", lang: es).map(\.code) == ["MX"] && Places.search(Places.countries, "PERU", lang: es).map(\.code) == ["PE"], "accents and capitals don't matter")
  check(Places.search(Places.states, "", lang: es).count == 52 && Places.search(Places.states, "zzz", lang: es).isEmpty, "nothing typed shows all; nonsense shows none")
  check(Trade.all.count == 12 && Trade.known("hvac") && !Trade.known("baking"), "the twelve trades")
  check(PayKind.allCases.map(\.rawValue) == ["check", "zelle", "venmo", "cash", "bank", "card", "other"] && PayKind.cash.detailLabel(es) == nil, "ways to get paid, in the web's order; cash asks nothing")
  check(SetupChoices.dueLabel(0, es) == "Al recibirla" && SetupChoices.dueLabel(15, .en) == "15 days" && SetupChoices.reminderLabel(0, es) == "No recordar" && SetupChoices.reminderLabel(7, es) == "Cada 7 días", "due and reminder labels")

  // MARK: The business questions

  let fresh = Settings(name: "Pintura Hernández LLC", ownerName: "", phone: "+13015550199", email: "jose@pinturahernandez.com", lang: .en, dueDays: 45, paymentMethods: PaymentMethods(), onboarded: false, trade: "baking")
  var s = SetupAnswers(settings: fresh, ownerName: "José Hernández")
  check(s.name == "Pintura Hernández LLC" && s.owner == "José Hernández" && s.firstName == "José", "setup starts from what sign-up saved, with the user's name as owner")
  check(s.phone == "(301) 555-0199" && s.lang == .en, "the phone is shown the readable way; the language is the account's")
  check(s.trade == "" && s.dueDays == 15 && s.hasSite == nil && s.legalEntity == nil && s.hasEin == nil, "unknown values fall back the way the web's do")
  check(s.payment == PaymentMethods(cash: .init(enabled: true)), "with no way to get paid saved, cash starts on")
  let kept = SetupAnswers(settings: Settings(website: "pintura.com", paymentMethods: PaymentMethods(zelle: .init(enabled: true, handle: "z"), cash: .init(enabled: false))), ownerName: "")
  check(kept.hasSite == true && kept.payment.zelle?.handle == "z" && kept.payment.cash == nil, "a saved website means yes; a switched-off way to pay isn't carried")

  check(Setup.issues(.business, s).isEmpty && Setup.hasAnswer(.business, s), "a named business moves on")
  var blank = s
  blank.name = "  "
  check(Setup.issues(.business, blank) == [.name] && !Setup.hasAnswer(.business, blank), "an unnamed one doesn't")

  check(Setup.issues(.registered, s) == [.registration, .ein, .site], "step 2 wants all three answers, in order")
  s.legalEntity = "none"; s.hasEin = false; s.hasSite = true
  check(Setup.issues(.registered, s) == [.website], "saying yes to a website asks for it")
  s.website = "www.pinturahernandez.com"
  check(Setup.issues(.registered, s).isEmpty, "then step 2 is done")

  check(Setup.issues(.contact, s).isEmpty, "a good phone and email pass")
  var c = s
  c.phone = "(301) 555-01"; c.email = "jose@pintura"
  check(Setup.issues(.contact, c) == [.phone, .email], "a short phone and a broken email are both named")
  c.phone = ""; c.email = "  "
  check(Setup.issues(.contact, c).isEmpty, "both may be left empty")

  check(Setup.issues(.place, s) == [.state], "the state is needed")
  s.state = "MD"; s.chargesTax = true
  check(Setup.issues(.place, s) == [.taxRate], "charging tax needs a rate")
  for (rate, ok) in [("0", false), ("6", true), ("6.25", true), ("30", true), ("30.5", false), ("", false)] {
    s.taxRate = rate
    check(Setup.issues(.place, s).isEmpty == ok, "tax rate \(rate.isEmpty ? "(empty)" : rate) \(ok ? "passes" : "is refused")")
  }
  s.taxRate = "6.25"
  check(Setup.cleanRate("6,5%") == "6.5" && Setup.cleanRate("6.2.5") == "6.25" && Setup.cleanRate("abc") == "", "the rate field keeps digits and one dot; a comma is the dot")
  check(Setup.rateText(6) == "6" && Setup.rateText(6.25) == "6.25", "a saved rate reads back the short way")

  // Ways to get paid
  check(Setup.issues(.payment, s).isEmpty && s.isOn(.cash), "cash alone is enough")
  s.setOn(.check, true); s.setOn(.zelle, true)
  check(s.detail(.check) == "Pintura Hernández LLC" && s.detail(.zelle) == "3015550199", "a check starts payable to the business; Zelle starts with the phone")
  s.setOn(.venmo, true); s.setOn(.card, true)
  check(Setup.issues(.payment, s) == [.payDetail(.venmo), .payDetail(.card)], "each chosen way needs its detail")
  s.setDetail(.venmo, "@pinturahernandez"); s.setDetail(.card, "square.link/u/pintura")
  check(Setup.issues(.payment, s) == [.payLink], "the card link has to start with https://")
  s.setDetail(.card, "https://square.link/u/pintura")
  check(Setup.issues(.payment, s).isEmpty, "then they pass")
  s.setOn(.venmo, false)
  s.setOn(.venmo, true)
  check(s.detail(.venmo) == "", "switching one off forgets its detail")
  s.setOn(.venmo, false); s.setOn(.card, false)
  s.setDetail(.bank, "Chase 021000021")
  check(s.payment.bank == nil, "a detail can't be set on a way that's off")
  var none = s
  for k in PayKind.allCases { none.setOn(k, false) }
  check(Setup.issues(.payment, none) == [.payNone] && SetupIssue.payNone.message(es) == "Escoge al menos una forma de pago y llena sus datos.", "no way to get paid is refused, in the web's words")
  check(Setup.issues(.voice, s).isEmpty && Setup.issues(.hello, s).isEmpty, "the hello and the voice step never stop anyone")

  // What is sent
  let sb = Setup.body(s)
  check(sb.business == Business(name: "Pintura Hernández LLC", ownerName: "José Hernández", address: "", phone: "(301) 555-0199", email: "jose@pinturahernandez.com", website: "www.pinturahernandez.com"), "the business as answered")
  check(sb.legalEntity == "none" && sb.hasEin == false && sb.state == "MD" && sb.taxRate == 6.25 && sb.dueDays == 15 && sb.reminderDays == 7, "registration, state, tax, due and reminders")
  check(sb.paymentMethods.check?.payableTo == "Pintura Hernández LLC" && sb.paymentMethods.zelle?.handle == "3015550199" && sb.paymentMethods.cash?.enabled == true && sb.paymentMethods.venmo == nil, "only the ways that are on")
  check(sb.country == "US" && sb.voiceGender == "male" && sb.lang == .en, "country, voice and language")
  var noTax = s
  noTax.chargesTax = false; noTax.hasSite = false
  check(Setup.body(noTax).taxRate == 0 && Setup.body(noTax).business.website == "", "no tax sends 0; no website sends none, whatever was typed")
  if let json = try? JSONSerialization.jsonObject(with: JSONEncoder().encode(Setup.body(SetupAnswers()))) as? [String: Any] {
    check(json["legalEntity"] is NSNull && json["hasEin"] is NSNull && json["taxRate"] is NSNumber && json["dueDays"] is NSNumber, "unanswered questions go as null, numbers as numbers")
  } else {
    check(false, "the setup body encodes")
  }

  // Where a refusal sends the person (lib/setup.ts stepOfError)
  let fields: [(String, SetupStep)] = [
    ("business.name: Your business needs a name.", .business), ("trade: Pick your trade from the list.", .business),
    ("business.website: x", .registered), ("legalEntity: Pick how your business is registered.", .registered), ("hasEin: Say whether you have an EIN.", .registered),
    ("business.phone: Use a 10-digit US phone number.", .contact), ("business.email: That email doesn't look right.", .contact),
    ("state: Pick the state where you work.", .place), ("taxRate: The tax rate must be between 0 and 30%.", .place),
    ("payment.zelle: Fill in your Zelle email or phone.", .payment), ("payment: Choose at least one way to get paid.", .payment), ("dueDays: Pick when invoices are due.", .payment), ("reminderDays: Pick how often to remind.", .payment),
    ("country: Pick your country.", .voice), ("voiceGender: Pick a voice.", .voice), ("lang: Pick a language.", .voice),
  ]
  for (error, step) in fields { check(Setup.step(ofError: error) == step, "\(error.prefix(while: { $0 != ":" })) belongs to step \(step.rawValue)") }
  check(Setup.firstStep(ofErrors: ["country: Pick your country.", "state: x", "business.phone: x"]) == .contact && Setup.firstStep(ofErrors: []) == nil, "several errors go to the earliest step")
  check(Setup.errorText("payment.card: The payment link must start with https://", lang: es) == "El enlace de pago tiene que empezar con https://", "a refusal is put in Spanish")
  check(Setup.errorText("business.phone: Use a 10-digit US phone number.", lang: .en) == "Use a 10-digit US phone number.", "or in English without the field name")
  check(Setup.errorText("something: Never seen before.", lang: es) == "Never seen before.", "an unknown one comes back as sent, without the field")
  check(fields.filter { !$0.0.hasSuffix(": x") }.allSatisfy { Setup.errorText($0.0, lang: es) != Setup.errorText($0.0, lang: .en) }, "every refusal the setup can get has Spanish words")

  // The help offer and the way through the last steps
  check(Setup.offers(s) == .init(website: false, ein: true) && Setup.afterLogo(s) == .help, "no EIN and not registered: help with the EIN")
  var set = s
  set.legalEntity = "llc"; set.hasEin = true
  check(!Setup.offers(set).any && Setup.afterLogo(set) == .done, "registered, with an EIN and a website: no offer")
  set.hasSite = false
  check(Setup.offers(set) == .init(website: true, ein: false), "no website: help with a website")
  set.hasSite = true; set.hasEin = nil; set.legalEntity = "none"
  check(Setup.offers(set).ein, "not registered yet is enough for the EIN offer")
  check(Setup.previous(.hello) == nil && Setup.previous(.business) == .hello && Setup.previous(.help) == .logo && Setup.previous(.done) == nil, "the way back")
  check(Setup.previous(.logo) == .prices && Setup.previous(.prices) == .voice, "the prices step sits between the saved answers and the logo")
  check(SetupStep.allCases == [.hello, .business, .registered, .contact, .place, .payment, .voice, .prices, .logo, .help, .done], "the steps, in order")
  check(SetupStep.allCases.map(\.progress) == [1, 1, 2, 3, 4, 5, 6, 6, 7, 7, 7] && SetupStep.counted == 7, "the prices step doesn't count toward «Paso n de 7»")
  check(Setup.issues(.prices, SetupAnswers()).isEmpty && SetupStep.lastQuestion == .voice, "the prices step asks for nothing, and isn't one of the saved answers")

  // The model
  let setup = SetupModel(service: SampleService(), answers: SetupAnswers(name: ""), step: .business)
  await setup.next()
  check(setup.step == .business && setup.message(.name, on: .business) == "Tu negocio necesita un nombre.", "Next with something missing stays and says what")
  check(setup.issues(on: .registered).isEmpty, "a step that hasn't been tried shows no complaints yet")
  setup.answers.name = "Pintura Hernández"
  check(setup.message(.name, on: .business) == nil, "fixing it clears the complaint")
  await setup.next()
  check(setup.step == .registered, "and Next moves on")
  setup.back()
  check(setup.step == .business, "Back goes back")

  let saving = SetupModel(service: SampleService(), answers: s, step: .voice)
  await saving.next()
  check(saving.step == .prices && saving.number == 6 && !saving.busy && saving.serverErrors.isEmpty, "step 6 saves and goes to the prices, with the bar still at 6")
  await saving.next()
  check(saving.step == .logo && saving.number == 7, "with no price filled in, Next just moves on to the logo")
  saving.back()
  check(saving.step == .prices, "back from the logo is the prices step")
  saving.skipPrices()
  check(saving.step == .logo, "Saltar goes on to the logo")
  await saving.next()
  check(saving.step == .help, "skipping the logo leads to the help offer when it applies")
  await saving.askHelp("ein")
  check(saving.asked["ein"] == .sent, "asking for help is recorded as sent")
  await saving.next()
  check(saving.step == .done && saving.mood(for: .done) == .celebrating, "then all set, with Loro celebrating")

  let refused = SetupModel(service: SampleService(failWith: APIError(code: "invalid", status: 400, errors: ["country: Pick your country.", "business.phone: Use a 10-digit US phone number."])), answers: s, step: .voice)
  await refused.save()
  check(refused.step == .contact, "a 400 jumps to the first step with a problem")
  check(refused.serverErrors.count == 2 && refused.serverErrors.contains("Use a 10-digit US phone number."), "and shows every sentence (English here: the account's language)")
  check(refused.mood(for: .contact) == .sorry, "with Loro sorry")
  refused.answers.phone = "(301) 555-0100"
  check(refused.serverErrors.isEmpty, "changing an answer clears them")

  let down = SetupModel(service: SampleService(failWith: .offline), answers: s, step: .voice)
  var reported = 0
  down.onError = { _ in reported += 1 }
  await down.save()
  check(down.step == .voice && down.serverErrors == ["No connection. Check your internet and try again."] && reported == 1, "no connection stays on step 6, says so, and tells the app")

  let failed = SetupModel(service: SampleService(failWith: APIError(code: "save_failed", status: 500)), answers: SetupAnswers(lang: es, name: "X", legalEntity: "llc", hasEin: true, hasSite: false, state: "TX"), step: .voice)
  await failed.save()
  check(failed.serverErrors == ["No se pudo guardar. Revisa tus datos e intenta otra vez."], "a failed save uses the web's sentence")

  let unfinished = SetupModel(service: SampleService(), answers: SetupAnswers(name: "X"), step: .voice)
  await unfinished.save()
  check(unfinished.step == .registered && !unfinished.issues(on: .registered).isEmpty, "saving with an earlier step unanswered goes there instead of to the server")

  var setupMoods: [LoroMood] = []
  for st in SetupStep.allCases { setupMoods.append(setup.mood(for: st)) }
  check(zip(setupMoods, setupMoods.dropFirst()).allSatisfy { $0 != $1 }, "no two setup steps in a row share a mood")

  // MARK: The logo file

  let png = Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0])
  let jpg = Data([0xFF, 0xD8, 0xFF, 0xE0, 0, 0])
  check(LogoFile.mime(png) == "image/png" && LogoFile.mime(jpg) == "image/jpeg" && LogoFile.mime(Data("GIF89a".utf8)) == nil && LogoFile.mime(Data()) == nil, "PNG and JPEG are known by their first bytes")
  check(LogoFile.check(png) == .success("image/png") && LogoFile.check(Data("hello".utf8)) == .failure(.badType), "the web's kind check")
  check(LogoFile.check(png + Data(count: 1_000_000)) == .failure(.tooBig) && LogoFile.check(jpg + Data(count: 999_994)) == .success("image/jpeg"), "and its size check: 1,000,000 bytes at most")
  check(LogoFile.Problem.tooBig.message(es) == "Ese archivo pesa más de 1 MB." && LogoFile.Problem.badType.message(.en) == "Use a PNG or JPG.", "in the web's words")

  func picture(_ side: Int, alpha: Bool) -> CGImage? {
    let info = alpha ? CGImageAlphaInfo.premultipliedLast.rawValue : CGImageAlphaInfo.noneSkipLast.rawValue
    guard let ctx = CGContext(data: nil, width: side, height: side, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: info) else { return nil }
    // Noise, so it doesn't squeeze down to nothing.
    if let p = ctx.data?.bindMemory(to: UInt8.self, capacity: side * side * 4) {
      var seed: UInt32 = 7
      for i in 0..<(side * side * 4) { seed = seed &* 1_664_525 &+ 1_013_904_223; p[i] = i % 4 == 3 ? 255 : UInt8(seed >> 24) }
    }
    return ctx.makeImage()
  }
  if let small = picture(64, alpha: true).flatMap({ LogoFile.encode($0, as: .png) }) {
    switch LogoFile.prepare(small) {
    case .success(let f): check(f.data == small && f.mime == "image/png", "a small PNG is sent exactly as it is")
    case .failure: check(false, "a small PNG is accepted")
    }
    check(LogoFile.image(small) != nil, "and can be shown")
  } else {
    check(false, "a test PNG can be made")
  }
  if let big = picture(1400, alpha: false).flatMap({ LogoFile.encode($0, as: .png) }) {
    check(big.count > LogoFile.maxBytes, "the big test picture really is over 1 MB")
    switch LogoFile.prepare(big) {
    case .success(let f): check(f.data.count <= LogoFile.maxBytes && f.mime == "image/jpeg" && LogoFile.mime(f.data) == "image/jpeg", "a picture over 1 MB is made smaller and sent as JPEG")
    case .failure(let p): check(false, "a big picture is made to fit (got \(p))")
    }
  } else {
    check(false, "a big test picture can be made")
  }
  if let tiff = picture(64, alpha: true).flatMap({ LogoFile.encode($0, as: .tiff) }) {
    switch LogoFile.prepare(tiff) {
    case .success(let f): check(f.mime == "image/png" && LogoFile.mime(f.data) == "image/png", "another kind of picture with see-through parts becomes a PNG")
    case .failure: check(false, "another kind of picture is converted")
    }
  }
  check({ if case .failure(.badType) = LogoFile.prepare(Data("not a picture".utf8)) { return true } else { return false } }(), "something that isn't a picture is refused")

  let uploader = SetupModel(service: SampleService(), answers: s, step: .logo)
  await uploader.uploadLogo(Data("not a picture".utf8))
  check(uploader.logo == nil && uploader.logoError == "Use a PNG or JPG." && !uploader.hasLogo, "a bad file is refused before any upload")
  if let small = picture(64, alpha: true).flatMap({ LogoFile.encode($0, as: .png) }) {
    await uploader.uploadLogo(small)
    check(uploader.logo == small && uploader.logoError == nil && uploader.hasLogo && uploader.mood(for: .logo) == .excited, "a good one is uploaded and shown")
  }
  let rejected = SetupModel(service: SampleService(failWith: APIError(code: "too_big", status: 400)), answers: SetupAnswers(lang: es), step: .logo)
  await rejected.uploadLogo(png)
  check(rejected.logo == nil && rejected.logoError == "Ese archivo pesa más de 1 MB.", "the server's refusal is put in words")
}
