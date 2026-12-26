package com.loroai.app.docs

import com.loroai.app.data.*
import com.loroai.app.kit.PillTone
import java.text.Normalizer
import java.time.Instant
import java.time.ZoneOffset
import java.util.Locale

// The rules behind the documents screens, as plain functions: what a status is called, which
// buttons a document gets, what the "seen" line says. No screens here, so every rule can be checked
// (app/src/test/kotlin/com/loroai/app/docs/DocsLogicTest.kt). Wording comes from the web app
// (lib/i18n.ts, DocActions.tsx), through the iPhone app's DocsLogic.swift.

object DocsLogic {

  // MARK: Status

  /** "Enviada" for an invoice, "Enviado" for an estimate; "Vencida" when an invoice is past due. */
  fun statusLabel(kind: DocKind, status: DocStatus, w: Words, overdue: Boolean = false): String {
    val f = kind == DocKind.INVOICE
    if (overdue && isOpenInvoice(kind, status)) return w("Vencida", "Overdue")
    return when (status) {
      DocStatus.DRAFT -> w("Borrador", "Draft")
      DocStatus.SENT -> w(if (f) "Enviada" else "Enviado", "Sent")
      DocStatus.PAID -> w(if (f) "Pagada" else "Pagado", "Paid")
      DocStatus.VOID -> w(if (f) "Anulada" else "Anulado", "Void")
      DocStatus.ACCEPTED -> w(if (f) "Aceptada" else "Aceptado", "Accepted")
    }
  }

  /** Overdue is bad, sent is waiting, paid and accepted are good, drafts and void are neutral. */
  fun statusTone(kind: DocKind, status: DocStatus, overdue: Boolean = false): PillTone {
    if (overdue && isOpenInvoice(kind, status)) return PillTone.Bad
    return when (status) {
      DocStatus.DRAFT, DocStatus.VOID -> PillTone.Neutral
      DocStatus.SENT -> PillTone.Wait
      DocStatus.PAID, DocStatus.ACCEPTED -> PillTone.Good
    }
  }

  fun isOpenInvoice(kind: DocKind, status: DocStatus): Boolean = kind == DocKind.INVOICE && status == DocStatus.SENT

  /** A sent invoice whose due date has passed (`isOverdue` in lib/doc-list.ts). Dates are "YYYY-MM-DD". */
  fun isOverdue(kind: DocKind, status: DocStatus, dueDate: String, today: String): Boolean =
    isOpenInvoice(kind, status) && dueDate.take(10) < today

  /** Today as the server counts it: the UTC day. */
  fun todayIso(now: Instant = Instant.now()): String = now.atOffset(ZoneOffset.UTC).toLocalDate().toString()

  // MARK: Filters

  /** `key` is what the server calls it: all, draft, sent, overdue, paid, void, accepted. */
  data class Filter(val key: String, val label: String)

  /** The chips over the list. Invoices and estimates have different ones, each in its own gender. */
  fun filters(kind: DocKind, w: Words): List<Filter> = when (kind) {
    DocKind.INVOICE -> listOf(
      Filter("all", w("Todas", "All")),
      Filter("draft", w("Borradores", "Drafts")),
      Filter("sent", w("Enviadas", "Sent")),
      Filter("overdue", w("Vencidas", "Overdue")),
      Filter("paid", w("Pagadas", "Paid")),
      Filter("void", w("Anuladas", "Void")),
    )
    DocKind.ESTIMATE -> listOf(
      Filter("all", w("Todos", "All")),
      Filter("draft", w("Borradores", "Drafts")),
      Filter("sent", w("Enviados", "Sent")),
      Filter("accepted", w("Aceptados", "Accepted")),
      Filter("void", w("Anulados", "Void")),
    )
  }

  /** A filter that exists on one side but not the other falls back to "all" when the side changes. */
  fun filter(key: String, validFor: DocKind): String =
    if (filters(validFor, Words(Lang.ES)).any { it.key == key }) key else "all"

  // MARK: What can be done with a document

