package com.loroai.app.create

import com.loroai.app.data.Answer
import com.loroai.app.data.DocKind
import com.loroai.app.data.Lang
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

// The rules of turning words into a saved document, held to the iPhone app's checks
// (native/Sources/LoroChecks/CreateChecks.swift, `createRuleChecks`), which use the web app's own
// tests (tests/voice.test.ts, tests/money.test.ts, tests/setup.test.ts): same inputs, same outputs.

class CreateRulesTest {
  private val r = CreateRules
  private val es = Lang.ES
  private val en = Lang.EN

  // Too little to send (Creator.tsx: the voice turn needs three words; the typed box three characters).
  @Test
  fun tooLittle() {
    assertEquals("words are split on any white space", 3, r.wordCount("  Factura   para\nJuan "))
    assertTrue("two spoken words are too little", r.tooLittle("Hola Loro", spoken = true))
    assertFalse("three spoken words go through", r.tooLittle("Factura para Juan", spoken = true))
    assertFalse("typed text only needs three characters", r.tooLittle("Juan \$200", spoken = false))
    assertTrue("two typed characters are too little", r.tooLittle(" ok ", spoken = false))
    assertEquals("some words: asks for more", "Necesito un poco más. Dime el cliente, el trabajo y el precio.", r.tooLittleSpoken("Hola", es))
    assertEquals("no words: didn't hear", "No te escuché. Toca el círculo y dime el cliente, el trabajo y el precio.", r.tooLittleSpoken("  ", es))
    assertEquals("asks for more in English", "I need a bit more. Tell me the client, the job and the price.", r.tooLittleSpoken("Hi", en))
    assertEquals(
      "on screen: only heard…",
      "Solo escuché «Hola Loro». Dime el cliente, el trabajo y el precio: «Factura para Juan, pinté la cocina, \$2,200».",
      r.tooLittleOnScreen(" Hola Loro ", es),
    )
    assertEquals("on screen: heard nothing", "No escuché nada. Toca el círculo y dime el trabajo.", r.tooLittleOnScreen("", es))
    assertEquals(
      "on screen, English",
      "I only heard “Hi”. Tell me the client, the job and the price: “Invoice for Juan, painted the kitchen, \$2,200.”",
      r.tooLittleOnScreen("Hi", en),
    )
  }

  // Not a job: no client, no price, fewer than eight words.
  @Test
  fun notAJob() {
    assertTrue("a greeting isn't a job", r.notAJob("", listOf(0), "Hola Loro cómo estás"))
    assertTrue("no items at all isn't a job", r.notAJob("", emptyList(), "uno dos tres"))
    assertFalse("a client makes it a job", r.notAJob("Juan", listOf(0), "Hola Loro cómo estás"))
    assertFalse("a price makes it a job", r.notAJob("", listOf(0, 5000), "pinté la cocina cincuenta"))
    assertFalse("eight words or more is taken as a job", r.notAJob("", listOf(0), "pinté la cocina y el baño de la casa grande"))
    assertEquals("what Loro says for no job", "No escuché un trabajo. Dime el cliente, el trabajo y el precio.", r.notAJobSpoken(es))
    assertTrue("what the screen says for no job", r.notAJobOnScreen("Hola Loro", es).startsWith("No escuché un trabajo en «Hola Loro»."))
    assertEquals("what Loro says when the first pass fails", "No te entendí. Dímelo otra vez con cada cosa y su precio.", r.voiceFailure(es))
  }

  // How questions are asked out loud.
  @Test
  fun questionsOutLoud() {
    assertEquals("the first spoken question starts with Bien.", "Bien. ¿Cuántas manos?", r.spokenQuestion("¿Cuántas manos?", index = 0, conversation = true, lang = es))
    assertEquals("…Got it. in English", "Got it. How many coats?", r.spokenQuestion("How many coats?", index = 0, conversation = true, lang = en))
    assertEquals("the typed screen reads its title first", "Unas preguntas rápidas. ¿Cuántas manos?", r.spokenQuestion("¿Cuántas manos?", index = 0, conversation = false, lang = es))
    assertEquals("later questions are read alone", "¿Y el techo?", r.spokenQuestion("¿Y el techo?", index = 1, conversation = true, lang = es))
    val given = r.answered(listOf(Answer("A", " dos "), Answer("B", "  "), Answer("C", "sí")))
    assertEquals("only answered questions go to the second pass", listOf(Answer("A", "dos"), Answer("C", "sí")), given)
    val many = r.answered(listOf(Answer("A", "1"), Answer("B", "2"), Answer("C", "3"), Answer("D", "4")))
    assertEquals("three answers at most", 3, many.size)
  }

