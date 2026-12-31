package com.loroai.app.create

import com.loroai.app.data.Answer
import com.loroai.app.data.DocKind
import com.loroai.app.data.Lang
import com.loroai.app.data.LateFee
import com.loroai.app.data.Money
import com.loroai.app.data.PaymentMethods
import com.loroai.app.data.PriceDraft
import com.loroai.app.data.PriceSource
import com.loroai.app.data.PriceUnit
import com.loroai.app.data.Words
import kotlin.math.abs
import kotlin.math.roundToLong

// Every rule of making a document, as plain functions with no state and no server, so each one can
// be checked on its own (app/src/test/…/create). Ported from the iPhone app
// (native/Sources/LoroCreate/CreateRules.swift and SavePrice.swift), which ported the web app:
// components/Creator.tsx, lib/voice.ts, components/useVoice.ts, lib/money.ts, lib/validate.ts and
// lib/error-text.ts. Where the web does something, this does the same thing on the same input.

/** A US state (or DC, Puerto Rico) to pick from. */
data class UsState(val code: String, val name: String)

/** Where a line's "Guardar como mi precio" stands. */
data class PriceSave(
  val state: State,
  /** What was sent. The line shows the state only while it still says the same. */
  val draft: PriceDraft,
) {
  sealed class State {
    data object Saving : State()
    data object Saved : State()
    /** It didn't save; `why` is the sentence to show under the line. */
    data class Failed(val why: String) : State()
  }
}

object CreateRules {
  // MARK: Choices

  /** When an invoice is due, in days. An estimate offers the same without 0. */
  val dueChoices: List<Int> = listOf(0, 7, 15, 30)
  val reminderChoices: List<Int> = listOf(0, 3, 7, 14, 30)
  const val maxItems: Int = 50
  /** $1,000,000 a unit. */
  const val maxPriceCents: Int = 100_000_000
  const val maxQuantity: Double = 100_000.0
  const val maxLateFeeCents: Int = 1_000_000
  /** How many lines Loro reads out before saying "y N más". */
  const val maxSpokenItems: Int = 4

  val states: List<UsState> = listOf(
    UsState("AL", "Alabama"), UsState("AK", "Alaska"), UsState("AZ", "Arizona"), UsState("AR", "Arkansas"), UsState("CA", "California"),
    UsState("CO", "Colorado"), UsState("CT", "Connecticut"), UsState("DE", "Delaware"), UsState("DC", "District of Columbia"),
    UsState("FL", "Florida"), UsState("GA", "Georgia"), UsState("HI", "Hawaii"), UsState("ID", "Idaho"), UsState("IL", "Illinois"),
    UsState("IN", "Indiana"), UsState("IA", "Iowa"), UsState("KS", "Kansas"), UsState("KY", "Kentucky"), UsState("LA", "Louisiana"),
    UsState("ME", "Maine"), UsState("MD", "Maryland"), UsState("MA", "Massachusetts"), UsState("MI", "Michigan"), UsState("MN", "Minnesota"),
    UsState("MS", "Mississippi"), UsState("MO", "Missouri"), UsState("MT", "Montana"), UsState("NE", "Nebraska"), UsState("NV", "Nevada"),
    UsState("NH", "New Hampshire"), UsState("NJ", "New Jersey"), UsState("NM", "New Mexico"), UsState("NY", "New York"),
    UsState("NC", "North Carolina"), UsState("ND", "North Dakota"), UsState("OH", "Ohio"), UsState("OK", "Oklahoma"), UsState("OR", "Oregon"),
    UsState("PA", "Pennsylvania"), UsState("PR", "Puerto Rico"), UsState("RI", "Rhode Island"), UsState("SC", "South Carolina"),
    UsState("SD", "South Dakota"), UsState("TN", "Tennessee"), UsState("TX", "Texas"), UsState("UT", "Utah"), UsState("VT", "Vermont"),
    UsState("VA", "Virginia"), UsState("WA", "Washington"), UsState("WV", "West Virginia"), UsState("WI", "Wisconsin"), UsState("WY", "Wyoming"),
  )

  fun stateName(code: String): String? = states.firstOrNull { it.code == code }?.name

  // MARK: The words that came in

  /** Without the white space around it. */
  fun trimmed(s: String): String = s.trim()

