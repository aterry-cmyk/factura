import Foundation

// A stand-in server with believable data, for the picture run and for building screens before the
// real server is involved. Never used by the app itself.

public final class SampleService: LoroService, @unchecked Sendable {
  public var failWith: APIError?
  /// Seconds each call takes, to see loading states.
  public var delay: Double
  /// What a typed code leads to. Nil: a new number (the sign-up questions go on).
  public var phoneCheck: PhoneCheck?
  /// What the last calls were sent, so checks can see that a screen sends the right thing.
  public private(set) var lastSignup: SignupBody?
  public private(set) var lastLoginProof: String?
  public private(set) var lastCode: [String] = []
  public private(set) var lastApple: [String] = []
  public private(set) var codesAsked = 0
  public private(set) var lastSupport: SupportBody?
  /// The messages to the team that are "already there". The ones sent in this run go on top.
  public var tickets: [SupportTicket] = Sample.tickets
  private var sentTickets: [SupportTicket] = []
  /// The document every call reads and changes: edits, a new contact, a schedule and the
  /// follow-up switch all show on the page that reads it next.
  public var detail: DocDetail = Sample.detail
  /// "Now" for the schedule's five-minute rule; pictures and checks pin it.
  public var now: () -> Date = { Date() }
  public private(set) var lastEdit: NewDocument?
  /// What the last contact save was sent: [phone, email], nil for a field that was left out.
  public private(set) var lastContact: [String?] = []
  public private(set) var lastSchedule: (at: Date, channel: String)?
  public private(set) var sends: [String] = []
  /// What the last document was created with.
  public private(set) var lastCreate: NewDocument?
  /// The jobs each question to the price guide carried, in order.
  public private(set) var guideAsks: [[GuideAsk]] = []
  /// The guide's answers, by the job's name in lower case; a job that isn't here has no guide.
  public var guides: [String: PriceGuide] = Sample.guides
  public init(delay: Double = 0, failWith: APIError? = nil, phoneCheck: PhoneCheck? = nil) { self.delay = delay; self.failWith = failWith; self.phoneCheck = phoneCheck }

  private func step() async throws {
    if delay > 0 { try? await Task.sleep(nanoseconds: UInt64(delay * 1_000_000_000)) }
    if let failWith { throw failWith }
  }

