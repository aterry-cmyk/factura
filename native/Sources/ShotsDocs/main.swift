import Foundation
import LoroKit
import LoroDocs
import ShotKit
import SwiftUI

// Draws this module's screens: `swift run ShotsDocs [folder] [name filter]`.

/// The sample server, answering with whatever a picture needs: a given list, document or clients.
final class GalleryService: LoroService, @unchecked Sendable {
  let base = SampleService()
  var list: DocList
  var detail: DocDetail
  var people: [ClientCard]
  var prices: MyPrices
  /// Makes "Leer" fail with this, to see its error.
  var readFails: APIError?
  /// Makes Loro's price guide fail with this, or take this long, to see both.
  var guideFails: APIError?
  var guideDelay: Double = 0
  init(list: DocList = Sample.list, detail: DocDetail = Sample.detail, people: [ClientCard] = Sample.clients, prices: MyPrices = Sample.prices, readFails: APIError? = nil) {
    self.list = list; self.detail = detail; self.people = people; self.prices = prices; self.readFails = readFails
  }

  func myPrices() async throws -> MyPrices { prices }
  func saveMyPrices(_ lines: [PriceDraft]) async throws -> [PriceItem] {
    var items = prices.items
    for (n, l) in lines.enumerated() {
      if let i = items.firstIndex(where: { $0.id == l.id }) {
        items[i].description = l.description; items[i].unit = l.unit; items[i].unitPriceCents = l.unitPriceCents
      } else {
        items.append(PriceItem(id: "new\(n)", description: l.description, unit: l.unit, unitPriceCents: l.unitPriceCents, trade: l.trade ?? ""))
      }
    }
    prices.items = items
    return items
  }
  func deleteMyPrice(_ id: String) async throws { prices.items.removeAll { $0.id == id } }
  func readMyPrices(_ text: String) async throws -> [PriceDraft] {
    if let readFails { throw readFails }
    return try await base.readMyPrices(text)
  }

  func priceGuide(_ items: [GuideAsk]) async throws -> GuideAnswer {
    if guideDelay > 0 { try? await Task.sleep(nanoseconds: UInt64(guideDelay * 1_000_000_000)) }
    if let guideFails { throw guideFails }
    return try await base.priceGuide(items)
  }

  /// What he has written to the team, as a picture needs it.
  var tickets: [SupportTicket] = Sample.tickets
  func supportTickets() async throws -> [SupportTicket] { tickets }
  func sendSupport(_ body: SupportBody) async throws -> SupportSent { try await base.sendSupport(body) }

  func documents(kind: DocKind?, status: String, q: String, page: Int) async throws -> DocList {
    var out = list
    out.docs = list.docs.filter { row in
      if let kind, row.kind != kind { return false }
      switch status {
      case "all", "": break
      case "overdue": if !row.overdue { return false }
      default: if row.status.rawValue != status { return false }
      }
      if !q.isEmpty, !"\(row.customer) \(row.number) \(row.summary)".localizedCaseInsensitiveContains(q) { return false }
      return true
    }
    out.total = out.docs.count
    return out
  }
  func document(_ id: String) async throws -> DocDetail { detail }
  func clients() async throws -> [ClientCard] { people }

  func login(email: String, password: String) async throws { try await base.login(email: email, password: password) }
  func logout() async throws {}
  func signup(_ body: SignupBody) async throws {}
  func forgot(email: String, lang: Lang) async throws {}
  func me() async throws -> Me { Sample.me }
  func setup(_ body: SetupBody) async throws {}
  func uploadLogo(_ data: Data, mime: String) async throws {}
  func businessHelp(wants: String) async throws {}
  func saveSettings(_ changes: [String: JSONValue]) async throws {}
  func parse(transcript: String, answers: [Answer]?) async throws -> ParsedRequest { Sample.parsed }
  func transcribe(audio: Data, mime: String, filename: String) async throws -> String { Sample.transcript }
  func readPhotos(_ photos: [Data]) async throws -> String { Sample.transcript }
  func searchCustomers(_ q: String) async throws -> [Customer] { [Sample.customer] }
  func createDocument(_ body: NewDocument) async throws -> String { detail.doc.id }
  func wip() async throws -> Wip? { nil }
  func clearWip() async throws {}
  func setStatus(_ id: String, status: DocStatus, via: String?) async throws {}
  func send(_ id: String, channel: String) async throws {}

  /// Editing, the client's contact, sending later and the follow-up switch change this picture's
  /// own document, through the sample server's in-memory versions.
  private func through<T>(_ call: (SampleService) async throws -> T) async rethrows -> T {
    base.detail = detail
    base.now = { Clock.now }
    defer { detail = base.detail }
    return try await call(base)
  }
  func updateDocument(_ id: String, _ body: NewDocument) async throws -> DocEdit { try await through { try await $0.updateDocument(id, body) } }
  func saveContact(_ id: String, phone: String?, email: String?) async throws -> Customer { try await through { try await $0.saveContact(id, phone: phone, email: email) } }
  func schedule(_ id: String, at: Date, channel: String) async throws -> ScheduledSend { try await through { try await $0.schedule(id, at: at, channel: channel) } }
  func cancelSchedule(_ id: String) async throws { try await through { try await $0.cancelSchedule(id) } }
  func setFollowUps(_ id: String, on: Bool) async throws -> Bool { try await through { try await $0.setFollowUps(id, on: on) } }
  func convert(_ id: String) async throws -> String { detail.doc.id }
  func pdf(_ id: String) async throws -> Data { Data() }
  func chat(path: String, messages: [ChatTurn]) async throws -> String { Sample.chat[1].text }
  func chatSuggestions(path: String) async throws -> [String] { Sample.suggestions }
  func speak(_ text: String) async throws -> Data { throw APIError(code: "voice_setup", status: 501) }
  func registerPush(token: String) async throws {}
  func unregisterPush(token: String) async throws {}
  var web: WebSession? { nil }
}

