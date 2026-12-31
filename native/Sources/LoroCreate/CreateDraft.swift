import Foundation
import LoroKit

// The invoice or estimate being put together, before it is saved. A plain value: the review screen
// edits it, the rules check it, and `newDocument()` turns it into the body the server takes.
// Quantity, price and tax rate are kept as the text the person typed, as on the web.

public struct CreateDraft: Equatable, Sendable {
  /// One line as it is being edited.
  public struct Line: Equatable, Identifiable, Sendable {
    public var id: UUID
    public var description: String
    /// As typed: "1", "2.5".
    public var quantity: String
    /// Dollars as typed: "2200", "49.50", "$1,250".
    public var price: String
    public var source: PriceSource
    /// Why Loro suggested this price. Only on suggested lines.
    public var basis: String?
    public var confirmed: Bool
    /// The professional sentences under the title; "" when there are none.
    public var detail: String

    public init(description: String = "", quantity: String = "1", price: String = "", source: PriceSource = .typed, basis: String? = nil, confirmed: Bool = true, id: UUID = UUID(), detail: String = "") {
      self.id = id; self.description = description; self.quantity = quantity; self.price = price; self.source = source; self.basis = basis; self.confirmed = confirmed; self.detail = detail
    }
    /// A line Loro wrote: a fresh suggestion still has to be confirmed.
    public init(_ item: DraftItem) {
      self.init(
        description: item.description, quantity: CreateRules.numberText(item.quantity), price: CreateRules.priceText(item.unitPriceCents),
        source: item.source, basis: item.basis, confirmed: item.source != .suggested, detail: item.detail ?? "")
    }

    /// The quantity as a number; nil when it isn't one.
    public var quantityValue: Double? { CreateRules.number(quantity) }
    /// The price in cents; nil when it isn't a plain amount.
    public var cents: Int? { CreateRules.parseMoney(price) }
    /// Quantity × price, when both make sense.
    public var totalCents: Int? {
      guard let q = quantityValue, q > 0, let c = cents else { return nil }
      return Money.lineTotal(quantity: q, unitPriceCents: c)
    }
    /// A suggested price nobody has said yes to yet.
    public var needsConfirm: Bool { source == .suggested && !confirmed }
    /// Nothing typed in it yet.
    public var isBlank: Bool { CreateRules.trimmed(description).isEmpty && CreateRules.trimmed(price).isEmpty }
  }

  public var kind: DocKind
  public var customer: Customer
  public var lines: [Line]
  public var notes: String
  /// Where the work is done, as typed; "" when there is none. Optional: it never stops a save.
  public var jobAddress: String
  /// What was said or typed, kept with the document.
  public var transcript: String
  /// Which model wrote the lines; nil for a document typed by hand.
  public var ai: NewDocument.AI?

  // The terms: prefilled from the saved settings, changed for this document in the details sheet.
  public var business: Business
  public var state: String
  public var taxEnabled: Bool
  /// Percent as typed: "6", "8.875".
  public var taxRate: String
  public var dueDays: Int
  public var reminderDays: Int
  public var lateFee: LateFee
  public var payment: PaymentMethods
  /// The language the client reads the document in.
  public var docLang: Lang

  /// An empty draft with the terms from the saved settings. `lang` is the app's language.
  public init(settings: Settings, lang: Lang, kind: DocKind = .invoice) {
    self.kind = kind
    customer = Customer()
    lines = []
    notes = ""
    jobAddress = ""
    transcript = ""
    ai = nil
    business = settings.business
    state = settings.state
    taxEnabled = settings.taxEnabled
    taxRate = settings.taxRate > 0 ? CreateRules.numberText(settings.taxRate) : ""
    dueDays = settings.dueDays
    reminderDays = settings.reminderDays
    lateFee = settings.lateFee
    payment = settings.paymentMethods
    docLang = lang
  }

  /// A saved document opened to be changed: everything it says, as the review screen edits it.
  /// The days it is due in count from the day it was issued (that is what the server is sent).
  /// `settings` only fill what the document doesn't carry: a tax rate to start from if tax is
  /// switched on, and how often to remind if an estimate becomes… it never does: the kind is fixed.
  public init(doc: Doc, settings: Settings, lang: Lang) {
    kind = doc.kind
    customer = doc.customer
    customer.phone = doc.customer.phone.isEmpty ? "" : Phone.pretty(doc.customer.phone)
    customer.address = nil
    lines = doc.items.map {
      Line(description: $0.description, quantity: CreateRules.numberText($0.quantity), price: CreateRules.priceText($0.unitPriceCents),
           source: $0.source, basis: $0.basis, confirmed: true, detail: $0.detail ?? "")
    }
    notes = doc.notes
    // An older server doesn't send one: the field starts empty.
    jobAddress = CreateRules.cleanAddress(doc.jobAddress ?? "")
    // What was said isn't part of what the app is given back; the lines are his own now.
    transcript = ""
    ai = nil
    business = doc.business
    state = doc.state
    taxEnabled = doc.taxRate > 0
    let rate = doc.taxRate > 0 ? doc.taxRate : settings.taxRate
    taxRate = rate > 0 ? CreateRules.numberText(rate) : ""
    dueDays = CreateRules.dueDays(issueDate: doc.issueDate, dueDate: doc.dueDate) ?? settings.dueDays
    reminderDays = doc.kind == .invoice ? doc.reminderDays : settings.reminderDays
    lateFee = doc.lateFee
    payment = doc.paymentMethods
    docLang = doc.lang
  }