  public func login(email: String, password: String) async throws { try await step() }
  public func startPhoneCode(phone: String, lang: Lang) async throws -> PhoneCodeSent {
    codesAsked += 1
    try await step()
    return PhoneCodeSent(phone: "+1" + (Phone.digits(phone) ?? ""), resendIn: 30)
  }
  /// Any code passes except six zeros, so the "wrong code" screen can be reached by hand.
  public func checkPhoneCode(phone: String, code: String) async throws -> PhoneCheck {
    lastCode = [phone, code]
    try await step()
    if code == "000000" { throw APIError(code: "code_wrong", status: 400) }
    return phoneCheck ?? .new(proof: "sample-phone-proof", phone: phone)
  }
  public func appleSignIn(identityToken: String, nonce: String, name: String?) async throws -> AppleCheck {
    lastApple = [identityToken, nonce, name ?? ""]
    try await step()
    return .new(proof: "sample-apple-proof", email: "jose@privaterelay.appleid.com", name: name ?? "")
  }
  @discardableResult public func login(email: String, password: String, phoneProof: String?) async throws -> Bool {
    lastLoginProof = phoneProof
    try await step()
    return phoneProof != nil
  }
  public func logout() async throws {}
  public func signup(_ body: SignupBody) async throws { lastSignup = body; try await step() }
  public func forgot(email: String, lang: Lang) async throws { try await step() }
  public func me() async throws -> Me { try await step(); return Sample.me }
  public func setup(_ body: SetupBody) async throws { try await step() }
  public func uploadLogo(_ data: Data, mime: String) async throws { try await step() }
  public func businessHelp(wants: String) async throws { try await step() }
  public func saveSettings(_ changes: [String: JSONValue]) async throws { try await step() }
  public func parse(transcript: String, answers: [Answer]?) async throws -> ParsedRequest { try await step(); return Sample.parsed }
  public func transcribe(audio: Data, mime: String, filename: String) async throws -> String { try await step(); return Sample.transcript }
  public func readPhotos(_ photos: [Data]) async throws -> String { try await step(); return Sample.transcript }
  public func searchCustomers(_ q: String) async throws -> [Customer] { [Sample.savedClient] }
  public func createDocument(_ body: NewDocument) async throws -> String {
    try await step()
    lastCreate = body
    return Sample.detail.doc.id
  }
  public func wip() async throws -> Wip? { nil }
  public func clearWip() async throws {}
  public func documents(kind: DocKind?, status: String, q: String, page: Int) async throws -> DocList {
    try await step()
    var list = Sample.list
    if let kind { list.docs = list.docs.filter { $0.kind == kind } }
    return list
  }
  public func document(_ id: String) async throws -> DocDetail { try await step(); return detail }
  public func setStatus(_ id: String, status: DocStatus, via: String?) async throws { try await step() }
  public func send(_ id: String, channel: String) async throws {
    try await step()
    let c = detail.doc.customer
    if (channel == "email" ? c.email : c.phone).isEmpty { throw APIError(code: "no_recipient", status: 409) }
    sends.append(channel)
    if detail.doc.status == .draft { detail.doc.status = .sent }
  }
  private var closed: Bool { detail.doc.status == .paid || detail.doc.status == .void || detail.doc.status == .accepted }
  public func updateDocument(_ id: String, _ body: NewDocument) async throws -> DocEdit {
    try await step()
    if closed { throw APIError(code: "closed", status: 409) }
    if body.kind != detail.doc.kind { throw APIError(code: "kind_changed", status: 400) }
    lastEdit = body
    let wasSent = detail.doc.status == .sent
    let items = body.items.map { LineItem(description: $0.description, quantity: $0.quantity, unitPriceCents: $0.unitPriceCents, source: $0.source, basis: $0.basis, detail: $0.detail) }
    let rate = body.taxEnabled ? body.taxRate : 0
    let sums = Money.totals(items.map { (quantity: $0.quantity, unitPriceCents: $0.unitPriceCents) }, taxRate: rate)
    detail.doc.customer = body.customer
    detail.doc.business = body.business
    detail.doc.lang = body.lang
    detail.doc.items = items
    detail.doc.state = body.state
    detail.doc.taxRate = rate
    detail.doc.subtotalCents = sums.subtotalCents
    detail.doc.taxCents = sums.taxCents
    detail.doc.totalCents = sums.totalCents
    detail.amountDueCents = sums.totalCents + detail.lateFeeCents
    detail.doc.reminderDays = body.reminderDays
    detail.doc.lateFee = body.lateFee
    detail.doc.paymentMethods = body.paymentMethods
    detail.doc.notes = body.notes
    // A body without the key keeps the address the document has; "" clears it.
    if let address = body.jobAddress { detail.doc.jobAddress = address }
    // The due date counts from the day it was issued, which an edit doesn't move.
    if let issued = Dates.day(detail.doc.issueDate) {
      let f = DateFormatter()
      f.locale = Locale(identifier: "en_US_POSIX"); f.timeZone = TimeZone(identifier: "UTC"); f.dateFormat = "yyyy-MM-dd"
      detail.doc.dueDate = f.string(from: issued.addingTimeInterval(Double(body.dueDays) * 86_400))
    }
    if wasSent { detail.events.insert(.init(kind: "edited", text: body.kind == .invoice ? "Editada" : "Editado", at: ISO8601DateFormatter().string(from: now())), at: 0) }
    return DocEdit(id: id, wasSent: wasSent)
  }
  public func saveContact(_ id: String, phone: String?, email: String?) async throws -> Customer {
    lastContact = [phone, email]
    try await step()
    if detail.doc.status == .void { throw APIError(code: "closed", status: 409) }
    if phone == nil, email == nil { throw APIError(code: "invalid", status: 400) }
    if let phone {
      if phone.isEmpty {
        detail.doc.customer.phone = ""
      } else if let d = Phone.digits(phone) {
        detail.doc.customer.phone = "+1\(d)"
      } else {
        throw APIError(code: "phone_invalid", status: 400)
      }
      detail.whatsappShare = detail.doc.customer.phone.isEmpty ? "" : "https://wa.me/\(detail.doc.customer.phone.dropFirst())"
    }
    if let email {
      if !email.isEmpty, !Email.valid(email) { throw APIError(code: "invalid_email", status: 400) }
      detail.doc.customer.email = email.lowercased()
    }
    return detail.doc.customer
  }
  public func schedule(_ id: String, at: Date, channel: String) async throws -> ScheduledSend {
    try await step()
    if closed { throw APIError(code: "closed", status: 409) }
    guard ["email", "sms", "whatsapp"].contains(channel) else { throw APIError(code: "bad_channel", status: 400) }
    let from = now()
    if at < from.addingTimeInterval(4 * 60) || at > from.addingTimeInterval(60 * 86_400) { throw APIError(code: "bad_time", status: 400) }
    let c = detail.doc.customer
    if (channel == "email" ? c.email : c.phone).isEmpty { throw APIError(code: "no_recipient", status: 409) }
    lastSchedule = (at, channel)
    detail.doc.scheduledSendAt = LoroAPI.instant(at)
    detail.doc.scheduledChannel = channel
    return ScheduledSend(scheduledSendAt: LoroAPI.instant(at), scheduledChannel: channel)
  }
  public func cancelSchedule(_ id: String) async throws {
    try await step()
    detail.doc.scheduledSendAt = nil
    detail.doc.scheduledChannel = nil
  }
  public func setFollowUps(_ id: String, on: Bool) async throws -> Bool {
    try await step()
    let before = detail.followUps ?? FollowUps(on: !on)
    detail.followUps = FollowUps(on: on, sent: before.sent, next: on ? (before.next ?? Sample.detail.followUps?.next) : nil)
    return on
  }
  public func convert(_ id: String) async throws -> String { try await step(); return Sample.detail.doc.id }
  public func pdf(_ id: String) async throws -> Data { Data() }
  public func clients() async throws -> [ClientCard] { try await step(); return Sample.clients }
  public func myPrices() async throws -> MyPrices { try await step(); return Sample.prices }
  public func saveMyPrices(_ lines: [PriceDraft]) async throws -> [PriceItem] {
    try await step()
    return Sample.prices.items + lines.filter { $0.id == nil }.enumerated().map { PriceItem(id: "new\($0.offset)", description: $0.element.description, unit: $0.element.unit, unitPriceCents: $0.element.unitPriceCents, trade: $0.element.trade ?? "") }
  }
  public func deleteMyPrice(_ id: String) async throws { try await step() }
  public func readMyPrices(_ text: String) async throws -> [PriceDraft] {
    try await step()
    return [PriceDraft(description: "Pintura interior", unit: .sqft, unitPriceCents: 300), PriceDraft(description: "Mano de obra", unit: .hour, unitPriceCents: 6500)]
  }
  /// The typical range for each job it knows, his own number from the sample price list, his state.
  public func priceGuide(_ items: [GuideAsk]) async throws -> GuideAnswer {
    guideAsks.append(items)
    try await step()
    guard (1...GuideLogic.atOnce).contains(items.count), items.allSatisfy({ GuideLogic.askable($0.description) }) else { throw APIError(code: "invalid", status: 400) }
    let name = { (s: String) in GuideLogic.job(s).lowercased() }
    return GuideAnswer(
      guides: items.map { guides[name($0.description)] },
      yours: items.map { ask in
        let mine = Sample.prices.items.filter { name($0.description) == name(ask.description) }
        if let listed = mine.first(where: { $0.unit == ask.unit }) ?? mine.first { return OwnPrice(cents: listed.unitPriceCents, unit: listed.unit, from: "list") }
        return Sample.charged[name(ask.description)].map { OwnPrice(cents: $0, unit: .job, from: "past") }
      },
      state: Sample.settings.state)
  }
  public func supportTickets() async throws -> [SupportTicket] { try await step(); return sentTickets + tickets }
  public func sendSupport(_ body: SupportBody) async throws -> SupportSent {
    lastSupport = body
    try await step()
    let n = tickets.count + sentTickets.count + 13
    let sent = SupportSent(id: "sample-ticket-\(n)", number: String(format: "S-%04d", n))
    sentTickets.insert(SupportTicket(id: sent.id, number: sent.number, topic: body.topic, message: body.message, createdAt: ISO8601DateFormatter().string(from: Date())), at: 0)
    return sent
  }
  public func chat(path: String, messages: [ChatTurn]) async throws -> String { try await step(); return Sample.chat[1].text }
  public func chatSuggestions(path: String) async throws -> [String] { Sample.suggestions }
  public func speak(_ text: String) async throws -> Data { throw APIError(code: "voice_setup", status: 501) }
  public var web: WebSession? { nil }
  public func registerPush(token: String) async throws {}
  public func unregisterPush(token: String) async throws {}
}

