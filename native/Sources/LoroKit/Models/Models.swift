import Foundation

// The server's data, as the app reads and writes it. Field names match the web app's JSON
// (docs/native-api-contract.md). Money is whole cents everywhere; dates are "YYYY-MM-DD".

public enum DocStatus: String, Codable, Sendable, CaseIterable {
  case draft, sent, paid, void, accepted
}

public enum PriceSource: String, Codable, Sendable {
  case said, catalog, suggested, typed
}

public struct Customer: Codable, Equatable, Hashable, Sendable {
  public var name: String
  public var company: String
  public var email: String
  public var phone: String
  /// The client's own saved address. Only the client search (GET /api/customers?q=) carries it, to
  /// offer it as the job's address; it is never part of a document's client, and never sent back.
  public var address: String?
  public init(name: String = "", company: String = "", email: String = "", phone: String = "", address: String? = nil) {
    self.name = name; self.company = company; self.email = email; self.phone = phone; self.address = address
  }
  // The address is read, never written: a document's client goes to the server without it.
  public func encode(to encoder: Encoder) throws {
    var c = encoder.container(keyedBy: CodingKeys.self)
    try c.encode(name, forKey: .name); try c.encode(company, forKey: .company)
    try c.encode(email, forKey: .email); try c.encode(phone, forKey: .phone)
  }
}

public struct Business: Codable, Equatable, Hashable, Sendable {
  public var name: String
  public var ownerName: String
  public var address: String
  public var phone: String
  public var email: String
  public var website: String
  public init(name: String = "", ownerName: String = "", address: String = "", phone: String = "", email: String = "", website: String = "") {
    self.name = name; self.ownerName = ownerName; self.address = address; self.phone = phone; self.email = email; self.website = website
  }
}

public struct LineItem: Codable, Equatable, Hashable, Sendable {
  public var description: String
  public var quantity: Double
  public var unitPriceCents: Int
  public var source: PriceSource
  public var basis: String?
  /// The professional sentences under the title (the description). Older documents have none.
  public var detail: String?
  public init(description: String, quantity: Double = 1, unitPriceCents: Int, source: PriceSource = .typed, basis: String? = nil, detail: String? = nil) {
    self.description = description; self.quantity = quantity; self.unitPriceCents = unitPriceCents; self.source = source; self.basis = basis; self.detail = detail
  }
  public var totalCents: Int { Money.lineTotal(quantity: quantity, unitPriceCents: unitPriceCents) }
}

/// A late fee: none, a fixed amount, or a percent a month. JSON: `{ "type": "none" | "flat" | "percent", … }`.
public enum LateFee: Codable, Equatable, Hashable, Sendable {
  case none
  case flat(amountCents: Int, graceDays: Int)
  case percent(percent: Double, graceDays: Int)

  private enum Keys: String, CodingKey { case type, amountCents, graceDays, percent }
  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: Keys.self)
    switch (try? c.decode(String.self, forKey: .type)) ?? "none" {
    case "flat": self = .flat(amountCents: (try? c.decode(Int.self, forKey: .amountCents)) ?? 0, graceDays: (try? c.decode(Int.self, forKey: .graceDays)) ?? 0)
    case "percent": self = .percent(percent: (try? c.decode(Double.self, forKey: .percent)) ?? 0, graceDays: (try? c.decode(Int.self, forKey: .graceDays)) ?? 0)
    default: self = .none
    }
  }
  public func encode(to encoder: Encoder) throws {
    var c = encoder.container(keyedBy: Keys.self)
    switch self {
    case .none: try c.encode("none", forKey: .type)
    case .flat(let amount, let grace):
      try c.encode("flat", forKey: .type); try c.encode(amount, forKey: .amountCents); try c.encode(grace, forKey: .graceDays)
    case .percent(let percent, let grace):
      try c.encode("percent", forKey: .type); try c.encode(percent, forKey: .percent); try c.encode(grace, forKey: .graceDays)
    }
  }
}