  /** The status changes the server accepts (`ALLOWED` in lib/doc-list.ts). */
  fun allowedMoves(kind: DocKind, from: DocStatus): List<DocStatus> {
    val invoice = kind == DocKind.INVOICE
    return when (from) {
      DocStatus.DRAFT -> if (invoice) listOf(DocStatus.SENT, DocStatus.PAID, DocStatus.VOID) else listOf(DocStatus.SENT, DocStatus.ACCEPTED, DocStatus.VOID)
      DocStatus.SENT -> if (invoice) listOf(DocStatus.PAID, DocStatus.VOID) else listOf(DocStatus.ACCEPTED, DocStatus.VOID)
      DocStatus.PAID -> if (invoice) listOf(DocStatus.SENT) else emptyList()
      DocStatus.ACCEPTED -> if (invoice) emptyList() else listOf(DocStatus.SENT, DocStatus.VOID)
      DocStatus.VOID -> emptyList()
    }
  }

  fun canMove(kind: DocKind, from: DocStatus, to: DocStatus): Boolean = allowedMoves(kind, from).contains(to)

  enum class Action {
    /** Opens the ways to send. */
    SEND,
    /** The same, for a document that already went out. */
    RESEND,
    MARK_PAID, MARK_UNPAID, MARK_ACCEPTED,
    /** Estimate → a new draft invoice. */
    CONVERT,
    EDIT,
    SHARE_LINK, COPY_LINK, VIEW_AS_CLIENT, PDF,
    VOID;

    /** The status this action asks the server for, when it is a plain status change. */
    val status: DocStatus?
      get() = when (this) {
        MARK_PAID -> DocStatus.PAID
        MARK_UNPAID -> DocStatus.SENT
        MARK_ACCEPTED -> DocStatus.ACCEPTED
        VOID -> DocStatus.VOID
        else -> null
      }
  }

  /**
   * A document's buttons, in order of weight: one main next step, at most one strong second, the
   * quiet rest, and the way to cancel it.
   */
  data class ActionPlan(val primary: Action?, val strong: Action?, val quiet: List<Action>, val danger: Action?) {
    val all: List<Action> get() = listOfNotNull(primary, strong) + quiet + listOfNotNull(danger)
  }

  fun actions(kind: DocKind, status: DocStatus): ActionPlan {
    val invoice = kind == DocKind.INVOICE
    // A draft has no client page yet: copying the link is what sends it out (as on the web).
    val shared = listOf(Action.RESEND, Action.SHARE_LINK, Action.COPY_LINK, Action.VIEW_AS_CLIENT, Action.PDF)
    // A sent document can still be changed until it is paid or accepted.
    val out = listOf(Action.EDIT) + shared
    val closed = listOf(Action.SHARE_LINK, Action.COPY_LINK, Action.VIEW_AS_CLIENT, Action.PDF)
    return when (status) {
      DocStatus.DRAFT ->
        if (invoice) ActionPlan(Action.SEND, null, listOf(Action.EDIT, Action.COPY_LINK, Action.PDF, Action.MARK_PAID), Action.VOID)
        else ActionPlan(Action.SEND, null, listOf(Action.EDIT, Action.COPY_LINK, Action.PDF, Action.MARK_ACCEPTED, Action.CONVERT), Action.VOID)
      DocStatus.SENT ->
        if (invoice) ActionPlan(Action.MARK_PAID, null, out, Action.VOID)
        else ActionPlan(Action.MARK_ACCEPTED, Action.CONVERT, out, Action.VOID)
      DocStatus.PAID -> ActionPlan(null, null, closed + (if (invoice) listOf(Action.MARK_UNPAID) else emptyList()), null)
      DocStatus.ACCEPTED ->
        if (invoice) ActionPlan(null, null, closed, null)
        else ActionPlan(Action.CONVERT, null, shared, Action.VOID)
      DocStatus.VOID -> ActionPlan(null, null, listOf(Action.PDF), null)
    }
  }