  /** The longest a job's address may be (the server's limit). */
  const val MAX_ADDRESS = 300

  /**
   * A job's address the way the server keeps it: one line, single spaces, no control characters,
   * at most `MAX_ADDRESS` characters (lib/validate.ts `cleanAddress`).
   */
  fun address(s: String): String =
    s.map { ch -> if (ch.isISOControl() || ch == '\u2028' || ch == '\u2029') ' ' else ch }
      .joinToString("")
      .replace(Regex("\\s+"), " ")
      .trim()
      .take(MAX_ADDRESS)
      .trim()

  /** How many words were said or typed (split on any white space). */
  fun wordCount(text: String): Int {
    var count = 0
    var inWord = false
    for (ch in text) {
      if (ch.isWhitespace()) {
        inWord = false
      } else if (!inWord) {
        inWord = true
        count += 1
      }
    }
    return count
  }

  /**
   * Not enough to send to Loro. Spoken: fewer than three words. Typed: fewer than three characters
   * (the web's send button), because someone typing "Juan $200" meant it.
   */
  fun tooLittle(text: String, spoken: Boolean): Boolean = if (spoken) wordCount(text) < 3 else trimmed(text).length < 3

  /** What Loro says out loud when there's too little. */
  fun tooLittleSpoken(text: String, lang: Lang): String {
    val w = Words(lang)
    return if (wordCount(text) > 0) {
      w("Necesito un poco más. Dime el cliente, el trabajo y el precio.", "I need a bit more. Tell me the client, the job and the price.")
    } else {
      w("No te escuché. Toca el círculo y dime el cliente, el trabajo y el precio.", "I didn't hear you. Tap the circle and tell me the client, the job and the price.")
    }
  }

  /** The same, as a line on screen. */
  fun tooLittleOnScreen(text: String, lang: Lang): String {
    val w = Words(lang)
    val said = trimmed(text)
    return if (wordCount(said) > 0) {
      w(
        "Solo escuché «${said}». Dime el cliente, el trabajo y el precio: «Factura para Juan, pinté la cocina, \$2,200».",
        "I only heard “${said}”. Tell me the client, the job and the price: “Invoice for Juan, painted the kitchen, \$2,200.”",
      )
    } else {
      w("No escuché nada. Toca el círculo y dime el trabajo.", "I didn't hear anything. Tap the circle and tell me the job.")
    }
  }

  /** Something short with no client and no price ("Hola") isn't a job. Spoken input only. */
  fun notAJob(customerName: String, unitPrices: List<Int>, transcript: String): Boolean =
    customerName.isEmpty() && unitPrices.all { it == 0 } && wordCount(transcript) < 8

  fun notAJobSpoken(lang: Lang): String =
    Words(lang)("No escuché un trabajo. Dime el cliente, el trabajo y el precio.", "I didn't hear a job. Tell me the client, the job and the price.")

  fun notAJobOnScreen(text: String, lang: Lang): String {
    val said = trimmed(text)
    return Words(lang)(
      "No escuché un trabajo en «${said}». Dime el cliente, el trabajo y el precio: «Factura para Juan, pinté la cocina, \$2,200».",
      "I didn't hear a job in “${said}”. Tell me the client, the job and the price: “Invoice for Juan, painted the kitchen, \$2,200.”",
    )
  }

  /** What Loro says out loud when the first pass failed, in the voice conversation. */
  fun voiceFailure(lang: Lang): String =
    Words(lang)("No te entendí. Dímelo otra vez con cada cosa y su precio.", "I didn't get that. Say it again with each thing and its price.")

  private val notLetters = Regex("[^\\p{L}]+")
  private val docWords = setOf("factura", "invoice", "estimado", "estimate", "presupuesto", "cotización", "cotizacion", "quote")

  /**
   * Words that are very likely a job (an amount, the word invoice or estimate, or a long sentence).
   * The voice conversation uses it for one thing: whether Loro says "on it" right away. What the
   * words mean is the server's reading (lib/voice-turn.ts `likelyJob`).
   */
  fun likelyJob(said: String): Boolean {
    val t = said.lowercase()
    if (t.any { it.isDigit() }) return true
    val words = t.split(notLetters).filter { it.isNotEmpty() }
    return words.any { it in docWords } || words.size >= 8
  }