/// The ways a client can pay. Each is on or off, with the detail the client needs.
public struct PaymentMethods: Codable, Equatable, Hashable, Sendable {
  public struct Check: Codable, Equatable, Hashable, Sendable { public var enabled: Bool; public var payableTo: String; public init(enabled: Bool = false, payableTo: String = "") { self.enabled = enabled; self.payableTo = payableTo } }
  public struct Handle: Codable, Equatable, Hashable, Sendable { public var enabled: Bool; public var handle: String; public init(enabled: Bool = false, handle: String = "") { self.enabled = enabled; self.handle = handle } }
  public struct Bank: Codable, Equatable, Hashable, Sendable { public var enabled: Bool; public var details: String; public init(enabled: Bool = false, details: String = "") { self.enabled = enabled; self.details = details } }
  public struct Cash: Codable, Equatable, Hashable, Sendable { public var enabled: Bool; public init(enabled: Bool = false) { self.enabled = enabled } }
  public struct Card: Codable, Equatable, Hashable, Sendable { public var enabled: Bool; public var link: String; public init(enabled: Bool = false, link: String = "") { self.enabled = enabled; self.link = link } }
  public struct Other: Codable, Equatable, Hashable, Sendable { public var enabled: Bool; public var text: String; public init(enabled: Bool = false, text: String = "") { self.enabled = enabled; self.text = text } }

  public var check: Check?
  public var zelle: Handle?
  public var venmo: Handle?
  public var bank: Bank?
  public var cash: Cash?
  public var card: Card?
  public var other: Other?
  public init(check: Check? = nil, zelle: Handle? = nil, venmo: Handle? = nil, bank: Bank? = nil, cash: Cash? = nil, card: Card? = nil, other: Other? = nil) {
    self.check = check; self.zelle = zelle; self.venmo = venmo; self.bank = bank; self.cash = cash; self.card = card; self.other = other
  }
  /// True when at least one way to pay is on.
  public var anyEnabled: Bool {
    check?.enabled == true || zelle?.enabled == true || venmo?.enabled == true || bank?.enabled == true || cash?.enabled == true || card?.enabled == true || other?.enabled == true
  }
}

/// The business's saved answers: what goes on every document, and how Loro talks.
public struct Settings: Codable, Equatable, Sendable {
  public var name: String
  public var ownerName: String
  public var address: String
  public var phone: String
  public var email: String
  public var website: String
  public var hasLogo: Bool
  public var lang: Lang
  public var state: String
  public var taxEnabled: Bool
  public var taxRate: Double
  public var dueDays: Int
  public var reminderDays: Int
  public var lateFee: LateFee
  public var paymentMethods: PaymentMethods
  public var onboarded: Bool
  public var country: String
  public var voiceOn: Bool
  public var voiceGender: String
  public var voiceName: String
  public var trade: String
  public var legalEntity: String?
  public var hasEin: Bool?
  public var stripeReady: Bool

  public var business: Business {
    Business(name: name, ownerName: ownerName, address: address, phone: phone, email: email, website: website)
  }

  public init(name: String = "", ownerName: String = "", address: String = "", phone: String = "", email: String = "", website: String = "", hasLogo: Bool = false, lang: Lang = .es, state: String = "", taxEnabled: Bool = false, taxRate: Double = 0, dueDays: Int = 15, reminderDays: Int = 7, lateFee: LateFee = .none, paymentMethods: PaymentMethods = PaymentMethods(cash: .init(enabled: true)), onboarded: Bool = true, country: String = "US", voiceOn: Bool = false, voiceGender: String = "male", voiceName: String = "", trade: String = "", legalEntity: String? = nil, hasEin: Bool? = nil, stripeReady: Bool = false) {
    self.name = name; self.ownerName = ownerName; self.address = address; self.phone = phone; self.email = email; self.website = website
    self.hasLogo = hasLogo; self.lang = lang; self.state = state; self.taxEnabled = taxEnabled; self.taxRate = taxRate; self.dueDays = dueDays
    self.reminderDays = reminderDays; self.lateFee = lateFee; self.paymentMethods = paymentMethods; self.onboarded = onboarded; self.country = country
    self.voiceOn = voiceOn; self.voiceGender = voiceGender; self.voiceName = voiceName; self.trade = trade; self.legalEntity = legalEntity; self.hasEin = hasEin; self.stripeReady = stripeReady
  }

