import CoreGraphics
import LoroKit
import LoroOnboarding
import ShotKit
import SwiftUI

// Draws this module's screens: `swift run ShotsOnboarding [folder] [name filter]`.
// Every screen of sign-in, sign-up and the setup, each in the states that matter. A name ending in
// "-end" is the same screen scrolled to the bottom, to see what's under the fold.

/// A fixed "today", so the birthday wheel's range is the same every run.
let today = Dates.day("2026-12-23")!

@MainActor func signup(_ step: SignupStep, _ answers: SignupAnswers = SignupAnswers(), lang: Lang = .es, error: String? = nil, busy: Bool = false, inviteOnly: Bool = false) -> SignupFlow {
  SignupFlow(
    model: SignupModel(service: SampleService(), lang: lang, step: step, answers: answers, errorCode: error, busy: busy, inviteOnly: inviteOnly, today: today),
    frozenAt: Shots.t, onDone: {}, onBack: {}, onSignIn: {})
}

let filled = SignupAnswers(name: "José Hernández", birthday: "1988-03-09", company: "Pintura Hernández LLC", phone: "(301) 555-0199", email: "jose@pinturahernandez.com", password: "pintura2026", plan: "invoicing")

/// The setup's answers part-way through: what sign-up already filled in, plus whatever a shot adds.
func answers(_ lang: Lang = .es, _ change: (inout SetupAnswers) -> Void = { _ in }) -> SetupAnswers {
  var a = SetupAnswers(
    settings: Settings(name: "Pintura Hernández LLC", ownerName: "José Hernández", phone: "+13015550199", email: "jose@pinturahernandez.com", lang: lang, paymentMethods: PaymentMethods(), onboarded: false),
    ownerName: "José Hernández")
  change(&a)
  return a
}

@MainActor func setup(_ step: SetupStep, _ a: SetupAnswers, busy: Bool = false, attempted: Set<SetupStep> = [], errors: [String] = [], logo: Data? = nil, logoBusy: Bool = false, logoError: String? = nil, asked: [String: SetupModel.Asked] = [:], prices: SetupPricesModel? = nil) -> SetupFlow {
  SetupFlow(
    model: SetupModel(service: SampleService(), answers: a, step: step, busy: busy, attempted: attempted, serverErrors: errors, logo: logo, logoBusy: logoBusy, logoError: logoError, asked: asked, prices: prices),
    frozenAt: Shots.t, onDone: {})
}

/// The prices step in a given state: the common jobs as the sample server offers them, with
/// whatever a shot types into them or adds.
@MainActor func prices(_ change: (inout [SetupPriceLine]) -> Void = { _ in }, text: String = "", service: LoroService = SampleService()) -> SetupPricesModel {
  var lines = Sample.prices.starters.map { SetupPriceLine($0) }
  change(&lines)
  return SetupPricesModel(service: service, lines: lines, text: text)
}

/// "Guía de precios de Loro" pressed on the prices step.
struct PricesGuideStep: View {
  @State var model: SetupPricesModel
  var bottom = false
  @MainActor init(bottom: Bool = false, service: LoroService = SampleService(), change: (inout [SetupPriceLine]) -> Void = { _ in }) {
    _model = State(initialValue: prices(change, service: service))
    self.bottom = bottom
  }
  var body: some View {
    setup(.prices, answered, prices: model)
      .defaultScrollAnchor(bottom ? .bottom : .top)
      .task {
        await model.askGuide(lang: .es)
        if let first = model.lines.first, first.price.isEmpty, model.guide(for: first)?.found == true { model.useGuide(450, line: first.id) }
      }
  }
}

/// "Leer" pressed on the prices step, and the server said it found no prices.
struct PricesReadRefused: View {
  @State var model = prices(text: "mañana voy a pintar la casa de Juan", service: SampleService(failWith: APIError(code: "not_understood", status: 422)))
  var body: some View {
    setup(.prices, answered, prices: model)
      .defaultScrollAnchor(.bottom)
      .task { await model.read(lang: .es) }
  }
}

