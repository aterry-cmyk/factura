import LoroKit
import LoroCreate
import ShotKit
import SwiftUI

// Draws this module's screens: `swift run ShotsCreate [folder] [name filter]`.

@MainActor
enum Make {
  static let t = Shots.t
  static let words = Sample.transcript

  /// A draft the way Loro hands it over: the sample request, one price suggested.
  static func heard(confirmed: Bool = false, settings: LoroKit.Settings = Sample.settings, kind: DocKind? = nil) -> CreateDraft {
    var d = CreateDraft(settings: settings, lang: .es)
    d.transcript = words
    d.apply(Sample.parsed, chosenKind: kind)
    if confirmed { for line in d.lines { d.setConfirmed(line.id, true) } }
    return d
  }

  static func model(_ draft: CreateDraft, phase: CreateModel.Phase = .review, summary: String? = nil, questions: [FollowUp] = [], suggestions: [Customer] = [], saveErrors: [String] = [], settings: LoroKit.Settings = Sample.settings, service: LoroService = SampleService()) -> CreateModel {
    CreateModel(
      service: service, settings: settings, lang: .es, draft: draft, phase: phase,
      summary: summary ?? draft.summary(lang: .es), questions: questions, suggestions: suggestions, saveErrors: saveErrors)
  }

  /// An estimate with everything long: the client's name, the company, six lines, one of them huge.
  static var bigEstimate: CreateDraft {
    var d = CreateDraft(settings: Sample.settings, lang: .es, kind: .estimate)
    d.transcript = "Estimado para María Fernanda del restaurante: remodelación completa del local, cocina industrial, pisos, pintura, electricidad, plomería y permisos"
    d.customer = Customer(name: "María Fernanda Rodríguez-Castellanos", company: "Restaurante La Esquina del Sabor", email: "mariafernanda.rodriguez@laesquinadelsabor.com", phone: "(301) 555-0100")
    d.lines = [
      .init(description: "Remodelación completa del local, incluye demolición y acabados, por pie cuadrado", quantity: "2500", price: "500.00", source: .said),
      .init(description: "Cocina industrial de acero inoxidable", quantity: "1", price: "84500", source: .catalog),
      .init(description: "Piso de porcelanato, por pie cuadrado", quantity: "2400", price: "7.25", source: .said),
      .init(description: "Pintura interior y exterior, dos manos", quantity: "1", price: "18900", source: .suggested, basis: "Precio estimado según trabajos parecidos.", confirmed: true),
      .init(description: "Electricidad y plomería", quantity: "1", price: "46000", source: .typed),
      .init(description: "Permisos de la ciudad", quantity: "3", price: "450.50", source: .typed),
    ]
    d.notes = "Válido por 30 días. No incluye mobiliario ni equipo de sonido."
    d.dueDays = 30
    d.ai = .init(model: "sample", promptVersion: "sample")
    return d
  }

  static var taxed: LoroKit.Settings {
    var s = Sample.settings
    s.taxEnabled = true
    s.taxRate = 6
    s.lateFee = .flat(amountCents: 2500, graceDays: 5)
    s.paymentMethods = PaymentMethods(
      check: .init(enabled: true, payableTo: "Pintura Hernández LLC"), zelle: .init(enabled: true, handle: "3015550199"),
      cash: .init(enabled: true), card: .init(enabled: true, link: "https://square.link/u/pinturahernandez"))
    return s
  }

  /// The sample invoice (sent, or still a draft) open to be changed, with a change made.
  static func editing(draft: Bool = false, _ change: (inout CreateDraft) -> Void) -> CreateModel {
    var doc = Sample.doc
    if draft { doc.status = .draft; doc.number = "F-0013" }
    let m = CreateModel(service: SampleService(), settings: Sample.settings, lang: .es, editing: doc)
    change(&m.draft)
    return m
  }

  /// The sample draft with the client's cell and email filled in.
  static var withContact: CreateDraft {
    var d = heard(confirmed: true)
    d.customer = Customer(name: "María Fernanda Rodríguez", email: "maria@example.com", phone: "(301) 555-0100")
    return d
  }
  /// A cell with too few digits and an email with no ending.
  static var wrongContact: CreateDraft {
    var d = heard(confirmed: true)
    d.customer = Customer(name: "María", email: "maria@restaurante", phone: "301 555")
    return d
  }