/// The moment every picture is drawn at, readable from anywhere (the sample server's clock too).
enum Clock {
  /// Monday 21 December 2026, 12:30 UTC (7:30 in the morning, Eastern): three hours after María opened her invoice.
  static let now = ISO8601DateFormatter().date(from: "2026-12-21T12:30:00Z")!
}

@MainActor
enum G {
  static let t = Shots.t
  static let now = Clock.now

  static let longName = "María Fernanda Rodríguez-Castellanos"
  static let longCompany = "Restaurante La Esquina del Sabor"

  static var longList: DocList {
    var l = Sample.list
    l.docs.insert(DocRow(id: "big", number: "F-0014", kind: .invoice, status: .sent, customer: "\(longName) · \(longCompany)", summary: "Remodelación completa de la cocina y el salón del restaurante, con permisos", issueDate: "2026-12-21", dueDate: "2027-01-05", totalCents: 125_000_000, viewCount: 12), at: 0)
    l.totals.owed = .init(count: 3, cents: 125_355_000)
    l.totals.collected = .init(count: 9, cents: 104_612_050)
    l.total = l.docs.count
    return l
  }

  /// Two with a send waiting for its time: a draft, and one that already went out and was opened.
  static var scheduledList: DocList {
    var l = Sample.list
    var again = Sample.rows[0]
    again.scheduledSendAt = "2026-12-23T13:00:00Z"; again.scheduledChannel = "email"; again.viewCount = 12
    var est = Sample.rows[3]
    est.scheduledSendAt = "2026-12-23T13:00:00Z"; est.scheduledChannel = "sms"
    l.docs = [Sample.rows[5], again, est, Sample.rows[1]]
    l.total = l.docs.count
    return l
  }

  static var emptyList: DocList { DocList(totals: .init(), docs: [], total: 0) }

  static func detail(_ change: (inout DocDetail) -> Void) -> DocDetail {
    var d = Sample.detail
    change(&d)
    return d
  }