  // Lenient: a field the server adds or drops never breaks sign-in.
  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    func s(_ k: CodingKeys) -> String { (try? c.decode(String.self, forKey: k)) ?? "" }
    func b(_ k: CodingKeys) -> Bool { (try? c.decode(Bool.self, forKey: k)) ?? false }
    name = s(.name); ownerName = s(.ownerName); address = s(.address); phone = s(.phone); email = s(.email); website = s(.website)
    hasLogo = b(.hasLogo); lang = (try? c.decode(Lang.self, forKey: .lang)) ?? .es; state = s(.state)
    taxEnabled = b(.taxEnabled); taxRate = (try? c.decode(Double.self, forKey: .taxRate)) ?? 0
    dueDays = (try? c.decode(Int.self, forKey: .dueDays)) ?? 15; reminderDays = (try? c.decode(Int.self, forKey: .reminderDays)) ?? 7
    lateFee = (try? c.decode(LateFee.self, forKey: .lateFee)) ?? .none
    paymentMethods = (try? c.decode(PaymentMethods.self, forKey: .paymentMethods)) ?? PaymentMethods()
    onboarded = b(.onboarded); country = s(.country).isEmpty ? "US" : s(.country); voiceOn = b(.voiceOn)
    voiceGender = s(.voiceGender).isEmpty ? "male" : s(.voiceGender); voiceName = s(.voiceName); trade = s(.trade)
    legalEntity = try? c.decode(String.self, forKey: .legalEntity); hasEin = try? c.decode(Bool.self, forKey: .hasEin); stripeReady = b(.stripeReady)
  }
}

/// A saved invoice or estimate, in full.
public struct Doc: Codable, Equatable, Identifiable, Sendable {
  public var id: String
  public var kind: DocKind
  public var number: String
  public var status: DocStatus
  public var customer: Customer
  public var business: Business
  public var lang: Lang
  public var items: [LineItem]
  public var state: String
  public var taxRate: Double
  public var subtotalCents: Int
  public var taxCents: Int
  public var totalCents: Int
  public var issueDate: String
  public var dueDate: String
  public var reminderDays: Int
  public var lateFee: LateFee
  public var paymentMethods: PaymentMethods
  public var notes: String
  /// Where the work is done, one line; "" when the document has none. Nil from a server that
  /// doesn't keep it yet (read it through `DocsLogic.jobAddress`, which treats both as none).
  public var jobAddress: String?
  public var publicToken: String
  public var sentAt: String?
  public var lastViewedAt: String?
  public var viewCount: Int?
  public var paidAt: String?
  public var acceptedAt: String?
  public var paidVia: String?
  /// When Loro will send it by itself (an ISO instant, UTC), and how: "email", "sms" or "whatsapp".
  /// Nil when nothing is scheduled, and always nil from a server that can't schedule yet.
  public var scheduledSendAt: String?
  public var scheduledChannel: String?
}

/// One row in Facturas or Estimados (GET /api/app/documents).
public struct DocRow: Codable, Equatable, Identifiable, Hashable, Sendable {
  public var id: String
  public var number: String
  public var kind: DocKind
  public var status: DocStatus
  /// "Name · Company", ready to show.
  public var customer: String
  /// The items' descriptions, joined.
  public var summary: String
  public var issueDate: String
  public var dueDate: String
  public var totalCents: Int
  public var overdue: Bool
  public var viewCount: Int
  /// When Loro will send it by itself, and how; nil when nothing is scheduled (or on an older server).
  public var scheduledSendAt: String?
  public var scheduledChannel: String?
  public init(id: String, number: String, kind: DocKind, status: DocStatus, customer: String, summary: String, issueDate: String, dueDate: String, totalCents: Int, overdue: Bool = false, viewCount: Int = 0, scheduledSendAt: String? = nil, scheduledChannel: String? = nil) {
    self.id = id; self.number = number; self.kind = kind; self.status = status; self.customer = customer; self.summary = summary
    self.issueDate = issueDate; self.dueDate = dueDate; self.totalCents = totalCents; self.overdue = overdue; self.viewCount = viewCount
    self.scheduledSendAt = scheduledSendAt; self.scheduledChannel = scheduledChannel
  }
}

public struct CountCents: Codable, Equatable, Sendable {
  public var count: Int
  public var cents: Int
  public init(count: Int = 0, cents: Int = 0) { self.count = count; self.cents = cents }
}

/// GET /api/app/documents: the numbers at the top, and one page of rows.
public struct DocList: Codable, Equatable, Sendable {
  public struct Totals: Codable, Equatable, Sendable {
    public var owed: CountCents
    public var overdue: CountCents
    public var collected: CountCents
    public var drafts: Int
    public var estimatesOpen: CountCents
    public var estimatesAccepted: CountCents
    public init(owed: CountCents = .init(), overdue: CountCents = .init(), collected: CountCents = .init(), drafts: Int = 0, estimatesOpen: CountCents = .init(), estimatesAccepted: CountCents = .init()) {
      self.owed = owed; self.overdue = overdue; self.collected = collected; self.drafts = drafts; self.estimatesOpen = estimatesOpen; self.estimatesAccepted = estimatesAccepted
    }
  }
  public var totals: Totals
  public var docs: [DocRow]
  public var total: Int
  public var page: Int
  public var pageSize: Int
  public init(totals: Totals = .init(), docs: [DocRow] = [], total: Int = 0, page: Int = 1, pageSize: Int = 50) {
    self.totals = totals; self.docs = docs; self.total = total; self.page = page; self.pageSize = pageSize
  }
}