  fun title(action: Action, kind: DocKind, w: Words): String {
    val f = kind == DocKind.INVOICE
    return when (action) {
      Action.SEND -> w("Enviar", "Send")
      Action.RESEND -> w("Enviar otra vez", "Send again")
      Action.MARK_PAID -> w("Marcar pagada", "Mark paid")
      Action.MARK_UNPAID -> w("Marcar no pagada", "Mark unpaid")
      Action.MARK_ACCEPTED -> w("Marcar aceptado", "Mark accepted")
      Action.CONVERT -> w("Convertir en factura", "Turn into invoice")
      Action.EDIT -> w("Editar", "Edit")
      Action.SHARE_LINK -> w("Compartir enlace", "Share link")
      Action.COPY_LINK -> w("Copiar enlace", "Copy link")
      Action.VIEW_AS_CLIENT -> w("Ver como ${if (f) "la" else "lo"} ve tu cliente", "See it as your client does")
      Action.PDF -> w("Descargar PDF", "Download PDF")
      Action.VOID -> w("Anular", "Void")
    }
  }

  // MARK: Sending

  enum class SendWay {
    EMAIL, SMS,
    /** Loro's own WhatsApp number sends it. */
    WHATSAPP_LORO,
    /** The owner's own WhatsApp opens with the message written. */
    WHATSAPP_MINE;

    /** What POST /send calls it; null for the owner's own WhatsApp (a link, not a send). */
    val channel: String?
      get() = when (this) {
        EMAIL -> "email"
        SMS -> "sms"
        WHATSAPP_LORO -> "whatsapp"
        WHATSAPP_MINE -> null
      }
  }

  data class SendOption(
    val way: SendWay,
    val title: String,
    /** Where it goes, when it can be sent. */
    val detail: String,
    /** Why it can't be sent this way; null when it can. */
    val blocked: String?,
  ) {
    val enabled: Boolean get() = blocked == null
  }

  /** The ways to send one document, each with where it goes or the reason it can't go that way. */
  fun sendOptions(customer: Customer, emailReady: Boolean, smsReady: Boolean, whatsappLoro: Boolean, whatsappShare: String, w: Words): List<SendOption> {
    val email = customer.email.trim()
    val phone = customer.phone.trim()
    val noEmail = w("Este cliente no tiene correo.", "This client has no email.")
    val noPhone = w("Este cliente no tiene celular.", "This client has no cell number.")
    val out = mutableListOf(
      SendOption(
        SendWay.EMAIL, w("Por correo", "By email"), email,
        if (email.isEmpty()) noEmail else if (emailReady) null else w("El correo todavía no está conectado.", "Email isn't connected yet."),
      ),
      SendOption(
        SendWay.SMS, w("Por mensaje (SMS)", "By text (SMS)"), Phone.pretty(phone),
        if (phone.isEmpty()) noPhone else if (smsReady) null else w("Los mensajes todavía no están conectados.", "Texts aren't connected yet."),
      ),
    )
    if (whatsappLoro) {
      out.add(SendOption(SendWay.WHATSAPP_LORO, w("Por WhatsApp de Loro", "On Loro's WhatsApp"), Phone.pretty(phone), if (phone.isEmpty()) noPhone else null))
    }
    out.add(
      SendOption(
        SendWay.WHATSAPP_MINE, w("Desde mi WhatsApp", "From my WhatsApp"),
        w("Se abre con el mensaje ya escrito", "Opens with the message written"),
        if (whatsappShare.isEmpty()) noPhone else null,
      ),
    )
    return out
  }

  /** The sentence for a failed send (DocActions.tsx); null when the general error words fit. */
  fun sendFailure(code: String, way: SendWay, customerName: String, w: Words): String? {
    return when {
      code == "failed" -> w("No se pudo enviar. El detalle quedó en el historial.", "It couldn't be sent. The details are in the history.")
      code == "no_consent" -> w("Este cliente no ha aceptado mensajes por WhatsApp. Márcalo en su ficha de cliente.", "This client hasn't agreed to WhatsApp messages. Tick it on their client page.")
      code == "no_recipient" ->
        if (way == SendWay.EMAIL) w("Este cliente no tiene correo.", "This client has no email.")
        else w("Este cliente no tiene celular.", "This client has no cell number.")
      code == "setup" && way == SendWay.WHATSAPP_LORO -> w("WhatsApp todavía no está listo para enviar a clientes.", "WhatsApp isn't ready to message clients yet.")
      code == "demo" -> {
        val first = firstName(customerName)
        val who = if (first.isEmpty()) w("tu cliente", "your client") else first
        val how = when (way) {
          SendWay.EMAIL -> w("por correo", "by email")
          SendWay.SMS -> w("por mensaje de texto", "by text")
          else -> w("por WhatsApp", "on WhatsApp")
        }
        w(
          "Esto es una demo: no se envió nada. En Loro, $who lo recibe $how al instante, con el enlace para pagar.",
          "This is a demo, so nothing was sent. In Loro, $who gets it $how right away, with the link to pay.",
        )
      }
      else -> null
    }
  }