  /**
   * How Loro asks a follow-up question out loud. In the voice conversation the first one starts
   * with "Bien."; on the typed screen it starts with the screen's title.
   */
  fun spokenQuestion(question: String, index: Int, conversation: Boolean, lang: Lang): String {
    if (index != 0) return question
    return if (conversation) "${Words(lang)("Bien.", "Got it.")} $question" else "${CreateText(lang).detailsTitle}. $question"
  }

  /** The answers worth a second pass: only the ones that were answered, at most three. */
  fun answered(answers: List<Answer>): List<Answer> =
    answers.map { Answer(question = trimmed(it.question), answer = trimmed(it.answer)) }
      .filter { it.question.isNotEmpty() && it.answer.isNotEmpty() }
      .take(3)

  // MARK: Numbers as people type them

  private val moneyShape = Regex("^[0-9]+(\\.[0-9]{1,2})?\$")

  /**
   * "2,200.50" / "$2200" / "2200" → cents. Null for anything that isn't a plain amount
   * (lib/money.ts `parseMoney`). Cents are an `Int` here: an amount too big for one comes back as
   * `Int.MAX_VALUE`, which every check then refuses as over the limit.
   */
  fun parseMoney(text: String): Int? {
    val cleaned = trimmed(text).filter { !(it == '$' || it == ',' || it.isWhitespace()) }
    if (!moneyShape.matches(cleaned)) return null
    val parts = cleaned.split(".")
    if (parts[0].length > 15) return null
    val whole = parts[0].toLongOrNull() ?: return null
    var cents = 0L
    if (parts.size > 1) {
      val digits = if (parts[1].length == 1) parts[1] + "0" else parts[1]
      cents = digits.toLongOrNull() ?: 0L
    }
    return clampCents(whole * 100 + cents)
  }

  private fun clampCents(value: Long): Int = if (value > Int.MAX_VALUE) Int.MAX_VALUE else if (value < Int.MIN_VALUE) Int.MIN_VALUE else value.toInt()

  private val numberShape = Regex("^[+-]?([0-9]+\\.?[0-9]*|\\.[0-9]+)([eE][+-]?[0-9]+)?\$")

  /** A typed number the way JavaScript's `Number()` reads it: "" is 0, "2.5" is 2.5, "dos" is null (NaN). */
  fun number(text: String): Double? {
    val s = trimmed(text)
    if (s.isEmpty()) return 0.0
    if (!numberShape.matches(s)) return null
    return s.removeSuffix(".").toDoubleOrNull()
  }

  /** A number as text, the way JavaScript prints it: 2 → "2", 2.5 → "2.5". */
  fun numberText(value: Double): String {
    if (value == Math.rint(value) && abs(value) < 1e15) return value.toLong().toString()
    return value.toString()
  }

  /** The text for a price field: "2200" or "49.50". */
  fun priceText(cents: Int): String = Money.fieldText(cents)

  /**
   * Subtotal, tax and total the way `Money.totals` adds them (rounded once per line, once for
   * tax), counted in 64 bits and held at the most an `Int` of cents can show, so a huge line
   * never turns into a negative number on screen. The server works out the real totals.
   */
  fun totals(lines: List<Pair<Double, Int>>, taxRate: Double): Money.Totals {
    var subtotal = 0L
    for ((quantity, unitPriceCents) in lines) subtotal += (quantity * unitPriceCents).roundToLong()
    val tax = (subtotal * taxRate / 100).roundToLong()
    return Money.Totals(clampCents(subtotal), clampCents(tax), clampCents(subtotal + tax))
  }

  /** One line's amount, held the same way. */
  fun lineTotal(quantity: Double, unitPriceCents: Int): Int = clampCents((quantity * unitPriceCents).roundToLong())

  // MARK: What Loro says

  /** Money as it should be heard: no ".00" for whole dollars (lib/voice.ts `spokenMoney`). */
  fun spokenMoney(cents: Int, lang: Lang): String = Money.format(cents, lang, whole = true)

  data class SpokenItem(val description: String, val quantity: Double, val unitPriceCents: Int, val suggested: Boolean)