public enum Sample {
  public static let business = Business(name: "Pintura Hernández LLC", ownerName: "José Hernández", address: "1200 Main St, Rockville, MD", phone: "+13015550199", email: "jose@pinturahernandez.com", website: "")
  public static let customer = Customer(name: "María Fernanda Rodríguez", company: "Restaurante La Esquina", email: "maria@example.com", phone: "+13015550100")
  /// The same client as the client search answers: with her own saved address.
  public static let savedClient = Customer(name: customer.name, company: customer.company, email: customer.email, phone: customer.phone, address: "455 Hungerford Dr, Rockville, MD 20850")
  /// Where the sample job is done.
  public static let jobAddress = "812 Maple Avenue, Rockville, MD 20850"
  public static let settings = Settings(
    name: business.name, ownerName: business.ownerName, address: business.address, phone: business.phone, email: business.email,
    lang: .es, state: "MD", dueDays: 15, reminderDays: 7,
    paymentMethods: PaymentMethods(zelle: .init(enabled: true, handle: "3015550199"), cash: .init(enabled: true)),
    onboarded: true, voiceOn: true, trade: "painting")
  public static let me = Me(
    user: .init(id: "u1", name: "José Hernández", email: "jose@pinturahernandez.com", isAdmin: false, role: "owner"),
    account: .init(id: "a1", name: business.name, plan: "trial", planName: "Prueba gratis", status: "active", trialDaysLeft: 11),
    settings: settings,
    usage: .init(documents: 7, ai: 19, documentsLimit: 20, aiLimit: 60),
    counts: .init(clients: 12, prices: 34, whatsappLinked: true))
  public static let transcript = "Factura para María por pintar la sala y el comedor, cuatrocientos cincuenta, y materiales ciento veinte"
  public static let parsed = ParsedRequest(
    kind: .invoice, customerName: "María",
    items: [
      DraftItem(description: "Pintura interior de sala y comedor", quantity: 1, unitPriceCents: 45_000, source: .said, basis: nil, needsConfirm: false,
        detail: "Se realizó el servicio de pintura interior en la sala y el comedor, incluyendo preparación de superficies, aplicación de pintura y acabado para un resultado limpio y uniforme."),
      DraftItem(description: "Materiales", quantity: 1, unitPriceCents: 12_000, source: .suggested, basis: "No escuché este precio con claridad; confírmalo.", needsConfirm: true),
    ],
    notes: "", jobAddress: "", questions: [FollowUp(question: "¿Cuántas manos de pintura?", options: ["Una", "Dos", "Tres"])],
    model: "sample", promptVersion: "sample")
  public static let rows: [DocRow] = [
    DocRow(id: "d1", number: "F-0012", kind: .invoice, status: .sent, customer: "María Fernanda Rodríguez · Restaurante La Esquina", summary: "Pintura de sala y comedor, Materiales", issueDate: "2026-12-20", dueDate: "2027-01-04", totalCents: 135_000, viewCount: 2),
    DocRow(id: "d2", number: "F-0011", kind: .invoice, status: .sent, customer: "Juan Pérez", summary: "Pintura de cocina", issueDate: "2026-11-28", dueDate: "2026-12-13", totalCents: 220_000, overdue: true, viewCount: 1),
    DocRow(id: "d3", number: "F-0010", kind: .invoice, status: .paid, customer: "Carlos Gómez", summary: "3 cuartos, Materiales", issueDate: "2026-11-20", dueDate: "2026-12-05", totalCents: 350_000),
    DocRow(id: "d4", number: "P-0007", kind: .estimate, status: .sent, customer: "Ana López", summary: "Remodelación completa de baño principal", issueDate: "2026-12-18", dueDate: "2027-01-02", totalCents: 850_000, viewCount: 3),
    DocRow(id: "d5", number: "P-0006", kind: .estimate, status: .accepted, customer: "Luis Martínez", summary: "Piso laminado, 400 pies", issueDate: "2026-12-02", dueDate: "2026-12-17", totalCents: 420_000),
    DocRow(id: "d6", number: "F-0013", kind: .invoice, status: .draft, customer: "Sofía Ramírez", summary: "Retoque de pintura exterior", issueDate: "2026-12-22", dueDate: "2027-01-06", totalCents: 48_000, scheduledSendAt: "2026-12-23T13:00:00Z", scheduledChannel: "sms"),
  ]
  public static let list = DocList(
    totals: .init(owed: .init(count: 2, cents: 355_000), overdue: .init(count: 1, cents: 220_000), collected: .init(count: 3, cents: 612_000), drafts: 1,
                  estimatesOpen: .init(count: 1, cents: 850_000), estimatesAccepted: .init(count: 1, cents: 420_000)),
    docs: rows, total: rows.count, page: 1, pageSize: 50)
  public static let doc = Doc(
    id: "d1", kind: .invoice, number: "F-0012", status: .sent, customer: customer, business: business, lang: .es,
    items: [LineItem(description: "Pintura de sala y comedor, dos manos", quantity: 1, unitPriceCents: 123_000, source: .said), LineItem(description: "Materiales", quantity: 1, unitPriceCents: 12_000, source: .typed)],
    state: "MD", taxRate: 0, subtotalCents: 135_000, taxCents: 0, totalCents: 135_000, issueDate: "2026-12-20", dueDate: "2027-01-04", reminderDays: 7,
    lateFee: .none, paymentMethods: settings.paymentMethods, notes: "Gracias por su preferencia.", jobAddress: jobAddress, publicToken: "sampletoken",
    sentAt: "2026-12-20T15:04:00Z", lastViewedAt: "2026-12-21T09:30:00Z", viewCount: 2, paidAt: nil, acceptedAt: nil, paidVia: nil)
  public static let detail = DocDetail(
    doc: doc,
    events: [
      .init(kind: "viewed", text: "María la abrió", at: "2026-12-21T09:30:00Z"),
      .init(kind: "sent_email", text: "Enviada por correo", at: "2026-12-20T15:04:00Z"),
      .init(kind: "created", text: "Creada", at: "2026-12-20T15:01:00Z"),
    ],
    publicUrl: "https://factura-eight.vercel.app/i/sampletoken", whatsappShare: "https://wa.me/13015550100", emailReady: true, smsReady: true, whatsappLoro: false,
    projectId: nil, amountDueCents: 135_000, lateFeeCents: 0,
    followUps: FollowUps(on: true, sent: 0, next: .init(on: "2027-01-03", kind: "due_soon")))
  public static let clients: [ClientCard] = [
    ClientCard(id: "c1", name: "Ana López", phone: "+13015550100", projects: 1, documents: 2, owedCents: 0, paidCents: 250_000),
    ClientCard(id: "c2", name: "Juan Pérez", phone: "+13015550111", documents: 1, owedCents: 220_000),
    ClientCard(id: "c3", name: "María Fernanda Rodríguez", company: "Restaurante La Esquina", email: "maria@example.com", phone: "+13015550100", documents: 3, owedCents: 135_000, paidCents: 90_000),
  ]
  public static let prices = MyPrices(
    items: [
      PriceItem(id: "p1", description: "Pintura interior", unit: .sqft, unitPriceCents: 300, trade: "painting"),
      PriceItem(id: "p2", description: "Pintura de un cuarto", unit: .room, unitPriceCents: 45_000, trade: "painting"),
      PriceItem(id: "p3", description: "Mano de obra", unit: .hour, unitPriceCents: 6500),
    ],
    starters: [
      PriceStarter(key: "painting.exterior", description: "Pintura exterior", unit: .sqft, trade: "painting"),
      PriceStarter(key: "painting.cabinets", description: "Pintura de gabinetes", unit: .each, trade: "painting"),
      PriceStarter(key: "drywall.patch", description: "Reparación de drywall", unit: .each, trade: "drywall"),
      PriceStarter(key: "drywall.hang", description: "Instalación de drywall", unit: .sqft, trade: "drywall"),
    ])
  /// What the price guide knows, by the job's name in lower case: the typical range for one unit.
  public static let guides: [String: PriceGuide] = [
    "pintura interior": PriceGuide(lowCents: 250, highCents: 450, note: "Sube con techos altos y mucha preparación."),
    "pintura de un cuarto": PriceGuide(lowCents: 35_000, highCents: 65_000, note: "Depende del tamaño y de cuántas manos."),
    "mano de obra": PriceGuide(lowCents: 5500, highCents: 9500, note: "Más alto con licencia y seguro."),
    "pintura exterior": PriceGuide(lowCents: 300, highCents: 600, note: "Sube con dos pisos y reparación de madera."),
    "reparación de drywall": PriceGuide(lowCents: 15_000, highCents: 40_000, note: "Por parche; más si hay que texturizar."),
    "instalación de drywall": PriceGuide(lowCents: 200, highCents: 350, note: ""),
    "pintura interior de sala y comedor": PriceGuide(lowCents: 35_000, highCents: 65_000, note: "Depende del tamaño de los cuartos y de la preparación."),
    "remodelación completa de cocina": PriceGuide(lowCents: 2_500_000, highCents: 6_500_000, note: "Sube con gabinetes a medida, encimeras de piedra y cambios de plomería o electricidad."),
    "materiales": PriceGuide(lowCents: 8000, highCents: 25_000, note: "Según la calidad de la pintura."),
  ]
  /// What he charged before for a job, by its name in lower case (the guide says it beside the range).
  public static let charged: [String: Int] = ["pintura interior de sala y comedor": 42_000]
  /// What he has written to the team: one answered, one waiting, one closed.
  public static let tickets: [SupportTicket] = [
    SupportTicket(
      id: "t1", number: "S-0012", topic: .problem, message: "Mandé la factura F-0012 por WhatsApp y a mi clienta no le llegó el enlace.", status: .answered,
      reply: "Hola, José. Ya lo revisamos: el número de María tenía un dígito de más. Lo corregimos y la factura le llegó hoy a las 9:30. Si vuelve a pasar, escríbenos aquí.",
      createdAt: "2026-12-20T15:10:00.000Z", answeredAt: "2026-12-21T09:42:00.000Z"),
    SupportTicket(id: "t2", number: "S-0009", topic: .idea, message: "Me gustaría poner fotos del trabajo en el estimado.", status: .open, createdAt: "2026-12-18T22:05:00.000Z"),
    SupportTicket(
      id: "t3", number: "S-0004", topic: .question, message: "¿Puedo cambiar mi logo después?", status: .closed,
      reply: "Sí. Ve a Más → Ajustes del negocio y toca tu logo para cambiarlo.", createdAt: "2026-12-02T18:30:00.000Z", answeredAt: "2026-12-02T19:05:00.000Z"),
  ]
  public static let suggestions = ["¿Cuánto me deben?", "¿Qué facturas están vencidas?", "¿Cómo hago una factura por voz?"]
  public static let chat: [ChatTurn] = [
    ChatTurn(role: "user", text: "¿Cuánto me deben?"),
    ChatTurn(role: "assistant", text: "Te deben $3,550 en 2 facturas. La de Juan Pérez por $2,200 venció el 13 de diciembre; la de María por $1,350 vence el 4 de enero."),
  ]
}