/// GET /api/app/documents/<id>: the document and everything its page needs.
public struct DocDetail: Codable, Equatable, Sendable {
  public struct Event: Codable, Equatable, Hashable, Sendable {
    public var kind: String
    /// The line to show, already in the account's language.
    public var text: String
    public var at: String
    public init(kind: String, text: String, at: String) { self.kind = kind; self.text = text; self.at = at }
  }
  public var doc: Doc
  public var events: [Event]
  /// What the client opens: `<site>/i/<token>`.
  public var publicUrl: String
  /// A wa.me link that opens the owner's own WhatsApp with the message written; "" without a phone.
  public var whatsappShare: String
  public var emailReady: Bool
  public var smsReady: Bool
  /// Loro's own WhatsApp number can send this one.
  public var whatsappLoro: Bool
  public var projectId: String?
  public var amountDueCents: Int
  public var lateFeeCents: Int
  /// Where Loro's automatic follow-ups stand. Nil from a server that doesn't do them yet.
  public var followUps: FollowUps?
}

/// Loro's automatic follow-ups for one document: whether they are on, how many went out, and the
/// next one planned (nil when nothing more is planned, or when they are off).
public struct FollowUps: Codable, Equatable, Hashable, Sendable {
  public struct Next: Codable, Equatable, Hashable, Sendable {
    /// The day it goes out: "YYYY-MM-DD", a plain calendar date.
    public var on: String
    /// Why: unopened, due_soon, due, overdue or expiring.
    public var kind: String
    public init(on: String, kind: String) { self.on = on; self.kind = kind }
    public init(from decoder: Decoder) throws {
      let c = try? decoder.container(keyedBy: CodingKeys.self)
      on = (try? c?.decode(String.self, forKey: .on)) ?? ""
      kind = (try? c?.decode(String.self, forKey: .kind)) ?? ""
    }
  }
  public var on: Bool
  public var sent: Int
  public var next: Next?
  public init(on: Bool, sent: Int = 0, next: Next? = nil) { self.on = on; self.sent = sent; self.next = next }

  // Lenient: a field the server adds, drops or mistypes never breaks the document's page.
  public init(from decoder: Decoder) throws {
    let c = try? decoder.container(keyedBy: CodingKeys.self)
    on = (try? c?.decode(Bool.self, forKey: .on)) ?? false
    sent = (try? c?.decode(Int.self, forKey: .sent)) ?? 0
    let n = try? c?.decode(Next.self, forKey: .next)
    next = n.flatMap { $0.on.isEmpty ? nil : $0 }
  }
}

/// What saving changes to a document answers (PUT /api/documents/<id>).
public struct DocEdit: Codable, Equatable, Sendable {
  public var id: String
  /// True when the document had already gone out to the client. Older servers don't say.
  public var wasSent: Bool
  public init(id: String, wasSent: Bool = false) { self.id = id; self.wasSent = wasSent }
  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    id = try c.decode(String.self, forKey: .id)
    wasSent = (try? c.decode(Bool.self, forKey: .wasSent)) ?? false
  }
}

/// A send that is waiting for its time (POST /api/documents/<id>/schedule).
public struct ScheduledSend: Codable, Equatable, Sendable {
  public var scheduledSendAt: String
  public var scheduledChannel: String
  public init(scheduledSendAt: String, scheduledChannel: String) { self.scheduledSendAt = scheduledSendAt; self.scheduledChannel = scheduledChannel }
  public init(from decoder: Decoder) throws {
    let c = try? decoder.container(keyedBy: CodingKeys.self)
    scheduledSendAt = (try? c?.decode(String.self, forKey: .scheduledSendAt)) ?? ""
    scheduledChannel = (try? c?.decode(String.self, forKey: .scheduledChannel)) ?? ""
  }
}