  /**
   * What Loro says after he understood a request. Every amount comes from the items on screen,
   * never from anything the model wrote as text (lib/voice.ts `spokenSummary`).
   */
  fun spokenSummary(lang: Lang, kind: DocKind, customerName: String, items: List<SpokenItem>, totalCents: Int, questions: List<String> = emptyList()): String {
    val es = lang == Lang.ES
    val doc = if (kind == DocKind.INVOICE) (if (es) "factura" else "invoice") else (if (es) "estimado" else "estimate")
    val who = if (customerName.isEmpty()) "" else if (es) " para $customerName" else " for $customerName"
    val lines = items.take(maxSpokenItems).map { i ->
      val qty = if (i.quantity != 1.0) "${numberText(i.quantity)} × " else ""
      val note = if (i.suggested) (if (es) ", precio sugerido" else ", suggested price") else ""
      "${i.description}, ${qty}${spokenMoney(i.unitPriceCents, lang)}${note}"
    }.toMutableList()
    val more = items.size - lines.size
    if (more > 0) lines.add(if (es) "y $more más" else "and $more more")
    val article = if (es) (if (kind == DocKind.INVOICE) "Una" else "Un") else "An"
    val parts = mutableListOf(
      "${if (es) "Listo" else "Done"}. $article ${doc}${who}: ${lines.joinToString("; ")}.",
      "Total: ${spokenMoney(totalCents, lang)}.",
    )
    if (items.any { it.suggested }) {
      parts.add(if (es) "Revisa los precios sugeridos antes de seguir." else "Check the suggested prices before you continue.")
    }
    parts.addAll(questions)
    return parts.joinToString(" ")
  }

  private val whiteSpace = Regex("\\s+")
  private val sentenceShape = Regex("[^.!?…]+[.!?…]+[\"»”)]*\\s*|[^.!?…]+\$")

  /** A reply this short (in characters) is one request to the voice and one piece of sound. */
  const val ONE_BREATH = 170

  /**
   * What Loro says, in pieces he can start on quickly: sentence by sentence, with very short ones
   * joined to the next so it never sounds choppy (components/useVoice.ts `speakPieces`). One
   * `speak` call per piece, all asked for at once, played in order.
   */
  fun speakPieces(text: String): List<String> {
    val flat = trimmed(text.replace(whiteSpace, " "))
    val sentences = sentenceShape.findAll(flat).map { trimmed(it.value) }.filter { it.isNotEmpty() }.toList()
    // Something short is said in one breath: cut in pieces, each sentence starts cold and it sounds read.
    if (flat.isNotEmpty() && flat.length <= ONE_BREATH) return listOf(flat)
    val out = mutableListOf<String>()
    for (s in sentences) {
      val last = out.lastOrNull()
      if (last != null && (last.length < 25 || (out.size > 1 && last.length + s.length < 160))) {
        out[out.size - 1] = "$last $s"
      } else {
        out.add(s)
      }
    }
    return if (out.isEmpty()) listOf(text) else out
  }

  // MARK: The server's checks, in the person's language (lib/error-text.ts)

  private class Wording(val pattern: Regex, val say: (MatchResult) -> String)

  private fun exact(english: String, spanish: String): Wording = Wording(Regex(Regex.escape(english))) { spanish }