  static let draft = detail { d in
    d.doc.status = .draft; d.doc.number = "F-0013"; d.doc.sentAt = nil; d.doc.lastViewedAt = nil; d.doc.viewCount = 0
    d.events = [.init(kind: "created", text: "Creada", at: "2026-12-21T12:10:00Z")]
  }
  static let draftNoContact = detail { d in
    d.doc.status = .draft; d.doc.number = "F-0013"; d.doc.sentAt = nil; d.doc.lastViewedAt = nil; d.doc.viewCount = 0
    d.doc.customer.email = ""; d.smsReady = false; d.whatsappLoro = true
    d.events = [.init(kind: "created", text: "Creada", at: "2026-12-21T12:10:00Z")]
  }
  /// A draft set to go out by itself tomorrow morning.
  static let draftScheduled = detail { d in
    d.doc.status = .draft; d.doc.number = "F-0013"; d.doc.sentAt = nil; d.doc.lastViewedAt = nil; d.doc.viewCount = 0
    d.doc.scheduledSendAt = "2026-12-22T13:00:00Z"; d.doc.scheduledChannel = "sms"
    d.events = [.init(kind: "created", text: "Creada", at: "2026-12-21T12:10:00Z")]
  }
  /// A draft for a client nobody has a cell or an email for.
  static let draftNobody = detail { d in
    d.doc.status = .draft; d.doc.number = "F-0013"; d.doc.sentAt = nil; d.doc.lastViewedAt = nil; d.doc.viewCount = 0
    d.doc.customer = Customer(name: "Sofía Ramírez"); d.whatsappShare = ""; d.whatsappLoro = true
    d.events = [.init(kind: "created", text: "Creada", at: "2026-12-21T12:10:00Z")]
  }
  /// A sent invoice whose client only has a cell: sending by email asks for the email.
  static let sentNoEmail = detail { d in
    d.doc.customer.email = ""
  }
  /// A sent invoice just changed in the editor.
  static let edited = detail { d in
    d.events.insert(.init(kind: "edited", text: "Editada", at: "2026-12-21T12:28:00Z"), at: 0)
  }
  /// A draft and a sent invoice nobody gave an address for, and one from a server that keeps none.
  static let draftNoAddress = detail { d in
    d.doc.status = .draft; d.doc.number = "F-0013"; d.doc.sentAt = nil; d.doc.lastViewedAt = nil; d.doc.viewCount = 0; d.doc.jobAddress = ""
    d.events = [.init(kind: "created", text: "Creada", at: "2026-12-21T12:10:00Z")]
  }
  static let sentNoAddress = detail { d in d.doc.jobAddress = nil }
  static let paidNoAddress = detail { d in
    d.doc.status = .paid; d.doc.number = "F-0010"; d.doc.paidAt = "2026-12-19T18:20:00Z"; d.doc.paidVia = "manual"; d.amountDueCents = 0; d.doc.jobAddress = ""
  }
  /// A long address beside long names, in English.
  static let longAddress = detail { d in
    d.doc.number = "F-0014"; d.doc.lang = .en
    d.doc.customer = Customer(name: longName, company: longCompany, email: "mariafernanda.rodriguez-castellanos@laesquinadelsabor.com", phone: "+13015550100")
    d.doc.jobAddress = "Restaurante La Esquina del Sabor, 12450 Georgia Avenue Northwest, Local 14B (entrada por el estacionamiento de atrás), Silver Spring, MD 20902"
  }
  static let followOff = detail { d in
    d.followUps = FollowUps(on: false, sent: 1, next: nil)
  }
  static let paid = detail { d in
    d.doc.status = .paid; d.doc.number = "F-0010"; d.doc.paidAt = "2026-12-19T18:20:00Z"; d.doc.paidVia = "manual"; d.amountDueCents = 0
    d.doc.viewCount = 4; d.doc.lastViewedAt = "2026-12-19T17:55:00Z"
    d.events.insert(.init(kind: "paid", text: "Marcada pagada", at: "2026-12-19T18:20:00Z"), at: 0)
  }
  static let overdue = detail { d in
    d.doc.number = "F-0011"; d.doc.customer = Customer(name: "Juan Pérez", email: "juan@example.com", phone: "+13015550111")
    d.doc.items = [LineItem(description: "Pintura de cocina, techo y paredes", quantity: 1, unitPriceCents: 180_000, source: .said), LineItem(description: "Galones de pintura", quantity: 4, unitPriceCents: 10_000, source: .typed)]
    d.doc.subtotalCents = 220_000; d.doc.taxRate = 6; d.doc.taxCents = 13_200; d.doc.totalCents = 233_200
    d.doc.issueDate = "2026-11-28"; d.doc.dueDate = "2026-12-13"; d.doc.lateFee = .flat(amountCents: 2_500, graceDays: 5)
    d.doc.viewCount = 1; d.doc.lastViewedAt = "2026-11-29T16:00:00Z"
    d.lateFeeCents = 2_500; d.amountDueCents = 235_700
    d.followUps = FollowUps(on: true, sent: 2, next: .init(on: "2026-12-27", kind: "overdue"))
    d.events = [
      .init(kind: "reminder_email", text: "Recordatorio por correo a juan@example.com", at: "2026-12-20T14:00:00Z"),
      .init(kind: "viewed", text: "Juan la abrió", at: "2026-11-29T16:00:00Z"),
      .init(kind: "sent_sms", text: "Enviada por SMS a (301) 555-0111", at: "2026-11-28T15:04:00Z"),
      .init(kind: "created", text: "Creada", at: "2026-11-28T15:01:00Z"),
    ]
  }
  static let estimateSent = detail { d in
    d.doc.kind = .estimate; d.doc.number = "P-0007"; d.doc.customer = Customer(name: "Ana López", email: "ana@example.com", phone: "+13015550100")
    d.doc.items = [LineItem(description: "Remodelación completa de baño principal", quantity: 1, unitPriceCents: 850_000, source: .said)]
    d.doc.subtotalCents = 850_000; d.doc.totalCents = 850_000; d.doc.viewCount = 0; d.doc.lastViewedAt = nil; d.doc.notes = ""
    d.amountDueCents = 850_000
    d.followUps = FollowUps(on: true, sent: 0, next: .init(on: "2026-12-22", kind: "unopened"))
    d.events = [.init(kind: "sent_email", text: "Enviado por correo a ana@example.com", at: "2026-12-20T15:04:00Z"), .init(kind: "created", text: "Creado", at: "2026-12-20T15:01:00Z")]
  }
  static let estimateAccepted = detail { d in
    d.doc.kind = .estimate; d.doc.status = .accepted; d.doc.number = "P-0006"; d.doc.customer = Customer(name: "Luis Martínez", phone: "+13015550144")
    d.doc.items = [LineItem(description: "Piso laminado", quantity: 400, unitPriceCents: 900, source: .said), LineItem(description: "Zócalos y remates", quantity: 1, unitPriceCents: 60_000, source: .typed)]
    d.doc.subtotalCents = 420_000; d.doc.totalCents = 420_000; d.doc.acceptedAt = "2026-12-05T10:00:00Z"; d.doc.viewCount = 3; d.doc.lastViewedAt = "2026-12-05T09:58:00Z"
    d.amountDueCents = 420_000
    d.events = [.init(kind: "accepted_by_customer", text: "El cliente lo aceptó", at: "2026-12-05T10:00:00Z"), .init(kind: "sent_sms", text: "Enviado por SMS a (301) 555-0144", at: "2026-12-02T15:04:00Z")]
  }
  static let long = detail { d in
    d.doc.number = "F-0014"; d.doc.customer = Customer(name: longName, company: longCompany, email: "mariafernanda.rodriguez-castellanos@laesquinadelsabor.com", phone: "+13015550100")
    d.doc.business.name = "Construcciones y Remodelaciones Hernández e Hijos LLC"
    d.doc.items = [LineItem(description: "Remodelación completa de la cocina y el salón del restaurante, con permisos y demolición", quantity: 1, unitPriceCents: 125_000_000, source: .said)]
    d.doc.subtotalCents = 125_000_000; d.doc.taxRate = 6; d.doc.taxCents = 7_500_000; d.doc.totalCents = 132_500_000
    d.doc.dueDate = "2026-12-01"; d.doc.lateFee = .percent(percent: 1.5, graceDays: 0); d.lateFeeCents = 1_987_500; d.amountDueCents = 134_487_500
    d.doc.viewCount = 12
    d.followUps = FollowUps(on: true, sent: 8, next: nil)
  }