  static var byHand: CreateModel {
    let m = CreateModel(service: SampleService(), settings: Sample.settings, lang: .es)
    m.startByHand()
    return m
  }

  static let questions = [
    FollowUp(question: "¿Cuántas manos de pintura?", options: ["Una", "Dos", "Tres"]),
    FollowUp(question: "¿La pintura la pones tú o el cliente?", options: ["Yo la pongo", "El cliente", "Mitad y mitad"]),
    FollowUp(question: "¿Incluye reparar las paredes antes de pintar?", options: ["Sí", "No"]),
  ]
}

/// Saves changes to the sample invoice on appearing, to see the page right after.
struct EditSavedHost: View {
  @State var model = Make.editing { $0.lines[1].price = "150" }
  var body: some View {
    ReviewView(model: model, frozenAt: Make.t)
      .task { await model.save() }
  }
}

/// Saves the sample draft on appearing, to see the page right after a save.
struct SavedHost: View {
  @State var model = Make.model(Make.heard(confirmed: true))
  var body: some View {
    ReviewView(model: model, frozenAt: Make.t)
      .task { await model.save() }
  }
}

/// "Guardar como mi precio" pressed on the first line (and, with `all`, on every line).
struct PriceSavedHost: View {
  @State var model: CreateModel
  var all = false
  init(service: LoroService = SampleService(), all: Bool = false) {
    _model = State(initialValue: Make.model(Make.heard(confirmed: true), service: service))
    self.all = all
  }
  var body: some View {
    ReviewView(model: model, frozenAt: Make.t, startAt: .lines)
      .task {
        for line in model.draft.lines.prefix(all ? 9 : 1) { await model.saveAsMyPrice(line.id) }
      }
  }
}

/// "¿Cuánto cobrar?" pressed on the lines, to see what comes back under each.
struct LineGuideHost: View {
  @State var model: CreateModel
  var startAt: ReviewView.Anchor = .lines
  @MainActor init(_ draft: CreateDraft? = nil, service: LoroService = SampleService(), lang: Lang = .es, startAt: ReviewView.Anchor = .lines) {
    self.startAt = startAt
    let d = draft ?? Make.heard(confirmed: true)
    _model = State(initialValue: CreateModel(service: service, settings: Sample.settings, lang: lang, draft: d, summary: d.summary(lang: lang)))
  }
  var body: some View {
    ReviewView(model: model, frozenAt: Make.t, startAt: startAt)
      .task {
        // All at once, the way several taps would be.
        for line in model.draft.lines { Task { await model.askLineGuide(line.id) } }
      }
  }
}

extension Make {
  /// The sample draft with where the work is done, as he said it.
  static var withAddress: CreateDraft {
    var d = withContact
    d.jobAddress = Sample.jobAddress
    return d
  }
  /// A long address on an estimate, typed by hand.
  static var longAddress: CreateDraft {
    var d = bigEstimate
    d.jobAddress = "Restaurante La Esquina del Sabor, 12450 Georgia Avenue Northwest, Local 14B (entrada por el estacionamiento de atrás), Silver Spring, MD 20902"
    return d
  }
  /// Prices far from what is typical: one well under, one well over.
  static var farOff: CreateDraft {
    var d = heard(confirmed: true)
    d.setPrice(d.lines[0].id, "1200")
    d.setPrice(d.lines[1].id, "30")
    return d
  }
  /// One big job: amounts with many digits, to see them wrap on a small phone.
  static var bigJob: CreateDraft {
    var d = CreateDraft(settings: Sample.settings, lang: .es, kind: .estimate)
    d.customer = Customer(name: "Ana López")
    d.lines = [.init(description: "Remodelación completa de cocina", quantity: "1", price: "125000", source: .typed)]
    return d
  }
  /// Three of the same job, a job Loro has no guide for, and a line too short to ask about.
  static var mixedLines: CreateDraft {
    var d = CreateDraft(settings: Sample.settings, lang: .es)
    d.customer = Customer(name: "Juan Pérez", phone: "(301) 555-0111")
    d.lines = [
      .init(description: "Pintura de un cuarto", quantity: "3", price: "450", source: .typed),
      .init(description: "Retiro de escombros del sótano", quantity: "1", price: "", source: .typed),
      .init(description: "AC", quantity: "1", price: "20", source: .typed),
    ]
    return d
  }
}