  // MARK: The "seen" line

  /**
   * "María la abrió 2 veces · última vez hace 3 h", or that she hasn't yet. Null for drafts and
   * void documents, which no client can open.
   */
  fun seenLine(customerName: String, kind: DocKind, status: DocStatus, viewCount: Int, lastViewedAt: String?, w: Words, now: Instant = Instant.now()): String? {
    if (status == DocStatus.DRAFT || status == DocStatus.VOID) return null
    val first = firstName(customerName)
    val who = if (first.isEmpty()) w("El cliente", "The client") else first
    val pron = if (kind == DocKind.INVOICE) "la" else "lo"
    if (viewCount <= 0) {
      return w("$who todavía no $pron ha abierto. Te aviso cuando $pron abra.", "$who hasn't opened it yet. I'll tell you when they do.")
    }
    val times = w(if (viewCount == 1) "1 vez" else "$viewCount veces", if (viewCount == 1) "once" else "$viewCount times")
    val ago = if (lastViewedAt == null) "" else Dates.ago(lastViewedAt, w.lang, now)
    val last = if (ago.isEmpty()) "" else w(" · última vez $ago", " · last time $ago")
    return w("$who $pron abrió $times$last", "$who opened it $times$last")
  }

  fun hasBeenSeen(viewCount: Int): Boolean = viewCount > 0

  // MARK: The line under the amount

  /** Where the document stands, in one line: when it's due, that it's late, when it was paid. */
  fun standing(
    kind: DocKind,
    status: DocStatus,
    dueDate: String,
    paidAt: String?,
    paidVia: String?,
    acceptedAt: String?,
    lateFeeCents: Int,
    today: String,
    w: Words,
  ): String {
    val f = kind == DocKind.INVOICE
    fun day(iso: String?): String? {
      if (iso == null || Dates.day(iso) == null) return null
      return Dates.long(iso, w.lang)
    }
    return when (status) {
      DocStatus.DRAFT -> w("Borrador · todavía no se ha enviado", "Draft · not sent yet")
      DocStatus.VOID -> w(if (f) "Anulada" else "Anulado", "Void")
      DocStatus.PAID -> {
        val online = paidVia == "online"
        val d = day(paidAt)
        if (d == null) {
          if (online) w("Pagada en línea", "Paid online") else w("Pagada", "Paid")
        } else {
          if (online) w("Pagada en línea el $d", "Paid online on $d") else w("Pagada el $d", "Paid on $d")
        }
      }
      DocStatus.ACCEPTED -> {
        val d = day(acceptedAt)
        if (d == null) w(if (f) "Aceptada" else "Aceptado", "Accepted")
        else w("${if (f) "Aceptada" else "Aceptado"} el $d", "Accepted on $d")
      }
      DocStatus.SENT -> {
        val d = day(dueDate) ?: dueDate
        if (!f) {
          w("Válido hasta el $d", "Valid until $d")
        } else if (!isOverdue(kind, status, dueDate, today)) {
          w("Vence el $d", "Due $d")
        } else {
          val fee = Money.format(lateFeeCents, w.lang)
          val late = if (lateFeeCents > 0) w(" · incluye $fee de recargo", " · includes a $fee late fee") else ""
          w("Venció el $d$late", "Was due $d$late")
        }
      }
    }
  }

  /** The big number on a document's page: what is owed today while it's open, its total otherwise. */
  fun headlineCents(kind: DocKind, status: DocStatus, totalCents: Int, amountDueCents: Int): Int =
    if (kind == DocKind.INVOICE && (status == DocStatus.SENT || status == DocStatus.DRAFT)) maxOf(amountDueCents, totalCents) else totalCents

  // MARK: The document's own wording (lib/document-text.ts), in the document's language