  static let member: Me = {
    var m = Sample.me
    m.user = .init(id: "u2", name: "Pedro Hernández", email: "pedro@pinturahernandez.com", isAdmin: false, role: "member")
    m.account = .init(id: "a1", name: Sample.business.name, plan: "crm", planName: "Loro CRM", status: "active", trialDaysLeft: nil)
    m.usage = .init(documents: 41, ai: 120, documentsLimit: nil, aiLimit: nil)
    m.counts = .init(clients: 58, prices: 112, whatsappLinked: false)
    m.settings.voiceOn = false
    return m
  }()
  static let admin: Me = {
    var m = Sample.me
    m.user.isAdmin = true
    m.account = .init(id: "a1", name: Sample.business.name, plan: "invoicing", planName: "Loro Invoicing", status: "active", trialDaysLeft: nil)
    m.usage = .init(documents: 480, ai: 300, documentsLimit: 500, aiLimit: 1500)
    m.settings.stripeReady = true
    m.settings.lang = .en
    return m
  }()

  static let supportProblem = "Mandé la factura F-0012 por WhatsApp y a mi clienta no le llegó el enlace."
  static let supportIdea = "Me gustaría poner fotos del trabajo en el estimado, para que el cliente vea cómo va a quedar."
  /// The list a moment after sending: the new one on top, waiting.
  static let justSent: [SupportTicket] = [SupportTicket(id: "t0", number: "S-0013", topic: .problem, message: supportProblem, status: .open, createdAt: "2026-12-21T12:29:00.000Z")] + Array(Sample.tickets.dropFirst())
  static let longTickets: [SupportTicket] = [
    SupportTicket(
      id: "l1", number: "S-0021", topic: .problem,
      message: "Ayer hice un estimado para \(longName) del \(longCompany) por la remodelación completa de la cocina y el salón, con permisos y demolición, y cuando lo quise convertir en factura me salió un total distinto: en el estimado decía $1,250,000.00 y en la factura $1,325,000.00. Creo que es el impuesto, pero en el estimado no lo había puesto. ¿Me pueden decir cuál es el correcto antes de que se lo mande al cliente? No quiero que piense que le estoy cobrando de más.",
      status: .answered,
      reply: "Hola, José. Tienes razón: la diferencia es el impuesto. Tu negocio tiene 6% guardado en Ajustes, y la factura lo suma siempre; el estimado lo hiciste antes de guardar ese ajuste, por eso no lo tenía. El total correcto con impuesto es $1,325,000.00. Si a este cliente no le cobras impuesto, abre la factura, toca Editar y pon el impuesto en 0 antes de enviarla.",
      createdAt: "2026-12-19T23:40:00.000Z", answeredAt: "2026-12-20T14:02:00.000Z"),
    SupportTicket(id: "l2", number: "S-0002", topic: .question, message: "¿Loro funciona sin internet?", status: .closed, reply: "Todavía no: necesita conexión para escucharte y escribir.", createdAt: "2025-11-30T16:00:00.000Z", answeredAt: "2025-12-01T15:00:00.000Z"),
  ]
  static let englishTickets: [SupportTicket] = [
    SupportTicket(
      id: "e1", number: "S-0031", topic: .question, message: "Can I send the same estimate to two people?", status: .answered,
      reply: "Yes. Open the estimate, tap Send, and share the link with as many people as you like.", createdAt: "2026-12-20T15:10:00.000Z", answeredAt: "2026-12-21T09:42:00.000Z"),
    SupportTicket(id: "e2", number: "S-0030", topic: .idea, message: "A dark logo option for the PDF would be great.", status: .open, createdAt: "2026-12-12T22:05:00.000Z"),
  ]

  static let conversation: [ChatTurn] = Sample.chat + [
    ChatTurn(role: "user", text: "¿Y cuánto cobré este mes?"),
    ChatTurn(role: "assistant", text: "Este mes cobraste $6,120 en 3 facturas. La más grande fue la de Carlos Gómez, por $3,500."),
    ChatTurn(role: "user", text: "Recuérdale a Juan"),
  ]

  /// What Loro read from a sentence: one he already has at a new price, and two new ones.
  static let readLines = [
    PriceDraft(description: "pintura interior", unit: .sqft, unitPriceCents: 350),
    PriceDraft(description: "Mano de obra de ayudante", unit: .hour, unitPriceCents: 3500),
    PriceDraft(description: "Lavado a presión de fachada y entrada de autos", unit: .job, unitPriceCents: 28_000, trade: "cleaning"),
  ]
  static let noPricesYet = MyPrices(items: [], starters: Sample.prices.starters)
  static let bigPrices = MyPrices(
    items: Sample.prices.items + [
      PriceItem(id: "p4", description: "Remodelación completa de cocina y salón del restaurante, con permisos y demolición", unit: .job, unitPriceCents: 100_000_000, trade: "remodeling"),
      PriceItem(id: "p5", description: "Instalación de piso laminado", unit: .sqft, unitPriceCents: 725, trade: "flooring"),
      PriceItem(id: "p6", description: "Zócalo", unit: .lf, unitPriceCents: 450, trade: "flooring"),
      PriceItem(id: "p7", description: "Visita", unit: .day, unitPriceCents: 48_000, trade: "unknown-trade"),
    ],
    starters: Sample.prices.starters)