@MainActor let gallery: [Shot] = [
  // Loro reading the job
  Shot("30-thinking", dark: true) { ThinkingView(words: Make.words, line: 1, frozenAt: Make.t) },
  Shot("31-thinking-failed") {
    ThinkingView(words: "pinté algo ayer en la casa de la señora", stopped: .failed(message: Words(.es).message(for: "not_understood")), frozenAt: Make.t)
  },
  Shot("32-thinking-not-set-up") {
    ThinkingView(words: Make.words, stopped: .notSetUp(message: "Loro no está conectado todavía. Mientras tanto, puedes escribir los conceptos tú."), frozenAt: Make.t)
  },
  Shot("33-thinking-too-little") {
    ThinkingView(words: "ok", stopped: .tooLittle(sayThis: CreateRules.tooLittleSpoken("ok", lang: .es)), frozenAt: Make.t)
  },
  // His questions
  Shot("35-question", dark: true) { QuestionsView(model: Make.model(Make.heard(), phase: .questions, questions: Make.questions), frozenAt: Make.t) },
  Shot("36-question-second") { QuestionsView(model: Make.model(Make.heard(), phase: .questions, questions: Make.questions), startAt: 1, frozenAt: Make.t) },
  Shot("37-question-writing") { QuestionsView(model: Make.model(Make.heard(), phase: .writing, questions: Make.questions), startAt: 2, frozenAt: Make.t) },
  // Review
  Shot("40-review-suggested", dark: true) { ReviewView(model: Make.model(Make.heard(), suggestions: [Sample.customer]), frozenAt: Make.t) },
  Shot("41-review-suggested-lines") { ReviewView(model: Make.model(Make.heard()), frozenAt: Make.t, startAt: .lines) },
  Shot("42-review-valid") { ReviewView(model: Make.model(Make.heard(confirmed: true)), frozenAt: Make.t) },
  Shot("42b-review-save-price", dark: true) { ReviewView(model: Make.model(Make.heard(confirmed: true)), frozenAt: Make.t, startAt: .lines) },
  Shot("42c-review-price-saved", dark: true) { PriceSavedHost() },
  Shot("42d-review-price-failed") { PriceSavedHost(service: SampleService(failWith: .offline), all: true) },
  Shot("43-review-valid-bottom", dark: true) { ReviewView(model: Make.model(Make.heard(confirmed: true)), frozenAt: Make.t, startAt: .totals) },
  Shot("44-review-estimate-long") { ReviewView(model: Make.model(Make.bigEstimate), frozenAt: Make.t) },
  Shot("45-review-estimate-long-lines") { ReviewView(model: Make.model(Make.bigEstimate), frozenAt: Make.t, startAt: .lines) },
  Shot("46-review-estimate-long-bottom") { ReviewView(model: Make.model(Make.bigEstimate), frozenAt: Make.t, startAt: .totals) },
  Shot("47-review-tax") { ReviewView(model: Make.model(Make.heard(confirmed: true, settings: Make.taxed), settings: Make.taxed), frozenAt: Make.t, startAt: .totals) },
  Shot("48-review-save-error") {
    ReviewView(
      model: Make.model(Make.heard(confirmed: true), saveErrors: ["Llegaste al límite de facturas de tu plan este mes. Mira tu uso en Mi cuenta."]),
      frozenAt: Make.t, startAt: .totals)
  },
  Shot("49-review-by-hand", dark: true) { ReviewView(model: Make.byHand, frozenAt: Make.t) },
  Shot("50-review-saved") { SavedHost() },
  // The client's cell and email, always showing; and changing a saved document
  Shot("52-review-contact", dark: true) { ReviewView(model: Make.model(Make.withContact), frozenAt: Make.t) },
  Shot("52b-review-contact-empty") { ReviewView(model: Make.model(Make.heard(confirmed: true)), frozenAt: Make.t, startAt: .client) },
  Shot("52c-review-contact-wrong") { ReviewView(model: Make.model(Make.wrongContact), frozenAt: Make.t, startAt: .client) },
  Shot("53-review-edit-sent", dark: true) { ReviewView(model: CreateModel(service: SampleService(), settings: Sample.settings, lang: .es, editing: Sample.doc), frozenAt: Make.t) },
  Shot("53b-review-edit-sent-bottom") { ReviewView(model: Make.editing { $0.lines[1].price = "150" }, frozenAt: Make.t, startAt: .totals) },
  Shot("53d-review-edit-draft-changed") { ReviewView(model: Make.editing(draft: true) { $0.customer.phone = "(240) 555-0142" }, frozenAt: Make.t) },
  Shot("53c-review-edit-closed") {
    ReviewView(model: CreateModel(service: SampleService(), settings: Sample.settings, lang: .es, editing: Sample.doc, saveErrors: [Words(.es).message(for: "closed")]), frozenAt: Make.t, startAt: .totals)
  },
  Shot("54-review-edit-saved") { EditSavedHost() },
  // Where the work is done
  Shot("55-review-address", dark: true) { ReviewView(model: Make.model(Make.withAddress), frozenAt: Make.t, startAt: .client) },
  Shot("55b-review-address-offer", dark: true) { ReviewView(model: Make.model(Make.withContact), frozenAt: Make.t, startAt: .address) },
  Shot("55c-review-address-long") { ReviewView(model: Make.model(Make.longAddress), frozenAt: Make.t, startAt: .address) },
  Shot("55d-review-address-english") {
    ReviewView(model: CreateModel(service: SampleService(), settings: Sample.settings, lang: .en, draft: Make.withContact, summary: Make.withContact.summary(lang: .en)), frozenAt: Make.t, startAt: .address)
  },
  // Loro's price guide under a line
  Shot("56-review-guide", dark: true) { LineGuideHost() },
  Shot("56b-review-guide-far-off", dark: true) { LineGuideHost(Make.farOff) },
  Shot("56c-review-guide-mixed") { LineGuideHost(Make.mixedLines) },
  Shot("56c2-review-guide-mixed-end", dark: true) { LineGuideHost(Make.mixedLines, startAt: .linesEnd) },
  Shot("56b2-review-guide-far-off-end") { LineGuideHost(Make.farOff, startAt: .linesEnd) },
  Shot("56g-review-guide-big") { LineGuideHost(Make.bigJob, startAt: .linesEnd) },
  Shot("56d-review-guide-looking") { LineGuideHost(service: SampleService(delay: 30)) },
  Shot("56e-review-guide-limit") { LineGuideHost(service: SampleService(failWith: APIError(code: "limit_ai", status: 402))) },
  Shot("56f-review-guide-english") { LineGuideHost(lang: .en) },
  // The details
  Shot("60-terms", dark: true) { TermsSheet(model: Make.model(Make.heard(confirmed: true))) },
  Shot("61-terms-late-fee") { TermsSheet(model: Make.model(Make.heard(confirmed: true, settings: Make.taxed), settings: Make.taxed), startAt: .tax) },
  Shot("62-terms-pay", dark: true) { TermsSheet(model: Make.model(Make.heard(confirmed: true, settings: Make.taxed), settings: Make.taxed), startAt: .pay) },
  Shot("63-terms-estimate") { TermsSheet(model: Make.model(Make.bigEstimate)) },
  Shot("64-terms-end") { TermsSheet(model: Make.model(Make.heard(confirmed: true)), startAt: .language) },
  Shot("65-states") { StateList(selected: "MD") { _ in } },
  // The whole flow, from typed words
  Shot("70-flow-typed") {
    CreateFlow(
      model: CreateModel(service: SampleService(delay: 30), settings: Sample.settings, lang: .es),
      start: .typed(Make.words), frozenAt: Make.t, onSaved: { _ in }, onClose: {})
  },
  Shot("71-flow-by-hand-estimate") {
    CreateFlow(
      model: CreateModel(service: SampleService(), settings: Sample.settings, lang: .es),
      start: .byHand(.estimate), frozenAt: Make.t, onSaved: { _ in }, onClose: {})
  },
]

MainActor.assumeIsolated { Shots.run(gallery) }