  // tests/money.test.ts — "reads amounts the way people type them"
  @Test
  fun parseMoney() {
    assertEquals("parseMoney 2200", 220_000, r.parseMoney("2200"))
    assertEquals("parseMoney \$2,200.50", 220_050, r.parseMoney("\$2,200.50"))
    assertEquals("parseMoney 49.9", 4990, r.parseMoney(" 49.9 "))
    assertNull("parseMoney abc", r.parseMoney("abc"))
    assertNull("parseMoney 1.234", r.parseMoney("1.234"))
    assertNull("parseMoney empty", r.parseMoney(""))
    assertNull("parseMoney needs digits before the point", r.parseMoney(".5"))
    assertNull("parseMoney needs digits after the point", r.parseMoney("12."))
    assertEquals("parseMoney big amounts", 125_000_000, r.parseMoney("1250000.00"))
    assertEquals("parseMoney zero is an amount", 0, r.parseMoney("0"))
    // Cents are an Int on Android: an amount too big for one is held at the top, never wrapped.
    assertEquals("parseMoney: an amount too big for an Int of cents", Int.MAX_VALUE, r.parseMoney("999999999999"))
    assertNull("parseMoney: more than fifteen digits isn't an amount", r.parseMoney("1234567890123456"))
  }

  // Numbers the way JavaScript's Number() reads them (quantities, the tax rate).
  @Test
  fun numbers() {
    assertEquals("an empty number is 0", 0.0, r.number("")!!, 0.0)
    assertEquals("only spaces is 0", 0.0, r.number("  ")!!, 0.0)
    assertEquals(2.5, r.number("2.5")!!, 0.0)
    assertEquals(3.0, r.number(" 3 ")!!, 0.0)
    assertEquals(5.0, r.number("5.")!!, 0.0)
    assertEquals(0.5, r.number(".5")!!, 0.0)
    assertNull("not a number: dos", r.number("dos"))
    assertNull("not a number: 1,5", r.number("1,5"))
    assertNull("not a number: 2 3", r.number("2 3"))
    assertEquals("numbers print without a trailing .0", "2", r.numberText(2.0))
    assertEquals("2.5", r.numberText(2.5))
    assertEquals("8.875", r.numberText(8.875))
    assertEquals("price text for a field", "2200", r.priceText(220_000))
    assertEquals("49.50", r.priceText(4950))
  }

  // tests/voice.test.ts — "reads whole dollars without cents"
  @Test
  fun spokenMoney() {
    assertEquals("spokenMoney whole dollars", "\$2,200", r.spokenMoney(220_000, en))
    assertEquals("spokenMoney cents", "\$49.99", r.spokenMoney(4999, en))
    assertTrue("spokenMoney Spanish groups thousands", r.spokenMoney(220_000, es).contains("2,200"))
    assertFalse("spokenMoney Spanish has no .00", r.spokenMoney(220_000, es).contains(".00"))
  }

  // tests/voice.test.ts — "repeats the items with the exact amounts on screen"
  @Test
  fun spokenSummary() {
    val said = r.spokenSummary(
      lang = es, kind = DocKind.INVOICE, customerName = "Juan",
      items = listOf(
        CreateRules.SpokenItem("Pintar la cocina", 1.0, 220_000, false),
        CreateRules.SpokenItem("Materiales", 1.0, 35_000, false),
      ),
      totalCents = 255_000,
    )
    assertTrue("summary names the document and the client", said.contains("Una factura para Juan"))
    assertTrue("summary reads the first item", said.contains("Pintar la cocina, \$2,200"))
    assertTrue("summary reads the second item", said.contains("Materiales, \$350"))
    assertTrue("summary reads the total", said.contains("Total: \$2,550"))
    assertFalse("summary doesn't mention suggestions when there are none", said.contains("sugerido"))
    assertEquals("the whole Spanish summary", "Listo. Una factura para Juan: Pintar la cocina, \$2,200; Materiales, \$350. Total: \$2,550.", said)
  }