  /** "Recargo de $25.00 si se paga más de 5 días después del vencimiento." Empty when there is no late fee. */
  fun lateFeeTerms(fee: LateFee, kind: DocKind, lang: Lang): String {
    if (kind != DocKind.INVOICE) return ""
    val w = Words(lang)
    return when (fee) {
      is LateFee.None -> ""
      is LateFee.Flat -> {
        val amount = Money.format(fee.amountCents, lang)
        val days = fee.graceDays
        if (days > 0) {
          w("Recargo de $amount si se paga más de $days días después del vencimiento.", "A $amount late fee applies if paid more than $days days after the due date.")
        } else {
          w("Recargo de $amount si se paga después del vencimiento.", "A $amount late fee applies if paid after the due date.")
        }
      }
      is LateFee.Percent -> {
        val pct = number(fee.percent)
        val days = fee.graceDays
        if (days > 0) {
          w("Recargo de $pct% al mes si se paga más de $days días después del vencimiento.", "A late fee of $pct% per month applies if paid more than $days days after the due date.")
        } else {
          w("Recargo de $pct% al mes si se paga después del vencimiento.", "A late fee of $pct% per month applies if paid after the due date.")
        }
      }
    }
  }

  /** One line per way to pay that is switched on, in the web's order. */
  fun paymentLines(p: PaymentMethods, lang: Lang): List<String> {
    val w = Words(lang)
    val lines = mutableListOf<String>()
    val zelle = p.zelle
    if (zelle != null && zelle.enabled) lines.add("Zelle: ${zelle.handle}")
    val venmo = p.venmo
    if (venmo != null && venmo.enabled) lines.add("Venmo: ${venmo.handle}")
    val check = p.check
    if (check != null && check.enabled) lines.add(w("Cheque — a nombre de: ${check.payableTo}", "Check — payable to: ${check.payableTo}"))
    val bank = p.bank
    if (bank != null && bank.enabled) lines.add(w("Depósito, ACH o transferencia (wire): ${bank.details}", "Deposit, ACH or wire transfer: ${bank.details}"))
    val card = p.card
    if (card != null && card.enabled) lines.add(w("Tarjeta de crédito (enlace de pago): ${card.link}", "Credit card (payment link): ${card.link}"))
    if (p.cash?.enabled == true) lines.add(w("Efectivo", "Cash"))
    val other = p.other
    if (other != null && other.enabled && other.text.isNotEmpty()) lines.add(other.text)
    return lines
  }

  /** Address, phone, email, website: whichever the business filled in. */
  fun businessLines(b: Business): List<String> =
    listOf(b.address, if (b.phone.isEmpty()) "" else Phone.pretty(b.phone), b.email, b.website).filter { it.isNotEmpty() }

  /** "2 × $450.00" under a line. */
  fun quantityLine(quantity: Double, unitPriceCents: Int, lang: Lang): String =
    "${number(quantity)} × ${Money.format(unitPriceCents, lang)}"

  /** "Impuesto (6% MD)". */
  fun taxLabel(rate: Double, state: String, lang: Lang): String {
    val w = Words(lang)
    val where = if (state.isEmpty()) "" else " $state"
    return "${w("Impuesto", "Tax")} (${number(rate)}%$where)"
  }

  /** 2 → "2", 1.5 → "1.5", 6.25 → "6.25". */
  fun number(value: Double): String {
    if (value == Math.floor(value) && !value.isInfinite()) return value.toLong().toString()
    var s = String.format(Locale.US, "%.2f", value)
    while (s.endsWith("0")) s = s.dropLast(1)
    return s
  }

  // MARK: People

  /** "MR" from "María Rodríguez"; "?" when there is no name. */
  fun initials(name: String): String {
    val parts = name.split(' ', '\n', '\t').filter { it.isNotEmpty() }.take(2)
    val letters = parts.joinToString("") { it.take(1).uppercase(Locale.ROOT) }
    return if (letters.isEmpty()) "?" else letters
  }

  fun firstName(name: String): String = name.split(' ').firstOrNull { it.isNotEmpty() } ?: ""