  private val spanish: List<Wording> = listOf(
    exact("The customer needs a name.", "Falta el nombre del cliente."),
    exact("That email doesn't look right.", "Ese correo no se ve bien."),
    exact("Use a 10-digit US cell number.", "Usa un celular de 10 dígitos."),
    exact("Your business needs a name.", "Tu negocio necesita un nombre."),
    exact("Use a 10-digit US phone number.", "Usa un teléfono de 10 dígitos."),
    exact("Add at least one item.", "Agrega por lo menos un concepto."),
    Wording(Regex("(\\d+) items at most\\.")) { m -> "Máximo ${m.groupValues[1]} conceptos." },
    exact("Every item needs a description.", "Cada concepto necesita una descripción."),
    exact("Quantity must be more than 0.", "La cantidad tiene que ser mayor que 0."),
    exact("The price isn't a valid amount.", "Ese precio no es una cantidad válida."),
    Wording(Regex("Confirm the suggested price for \"(.*)\"\\.")) { m -> "Confirma el precio sugerido de «${m.groupValues[1]}»." },
    exact("Enter the late fee amount.", "Escribe el monto del cargo por atraso."),
    exact("Grace days must be 0 to 90.", "Los días de gracia van de 0 a 90."),
    exact("The monthly percent must be between 0 and 10.", "El porcentaje mensual va de 0 a 10."),
    exact("Fill in who checks are payable to.", "Escribe a nombre de quién van los cheques."),
    exact("Fill in your Zelle email or phone.", "Escribe tu correo o teléfono de Zelle."),
    exact("Fill in your Venmo username.", "Escribe tu usuario de Venmo."),
    exact("Fill in your bank details.", "Escribe los datos de tu banco."),
    exact("Fill in your payment link.", "Escribe tu enlace de pago."),
    exact("Fill in the payment instructions.", "Escribe las instrucciones de pago."),
    exact("The payment link must start with https://", "El enlace de pago tiene que empezar con https://"),
    exact("Choose at least one way to get paid.", "Escoge por lo menos una forma de pago."),
    exact("Pick a state from the list.", "Escoge un estado de la lista."),
    exact("Enter a tax rate between 0 and 30%.", "El impuesto va de 0 a 30%."),
    exact("Choose when it's due.", "Escoge cuándo vence."),
    exact("Choose how often to remind.", "Escoge cada cuánto recordar."),
    exact("Pick your trade from the list.", "Escoge tu oficio de la lista."),
    exact("Pick the state where you work.", "Escoge el estado donde trabajas."),
    exact("The tax rate must be between 0 and 30%.", "El impuesto va de 0 a 30%."),
    exact("Pick when invoices are due.", "Escoge cuándo vencen las facturas."),
    exact("Pick how often to remind.", "Escoge cada cuánto recordar."),
    exact("Pick your country.", "Escoge tu país."),
    exact("Pick a voice.", "Escoge una voz."),
    exact("Pick a language.", "Escoge un idioma."),
    exact("Pick how your business is registered.", "Escoge cómo está registrado tu negocio."),
    exact("Say whether you have an EIN.", "Dinos si tienes EIN."),
  )

  /** How many of the server's messages have a Spanish wording here (the web has 36). */
  val spanishEntries: Int get() = spanish.size

  private val fieldPrefix = Regex("^[A-Za-z0-9_.]+: ")

  /**
   * "field: English message" from a 400 → the sentence to show. English: the message without its
   * field. Spanish: its wording from the table; anything unknown comes back as it was.
   */
  fun errorText(error: String, lang: Lang): String {
    val msg = error.replaceFirst(fieldPrefix, "")
    if (lang != Lang.ES) return msg
    for (wording in spanish) {
      val m = wording.pattern.matchEntire(msg)
      if (m != null) return wording.say(m)
    }
    return msg
  }

  // MARK: The server's checks, run here first (lib/validate.ts `validateDraft`)

  private val emailShape = Regex("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+\$")
  private val httpsLink = Regex("^https://\\S+\$")

  fun emailLooksRight(email: String): Boolean = emailShape.containsMatchIn(email)

  /** US numbers only: 10 digits, or 11 starting with 1 → "+1XXXXXXXXXX". "" for empty, null if invalid. */
  fun normalizePhone(raw: String): String? {
    val digits = raw.filter { it in '0'..'9' }
    if (digits.isEmpty()) return ""
    if (digits.length == 10) return "+1$digits"
    if (digits.length == 11 && digits.startsWith("1")) return "+$digits"
    return null
  }

