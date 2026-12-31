package com.loroai.app.create

import com.loroai.app.data.Business
import com.loroai.app.data.Customer
import com.loroai.app.data.Dates
import com.loroai.app.data.Doc
import com.loroai.app.data.DocKind
import com.loroai.app.data.DraftItem
import com.loroai.app.data.Lang
import com.loroai.app.data.LateFee
import com.loroai.app.data.Money
import com.loroai.app.data.NewDocument
import com.loroai.app.data.ParsedRequest
import com.loroai.app.data.PaymentMethods
import com.loroai.app.data.PriceSource
import com.loroai.app.data.Settings
import java.util.UUID

// The invoice or estimate being put together, before it is saved. A plain value: the review screen
// replaces it with changed copies, the rules check it, and `newDocument()` turns it into the body
// the server takes. Quantity, price and tax rate are kept as the text the person typed, as on the
// web. (native/Sources/LoroCreate/CreateDraft.swift; the Swift `mutating` functions return the
// changed draft here.)

data class CreateDraft(
  val kind: DocKind,
  val customer: Customer,
  val lines: List<Line>,
  val notes: String,
  /** What was said or typed, kept with the document. */
  val transcript: String,
  /** Which model wrote the lines; null for a document typed by hand. */
  val ai: NewDocument.AI?,
  // The terms: prefilled from the saved settings, changed for this document in the details.
  val business: Business,
  val state: String,
  val taxEnabled: Boolean,
  /** Percent as typed: "6", "8.875". */
  val taxRate: String,
  val dueDays: Int,
  val reminderDays: Int,
  val lateFee: LateFee,
  val payment: PaymentMethods,
  /** The language the client reads the document in. */
  val docLang: Lang,
  /** Where the work is done, as typed; "" when none. Optional: it never blocks saving. */
  val jobAddress: String = "",
) {
  /** One line as it is being edited. */
  data class Line(
    val description: String = "",
    /** As typed: "1", "2.5". */
    val quantity: String = "1",
    /** Dollars as typed: "2200", "49.50", "$1,250". */
    val price: String = "",
    val source: PriceSource = PriceSource.TYPED,
    /** Why Loro suggested this price. Only on suggested lines. */
    val basis: String? = null,
    val confirmed: Boolean = true,
    val id: String = UUID.randomUUID().toString(),
    /** The professional sentences under the title; "" when there are none. */
    val detail: String = "",
  ) {
    /** The quantity as a number; null when it isn't one. */
    val quantityValue: Double? get() = CreateRules.number(quantity)
    /** The price in cents; null when it isn't a plain amount. */
    val cents: Int? get() = CreateRules.parseMoney(price)
    /** Quantity × price, when both make sense. */
    val totalCents: Int?
      get() {
        val q = quantityValue
        val c = cents
        if (q == null || q <= 0 || c == null) return null
        return CreateRules.lineTotal(q, c)
      }
    /** A suggested price nobody has said yes to yet. */
    val needsConfirm: Boolean get() = source == PriceSource.SUGGESTED && !confirmed
    /** Nothing typed in it yet. */
    val isBlank: Boolean get() = CreateRules.trimmed(description).isEmpty() && CreateRules.trimmed(price).isEmpty()

    companion object {
      /** A line Loro wrote: a fresh suggestion still has to be confirmed. */
      fun from(item: DraftItem): Line = Line(
        description = item.description,
        quantity = CreateRules.numberText(item.quantity),
        price = CreateRules.priceText(item.unitPriceCents),
        source = item.source,
        basis = item.basis,
        confirmed = item.source != PriceSource.SUGGESTED,
        detail = item.detail ?: "",
      )
    }
  }

  /** An empty draft with the terms from the saved settings. `lang` is the app's language. */
  constructor(settings: Settings, lang: Lang, kind: DocKind = DocKind.INVOICE) : this(
    kind = kind,
    customer = Customer(),
    lines = emptyList(),
    notes = "",
    transcript = "",
    ai = null,
    business = settings.business,
    state = settings.state,
    taxEnabled = settings.taxEnabled,
    taxRate = if (settings.taxRate > 0) CreateRules.numberText(settings.taxRate) else "",
    dueDays = settings.dueDays,
    reminderDays = settings.reminderDays,
    lateFee = settings.lateFee,
    payment = settings.paymentMethods,
    docLang = lang,
  )

  companion object {
    /**
     * A saved document as a draft to change: its client, lines, notes and terms as they are.
     * Prices nobody has to confirm again; the due days are the ones it was made with.
     */
    fun of(doc: Doc): CreateDraft {
      val issued = Dates.day(doc.issueDate)
      val due = Dates.day(doc.dueDate)
      val days = if (issued != null && due != null) java.time.temporal.ChronoUnit.DAYS.between(issued, due).toInt() else 0
      return CreateDraft(
        kind = doc.kind,
        // The number as he would type it, not as the server stores it ("+13015550100").
        customer = doc.customer.copy(phone = if (doc.customer.phone.isEmpty()) "" else com.loroai.app.data.Phone.pretty(doc.customer.phone)),
        lines = doc.items.map { item ->
          Line(
            description = item.description,
            quantity = CreateRules.numberText(item.quantity),
            price = CreateRules.priceText(item.unitPriceCents),
            source = item.source,
            basis = item.basis,
            confirmed = true,
            detail = item.detail ?: "",
          )
        },
        notes = doc.notes,
        transcript = "",
        ai = null,
        business = doc.business,
        state = doc.state,
        taxEnabled = doc.taxRate > 0,
        taxRate = if (doc.taxRate > 0) CreateRules.numberText(doc.taxRate) else "",
        dueDays = maxOf(0, days),
        reminderDays = doc.reminderDays,
        lateFee = doc.lateFee,
        payment = doc.paymentMethods,
        docLang = doc.lang,
        jobAddress = doc.jobAddress,
      )
    }
  }

  // MARK: Editing (each returns the changed draft)

  /** Puts what Loro understood on the draft. The kind chosen on screen wins over Loro's guess. */
  fun applied(parsed: ParsedRequest, chosenKind: DocKind?): CreateDraft = copy(
    kind = chosenKind ?: parsed.kind,
    customer = if (parsed.customerName.isNotEmpty()) customer.copy(name = parsed.customerName) else customer,
    lines = parsed.items.map { Line.from(it) },
    notes = parsed.notes,
    ai = NewDocument.AI(model = parsed.model, promptVersion = parsed.promptVersion),
    // The address he said; one already typed stays when he said none.
    jobAddress = if (CreateRules.address(parsed.jobAddress).isNotEmpty()) CreateRules.address(parsed.jobAddress) else jobAddress,
  )

  /** One line changed; the draft as it was when there is no such line. */
  fun withLine(id: String, change: (Line) -> Line): CreateDraft =
    copy(lines = lines.map { if (it.id == id) change(it).copy(id = id) else it })

  /** Typing a price makes it the person's own: no longer a suggestion, nothing left to confirm. */
  fun setPrice(id: String, text: String): CreateDraft =
    withLine(id) { it.copy(price = text, source = PriceSource.TYPED, confirmed = true, basis = null) }

  fun setConfirmed(id: String, yes: Boolean): CreateDraft = withLine(id) { it.copy(confirmed = yes) }

  /** With a new empty line at the end, typed by hand (its id is `lines.last().id`). */
  fun addLine(): CreateDraft = copy(lines = lines + Line())

  fun removeLine(id: String): CreateDraft = copy(lines = lines.filter { it.id != id })

  // MARK: Numbers

  /** The tax rate in force: 0 when tax is off or the rate isn't a number. */
  val rate: Double get() = if (taxEnabled) (CreateRules.number(taxRate) ?: 0.0) else 0.0

  /** Subtotal, tax and total of the lines that make sense so far. */
  val totals: Money.Totals
    get() {
      val good = lines.mapNotNull { line ->
        val q = line.quantityValue
        val c = line.cents
        if (q != null && q > 0 && c != null) q to c else null
      }
      return CreateRules.totals(good, rate)
    }

  /** True once there's something worth asking about before throwing it away. */
  val hasWork: Boolean get() = CreateRules.trimmed(customer.name).isNotEmpty() || lines.any { !it.isBlank }

  /** "Factura para Juan · $2,200.00": how this draft is named when it's offered again later. */
  fun label(lang: Lang): String {
    val t = CreateText(lang)
    val who = CreateRules.trimmed(customer.name)
    val money = if (lines.isEmpty()) "" else " · ${Money.format(totals.totalCents, lang)}"
    val forWho = if (who.isEmpty()) "" else t.w(" para $who", " for $who")
    return "${t.kind(kind)}${forWho}${money}"
  }

  /** What Loro says about the draft as it stands (tax left out, as on the web). */
  fun summary(lang: Lang): String {
    val items = lines.mapNotNull { line ->
      val q = line.quantityValue
      val c = line.cents
      if (q != null && c != null) CreateRules.SpokenItem(description = line.description, quantity = q, unitPriceCents = c, suggested = line.needsConfirm) else null
    }
    val total = CreateRules.totals(items.map { it.quantity to it.unitPriceCents }, 0.0).totalCents
    return CreateRules.spokenSummary(lang = lang, kind = kind, customerName = customer.name, items = items, totalCents = total)
  }

  // MARK: Saving

  /**
   * The body of POST /api/documents, exactly as the server checks it. An estimate isn't owed yet:
   * it goes with no reminders and no late fee.
   */
  fun newDocument(): NewDocument = NewDocument(
    kind = kind,
    lang = docLang,
    customer = customer,
    business = business,
    items = lines.map { line ->
      val detail = CreateRules.trimmed(line.detail)
      NewDocument.Item(
        description = CreateRules.trimmed(line.description),
        quantity = line.quantityValue ?: 0.0,
        unitPriceCents = line.cents ?: 0,
        source = line.source,
        basis = line.basis,
        confirmed = line.confirmed,
        detail = if (detail.isEmpty()) null else detail.take(400),
      )
    },
    state = state,
    taxEnabled = taxEnabled,
    taxRate = CreateRules.number(taxRate) ?: 0.0,
    dueDays = dueDays,
    reminderDays = if (kind == DocKind.INVOICE) reminderDays else 0,
    lateFee = if (kind == DocKind.INVOICE) lateFee else LateFee.None,
    paymentMethods = payment,
    notes = notes,
    transcript = transcript,
    ai = ai,
    jobAddress = CreateRules.address(jobAddress),
  )
}