/// A client with what they owe (GET /api/app/clients).
public struct ClientCard: Codable, Equatable, Identifiable, Hashable, Sendable {
  public var id: String
  public var name: String
  public var company: String
  public var email: String
  public var phone: String
  public var projects: Int
  public var documents: Int
  public var owedCents: Int
  public var paidCents: Int
  public init(id: String, name: String, company: String = "", email: String = "", phone: String = "", projects: Int = 0, documents: Int = 0, owedCents: Int = 0, paidCents: Int = 0) {
    self.id = id; self.name = name; self.company = company; self.email = email; self.phone = phone; self.projects = projects; self.documents = documents; self.owedCents = owedCents; self.paidCents = paidCents
  }
}

/// GET /api/me: who is signed in and what their account can do.
public struct Me: Codable, Equatable, Sendable {
  public struct User: Codable, Equatable, Sendable {
    public var id: String
    public var name: String
    public var email: String
    public var isAdmin: Bool
    /// "owner" or "member".
    public var role: String
    public init(id: String = "", name: String, email: String = "", isAdmin: Bool = false, role: String = "owner") {
      self.id = id; self.name = name; self.email = email; self.isAdmin = isAdmin; self.role = role
    }
  }
  public struct Account: Codable, Equatable, Sendable {
    public var id: String
    public var name: String
    /// trial, free, invoicing, crm or comped.
    public var plan: String
    public var planName: String
    public var status: String
    public var trialDaysLeft: Int?
    public init(id: String = "", name: String = "", plan: String = "free", planName: String = "Gratis", status: String = "active", trialDaysLeft: Int? = nil) {
      self.id = id; self.name = name; self.plan = plan; self.planName = planName; self.status = status; self.trialDaysLeft = trialDaysLeft
    }
  }
  /// What is switched on at the server. The app never fakes what's off.
  public struct Flags: Codable, Equatable, Sendable {
    public var ai: Bool
    public var voice: Bool
    public var transcribe: Bool
    public var email: Bool
    public var sms: Bool
    public var demo: Bool
    public init(ai: Bool = true, voice: Bool = true, transcribe: Bool = true, email: Bool = true, sms: Bool = true, demo: Bool = false) {
      self.ai = ai; self.voice = voice; self.transcribe = transcribe; self.email = email; self.sms = sms; self.demo = demo
    }
  }
  public struct Usage: Codable, Equatable, Sendable {
    public var documents: Int
    public var ai: Int
    public var documentsLimit: Int?
    public var aiLimit: Int?
    public init(documents: Int = 0, ai: Int = 0, documentsLimit: Int? = nil, aiLimit: Int? = nil) {
      self.documents = documents; self.ai = ai; self.documentsLimit = documentsLimit; self.aiLimit = aiLimit
    }
  }
  public struct Counts: Codable, Equatable, Sendable {
    public var clients: Int
    public var prices: Int
    public var whatsappLinked: Bool
    public init(clients: Int = 0, prices: Int = 0, whatsappLinked: Bool = false) { self.clients = clients; self.prices = prices; self.whatsappLinked = whatsappLinked }
  }
  public var user: User
  public var account: Account
  public var settings: Settings
  public var flags: Flags
  public var usage: Usage
  public var counts: Counts
  public var tourDone: Bool
  public init(user: User, account: Account = .init(), settings: Settings = .init(), flags: Flags = .init(), usage: Usage = .init(), counts: Counts = .init(), tourDone: Bool = true) {
    self.user = user; self.account = account; self.settings = settings; self.flags = flags; self.usage = usage; self.counts = counts; self.tourDone = tourDone
  }
  public var lang: Lang { settings.lang }
  public var isOwner: Bool { user.role == "owner" }
}

// MARK: Creating a document

/// A line Loro wrote from the words (POST /api/parse).
public struct DraftItem: Codable, Equatable, Hashable, Sendable {
  public var description: String
  public var quantity: Double
  public var unitPriceCents: Int
  public var source: PriceSource
  public var basis: String?
  public var needsConfirm: Bool
  /// The professional sentences Loro wrote under the title.
  public var detail: String?
}

public struct FollowUp: Codable, Equatable, Hashable, Sendable {
  public var question: String
  public var options: [String]
  public init(question: String, options: [String] = []) { self.question = question; self.options = options }
}

public struct ParsedRequest: Codable, Equatable, Sendable {
  public var kind: DocKind
  public var customerName: String
  public var items: [DraftItem]
  public var notes: String
  /// Where the work is done, only when he said it; "" otherwise, and nil from an older server.
  /// Never guessed or completed: the server drops anything he didn't say.
  public var jobAddress: String?
  public var questions: [FollowUp]
  public var model: String
  public var promptVersion: String
  /// What Loro says out loud about this draft, in his own words (the server checked every amount
  /// in it). Missing from older servers, or when the line didn't pass: the app says its plain summary.
  public var say: String?
}