  /**
   * Everything the server would refuse about this draft, in the server's own words
   * ("field: English message"), in the server's order. Empty means it can be saved.
   */
  fun validate(d: CreateDraft): List<String> {
    val errors = mutableListOf<String>()
    // customer
    if (trimmed(d.customer.name).isEmpty()) errors.add("customer.name: The customer needs a name.")
    val email = trimmed(d.customer.email).lowercase()
    if (email.isNotEmpty() && !emailLooksRight(email)) errors.add("customer.email: That email doesn't look right.")
    if (normalizePhone(trimmed(d.customer.phone).take(40)) == null) errors.add("customer.phone: Use a 10-digit US cell number.")
    // business
    if (trimmed(d.business.name).isEmpty()) errors.add("business.name: Your business needs a name.")
    val bEmail = trimmed(d.business.email).lowercase()
    if (bEmail.isNotEmpty() && !emailLooksRight(bEmail)) errors.add("business.email: That email doesn't look right.")
    if (normalizePhone(trimmed(d.business.phone).take(40)) == null) errors.add("business.phone: Use a 10-digit US phone number.")
    // items
    if (d.lines.isEmpty()) errors.add("items: Add at least one item.")
    if (d.lines.size > maxItems) errors.add("items: $maxItems items at most.")
    d.lines.take(maxItems).forEachIndexed { i, line ->
      val description = trimmed(line.description).take(200)
      if (description.isEmpty()) errors.add("items.$i: Every item needs a description.")
      val q = line.quantityValue
      if (!(q != null && q > 0 && q <= maxQuantity)) errors.add("items.$i: Quantity must be more than 0.")
      val c = line.cents
      if (!(c != null && c >= 0 && c <= maxPriceCents)) errors.add("items.$i: The price isn't a valid amount.")
      if (line.source == PriceSource.SUGGESTED && !line.confirmed) errors.add("items.$i: Confirm the suggested price for \"$description\".")
    }
    // state, tax, dates
    val state = trimmed(d.state).take(2).uppercase()
    if (state.isNotEmpty() && stateName(state) == null) errors.add("state: Pick a state from the list.")
    if (d.taxEnabled) {
      val r = number(d.taxRate)
      if (!(r != null && r > 0 && r <= 30)) errors.add("taxRate: Enter a tax rate between 0 and 30%.")
    }
    if (d.dueDays !in 0..120) errors.add("dueDays: Choose when it's due.")
    val reminder = if (d.kind == DocKind.INVOICE) d.reminderDays else 0
    if (reminder !in reminderChoices) errors.add("reminderDays: Choose how often to remind.")
    // late fee: an estimate isn't owed yet, so it carries none
    if (d.kind == DocKind.INVOICE) {
      val fee = d.lateFee
      when (fee) {
        is LateFee.None -> {}
        is LateFee.Flat -> {
          if (fee.amountCents <= 0 || fee.amountCents > maxLateFeeCents) errors.add("lateFee: Enter the late fee amount.")
          if (fee.graceDays !in 0..90) errors.add("lateFee: Grace days must be 0 to 90.")
        }
        is LateFee.Percent -> {
          if (!(fee.percent > 0 && fee.percent <= 10)) errors.add("lateFee: The monthly percent must be between 0 and 10.")
          if (fee.graceDays !in 0..90) errors.add("lateFee: Grace days must be 0 to 90.")
        }
      }
    }
    // payment
    val p = d.payment
    var any = false
    fun need(key: String, value: String, label: String): Boolean {
      any = true
      if (trimmed(value).isEmpty()) {
        errors.add("payment.$key: Fill in $label.")
        return false
      }
      return true
    }
    val check = p.check
    if (check != null && check.enabled) need("check", check.payableTo, "who checks are payable to")
    val zelle = p.zelle
    if (zelle != null && zelle.enabled) need("zelle", zelle.handle, "your Zelle email or phone")
    val venmo = p.venmo
    if (venmo != null && venmo.enabled) need("venmo", venmo.handle, "your Venmo username")
    val bank = p.bank
    if (bank != null && bank.enabled) need("bank", bank.details, "your bank details")
    if (p.cash?.enabled == true) any = true
    val card = p.card
    if (card != null && card.enabled) {
      if (need("card", card.link, "your payment link") && !httpsLink.containsMatchIn(trimmed(card.link))) {
        errors.add("payment.card: The payment link must start with https://")
      }
    }
    val other = p.other
    if (other != null && other.enabled) need("other", other.text, "the payment instructions")
    if (!any) errors.add("payment: Choose at least one way to get paid.")
    return errors
  }