  // MARK: Editing

  /// Puts what Loro understood on the draft. The kind chosen on screen wins over Loro's guess.
  public mutating func apply(_ parsed: ParsedRequest, chosenKind: DocKind?) {
    kind = chosenKind ?? parsed.kind
    if !parsed.customerName.isEmpty { customer.name = parsed.customerName }
    lines = parsed.items.map(Line.init)
    notes = parsed.notes
    // An address he said fills the field; with none, what is already typed stays.
    let said = CreateRules.cleanAddress(parsed.jobAddress ?? "")
    if !said.isEmpty { jobAddress = said }
    ai = NewDocument.AI(model: parsed.model, promptVersion: parsed.promptVersion)
  }

  /// Typing a price makes it the person's own: no longer a suggestion, nothing left to confirm.
  public mutating func setPrice(_ id: UUID, _ text: String) {
    guard let i = lines.firstIndex(where: { $0.id == id }) else { return }
    lines[i].price = text
    lines[i].source = .typed
    lines[i].confirmed = true
    lines[i].basis = nil
  }

  public mutating func setConfirmed(_ id: UUID, _ yes: Bool) {
    guard let i = lines.firstIndex(where: { $0.id == id }) else { return }
    lines[i].confirmed = yes
  }

  /// A new empty line, typed by hand.
  @discardableResult
  public mutating func addLine() -> UUID {
    let line = Line()
    lines.append(line)
    return line.id
  }

  public mutating func removeLine(_ id: UUID) { lines.removeAll { $0.id == id } }

  // MARK: Numbers

  /// The tax rate in force: 0 when tax is off or the rate isn't a number.
  public var rate: Double { taxEnabled ? (CreateRules.number(taxRate) ?? 0) : 0 }

  /// Subtotal, tax and total of the lines that make sense so far.
  public var totals: Money.Totals {
    let good = lines.compactMap { line -> (quantity: Double, unitPriceCents: Int)? in
      guard let q = line.quantityValue, q > 0, let c = line.cents else { return nil }
      return (q, c)
    }
    return Money.totals(good, taxRate: rate)
  }

  /// True once there's something worth asking about before throwing it away.
  public var hasWork: Bool {
    !CreateRules.trimmed(customer.name).isEmpty || lines.contains { !$0.isBlank }
  }

  /// "Factura para Juan · $2,200.00": how this draft is named when it's offered again later.
  public func label(lang: Lang) -> String {
    let t = CreateText(lang)
    let who = CreateRules.trimmed(customer.name)
    let money = lines.isEmpty ? "" : " · \(Money.format(totals.totalCents, lang: lang))"
    return "\(t.kind(kind))\(who.isEmpty ? "" : t.w(" para \(who)", " for \(who)"))\(money)"
  }

  /// What Loro says about the draft as it stands (tax left out, as on the web).
  public func summary(lang: Lang) -> String {
    let items = lines.compactMap { line -> CreateRules.SpokenItem? in
      guard let q = line.quantityValue, let c = line.cents else { return nil }
      return CreateRules.SpokenItem(description: line.description, quantity: q, unitPriceCents: c, suggested: line.needsConfirm)
    }
    let total = Money.totals(items.map { (quantity: $0.quantity, unitPriceCents: $0.unitPriceCents) }, taxRate: 0).totalCents
    return CreateRules.spokenSummary(lang: lang, kind: kind, customerName: customer.name, items: items, totalCents: total)
  }

  // MARK: Saving

  /// The body of POST /api/documents, exactly as the server checks it. An estimate isn't owed yet:
  /// it goes with no reminders and no late fee.
  public func newDocument() -> NewDocument {
    NewDocument(
      kind: kind,
      lang: docLang,
      customer: customer,
      business: business,
      items: lines.map {
        NewDocument.Item(
          description: CreateRules.trimmed($0.description), quantity: $0.quantityValue ?? 0, unitPriceCents: $0.cents ?? 0,
          source: $0.source, basis: $0.basis, confirmed: $0.confirmed,
          detail: CreateRules.trimmed($0.detail).isEmpty ? nil : String(CreateRules.trimmed($0.detail).prefix(400)))
      },
      state: state,
      taxEnabled: taxEnabled,
      taxRate: CreateRules.number(taxRate) ?? 0,
      dueDays: dueDays,
      reminderDays: kind == .invoice ? reminderDays : 0,
      lateFee: kind == .invoice ? lateFee : .none,
      paymentMethods: payment,
      notes: notes,
      // Always sent, so that emptying the field on a saved document clears its address.
      jobAddress: CreateRules.cleanAddress(jobAddress),
      transcript: transcript,
      ai: ai)
  }
}