/// One thing said in the voice conversation, kept so Loro's next answer follows from it.
public struct SpokenTurn: Codable, Equatable, Hashable, Sendable {
  /// "owner" or "loro".
  public var who: String
  public var text: String
  public init(who: String, text: String) { self.who = who; self.text = text }
}

/// What came back for one turn of talking to Loro (POST /api/voice/turn).
public enum VoiceReply: Equatable, Sendable {
  /// It was talk (thanks, a question, something he didn't catch): Loro says this and keeps listening.
  case talk(say: String)
  /// It was work: the draft, or the questions before it, with Loro's words in `say`.
  case job(ParsedRequest)
}

extension VoiceReply: Decodable {
  private enum Keys: String, CodingKey { case intent, say, parsed }
  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: Keys.self)
    if try c.decode(String.self, forKey: .intent) == "job" {
      self = .job(try c.decode(ParsedRequest.self, forKey: .parsed))
    } else {
      // "chat" and "again" are both something to say and then listen.
      self = .talk(say: try c.decodeIfPresent(String.self, forKey: .say) ?? "")
    }
  }
}

public struct Answer: Codable, Equatable, Sendable {
  public var question: String
  public var answer: String
  public init(question: String, answer: String) { self.question = question; self.answer = answer }
}

/// The body of POST /api/documents, exactly as the server checks it.
public struct NewDocument: Codable, Equatable, Sendable {
  public struct Item: Codable, Equatable, Sendable {
    public var description: String
    public var quantity: Double
    public var unitPriceCents: Int
    public var source: PriceSource
    public var basis: String?
    public var confirmed: Bool
    public var detail: String?
    public init(description: String, quantity: Double, unitPriceCents: Int, source: PriceSource, basis: String? = nil, confirmed: Bool = true, detail: String? = nil) {
      self.description = description; self.quantity = quantity; self.unitPriceCents = unitPriceCents; self.source = source; self.basis = basis; self.confirmed = confirmed; self.detail = detail
    }
  }
  public struct AI: Codable, Equatable, Sendable {
    public var model: String
    public var promptVersion: String
    public init(model: String, promptVersion: String) { self.model = model; self.promptVersion = promptVersion }
  }
  public var kind: DocKind
  public var lang: Lang
  public var customer: Customer
  public var business: Business
  public var items: [Item]
  public var state: String
  public var taxEnabled: Bool
  public var taxRate: Double
  public var dueDays: Int
  public var reminderDays: Int
  public var lateFee: LateFee
  public var paymentMethods: PaymentMethods
  public var notes: String
  /// Where the work is done. Creating: "" or missing is no address. Changing a document: a missing
  /// key keeps the address it has and "" clears it, so this build always sends the key.
  public var jobAddress: String?
  public var transcript: String
  public var ai: AI?
  public init(kind: DocKind, lang: Lang, customer: Customer, business: Business, items: [Item], state: String, taxEnabled: Bool, taxRate: Double, dueDays: Int, reminderDays: Int, lateFee: LateFee, paymentMethods: PaymentMethods, notes: String, jobAddress: String? = nil, transcript: String, ai: AI?) {
    self.kind = kind; self.lang = lang; self.customer = customer; self.business = business; self.items = items; self.state = state; self.taxEnabled = taxEnabled
    self.taxRate = taxRate; self.dueDays = dueDays; self.reminderDays = reminderDays; self.lateFee = lateFee; self.paymentMethods = paymentMethods; self.notes = notes; self.jobAddress = jobAddress; self.transcript = transcript; self.ai = ai
  }
}

/// Work left half done (GET /api/wip). `data` is the web app's own snapshot; the app reads what it needs.
public struct Wip: Codable, Equatable, Sendable {
  public var label: String
  public var updatedAt: String
}

/// One turn in a chat with Loro.
public struct ChatTurn: Codable, Equatable, Hashable, Sendable, Identifiable {
  public var id: UUID
  /// "user" or "assistant".
  public var role: String
  public var text: String
  public init(role: String, text: String, id: UUID = UUID()) { self.id = id; self.role = role; self.text = text }
  private enum CodingKeys: String, CodingKey { case role, text }
  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    id = UUID(); role = try c.decode(String.self, forKey: .role); text = try c.decode(String.self, forKey: .text)
  }
  public var mine: Bool { role == "user" }
}