  /** What still stops a draft from being saved, ready to show. */
  data class Problems(
    /** The server's own words: "field: English message". */
    val raw: List<String>,
    val lang: Lang,
  ) {
    val isEmpty: Boolean get() = raw.isEmpty()
    /** A suggested price is still waiting for a yes. */
    val unconfirmed: Boolean get() = raw.any { isConfirm(it) }

    /** The sentence for one field ("customer.email", "payment.zelle", "taxRate"…), if it has a problem. */
    fun sentence(field: String): String? = raw.firstOrNull { fieldOf(it) == field }?.let { CreateRules.errorText(it, lang) }

    /** The sentences for a field and everything under it ("payment" → payment, payment.zelle…). */
    fun sentencesUnder(field: String): List<String> =
      raw.filter { fieldOf(it) == field || fieldOf(it).startsWith("$field.") }.map { CreateRules.errorText(it, lang) }

    /** True when something in the details (not the client or the lines) needs fixing. */
    val inTerms: Boolean get() = raw.any { isTerm(it) }
    /** What needs fixing in the details. */
    val termsSentences: List<String> get() = raw.filter { isTerm(it) }.map { CreateRules.errorText(it, lang) }

    /**
     * Every problem as a sentence, in the order the page shows things: client, lines, details.
     * Unconfirmed prices are said once, the way the review screen says it.
     */
    val sentences: List<String>
      get() {
        val out = mutableListOf<String>()
        // sortedBy keeps the server's order inside each group.
        for (e in raw.sortedBy { rank(it) }) {
          val s = if (isConfirm(e)) CreateText(lang).confirmAll else CreateRules.errorText(e, lang)
          if (s !in out) out.add(s)
        }
        return out
      }

    /** The one reason to show beside the button. */
    val reason: String? get() = sentences.firstOrNull()

    private fun isConfirm(e: String): Boolean = e.contains(": Confirm the suggested price for ")

    private fun fieldOf(e: String): String {
      val i = e.indexOf(": ")
      return if (i >= 0) e.substring(0, i) else ""
    }

    private fun isTerm(e: String): Boolean = !fieldOf(e).startsWith("customer") && !fieldOf(e).startsWith("items")

    private fun rank(e: String): Int {
      val f = fieldOf(e)
      return if (f.startsWith("customer")) 0 else if (f.startsWith("items")) 1 else 2
    }
  }

  fun problems(d: CreateDraft, lang: Lang): Problems = Problems(validate(d), lang)

  /**
   * Something typed on a line that can't be right (not something simply still missing): the
   * sentence to show under it, or null.
   */
  fun lineProblem(line: CreateDraft.Line, lang: Lang): String? {
    if (trimmed(line.quantity).isNotEmpty() || !line.isBlank) {
      val q = line.quantityValue
      if (!(q != null && q > 0 && q <= maxQuantity)) return errorText("items: Quantity must be more than 0.", lang)
    }
    if (trimmed(line.price).isNotEmpty()) {
      val cents = line.cents ?: return errorText("items: The price isn't a valid amount.", lang)
      if (cents > maxPriceCents) return CreateText(lang).priceTooBig
    }
    return null
  }

  // MARK: The details, in plain words

  enum class TermKind { DUE, REMINDERS, TAX, LATE_FEE, PAY, LANGUAGE, NOTES }

  data class Term(val kind: TermKind, val text: String) {
    val id: String get() = kind.name
  }