/// Everything answered, the way someone reaches the later steps.
let answered = answers {
  $0.trade = "painting"; $0.legalEntity = "none"; $0.hasEin = false; $0.hasSite = false
  $0.address = "1200 Main St, Rockville, MD"; $0.state = "MD"
  $0.setOn(.zelle, true); $0.setOn(.check, true)
}

/// A stand-in logo for the picture of the uploaded state: a sun over a roller stripe.
let sampleLogo: Data? = {
  let w = 640, h = 360
  guard let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return nil }
  ctx.setFillColor(CGColor(srgbRed: 0.08, green: 0.15, blue: 0.11, alpha: 1))
  ctx.addPath(CGPath(roundedRect: CGRect(x: 40, y: 60, width: 560, height: 240), cornerWidth: 48, cornerHeight: 48, transform: nil))
  ctx.fillPath()
  ctx.setFillColor(CGColor(srgbRed: 1, green: 0.72, blue: 0.1, alpha: 1))
  ctx.fillEllipse(in: CGRect(x: 90, y: 110, width: 140, height: 140))
  ctx.setFillColor(CGColor(srgbRed: 0.96, green: 0.97, blue: 0.95, alpha: 1))
  for (i, width) in [300, 240, 180].enumerated() {
    ctx.addPath(CGPath(roundedRect: CGRect(x: 270, y: 210 - i * 50, width: width, height: 26), cornerWidth: 13, cornerHeight: 13, transform: nil))
    ctx.fillPath()
  }
  return ctx.makeImage().flatMap { LogoFile.encode($0, as: .png) }
}()

/// A fixed "now" for the code screen, so its countdown reads the same every run.
let codeNow = Date(timeIntervalSince1970: 1_798_000_000)

/// The first screen, holding still.
@MainActor func door(_ lang: Lang = .es, apple: Bool = true, busy: Bool = false, error: String? = nil) -> DoorView {
  DoorView(lang: .constant(lang), service: SampleService(), frozenAt: Shots.t, showsApple: apple, appleBusy: busy, errorCode: error, onPhone: {}, onEmail: {}, onApple: { _ in })
}

/// "Continue with phone" on its number screen.
@MainActor func phone(_ number: String = "", lang: Lang = .es, busy: Bool = false, error: String? = nil, wait: Int? = nil) -> PhoneSignInFlow {
  PhoneSignInFlow(
    model: PhoneSignInModel(service: SampleService(), lang: lang, number: number, busy: busy, errorCode: error, waitSeconds: wait, now: { codeNow }),
    frozenAt: Shots.t, onResult: { _ in }, onBack: {}, onEmail: {})
}

/// The six boxes in a given state: `typed` digits in, `refused` the server's code for a refusal,
/// `sentAgo` seconds since the text went out (30 or more: another can be asked for).
@MainActor func code(typed: String = "", refused: String? = nil, checking: Bool = false, sentAgo: Double = 7, lang: Lang = .es) -> PhoneSignInFlow {
  var entry = CodeEntry(sentAt: codeNow.addingTimeInterval(-sentAgo))
  if let refused { entry.refuse(refused) }
  _ = entry.type(checking ? "042917" : typed)
  return PhoneSignInFlow(
    model: PhoneSignInModel(service: SampleService(delay: 30), lang: lang, number: "(703) 555-0123", stage: .code, sentTo: "+17035550123", code: entry, now: { codeNow }),
    frozenAt: Shots.t, onResult: { _ in }, onBack: {}, onEmail: {})
}