  /// Prices to see the guide against: one well under what is typical, one well over, one job in a
  /// unit Loro has no guide for, and one with a very long name.
  static let guidePrices = MyPrices(
    items: [
      PriceItem(id: "g1", description: "Pintura interior", unit: .sqft, unitPriceCents: 125, trade: "painting"),
      PriceItem(id: "g2", description: "Pintura de un cuarto", unit: .room, unitPriceCents: 120_000, trade: "painting"),
      PriceItem(id: "g3", description: "Lavado a presión de fachada y entrada de autos", unit: .day, unitPriceCents: 28_000, trade: "cleaning"),
      PriceItem(id: "g4", description: "Mano de obra", unit: .hour, unitPriceCents: 6500),
    ],
    starters: Sample.prices.starters)

  static let manyClients: [ClientCard] = Sample.clients + [
    ClientCard(id: "c4", name: longName, company: longCompany, email: "mf@example.com", phone: "+13015550177", projects: 2, documents: 14, owedCents: 125_000_000, paidCents: 4_000_000),
    ClientCard(id: "c5", name: "Carlos Gómez", phone: "", projects: 1, documents: 1, owedCents: 0, paidCents: 350_000),
    ClientCard(id: "c6", name: "Sofía", company: "", phone: "+13015550190", documents: 0, owedCents: 0, paidCents: 0),
  ]
}

// MARK: Hosts

struct DocsHost: View {
  @State var model: DocumentsModel
  @State var tab: LoroKit.Tab = .invoices
  init(list: DocList? = Sample.list, kind: DocKind = .invoice, filter: String = "all", query: String = "", service: LoroService? = nil) {
    let s = service ?? GalleryService(list: list ?? Sample.list)
    _model = State(initialValue: DocumentsModel(service: s, lang: .es, kind: kind, filter: filter, query: query, preloaded: service == nil ? list : nil))
  }
  var body: some View {
    VStack(spacing: 0) {
      DocumentsView(model: model, onOpen: { _ in }, onCreate: {}, frozenAt: G.t)
      TabBar(tab: $tab)
    }
    .background(Palette.page)
  }
}

struct DocHost: View {
  @State var model: DocumentModel
  var sheet = false
  var sheetHeight: CGFloat = 430
  var startAt: UnitPoint?
  /// `prepare` puts the model in a state before it is drawn (the sheet on one of its steps).
  init(_ detail: DocDetail, askShared: Bool = false, askResend: Bool = false, notice: DocumentModel.Notice? = nil, sheet: Bool = false, sheetHeight: CGFloat = 430, startAt: UnitPoint? = nil, service: LoroService? = nil, prepare: @MainActor (DocumentModel) -> Void = { _ in }) {
    self.startAt = startAt
    let m = DocumentModel(id: detail.doc.id, service: service ?? GalleryService(detail: detail), lang: .es, detail: service == nil ? detail : nil, askShared: askShared, askResend: askResend, notice: notice)
    // Pictures are drawn on Eastern time, whatever this Mac is set to.
    var eastern = Calendar(identifier: .gregorian)
    eastern.timeZone = TimeZone(identifier: "America/New_York")!
    m.calendar = eastern
    prepare(m)
    _model = State(initialValue: m)
    self.sheet = sheet
    self.sheetHeight = sheetHeight
  }
  var body: some View {
    DocumentView(model: model, onBack: {}, onOpen: { _ in }, onEdit: { _ in }, onOpenWeb: { _ in }, now: G.now, frozenAt: G.t, startAt: startAt)
      .overlay {
        if sheet {
          // The Mac shows a sheet as its own window, so the picture lays it over the page by hand.
          ZStack(alignment: .bottom) {
            Palette.forest.opacity(0.45).ignoresSafeArea()
            VStack(spacing: 0) {
              Capsule().fill(Palette.line).frame(width: 36, height: 5).padding(.top, Space.xs)
              SendSheet(model: model, now: G.now, onOwnWhatsApp: {})
                .frame(maxHeight: sheetHeight)
            }
            .background(UnevenRoundedRectangle(topLeadingRadius: Radius.xl, topTrailingRadius: Radius.xl, style: .continuous).fill(Palette.page).ignoresSafeArea(edges: .bottom))
          }
        }
      }
  }
}

/// "Guardar y enviar" pressed with an email that isn't one.
struct ContactErrorHost: View {
  var body: some View {
    DocHost(G.sentNoEmail, sheet: true, sheetHeight: 520, prepare: { m in
      m.showSend = true
      m.askContact(need: .email, then: .send(.email))
      m.contactEmail = "maria@restaurante"
      Task { await m.saveContact() }
    })
  }
}

struct ClientsHost: View {
  @State var model: ClientsModel
  init(_ clients: [ClientCard], query: String = "") {
    _model = State(initialValue: ClientsModel(service: GalleryService(people: clients), lang: .es, clients: clients, query: query))
  }
  var body: some View { ClientsView(model: model, onBack: {}, onOpenWeb: { _ in }, frozenAt: G.t) }
}

struct PricesHost: View {
  @State var model: MyPricesModel
  var startAt: UnitPoint?
  let after: @MainActor (MyPricesModel) async -> Void
  /// `prepare` puts the model in a state before it is drawn; `after` runs once it is on screen.
  init(_ prices: MyPrices? = Sample.prices, lang: Lang = .es, startAt: UnitPoint? = nil, service: LoroService? = nil, guideService: LoroService? = nil, prepare: @MainActor (MyPricesModel) -> Void = { _ in }, after: @escaping @MainActor (MyPricesModel) async -> Void = { _ in }) {
    let m = MyPricesModel(service: service ?? guideService ?? GalleryService(prices: prices ?? Sample.prices), lang: lang, preloaded: prices)
    prepare(m)
    _model = State(initialValue: m)
    self.startAt = startAt; self.after = after
  }
  var body: some View {
    MyPricesView(model: model, onBack: {}, frozenAt: G.t, startAt: startAt)
      .task { await after(model) }
  }
}

