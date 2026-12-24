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
  func convert(_ id: String) async throws -> String { detail.doc.id }
  func pdf(_ id: String) async throws -> Data { Data() }
  func chat(path: String, messages: [ChatTurn]) async throws -> String { Sample.chat[1].text }
  func chatSuggestions(path: String) async throws -> [String] { Sample.suggestions }
  func speak(_ text: String) async throws -> Data { throw APIError(code: "voice_setup", status: 501) }
  func registerPush(token: String) async throws {}
  func unregisterPush(token: String) async throws {}
  var web: WebSession? { nil }
}

@MainActor
enum G {
  static let t = Shots.t
  /// Monday 21 December 2026, 12:30 UTC: three hours after María opened her invoice.
  static let now = ISO8601DateFormatter().date(from: "2026-12-21T12:30:00Z")!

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
  var startAt: UnitPoint?
  init(_ detail: DocDetail, askShared: Bool = false, notice: DocumentModel.Notice? = nil, sheet: Bool = false, startAt: UnitPoint? = nil, service: LoroService? = nil) {
    self.startAt = startAt
    _model = State(initialValue: DocumentModel(id: detail.doc.id, service: service ?? GalleryService(detail: detail), lang: .es, detail: service == nil ? detail : nil, askShared: askShared, notice: notice))
    self.sheet = sheet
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
              SendSheet(model: model, onOwnWhatsApp: {})
                .frame(maxHeight: 430)
            }
            .background(UnevenRoundedRectangle(topLeadingRadius: Radius.xl, topTrailingRadius: Radius.xl, style: .continuous).fill(Palette.page).ignoresSafeArea(edges: .bottom))
          }
        }
      }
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
  init(_ prices: MyPrices? = Sample.prices, lang: Lang = .es, startAt: UnitPoint? = nil, service: LoroService? = nil, prepare: @MainActor (MyPricesModel) -> Void = { _ in }, after: @escaping @MainActor (MyPricesModel) async -> Void = { _ in }) {
    let m = MyPricesModel(service: service ?? GalleryService(prices: prices ?? Sample.prices), lang: lang, preloaded: prices)
    prepare(m)
    _model = State(initialValue: m)
    self.startAt = startAt; self.after = after
  }
  var body: some View {
    MyPricesView(model: model, onBack: {}, frozenAt: G.t, startAt: startAt)
      .task { await after(model) }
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
  // Loro
  Shot("60-chat-opening", dark: true) { ChatHost() },
  Shot("61-chat-conversation", dark: true) { ChatHost(turns: Array(G.conversation.dropLast())) },
  Shot("62-chat-answering") { ChatHost(turns: G.conversation, answering: true) },
  Shot("63-chat-error") { ChatHost(turns: Sample.chat, draft: "¿Y cuánto cobré este mes?", error: "Loro no pudo responder. Intenta de nuevo.") },
  // Más
  Shot("70-more-owner-trial", dark: true) { MoreHost(Sample.me) },
  Shot("70c-more-owner-end", dark: true) { MoreHost(Sample.me, startAt: .bottom) },
  Shot("71-more-member") { MoreHost(G.member) },
  Shot("72-more-admin-english") { MoreHost(G.admin) },
  Shot("72c-more-admin-english-end") { MoreHost(G.admin, startAt: .bottom) },
  // Una página web dentro de la app
  Shot("80-web-screen") { WebScreen(path: "/settings#pagos", title: "Cobros en línea", web: nil, onClose: {}) },
]

MainActor.assumeIsolated { Shots.run(gallery) }