@MainActor let gallery: [Shot] = [
  // The first screen and the phone door
  Shot("00a-door", dark: true) { door() },
  Shot("00b-door-en") { door(.en) },
  Shot("00c-door-no-apple") { door(apple: false) },
  Shot("00d-door-apple-error") { door(error: "apple_unavailable") },
  Shot("00e-door-apple-busy") { door(busy: true) },
  Shot("00f-phone", dark: true) { phone() },
  Shot("00g-phone-filled") { phone("(703) 555-0123") },
  Shot("00h-phone-sending-en") { phone("(703) 555-0123", lang: .en, busy: true) },
  Shot("00i-phone-no-texts") { phone("(703) 555-0123", error: "sms_setup") },
  Shot("00j-code", dark: true) { code() },
  Shot("00k-code-typing") { code(typed: "042") },
  Shot("00l-code-wrong", dark: true) { code(refused: "code_wrong") },
  Shot("00m-code-expired-en") { code(refused: "code_expired", sentAgo: 45, lang: .en) },
  Shot("00n-code-resend-ready") { code(sentAgo: 45) },
  Shot("00o-code-checking") { code(checking: true) },
  Shot("00p-signin-link", dark: true) {
    SignInView(service: SampleService(), lang: .es, link: PhoneLink(proof: "sample", hint: "j•••@gmail.com"), frozenAt: Shots.t, onSignedIn: {}, onForgot: { _ in }, onCreateAccount: {}, onBack: {})
  },
  Shot("00q-signin-link-en") {
    SignInView(service: SampleService(), lang: .en, link: PhoneLink(proof: "sample", hint: "j•••@gmail.com"), email: "jose@gmail.com", password: "pintura2026", frozenAt: Shots.t, onSignedIn: {}, onForgot: { _ in }, onCreateAccount: {}, onBack: {})
  },
  Shot("00r-signup-after-phone", dark: true) {
    SignupFlow(model: SignupModel(service: SampleService(), lang: .es, method: .phone(proof: "sample", phone: "+17035550123"), today: today), frozenAt: Shots.t, onDone: {}, onBack: {}, onSignIn: {})
  },
  Shot("00s-signup-after-apple") {
    SignupFlow(model: SignupModel(service: SampleService(), lang: .es, method: .apple(proof: "sample", email: "jose@privaterelay.appleid.com", name: "José Hernández"), today: today), frozenAt: Shots.t, onDone: {}, onBack: {}, onSignIn: {})
  },
  Shot("00t-signup-proof-expired") {
    SignupFlow(model: SignupModel(service: SampleService(), lang: .es, method: .phone(proof: "sample", phone: "+17035550123"), step: .whatsapp, answers: filled, errorCode: "proof_expired", today: today), frozenAt: Shots.t, onDone: {}, onBack: {}, onSignIn: {})
  },

  // Coming back
  Shot("01-signin", dark: true) {
    SignInView(service: SampleService(), lang: .es, frozenAt: Shots.t, onSignedIn: {}, onForgot: { _ in }, onCreateAccount: {}, onBack: {})
  },
  Shot("02-signin-error") {
    SignInView(service: SampleService(), lang: .es, email: "jose@pinturahernandez.com", password: "pintura2026", errorCode: "wrong_login", frozenAt: Shots.t, onSignedIn: {}, onForgot: { _ in }, onCreateAccount: {}, onBack: {})
  },
  Shot("03-signin-busy-en") {
    SignInView(service: SampleService(), lang: .en, email: "jose@pinturahernandez.com", password: "pintura2026", busy: true, frozenAt: Shots.t, onSignedIn: {}, onForgot: { _ in }, onCreateAccount: {}, onBack: {})
  },
  Shot("04-forgot") {
    ForgotPasswordView(service: SampleService(), lang: .es, email: "jose@pinturahernandez.com", frozenAt: Shots.t, onBack: {})
  },
  Shot("05-forgot-sent", dark: true) {
    ForgotPasswordView(service: SampleService(), lang: .es, email: "jose@pinturahernandez.com", sent: true, frozenAt: Shots.t, onBack: {})
  },
  Shot("06-forgot-error") {
    ForgotPasswordView(service: SampleService(), lang: .es, email: "jose@pintura", errorCode: "invalid_email", frozenAt: Shots.t, onBack: {})
  },

  // Making an account
  Shot("10-signup-name") { signup(.name) },
  Shot("11-signup-name-filled", dark: true) { signup(.name, SignupAnswers(name: "María Fernanda Rodríguez-Castellanos")) },
  Shot("12-signup-birthday") { signup(.birthday) },
  Shot("13-signup-birthday-chosen") { signup(.birthday, filled) },
  Shot("14-signup-company") { signup(.company, SignupAnswers(name: "José Hernández", company: "Pintura Hernández LLC")) },
  Shot("15-signup-phone-error") { signup(.phone, SignupAnswers(phone: "(301) 555-01"), error: "phone_invalid") },
  Shot("16-signup-account") { signup(.account, filled) },
  Shot("17-signup-account-taken") { signup(.account, filled, error: "email_taken") },
  Shot("18-signup-account-weak-en") { signup(.account, SignupAnswers(email: "john@smithpainting.com", password: "painting"), lang: .en, error: "password_weak") },
  Shot("19-signup-plan", dark: true) { signup(.plan, filled) },
  Shot("19-signup-plan-end") { signup(.plan, filled).defaultScrollAnchor(.bottom) },
  Shot("20-signup-plan-crm-en") { signup(.plan, SignupAnswers(plan: "crm"), lang: .en) },
  Shot("20b-signup-plan-crm-en-end") { signup(.plan, SignupAnswers(plan: "crm"), lang: .en).defaultScrollAnchor(.bottom) },
  Shot("21-signup-whatsapp", dark: true) { signup(.whatsapp, filled) },
  Shot("21b-signup-whatsapp-end") { signup(.whatsapp, filled).defaultScrollAnchor(.bottom) },
  Shot("21c-signup-whatsapp-en") { signup(.whatsapp, filled, lang: .en) },
  Shot("22-signup-creating") { signup(.whatsapp, filled, busy: true) },
  Shot("23-signup-offline") { signup(.whatsapp, filled, error: "offline") },
  Shot("24-signup-invite-only", dark: true) { signup(.whatsapp, filled, inviteOnly: true) },

  // The business questions
  Shot("30-setup-hello", dark: true) { setup(.hello, answers()) },
  Shot("31-setup-business") { setup(.business, answers { $0.trade = "painting" }) },
  Shot("31-setup-business-end") { setup(.business, answers { $0.trade = "painting" }).defaultScrollAnchor(.bottom) },
  Shot("32-setup-business-empty-en") { setup(.business, answers(.en) { $0.name = "" }) },
  Shot("33-setup-registered") { setup(.registered, answers { $0.legalEntity = "llc"; $0.hasEin = true; $0.hasSite = true; $0.website = "www.pinturahernandez.com" }) },
  Shot("33-setup-registered-end") { setup(.registered, answers { $0.legalEntity = "llc"; $0.hasEin = true; $0.hasSite = true; $0.website = "www.pinturahernandez.com" }).defaultScrollAnchor(.bottom) },
  Shot("34-setup-registered-missing") { setup(.registered, answers { $0.hasSite = true }, attempted: [.registered]).defaultScrollAnchor(.bottom) },
  Shot("35-setup-contact") { setup(.contact, answers { $0.address = "1200 Main St, Rockville, MD" }) },
  Shot("36-setup-contact-error") { setup(.contact, answers { $0.phone = "(301) 555-01"; $0.email = "jose@pintura" }, attempted: [.contact]) },
  Shot("37-setup-place") { setup(.place, answers()) },
  Shot("38-setup-place-tax", dark: true) { setup(.place, answers { $0.state = "MD"; $0.chargesTax = true; $0.taxRate = "6" }) },
  Shot("39-setup-place-missing") { setup(.place, answers { $0.chargesTax = true }, attempted: [.place]).defaultScrollAnchor(.bottom) },
  Shot("40-setup-payment", dark: true) { setup(.payment, answered) },
  Shot("40-setup-payment-end") { setup(.payment, answered).defaultScrollAnchor(.bottom) },
  Shot("41-setup-payment-missing") { setup(.payment, answers { $0.phone = ""; $0.setOn(.cash, false); $0.setOn(.zelle, true) }, attempted: [.payment]) },
  Shot("41-setup-payment-none") { setup(.payment, answers { $0.setOn(.cash, false) }, attempted: [.payment]).defaultScrollAnchor(.bottom) },
  Shot("42-setup-payment-en") { setup(.payment, answers(.en) { $0.setOn(.bank, true); $0.setOn(.other, true) }) },
  Shot("43-setup-voice") { setup(.voice, answered) },
  Shot("44-setup-saving") { setup(.voice, answered, busy: true) },
  Shot("45-setup-refused") { setup(.contact, answered, errors: ["Usa un teléfono de 10 dígitos.", "Ese correo no se ve bien."]) },
  Shot("45a-setup-prices", dark: true) { setup(.prices, answered) },
  Shot("45a-setup-prices-end") { setup(.prices, answered).defaultScrollAnchor(.bottom) },
  Shot("45b-setup-prices-filled") {
    setup(.prices, answered, prices: prices {
      $0[0].price = "4.25"; $0[2].price = "85"
      $0 = SetupPrices.merge([PriceDraft(description: "Mano de obra", unit: .hour, unitPriceCents: 6500)], into: $0)
    })
  },
  Shot("45f-setup-prices-guide", dark: true) { PricesGuideStep() },
  Shot("45f2-setup-prices-guide-end", dark: true) { PricesGuideStep(bottom: true) },
  Shot("45f3-setup-prices-guide-far-off") { PricesGuideStep(change: { $0[0].price = "1"; $0[2].price = "900" }) },
  Shot("45f4-setup-prices-guide-limit") { PricesGuideStep(service: SampleService(failWith: APIError(code: "limit_ai", status: 402))) },
  Shot("45f5-setup-prices-guide-looking") { PricesGuideStep(service: SampleService(delay: 30)) },
  Shot("45f6-setup-prices-guide-by-hand") {
    PricesGuideStep(bottom: true, change: { $0 = [SetupPriceLine(description: "Pintura interior", unit: .sqft, price: "3")] })
  },
  Shot("45c-setup-prices-load-failed") { setup(.prices, answered, prices: SetupPricesModel(service: SampleService(), loadFailed: true)) },
  Shot("45d-setup-prices-loading") { setup(.prices, answered, prices: SetupPricesModel(service: SampleService(delay: 30))) },
  Shot("45e-setup-prices-adding-end") {
    setup(.prices, answered, prices: prices { $0[1].price = "0"; $0.append(SetupPriceLine(description: "Lavado a presión", unit: .hour, price: "95")) }).defaultScrollAnchor(.bottom)
  },
  Shot("45f-setup-prices-read-refused") { PricesReadRefused() },
  Shot("45g-setup-prices-en") { setup(.prices, answers(.en) { $0.trade = "painting,drywall" }, prices: prices { $0[0].price = "4.25" }) },
  Shot("46-setup-logo") { setup(.logo, answered) },
  Shot("47-setup-logo-uploaded", dark: true) { setup(.logo, answered, logo: sampleLogo) },
  Shot("48-setup-logo-error") { setup(.logo, answered, logoError: LogoFile.Problem.tooBig.message(.es)) },
  Shot("49-setup-logo-uploading") { setup(.logo, answered, logoBusy: true) },
  Shot("50-setup-help") { setup(.help, answered) },
  Shot("50-setup-help-end") { setup(.help, answered).defaultScrollAnchor(.bottom) },
  Shot("51-setup-help-asked") { setup(.help, answers { $0.legalEntity = "llc"; $0.hasEin = true; $0.hasSite = false }, asked: ["website": .sent]) },
  Shot("52-setup-done", dark: true) { setup(.done, answered) },

  // The lists a field opens
  Shot("60-sheet-states") { OptionSheet(title: "¿En qué estado trabajas?", options: Places.states, chosen: "MD", lang: .es, searchable: true, pick: { _ in }, close: {}) },
  Shot("61-sheet-states-search") { OptionSheet(title: "¿En qué estado trabajas?", options: Places.states, chosen: "MD", lang: .es, searchable: true, query: "new", pick: { _ in }, close: {}) },
  Shot("62-sheet-countries", dark: true) { OptionSheet(title: "País", options: Places.countries, chosen: "MX", lang: .es, pick: { _ in }, close: {}) },
]

MainActor.assumeIsolated { Shots.run(gallery) }