  // tests/voice.test.ts — "flags suggested prices, reads the assistant's questions, and shortens long lists"
  @Test
  fun spokenSummaryLongList() {
    val items = (0 until 6).map { CreateRules.SpokenItem("Cosa ${it + 1}", 2.0, 1000, it == 0) }
    val said = r.spokenSummary(lang = es, kind = DocKind.ESTIMATE, customerName = "", items = items, totalCents = 12_000, questions = listOf("¿Cuántas ventanas son?"))
    assertTrue("an estimate with no client", said.contains("Un estimado:"))
    assertTrue("quantity and the suggested note", said.contains("Cosa 1, 2 × \$10, precio sugerido"))
    assertTrue("long lists are shortened", said.contains("y 2 más"))
    assertFalse("the fifth item isn't read", said.contains("Cosa 5"))
    assertTrue("asks to check suggested prices", said.contains("Revisa los precios sugeridos"))
    assertTrue("ends with the question", said.endsWith("¿Cuántas ventanas son?"))
  }

  // tests/voice.test.ts — "speaks English when the app is in English"
  @Test
  fun spokenSummaryEnglish() {
    assertEquals(
      "the whole English summary",
      "Done. An invoice for Ana: Fix the fence, \$450.50. Total: \$450.50.",
      r.spokenSummary(lang = en, kind = DocKind.INVOICE, customerName = "Ana", items = listOf(CreateRules.SpokenItem("Fix the fence", 1.0, 45_050, false)), totalCents = 45_050),
    )
    assertEquals(
      "English estimate with a suggestion",
      "Done. An estimate: Tile, 2.5 × \$10, suggested price. Total: \$25. Check the suggested prices before you continue.",
      r.spokenSummary(lang = en, kind = DocKind.ESTIMATE, customerName = "", items = listOf(CreateRules.SpokenItem("Tile", 2.5, 1000, true)), totalCents = 2500),
    )
  }

  // tests/setup.test.ts — "Loro's voice in pieces"
  @Test
  fun speakPieces() {
    // Something short is one breath; a long one is cut so he can start on it quickly.
    val short = "Listo. Hice la factura F-0001 para Juan, por \$2,200. Te mandé el PDF. Dime uno para enviarla, dos para editarla."
    assertEquals("speakPieces says something short in one breath", listOf(short), r.speakPieces(short))
    assertTrue(
      "speakPieces cuts a long one",
      r.speakPieces("Listo. Hice la factura F-0001 para Juan Hernández Castellanos, por \$2,200 en total con todo incluido. Te mandé el PDF para que la revises con calma antes de enviarla. Dime uno para enviarla, dos para editarla o tres para cancelarla.").size >= 2,
    )
    assertEquals("speakPieces with one word", listOf("Hola"), r.speakPieces("Hola"))
    assertEquals("speakPieces keeps a short question with what follows", listOf("¿Para quién es? Dime el nombre."), r.speakPieces("¿Para quién es? Dime el nombre."))
    assertEquals("speakPieces flattens white space", listOf("Uno. Dos tres."), r.speakPieces("  Uno.\n\nDos  tres.  "))
    assertEquals("speakPieces with nothing", listOf(""), r.speakPieces(""))
    val long = "Esta es una frase bastante larga para empezar a hablar. " + "Y esta otra también es larga, de verdad que sí lo es. ".repeat(4)
    val pieces = r.speakPieces(long)
    assertTrue("speakPieces makes more than one piece", pieces.size >= 2)
    assertEquals("speakPieces loses nothing", long.trim(), pieces.joinToString(" "))
    assertTrue("speakPieces keeps later pieces short", pieces.drop(1).all { it.length < 220 })
  }