  /** "Vence en 15 días", "Recordatorio cada 7 días", "Sin impuesto", "Zelle, efectivo"… */
  fun terms(d: CreateDraft, lang: Lang): List<Term> {
    val w = Words(lang)
    val out = mutableListOf<Term>()
    fun days(n: Int): String = w(if (n == 1) "1 día" else "$n días", if (n == 1) "1 day" else "$n days")
    if (d.kind == DocKind.INVOICE) {
      out.add(Term(TermKind.DUE, if (d.dueDays == 0) w("Vence al recibirla", "Due on receipt") else w("Vence en ${days(d.dueDays)}", "Due in ${days(d.dueDays)}")))
      out.add(
        Term(
          TermKind.REMINDERS,
          if (d.reminderDays == 0) w("Sin recordatorios", "No reminders") else w("Recordatorio cada ${days(d.reminderDays)}", "A reminder every ${days(d.reminderDays)}"),
        ),
      )
    } else {
      out.add(Term(TermKind.DUE, if (d.dueDays == 0) w("Vale solo el día de hoy", "Valid today only") else w("Vale por ${days(d.dueDays)}", "Valid for ${days(d.dueDays)}")))
    }
    if (d.taxEnabled) {
      val typed = number(d.taxRate)
      val rate = if (typed != null && typed > 0) numberText(typed) else null
      out.add(Term(TermKind.TAX, if (rate != null) w("Impuesto de ${rate}%", "${rate}% sales tax") else w("Impuesto: falta la tasa", "Sales tax: the rate is missing")))
    } else {
      out.add(Term(TermKind.TAX, w("Sin impuesto", "No sales tax")))
    }
    if (d.kind == DocKind.INVOICE) {
      val fee = d.lateFee
      when (fee) {
        is LateFee.None -> {}
        is LateFee.Flat -> {
          val amount = spokenMoney(fee.amountCents, lang)
          out.add(
            Term(
              TermKind.LATE_FEE,
              if (fee.graceDays > 0) {
                w("Recargo de $amount tras ${days(fee.graceDays)} de gracia", "$amount late fee after ${days(fee.graceDays)} of grace")
              } else {
                w("Recargo de $amount si pagan tarde", "$amount late fee if paid late")
              },
            ),
          )
        }
        is LateFee.Percent -> {
          val pct = numberText(fee.percent)
          out.add(
            Term(
              TermKind.LATE_FEE,
              if (fee.graceDays > 0) {
                w("Recargo de ${pct}% al mes tras ${days(fee.graceDays)} de gracia", "${pct}% a month late fee after ${days(fee.graceDays)} of grace")
              } else {
                w("Recargo de ${pct}% al mes si pagan tarde", "${pct}% a month late fee if paid late")
              },
            ),
          )
        }
      }
    }
    out.add(Term(TermKind.PAY, payLine(d.payment, lang)))
    if (d.docLang != lang) {
      out.add(Term(TermKind.LANGUAGE, if (d.docLang == Lang.EN) w("Documento en inglés", "Document in English") else w("Documento en español", "Document in Spanish")))
    }
    val notes = trimmed(d.notes)
    if (notes.isNotEmpty()) out.add(Term(TermKind.NOTES, "${CreateText(lang).notesShort}: $notes"))
    return out
  }

  /** The details on one line: "Vence en 15 días · Recordatorio cada 7 días · Sin impuesto · Zelle, efectivo". */
  fun termsLine(d: CreateDraft, lang: Lang): String =
    terms(d, lang).filter { it.kind != TermKind.NOTES }.joinToString(" · ") { it.text }

  /** The ways to get paid that are on, as a short list: "Zelle, efectivo". */
  fun payLine(p: PaymentMethods, lang: Lang): String {
    val w = Words(lang)
    val names = mutableListOf<String>()
    if (p.zelle?.enabled == true) names.add("Zelle")
    if (p.venmo?.enabled == true) names.add("Venmo")
    if (p.check?.enabled == true) names.add(w("cheque", "check"))
    if (p.bank?.enabled == true) names.add(w("depósito o transferencia", "bank transfer"))
    if (p.cash?.enabled == true) names.add(w("efectivo", "cash"))
    if (p.card?.enabled == true) names.add(w("tarjeta", "card"))
    if (p.other?.enabled == true) names.add(w("otra forma", "another way"))
    if (names.isEmpty()) return w("Falta cómo te pagan", "No way to get paid yet")
    val line = names.joinToString(", ")
    return line.take(1).uppercase() + line.drop(1)
  }

  // MARK: "Guardar como mi precio"

  /**
   * What "Guardar como mi precio" would save for a line; null when the line doesn't offer it.
   * Offered for a price that is his: one he said, one he typed, or a suggestion he confirmed —
   * with a description and an amount above zero. Not for a price that already came from his list
   * or his earlier documents (it's there already), nor for a suggestion he hasn't confirmed.
   */
  fun myPriceDraft(line: CreateDraft.Line): PriceDraft? {
    when (line.source) {
      PriceSource.CATALOG -> return null
      PriceSource.SUGGESTED -> if (!line.confirmed) return null
      PriceSource.SAID, PriceSource.TYPED -> {}
    }
    val name = trimmed(line.description)
    val cents = line.cents
    if (name.isEmpty() || cents == null || cents <= 0 || cents > maxPriceCents) return null
    // The review has no unit: it is saved as the price of the whole job.
    return PriceDraft(description = name, unit = PriceUnit.JOB, unitPriceCents = cents)
  }
}