/// "Guía de precios de Loro" pressed on every group (and, with `starters`, on the common jobs).
struct PricesGuideHost: View {
  let prices: MyPrices
  var lang: Lang = .es
  var startAt: UnitPoint?
  var starters = true
  var fails: APIError?
  var delay: Double = 0
  var prepare: @MainActor (MyPricesModel) -> Void = { _ in }
  var then: @MainActor (MyPricesModel) -> Void = { _ in }
  var body: some View {
    let service = GalleryService(prices: prices)
    service.guideFails = fails
    service.guideDelay = delay
    return PricesHost(prices, lang: lang, startAt: startAt, service: nil, guideService: service, prepare: prepare, after: { m in
      for g in m.groups { await m.askGuide(g) }
      if starters { await m.askStarterGuide() }
      then(m)
    })
  }
}

/// "Leer" pressed, and the server said no.
struct PricesReadFails: View {
  let error: APIError
  init(_ error: APIError) { self.error = error }
  var body: some View {
    PricesHost(service: GalleryService(readFails: error), prepare: { $0.text = "mañana voy a pintar la casa de Juan" }, after: { await $0.read() })
  }
}

struct ChatHost: View {
  @State var model: ChatModel
  init(turns: [ChatTurn] = [], answering: Bool = false, draft: String = "", error: String? = nil) {
    _model = State(initialValue: ChatModel(service: GalleryService(), path: "/documents", lang: .es, turns: turns, suggestions: Sample.suggestions, answering: answering, draft: draft, error: error))
  }
  var body: some View { ChatView(model: model, onClose: {}, frozenAt: G.t) }
}

/// "Soporte" in a given state: the list as given, and whatever is in the box or just happened.
struct SupportHost: View {
  @State var model: SupportModel
  var startAt: UnitPoint?
  init(_ tickets: [SupportTicket]? = Sample.tickets, lang: Lang = .es, topic: SupportTopic = .problem, text: String = "", sending: Bool = false, boxError: String? = nil, notice: SupportModel.Notice? = nil, startAt: UnitPoint? = nil, service: LoroService? = nil) {
    let gallery = GalleryService()
    gallery.tickets = tickets ?? []
    _model = State(initialValue: SupportModel(
      service: service ?? gallery, lang: lang, client: SupportClient(appVersion: "2.0 (17)", device: "iPhone15,2 · iOS 18.2"),
      preloaded: service == nil ? tickets : nil, topic: topic, text: text, sending: sending, boxError: boxError, notice: notice, now: { G.now }))
    self.startAt = startAt
  }
  var body: some View { SupportView(model: model, onBack: {}, frozenAt: G.t, startAt: startAt) }
}

struct MoreHost: View {
  @State var app: AppModel
  @State var tab: LoroKit.Tab = .more
  var startAt: UnitPoint?
  init(_ me: Me, startAt: UnitPoint? = nil) {
    _app = State(initialValue: AppModel(service: GalleryService(), me: me))
    self.startAt = startAt
  }
  var body: some View {
    VStack(spacing: 0) {
      MoreView(app: app, onClients: {}, onOpenWeb: { _ in }, onSignOut: {}, frozenAt: G.t, startAt: startAt)
      TabBar(tab: $tab, es: app.lang == .es)
    }
    .background(Palette.page)
  }
}