  // tests/setup.test.ts — "checks in Spanish", and the rest of lib/error-text.ts.
  @Test
  fun errorText() {
    assertEquals("errorText payment", "Escoge por lo menos una forma de pago.", r.errorText("payment: Choose at least one way to get paid.", es))
    assertEquals("errorText confirm", "Confirma el precio sugerido de «Pintura».", r.errorText("items.0: Confirm the suggested price for \"Pintura\".", es))
    assertEquals("errorText drops the field in English", "Choose at least one way to get paid.", r.errorText("payment: Choose at least one way to get paid.", en))
    assertEquals("errorText leaves unknown text as it is", "Something new.", r.errorText("weird: Something new.", es))
    assertEquals("all 36 Spanish wordings are here", 36, r.spanishEntries)
    val wordings = listOf(
      "customer.name: The customer needs a name." to "Falta el nombre del cliente.",
      "customer.email: That email doesn't look right." to "Ese correo no se ve bien.",
      "customer.phone: Use a 10-digit US cell number." to "Usa un celular de 10 dígitos.",
      "business.name: Your business needs a name." to "Tu negocio necesita un nombre.",
      "business.phone: Use a 10-digit US phone number." to "Usa un teléfono de 10 dígitos.",
      "items: Add at least one item." to "Agrega por lo menos un concepto.",
      "items: 50 items at most." to "Máximo 50 conceptos.",
      "items.3: Every item needs a description." to "Cada concepto necesita una descripción.",
      "items.3: Quantity must be more than 0." to "La cantidad tiene que ser mayor que 0.",
      "items.3: The price isn't a valid amount." to "Ese precio no es una cantidad válida.",
      "lateFee: Enter the late fee amount." to "Escribe el monto del cargo por atraso.",
      "lateFee: Grace days must be 0 to 90." to "Los días de gracia van de 0 a 90.",
      "lateFee: The monthly percent must be between 0 and 10." to "El porcentaje mensual va de 0 a 10.",
      "payment.check: Fill in who checks are payable to." to "Escribe a nombre de quién van los cheques.",
      "payment.zelle: Fill in your Zelle email or phone." to "Escribe tu correo o teléfono de Zelle.",
      "payment.venmo: Fill in your Venmo username." to "Escribe tu usuario de Venmo.",
      "payment.bank: Fill in your bank details." to "Escribe los datos de tu banco.",
      "payment.card: Fill in your payment link." to "Escribe tu enlace de pago.",
      "payment.other: Fill in the payment instructions." to "Escribe las instrucciones de pago.",
      "payment.card: The payment link must start with https://" to "El enlace de pago tiene que empezar con https://",
      "state: Pick a state from the list." to "Escoge un estado de la lista.",
      "taxRate: Enter a tax rate between 0 and 30%." to "El impuesto va de 0 a 30%.",
      "dueDays: Choose when it's due." to "Escoge cuándo vence.",
      "reminderDays: Choose how often to remind." to "Escoge cada cuánto recordar.",
      "trade: Pick your trade from the list." to "Escoge tu oficio de la lista.",
      "state: Pick the state where you work." to "Escoge el estado donde trabajas.",
      "taxRate: The tax rate must be between 0 and 30%." to "El impuesto va de 0 a 30%.",
      "dueDays: Pick when invoices are due." to "Escoge cuándo vencen las facturas.",
      "reminderDays: Pick how often to remind." to "Escoge cada cuánto recordar.",
      "country: Pick your country." to "Escoge tu país.",
      "voiceName: Pick a voice." to "Escoge una voz.",
      "lang: Pick a language." to "Escoge un idioma.",
      "legalEntity: Pick how your business is registered." to "Escoge cómo está registrado tu negocio.",
      "hasEin: Say whether you have an EIN." to "Dinos si tienes EIN.",
    )
    for ((english, spanish) in wordings) assertEquals("errorText: $english", spanish, r.errorText(english, es))
  }

  @Test
  fun phonesAndStates() {
    assertEquals("an empty phone is fine", "", r.normalizePhone(""))
    assertEquals("US phones", "+17035550123", r.normalizePhone("(703) 555-0123"))
    assertEquals("US phones with the 1", "+17035550123", r.normalizePhone("1 703 555 0123"))
    assertNull("seven digits isn't a US number", r.normalizePhone("555-0123"))
    assertNull("eleven digits not starting with 1 isn't one", r.normalizePhone("27035550123"))
    assertEquals("the states list", 52, r.states.size)
    assertEquals("Maryland", r.stateName("MD"))
    assertNull(r.stateName("XX"))
  }
}