  /** "1 proyecto · 3 facturas y estimados"; a part with nothing in it is left out. */
  fun clientCounts(projects: Int, documents: Int, w: Words): String {
    val parts = mutableListOf<String>()
    if (projects > 0) parts.add("$projects " + w(if (projects == 1) "proyecto" else "proyectos", if (projects == 1) "project" else "projects"))
    if (documents > 0) {
      parts.add("$documents " + w(if (documents == 1) "factura o estimado" else "facturas y estimados", if (documents == 1) "invoice or estimate" else "invoices and estimates"))
    }
    return parts.joinToString(" · ")
  }

  /** Clients whose name, company, phone or email has every word of the search. */
  fun search(clients: List<ClientCard>, query: String): List<ClientCard> {
    val words = fold(query).split(' ').filter { it.isNotEmpty() }
    if (words.isEmpty()) return clients
    val digits = query.filter { it.isDigit() }
    return clients.filter { c ->
      val hay = fold("${c.name} ${c.company} ${c.email}")
      if (words.all { hay.contains(it) }) {
        true
      } else {
        digits.length >= 3 && c.phone.filter { it.isDigit() }.contains(digits)
      }
    }
  }

  private val marks = Regex("\\p{Mn}+")

  /** Lower case, no accents: "María" matches "maria". */
  fun fold(text: String): String =
    Normalizer.normalize(text, Normalizer.Form.NFD).replace(marks, "").lowercase(Locale.ROOT)

  // MARK: More

  /** "Dueño" or "Equipo". */
  fun roleName(owner: Boolean, w: Words): String = if (owner) w("Dueño", "Owner") else w("Equipo", "Team")

  /** "Te quedan 11 días de prueba"; null when the account isn't on a trial. */
  fun trialLine(daysLeft: Int?, w: Words): String? {
    val d = daysLeft ?: return null
    // The server rounds what is left up to whole days (lib/plans.ts), so the last day reads 1 and
    // zero only comes once the trial is over.
    if (d <= 0) return w("Tu prueba terminó", "Your trial has ended")
    return w(if (d == 1) "Te queda 1 día de prueba" else "Te quedan $d días de prueba", if (d == 1) "1 day left in your trial" else "$d days left in your trial")
  }

  /** "7 de 20 facturas este mes"; null when the plan has no limit. */
  fun usageLine(used: Int, limit: Int?, w: Words): String? {
    if (limit == null || limit <= 0) return null
    return w("$used de $limit facturas este mes", "$used of $limit invoices this month")
  }

  /** How full the month is, 0 to 1. */
  fun usageFraction(used: Int, limit: Int?): Double {
    if (limit == null || limit <= 0) return 0.0
    return minOf(1.0, maxOf(0.0, used.toDouble() / limit.toDouble()))
  }

  // MARK: Chat

  /**
   * The first `upTo` words of an answer, exactly as written (spaces and line breaks kept), for
   * showing it word by word.
   */
  fun words(text: String, upTo: Int): String {
    if (upTo <= 0) return ""
    var seen = 0
    var inWord = false
    var end = 0
    for (i in text.indices) {
      val space = text[i].isWhitespace()
      if (!space && !inWord) {
        if (seen == upTo) return text.substring(0, end)
        seen += 1
        inWord = true
      } else if (space && inWord) {
        inWord = false
      }
      if (!space) end = i + 1
    }
    return text
  }

  fun wordCount(text: String): Int {
    var count = 0
    var inWord = false
    for (ch in text) {
      val space = ch.isWhitespace()
      if (!space && !inWord) count += 1
      inWord = !space
    }
    return count
  }

  /** The most Loro reads in one question. */
  const val CHAT_LIMIT = 2000

  /** What may be sent: trimmed, at most 2,000 characters; null when there is nothing to send. */
  fun question(text: String): String? {
    val t = text.trim()
    return if (t.isEmpty()) null else t.take(CHAT_LIMIT)
  }

  /** The sentence for a failed chat (components/LoroChat.tsx). */
  fun chatError(error: Throwable, w: Words): String {
    val e = error as? ApiError ?: return w.message("loro_failed")
    if (e.code == "bad_messages") return w("Escribe tu pregunta primero.", "Type your question first.")
    if (e.planBlock || e.code == "ai_setup" || e.code == "ai_key" || e.code == "offline") return w.error(e)
    return w.message("loro_failed")
  }
}