@MainActor let gallery: [Shot] = [
  // Facturas
  Shot("30-docs-invoices", dark: true) { DocsHost() },
  Shot("31-docs-estimates", dark: true) { DocsHost(kind: .estimate) },
  Shot("32-docs-filter-overdue") { DocsHost(filter: "overdue", service: GalleryService()) },
  Shot("33-docs-empty", dark: true) { DocsHost(list: G.emptyList) },
  Shot("34-docs-error") { DocsHost(service: SampleService(failWith: .offline)) },
  Shot("35-docs-long") { DocsHost(list: G.longList) },
  Shot("36-docs-no-matches") { DocsHost(query: "zzz", service: GalleryService()) },
  Shot("37-docs-estimates-empty") { DocsHost(list: DocList(totals: Sample.list.totals, docs: Sample.rows.filter { $0.kind == .invoice }, total: 4), kind: .estimate) },
  Shot("38-docs-scheduled", dark: true) { DocsHost(list: G.scheduledList) },
  Shot("38b-docs-scheduled-estimates") { DocsHost(list: G.scheduledList, kind: .estimate) },
  // Un documento
  Shot("40-doc-sent", dark: true) { DocHost(Sample.detail) },
  Shot("40b-doc-sent-middle") { DocHost(Sample.detail, startAt: .center) },
  Shot("40c-doc-sent-end", dark: true) { DocHost(Sample.detail, startAt: .bottom) },
  Shot("41-doc-draft") { DocHost(G.draft) },
  Shot("41c-doc-draft-end") { DocHost(G.draft, startAt: .bottom) },
  Shot("42-doc-paid", dark: true) { DocHost(G.paid, notice: .init(.ok, "Marcada pagada")) },
  Shot("42c-doc-paid-end") { DocHost(G.paid, startAt: .bottom) },
  Shot("43-doc-overdue") { DocHost(G.overdue) },
  Shot("43b-doc-overdue-middle") { DocHost(G.overdue, startAt: .center) },
  Shot("44-doc-estimate-accepted") { DocHost(G.estimateAccepted) },
  Shot("44c-doc-estimate-accepted-end") { DocHost(G.estimateAccepted, startAt: .bottom) },
  Shot("45-doc-estimate-sent") { DocHost(G.estimateSent) },
  Shot("45c-doc-estimate-sent-end") { DocHost(G.estimateSent, startAt: .bottom) },
  Shot("46-doc-send-sheet", dark: true) { DocHost(G.draft, sheet: true) },
  Shot("47-doc-send-sheet-blocked") { DocHost(G.draftNoContact, notice: .init(.warn, "Ese envío todavía no está conectado."), sheet: true) },
  Shot("48-doc-shared-question") { DocHost(G.draft, askShared: true) },
  Shot("49-doc-long") { DocHost(G.long) },
  Shot("49b-doc-long-middle") { DocHost(G.long, startAt: .center) },
  Shot("4a-doc-error") { DocHost(Sample.detail, service: SampleService(failWith: .offline)) },
  Shot("4b-doc-failed-action") { DocHost(Sample.detail, notice: .init(.bad, "No hay conexión. Revisa tu internet e intenta otra vez.")) },
  // Editar, el contacto del cliente, enviar más tarde, seguimiento automático
  Shot("4e-doc-followup-edit", dark: true) { DocHost(Sample.detail) },
  Shot("4e2-doc-followup-edit-actions", dark: true) { DocHost(Sample.detail, startAt: .bottom) },
  Shot("4e3-doc-followup-off") { DocHost(G.followOff) },
  Shot("4f-doc-scheduled", dark: true) { DocHost(G.draftScheduled) },
  Shot("4g-doc-contact-sheet", dark: true) { DocHost(G.draftNobody, sheet: true, sheetHeight: 520, prepare: { $0.openSend() }) },
  Shot("4g2-doc-contact-sheet-email") {
    DocHost(G.sentNoEmail, sheet: true, sheetHeight: 520, prepare: { m in
      m.showSend = true
      m.askContact(need: .email, then: .send(.email))
      m.contactEmail = "maria@restaurante.com"
    })
  },
  Shot("4g3-doc-contact-sheet-error") { ContactErrorHost() },
  Shot("4h-doc-later-sheet", dark: true) { DocHost(G.draft, sheet: true, sheetHeight: 640, prepare: { $0.openLater(now: G.now) }) },
  Shot("4h2-doc-later-from-ways") { DocHost(Sample.detail, sheet: true, sheetHeight: 640, prepare: { m in m.openSend(); m.openLater(now: G.now); m.pickLaterDay(G.now.addingTimeInterval(3 * 86_400), now: G.now); m.laterWay = .email }) },
  Shot("4h3-doc-send-sheet-nobody") { DocHost(G.sentNoEmail, sheet: true) },
  Shot("4i-doc-resend-question", dark: true) { DocHost(G.edited, askResend: true) },
  // La dirección del trabajo
  Shot("4j-doc-address", dark: true) { DocHost(Sample.detail, startAt: UnitPoint(x: 0.5, y: 0.22)) },
  Shot("4j2-doc-address-add", dark: true) { DocHost(G.draftNoAddress) },
  Shot("4j3-doc-address-add-sent") { DocHost(G.sentNoAddress) },
  Shot("4j4-doc-address-none-paid") { DocHost(G.paidNoAddress) },
  Shot("4j5-doc-address-long") { DocHost(G.longAddress, startAt: UnitPoint(x: 0.5, y: 0.22)) },
  // Clientes
  Shot("50-clients", dark: true) { ClientsHost(G.manyClients) },
  Shot("51-clients-empty") { ClientsHost([]) },
  Shot("52-clients-no-matches") { ClientsHost(G.manyClients, query: "zapata") },
  // Mis precios
  Shot("53-prices", dark: true) { PricesHost() },
  Shot("53c-prices-end") { PricesHost(startAt: .bottom) },
  Shot("54-prices-empty", dark: true) { PricesHost(G.noPricesYet) },
  Shot("54c-prices-empty-end") { PricesHost(G.noPricesYet, startAt: .bottom) },
  Shot("55-prices-read", dark: true) { PricesHost(prepare: { $0.adopt(G.readLines) }) },
  Shot("55b-prices-read-incomplete") {
    PricesHost(prepare: { $0.adopt([PriceDraft(description: "Lavado a presión", unit: .hour, unitPriceCents: 0)]) }, after: { m in
      m.starterPrices["painting.exterior"] = "4.25"
      await m.save()
    })
  },
  Shot("56-prices-editing", dark: true) { PricesHost(prepare: { $0.edit("p1") }) },
  Shot("56b-prices-adding") { PricesHost(prepare: { $0.add() }) },
  Shot("56c-prices-starter-filled") {
    PricesHost(startAt: .bottom, prepare: { $0.starterPrices = ["painting.exterior": "4.25", "drywall.patch": "0"] })
  },
  Shot("57-prices-read-error") { PricesReadFails(APIError(code: "not_understood", status: 422)) },
  Shot("57b-prices-read-limit") { PricesReadFails(APIError(code: "limit_ai", status: 402)) },
  Shot("57c-prices-read-not-connected") { PricesReadFails(APIError(code: "ai_setup", status: 501)) },
  Shot("58-prices-error") { PricesHost(nil, service: SampleService(failWith: .offline)) },
  Shot("58b-prices-loading") { PricesHost(nil, service: SampleService(delay: 30)) },
  Shot("59-prices-long") { PricesHost(G.bigPrices, startAt: .center) },
  Shot("59b-prices-english") { PricesHost(lang: .en) },
  // La guía de precios de Loro
  Shot("5a-prices-guide", dark: true) { PricesGuideHost(prices: Sample.prices, starters: false) },
  Shot("5a2-prices-guide-end", dark: true) { PricesGuideHost(prices: Sample.prices, startAt: .bottom) },
  Shot("5a3-prices-guide-far-off", dark: true) { PricesGuideHost(prices: G.guidePrices, starters: false) },
  Shot("5a4-prices-guide-far-off-middle") { PricesGuideHost(prices: G.guidePrices, startAt: .center, starters: false) },
  Shot("5a5-prices-guide-first-time", dark: true) {
    PricesGuideHost(prices: G.noPricesYet, then: { m in
      if let s = m.openStarters.first { m.useGuide(450, starter: s) }
    })
  },
  Shot("5a6-prices-guide-looking") { PricesGuideHost(prices: Sample.prices, starters: false, delay: 30) },
  Shot("5a7-prices-guide-limit") { PricesGuideHost(prices: Sample.prices, starters: false, fails: APIError(code: "limit_ai", status: 402)) },
  Shot("5a8-prices-guide-not-connected") { PricesGuideHost(prices: Sample.prices, starters: false, fails: APIError(code: "ai_setup", status: 501)) },
  Shot("5a9-prices-guide-older-server") { PricesGuideHost(prices: Sample.prices, starters: false, fails: APIError(code: "failed", status: 404)) },
  Shot("5aa-prices-guide-editing") { PricesGuideHost(prices: Sample.prices, starters: false, prepare: { $0.edit("p1") }) },
  Shot("5ab-prices-guide-tapped") { PricesGuideHost(prices: Sample.prices, starters: false, then: { $0.useGuide(350, line: "p1") }) },
  Shot("5ac-prices-guide-english") { PricesGuideHost(prices: Sample.prices, lang: .en, starters: false) },
  Shot("5ad-prices-no-button-yet") { PricesHost(prepare: { $0.add() }) },
  // Loro
  Shot("60-chat-opening", dark: true) { ChatHost() },
  Shot("61-chat-conversation", dark: true) { ChatHost(turns: Array(G.conversation.dropLast())) },
  Shot("62-chat-answering") { ChatHost(turns: G.conversation, answering: true) },
  Shot("63-chat-error") { ChatHost(turns: Sample.chat, draft: "¿Y cuánto cobré este mes?", error: "Loro no pudo responder. Intenta de nuevo.") },
  // Más
  Shot("70-more-owner-trial", dark: true) { MoreHost(Sample.me) },
  Shot("70c-more-owner-end", dark: true) { MoreHost(Sample.me, startAt: .bottom) },
  Shot("70d-more-trial-over") { MoreHost({ var m = Sample.me; m.account.trialDaysLeft = 0; m.usage = .init(documents: 150, ai: 80, documentsLimit: 150, aiLimit: 500); return m }()) },
  Shot("71-more-member") { MoreHost(G.member) },
  Shot("72-more-admin-english") { MoreHost(G.admin) },
  Shot("72c-more-admin-english-end") { MoreHost(G.admin, startAt: .bottom) },
  // Una página web dentro de la app
  // Soporte
  Shot("90-support-empty", dark: true) { SupportHost([]) },
  Shot("91-support-tickets", dark: true) { SupportHost() },
  Shot("91c-support-tickets-end", dark: true) { SupportHost(startAt: .bottom) },
  Shot("92-support-writing") { SupportHost(topic: .idea, text: G.supportIdea) },
  Shot("93-support-sending") { SupportHost(text: G.supportProblem, sending: true) },
  Shot("94-support-sent", dark: true) { SupportHost(G.justSent, notice: .init(ok: true, text: SupportLogic.received(Words(.es)))) },
  Shot("95-support-send-failed") { SupportHost(text: G.supportProblem, notice: .init(ok: false, text: Words(.es).message(for: "offline"))) },
  Shot("95b-support-too-many") { SupportHost(text: G.supportProblem, notice: .init(ok: false, text: SupportLogic.failure(APIError(code: "too_many", status: 429), Words(.es))!.text)) },
  Shot("95c-support-too-short") { SupportHost(text: "Hola", boxError: SupportLogic.failure(APIError(code: "message_missing", status: 400), Words(.es))!.text) },
  Shot("96-support-list-failed") { SupportHost(nil, service: SampleService(failWith: .offline)) },
  Shot("96b-support-loading") { SupportHost(nil, service: SampleService(delay: 30)) },
  Shot("97-support-long") { SupportHost(G.longTickets, text: String(repeating: "La factura no sale con el logo nuevo. ", count: 53), boxError: SupportLogic.failure(APIError(code: "message_long", status: 400), Words(.es))!.text) },
  Shot("97c-support-long-end") { SupportHost(G.longTickets, startAt: .bottom) },
  Shot("98-support-english", dark: true) { SupportHost(G.englishTickets, lang: .en, topic: .question) },

  Shot("80-web-screen") { WebScreen(path: "/settings#pagos", title: "Cobros en línea", web: nil, onClose: {}) },
]

MainActor.assumeIsolated { Shots.run(gallery) }
