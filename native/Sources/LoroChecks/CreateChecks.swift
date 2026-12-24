import Foundation
import LoroCreate
import LoroKit

// Checks for LoroCreate: the rules of turning words into a saved document. Where the web app has a
// test for the same rule (tests/voice.test.ts, tests/money.test.ts, tests/setup.test.ts), the same
// inputs and expected outputs are used here, so the Swift port is held to the web's behaviour.
// Call `createChecks()` from main.swift.

func createChecks() {
  // Top-level code runs on the main thread; the model and its checks live on the main actor.
  MainActor.assumeIsolated {
    createRuleChecks()
    createDraftChecks()
    createDetailChecks()
    voiceTurnChecks()
    // The model talks to the server with async calls: run them here and wait for the end.
    let finished = Flag()
    Task { @MainActor in
      await createModelChecks()
      finished.on = true
    }
    while !finished.on { RunLoop.main.run(mode: .default, before: Date(timeIntervalSinceNow: 0.01)) }
  }
}

private final class Flag { var on = false }

// MARK: Rules

@MainActor
private func createRuleChecks() {
  typealias R = CreateRules

  // Too little to send (Creator.tsx: the voice turn needs three words; the typed box three characters).
  check(R.wordCount("  Factura   para\nJuan ") == 3, "words are split on any white space")
  check(R.tooLittle("Hola Loro", spoken: true), "two spoken words are too little")
  check(!R.tooLittle("Factura para Juan", spoken: true), "three spoken words go through")
  check(!R.tooLittle("Juan $200", spoken: false), "typed text only needs three characters")
  check(R.tooLittle(" ok ", spoken: false), "two typed characters are too little")
  check(R.tooLittleSpoken("Hola", lang: .es) == "Necesito un poco más. Dime el cliente, el trabajo y el precio.", "some words: asks for more")
  check(R.tooLittleSpoken("  ", lang: .es) == "No te escuché. Toca el círculo y dime el cliente, el trabajo y el precio.", "no words: didn't hear")
  check(R.tooLittleSpoken("Hi", lang: .en) == "I need a bit more. Tell me the client, the job and the price.", "asks for more in English")
  check(R.tooLittleOnScreen(" Hola Loro ", lang: .es) == "Solo escuché «Hola Loro». Dime el cliente, el trabajo y el precio: «Factura para Juan, pinté la cocina, $2,200».", "on screen: only heard…")
  check(R.tooLittleOnScreen("", lang: .es) == "No escuché nada. Toca el círculo y dime el trabajo.", "on screen: heard nothing")
  check(R.tooLittleOnScreen("Hi", lang: .en) == "I only heard “Hi”. Tell me the client, the job and the price: “Invoice for Juan, painted the kitchen, $2,200.”", "on screen, English")

  // Not a job: no client, no price, fewer than eight words.
  check(R.notAJob(customerName: "", unitPrices: [0], transcript: "Hola Loro cómo estás"), "a greeting isn't a job")
  check(R.notAJob(customerName: "", unitPrices: [], transcript: "uno dos tres"), "no items at all isn't a job")
  check(!R.notAJob(customerName: "Juan", unitPrices: [0], transcript: "Hola Loro cómo estás"), "a client makes it a job")
  check(!R.notAJob(customerName: "", unitPrices: [0, 5000], transcript: "pinté la cocina cincuenta"), "a price makes it a job")
  check(!R.notAJob(customerName: "", unitPrices: [0], transcript: "pinté la cocina y el baño de la casa grande"), "eight words or more is taken as a job")
  check(R.notAJobSpoken(lang: .es) == "No escuché un trabajo. Dime el cliente, el trabajo y el precio.", "what Loro says for no job")
  check(R.notAJobOnScreen("Hola Loro", lang: .es).hasPrefix("No escuché un trabajo en «Hola Loro»."), "what the screen says for no job")
  check(R.voiceFailure(lang: .es) == "No te entendí. Dímelo otra vez con cada cosa y su precio.", "what Loro says when the first pass fails")

  // How questions are asked out loud.
  check(R.spokenQuestion("¿Cuántas manos?", index: 0, conversation: true, lang: .es) == "Bien. ¿Cuántas manos?", "the first spoken question starts with Bien.")
  check(R.spokenQuestion("How many coats?", index: 0, conversation: true, lang: .en) == "Got it. How many coats?", "…Got it. in English")
  check(R.spokenQuestion("¿Cuántas manos?", index: 0, conversation: false, lang: .es) == "Unas preguntas rápidas. ¿Cuántas manos?", "the typed screen reads its title first")
  check(R.spokenQuestion("¿Y el techo?", index: 1, conversation: true, lang: .es) == "¿Y el techo?", "later questions are read alone")
  let given = R.answered([Answer(question: "A", answer: " dos "), Answer(question: "B", answer: "  "), Answer(question: "C", answer: "sí")])
  check(given == [Answer(question: "A", answer: "dos"), Answer(question: "C", answer: "sí")], "only answered questions go to the second pass")

  // tests/money.test.ts — "reads amounts the way people type them"
  check(R.parseMoney("2200") == 220_000, "parseMoney 2200")
  check(R.parseMoney("$2,200.50") == 220_050, "parseMoney $2,200.50")
  check(R.parseMoney(" 49.9 ") == 4990, "parseMoney 49.9")
  check(R.parseMoney("abc") == nil, "parseMoney abc")
  check(R.parseMoney("1.234") == nil, "parseMoney 1.234")
  check(R.parseMoney("") == nil, "parseMoney empty")
  check(R.parseMoney("12.") == nil && R.parseMoney(".5") == nil, "parseMoney needs digits on both sides of the point")
  check(R.parseMoney("1250000.00") == 125_000_000, "parseMoney big amounts")
  check(R.parseMoney("0") == 0, "parseMoney zero is an amount")

  // Numbers the way JavaScript's Number() reads them (quantities, the tax rate).
  check(R.number("") == 0 && R.number("  ") == 0, "an empty number is 0")
  check(R.number("2.5") == 2.5 && R.number(" 3 ") == 3 && R.number("5.") == 5 && R.number(".5") == 0.5, "plain numbers")
  check(R.number("dos") == nil && R.number("1,5") == nil && R.number("2 3") == nil, "not numbers")
  check(R.numberText(2) == "2" && R.numberText(2.5) == "2.5" && R.numberText(8.875) == "8.875", "numbers print without a trailing .0")
  check(R.priceText(220_000) == "2200" && R.priceText(4950) == "49.50", "price text for a field")

  // tests/voice.test.ts — "reads whole dollars without cents"
  check(R.spokenMoney(220_000, lang: .en) == "$2,200", "spokenMoney whole dollars")
  check(R.spokenMoney(4999, lang: .en) == "$49.99", "spokenMoney cents")
  check(R.spokenMoney(220_000, lang: .es).contains("2,200"), "spokenMoney Spanish groups thousands")
  check(!R.spokenMoney(220_000, lang: .es).contains(".00"), "spokenMoney Spanish has no .00")

  // tests/voice.test.ts — "repeats the items with the exact amounts on screen"
  do {
    let said = R.spokenSummary(
      lang: .es, kind: .invoice, customerName: "Juan",
      items: [
        .init(description: "Pintar la cocina", quantity: 1, unitPriceCents: 220_000, suggested: false),
        .init(description: "Materiales", quantity: 1, unitPriceCents: 35000, suggested: false),
      ],
      totalCents: 255_000)
    check(said.contains("Una factura para Juan"), "summary names the document and the client")
    check(said.contains("Pintar la cocina, $2,200"), "summary reads the first item")
    check(said.contains("Materiales, $350"), "summary reads the second item")
    check(said.contains("Total: $2,550"), "summary reads the total")
    check(!said.contains("sugerido"), "summary doesn't mention suggestions when there are none")
    check(said == "Listo. Una factura para Juan: Pintar la cocina, $2,200; Materiales, $350. Total: $2,550.", "the whole Spanish summary")
  }
  // tests/voice.test.ts — "flags suggested prices, reads the assistant's questions, and shortens long lists"
  do {
    let items = (0..<6).map { CreateRules.SpokenItem(description: "Cosa \($0 + 1)", quantity: 2, unitPriceCents: 1000, suggested: $0 == 0) }
    let said = R.spokenSummary(lang: .es, kind: .estimate, customerName: "", items: items, totalCents: 12000, questions: ["¿Cuántas ventanas son?"])
    check(said.contains("Un estimado:"), "an estimate with no client")
    check(said.contains("Cosa 1, 2 × $10, precio sugerido"), "quantity and the suggested note")
    check(said.contains("y 2 más"), "long lists are shortened")
    check(!said.contains("Cosa 5"), "the fifth item isn't read")
    check(said.contains("Revisa los precios sugeridos"), "asks to check suggested prices")
    check(said.hasSuffix("¿Cuántas ventanas son?"), "ends with the question")
  }
  // tests/voice.test.ts — "speaks English when the app is in English"
  check(
    R.spokenSummary(lang: .en, kind: .invoice, customerName: "Ana", items: [.init(description: "Fix the fence", quantity: 1, unitPriceCents: 45050, suggested: false)], totalCents: 45050)
      == "Done. An invoice for Ana: Fix the fence, $450.50. Total: $450.50.", "the whole English summary")
  check(
    R.spokenSummary(lang: .en, kind: .estimate, customerName: "", items: [.init(description: "Tile", quantity: 2.5, unitPriceCents: 1000, suggested: true)], totalCents: 2500)
      == "Done. An estimate: Tile, 2.5 × $10, suggested price. Total: $25. Check the suggested prices before you continue.", "English estimate with a suggestion")

  // tests/setup.test.ts — "Loro's voice in pieces"
  // Something short is one breath; a long one is cut so he can start on it quickly.
  check(
    R.speakPieces("Listo. Hice la factura F-0001 para Juan, por $2,200. Te mandé el PDF. Dime uno para enviarla, dos para editarla.")
      == ["Listo. Hice la factura F-0001 para Juan, por $2,200. Te mandé el PDF. Dime uno para enviarla, dos para editarla."], "speakPieces says something short in one breath")
  check(
    R.speakPieces("Listo. Hice la factura F-0001 para Juan Hernández Castellanos, por $2,200 en total con todo incluido. Te mandé el PDF para que la revises con calma antes de enviarla. Dime uno para enviarla, dos para editarla o tres para cancelarla.").count >= 2,
    "speakPieces cuts a long one")
  check(R.likelyJob("pinté la sala de Ana 1200") && R.likelyJob("hazme una factura") && R.likelyJob("le cambié la chapa a la puerta de doña Marta ayer"), "likelyJob: an amount, the word, or a long sentence")
  check(!R.likelyJob("gracias Loro") && !R.likelyJob("oye cómo estás") && !R.likelyJob(""), "likelyJob: talk isn't")
  check(R.speakPieces("Hola") == ["Hola"], "speakPieces with one word")
  check(R.speakPieces("¿Para quién es? Dime el nombre.") == ["¿Para quién es? Dime el nombre."], "speakPieces keeps a short question with what follows")
  check(R.speakPieces("  Uno.\n\nDos  tres.  ") == ["Uno. Dos tres."], "speakPieces flattens white space")
  check(R.speakPieces("") == [""], "speakPieces with nothing")
  do {
    let long = "Esta es una frase bastante larga para empezar a hablar. " + String(repeating: "Y esta otra también es larga, de verdad que sí lo es. ", count: 4)
    let pieces = R.speakPieces(long)
    check(pieces.count >= 2 && pieces.joined(separator: " ") == long.trimmingCharacters(in: .whitespaces), "speakPieces loses nothing")
    check(pieces.dropFirst().allSatisfy { $0.utf16.count < 220 }, "speakPieces keeps later pieces short")
  }

  // tests/setup.test.ts — "checks in Spanish"
  check(R.errorText("payment: Choose at least one way to get paid.", lang: .es) == "Escoge por lo menos una forma de pago.", "errorText payment")
  check(R.errorText("items.0: Confirm the suggested price for \"Pintura\".", lang: .es) == "Confirma el precio sugerido de «Pintura».", "errorText confirm")
  check(R.errorText("payment: Choose at least one way to get paid.", lang: .en) == "Choose at least one way to get paid.", "errorText drops the field in English")
  check(R.errorText("weird: Something new.", lang: .es) == "Something new.", "errorText leaves unknown text as it is")
  // The rest of lib/error-text.ts.
  check(R.spanishEntries == 36, "all 36 Spanish wordings are here")
  let wordings: [(String, String)] = [
    ("customer.name: The customer needs a name.", "Falta el nombre del cliente."),
    ("customer.email: That email doesn't look right.", "Ese correo no se ve bien."),
    ("customer.phone: Use a 10-digit US cell number.", "Usa un celular de 10 dígitos."),
    ("business.name: Your business needs a name.", "Tu negocio necesita un nombre."),
    ("business.phone: Use a 10-digit US phone number.", "Usa un teléfono de 10 dígitos."),
    ("items: Add at least one item.", "Agrega por lo menos un concepto."),
    ("items: 50 items at most.", "Máximo 50 conceptos."),
    ("items.3: Every item needs a description.", "Cada concepto necesita una descripción."),
    ("items.3: Quantity must be more than 0.", "La cantidad tiene que ser mayor que 0."),
    ("items.3: The price isn't a valid amount.", "Ese precio no es una cantidad válida."),
    ("lateFee: Enter the late fee amount.", "Escribe el monto del cargo por atraso."),
    ("lateFee: Grace days must be 0 to 90.", "Los días de gracia van de 0 a 90."),
    ("lateFee: The monthly percent must be between 0 and 10.", "El porcentaje mensual va de 0 a 10."),
    ("payment.check: Fill in who checks are payable to.", "Escribe a nombre de quién van los cheques."),
    ("payment.zelle: Fill in your Zelle email or phone.", "Escribe tu correo o teléfono de Zelle."),
    ("payment.venmo: Fill in your Venmo username.", "Escribe tu usuario de Venmo."),
    ("payment.bank: Fill in your bank details.", "Escribe los datos de tu banco."),
    ("payment.card: Fill in your payment link.", "Escribe tu enlace de pago."),
    ("payment.other: Fill in the payment instructions.", "Escribe las instrucciones de pago."),
    ("payment.card: The payment link must start with https://", "El enlace de pago tiene que empezar con https://"),
    ("state: Pick a state from the list.", "Escoge un estado de la lista."),
    ("taxRate: Enter a tax rate between 0 and 30%.", "El impuesto va de 0 a 30%."),
    ("dueDays: Choose when it's due.", "Escoge cuándo vence."),
    ("reminderDays: Choose how often to remind.", "Escoge cada cuánto recordar."),
    ("trade: Pick your trade from the list.", "Escoge tu oficio de la lista."),
    ("state: Pick the state where you work.", "Escoge el estado donde trabajas."),
    ("taxRate: The tax rate must be between 0 and 30%.", "El impuesto va de 0 a 30%."),
    ("dueDays: Pick when invoices are due.", "Escoge cuándo vencen las facturas."),
    ("reminderDays: Pick how often to remind.", "Escoge cada cuánto recordar."),
    ("country: Pick your country.", "Escoge tu país."),
    ("voiceName: Pick a voice.", "Escoge una voz."),
    ("lang: Pick a language.", "Escoge un idioma."),
    ("legalEntity: Pick how your business is registered.", "Escoge cómo está registrado tu negocio."),
    ("hasEin: Say whether you have an EIN.", "Dinos si tienes EIN."),
  ]
  for (english, spanish) in wordings { check(R.errorText(english, lang: .es) == spanish, "errorText: \(english)") }

  check(R.normalizePhone("") == "" && R.normalizePhone("(703) 555-0123") == "+17035550123" && R.normalizePhone("1 703 555 0123") == "+17035550123", "US phones")
  check(R.normalizePhone("555-0123") == nil && R.normalizePhone("27035550123") == nil, "phones that aren't US numbers")
  check(R.states.count == 52 && R.stateName("MD") == "Maryland" && R.stateName("XX") == nil, "the states list")
}

// MARK: The draft

private func sampleSettings() -> LoroKit.Settings { Sample.settings }

@MainActor
private func createDraftChecks() {
  typealias R = CreateRules
  let es = Lang.es

  // Terms come from the saved settings.
  var settings = sampleSettings()
  settings.taxEnabled = true
  settings.taxRate = 8.875
  settings.lateFee = .flat(amountCents: 2500, graceDays: 5)
  var d = CreateDraft(settings: settings, lang: .en)
  check(d.kind == .invoice && d.lines.isEmpty && d.customer == Customer(), "a new draft is an empty invoice")
  check(d.state == "MD" && d.taxEnabled && d.taxRate == "8.875" && d.dueDays == 15 && d.reminderDays == 7, "state, tax and dates come from settings")
  check(d.lateFee == .flat(amountCents: 2500, graceDays: 5) && d.payment == settings.paymentMethods, "late fee and ways to pay come from settings")
  check(d.business == settings.business && d.docLang == .en, "the business snapshot, and the app's language for the document")
  check(CreateDraft(settings: sampleSettings(), lang: es).taxRate == "", "no saved rate leaves the field empty")

  // What Loro understood goes on the draft.
  d.apply(Sample.parsed, chosenKind: nil)
  check(d.kind == .invoice && d.customer.name == "María" && d.lines.count == 2, "apply: kind, client and lines")
  check(d.lines[0].quantity == "1" && d.lines[0].price == "450" && d.lines[0].source == .said && d.lines[0].confirmed, "apply: a said price is confirmed")
  check(d.lines[1].price == "120" && d.lines[1].source == .suggested && !d.lines[1].confirmed && d.lines[1].needsConfirm, "apply: a fresh suggestion isn't")
  check(d.lines[1].basis == "No escuché este precio con claridad; confírmalo.", "apply: keeps why it was suggested")
  check(d.ai == NewDocument.AI(model: "sample", promptVersion: "sample"), "apply: remembers which model wrote it")
  var chosen = CreateDraft(settings: sampleSettings(), lang: es)
  chosen.customer.name = "Ana"
  chosen.apply(parsed(customer: "", prices: [1000]), chosenKind: .estimate)
  check(chosen.kind == .estimate, "the kind picked on screen wins over Loro's guess")
  check(chosen.customer.name == "Ana", "an empty heard name keeps the one already there")

  // Loro's summary is built from the lines on screen, tax left out.
  check(
    d.summary(lang: es) == "Listo. Una factura para María: Pintura interior de sala y comedor, $450; Materiales, $120, precio sugerido. Total: $570. Revisa los precios sugeridos antes de seguir.",
    "summary of the sample draft")

  // Typing a price makes it the person's own.
  let suggested = d.lines[1].id
  d.setPrice(suggested, "135.50")
  check(d.lines[1].price == "135.50" && d.lines[1].source == .typed && d.lines[1].confirmed && d.lines[1].basis == nil, "typing a price: typed, confirmed, no basis")
  let added = d.addLine()
  check(d.lines.count == 3 && d.lines[2].id == added && d.lines[2].quantity == "1" && d.lines[2].price == "" && d.lines[2].source == .typed && d.lines[2].confirmed, "a new line is typed, quantity 1")
  check(d.lines[2].isBlank && d.lines[2].totalCents == nil, "a blank line has no amount")
  d.removeLine(added)
  check(d.lines.count == 2, "removing a line")

  // tests/money.test.ts — "adds lines and tax in whole cents"
  func totals(_ lines: [(String, String)], rate: String) -> Money.Totals {
    var t = CreateDraft(settings: sampleSettings(), lang: es)
    t.lines = lines.map { CreateDraft.Line(description: "x", quantity: $0.0, price: $0.1) }
    t.taxEnabled = !rate.isEmpty
    t.taxRate = rate
    return t.totals
  }
  var sums = totals([("1", "2200"), ("1", "350")], rate: "")
  check(sums.subtotalCents == 255_000 && sums.taxCents == 0 && sums.totalCents == 255_000, "totals without tax")
  sums = totals([("1", "100")], rate: "6")
  check(sums.subtotalCents == 10000 && sums.taxCents == 600 && sums.totalCents == 10600, "totals with 6% tax")
  sums = totals([("2.5", "33.33")], rate: "8.875")
  check(sums.subtotalCents == 8333 && sums.taxCents == 740 && sums.totalCents == 9073, "rounding once per line and once for tax")
  sums = totals([("1", "100"), ("", "50"), ("1", "abc"), ("2", "")], rate: "")
  check(sums.totalCents == 10000, "lines that don't make sense yet aren't counted")

  // The body sent to the server (docs/native-api-contract.md, POST /api/documents).
  var inv = CreateDraft(settings: settings, lang: es)
  inv.transcript = "Factura para María"
  inv.apply(Sample.parsed, chosenKind: nil)
  inv.lines[0].description = "  Pintura de sala  "
  let toConfirm = inv.lines[1].id
  inv.setConfirmed(toConfirm, true)
  inv.notes = "Gracias"
  let body = inv.newDocument()
  check(body.kind == .invoice && body.lang == es && body.customer.name == "María" && body.business == settings.business, "body: kind, language, client, business")
  check(
    body.items == [
      NewDocument.Item(description: "Pintura de sala", quantity: 1, unitPriceCents: 45000, source: .said, basis: nil, confirmed: true, detail: Sample.parsed.items[0].detail),
      NewDocument.Item(description: "Materiales", quantity: 1, unitPriceCents: 12000, source: .suggested, basis: "No escuché este precio con claridad; confírmalo.", confirmed: true),
    ], "body: items trimmed, in cents, with source, basis and confirmed")
  check(body.state == "MD" && body.taxEnabled && body.taxRate == 8.875 && body.dueDays == 15, "body: state, tax, due days")
  check(body.reminderDays == 7 && body.lateFee == .flat(amountCents: 2500, graceDays: 5), "body: an invoice sends its reminders and late fee")
  check(body.paymentMethods == settings.paymentMethods && body.notes == "Gracias" && body.transcript == "Factura para María", "body: ways to pay, notes, the words")
  check(body.ai == NewDocument.AI(model: "sample", promptVersion: "sample"), "body: ai when Loro wrote it")
  inv.kind = .estimate
  let est = inv.newDocument()
  check(est.kind == .estimate && est.reminderDays == 0 && est.lateFee == .none, "body: an estimate sends reminderDays 0 and no late fee")
  check(est.dueDays == 15 && est.taxRate == 8.875, "body: an estimate keeps its days and tax")
  if let json = try? JSONEncoder().encode(est), let text = String(data: json, encoding: .utf8) {
    check(text.contains("\"reminderDays\":0") && text.contains("\"lateFee\":{\"type\":\"none\"}"), "body JSON: estimate terms")
    check(text.contains("\"paymentMethods\":{") && text.contains("\"zelle\":{") && !text.contains("\"venmo\""), "body JSON: only the ways to pay that are on")
    check(text.contains("\"unitPriceCents\":45000") && text.contains("\"confirmed\":true") && text.contains("\"source\":\"suggested\""), "body JSON: item fields")
  } else {
    check(false, "the body encodes to JSON")
  }
  var hand = CreateDraft(settings: sampleSettings(), lang: es)
  hand.addLine()
  if let json = try? JSONEncoder().encode(hand.newDocument()), let text = String(data: json, encoding: .utf8) {
    check(!text.contains("\"ai\"") && !text.contains("\"basis\""), "body JSON: no ai and no basis for a document typed by hand")
  }

  // The server's checks, run here first (lib/validate.ts).
  var good = CreateDraft(settings: sampleSettings(), lang: es)
  good.customer.name = "Juan"
  good.lines = [CreateDraft.Line(description: "Pintar la cocina", quantity: "1", price: "2,200")]
  check(R.validate(good).isEmpty, "a complete draft has no problems")
  func problems(_ change: (inout CreateDraft) -> Void) -> [String] {
    var x = good
    change(&x)
    return R.validate(x)
  }
  check(problems { $0.customer.name = "  " } == ["customer.name: The customer needs a name."], "validate: client name")
  check(problems { $0.customer.email = "juan@" } == ["customer.email: That email doesn't look right."], "validate: client email")
  check(problems { $0.customer.email = " Juan@Example.com " }.isEmpty, "validate: a good email, any case")
  check(problems { $0.customer.phone = "555-0100" } == ["customer.phone: Use a 10-digit US cell number."], "validate: client phone")
  check(problems { $0.customer.phone = "(301) 555-0100" }.isEmpty, "validate: a good phone, any format")
  check(problems { $0.business.name = "" } == ["business.name: Your business needs a name."], "validate: business name")
  check(problems { $0.business.phone = "123" } == ["business.phone: Use a 10-digit US phone number."], "validate: business phone")
  check(problems { $0.lines = [] } == ["items: Add at least one item."], "validate: at least one item")
  check(problems { $0.lines = Array(repeating: $0.lines[0], count: 51) } == ["items: 50 items at most."], "validate: fifty items at most")
  check(problems { $0.lines[0].description = " " } == ["items.0: Every item needs a description."], "validate: description")
  check(problems { $0.lines[0].quantity = "0" } == ["items.0: Quantity must be more than 0."], "validate: quantity 0")
  check(problems { $0.lines[0].quantity = "dos" } == ["items.0: Quantity must be more than 0."], "validate: quantity not a number")
  check(problems { $0.lines[0].quantity = "100001" } == ["items.0: Quantity must be more than 0."], "validate: quantity too big")
  check(problems { $0.lines[0].price = "" } == ["items.0: The price isn't a valid amount."], "validate: no price")
  check(problems { $0.lines[0].price = "1000000.01" } == ["items.0: The price isn't a valid amount."], "validate: price over a million")
  check(problems { $0.lines[0].price = "1000000" }.isEmpty && problems { $0.lines[0].price = "0" }.isEmpty, "validate: a million, and zero, are fine")
  check(
    problems { $0.lines.append(CreateDraft.Line(description: "Materiales", quantity: "1", price: "120", source: .suggested, basis: "x", confirmed: false)) }
      == ["items.1: Confirm the suggested price for \"Materiales\"."], "validate: an unconfirmed suggestion")
  check(problems { $0.state = "ZZ" } == ["state: Pick a state from the list."], "validate: state")
  check(problems { $0.state = "" }.isEmpty, "validate: no state is fine")
  check(problems { $0.taxEnabled = true; $0.taxRate = "" } == ["taxRate: Enter a tax rate between 0 and 30%."], "validate: tax on needs a rate")
  check(problems { $0.taxEnabled = true; $0.taxRate = "31" } == ["taxRate: Enter a tax rate between 0 and 30%."], "validate: rate over 30")
  check(problems { $0.taxEnabled = true; $0.taxRate = "6" }.isEmpty && problems { $0.taxEnabled = false; $0.taxRate = "99" }.isEmpty, "validate: a good rate; any rate when tax is off")
  check(problems { $0.dueDays = 121 } == ["dueDays: Choose when it's due."], "validate: due days")
  check(problems { $0.reminderDays = 5 } == ["reminderDays: Choose how often to remind."], "validate: reminder days")
  check(problems { $0.kind = .estimate; $0.reminderDays = 5 }.isEmpty, "validate: an estimate sends 0 reminders, whatever is saved")
  check(problems { $0.lateFee = .flat(amountCents: 0, graceDays: 5) } == ["lateFee: Enter the late fee amount."], "validate: flat late fee needs an amount")
  check(problems { $0.lateFee = .flat(amountCents: 1_000_001, graceDays: 5) } == ["lateFee: Enter the late fee amount."], "validate: flat late fee limit")
  check(problems { $0.lateFee = .percent(percent: 11, graceDays: 91) } == ["lateFee: The monthly percent must be between 0 and 10.", "lateFee: Grace days must be 0 to 90."], "validate: percent late fee")
  check(problems { $0.kind = .estimate; $0.lateFee = .percent(percent: 11, graceDays: 91) }.isEmpty, "validate: an estimate carries no late fee")
  check(problems { $0.payment = PaymentMethods() } == ["payment: Choose at least one way to get paid."], "validate: a way to get paid")
  check(problems { $0.payment = PaymentMethods(zelle: .init(enabled: false, handle: "")) } == ["payment: Choose at least one way to get paid."], "validate: a way that's off doesn't count")
  check(problems { $0.payment.zelle = .init(enabled: true, handle: " ") } == ["payment.zelle: Fill in your Zelle email or phone."], "validate: Zelle needs its handle")
  check(problems { $0.payment.venmo = .init(enabled: true, handle: "") } == ["payment.venmo: Fill in your Venmo username."], "validate: Venmo")
  check(problems { $0.payment.check = .init(enabled: true, payableTo: "") } == ["payment.check: Fill in who checks are payable to."], "validate: check")
  check(problems { $0.payment.bank = .init(enabled: true, details: "") } == ["payment.bank: Fill in your bank details."], "validate: bank")
  check(problems { $0.payment.card = .init(enabled: true, link: "") } == ["payment.card: Fill in your payment link."], "validate: card link missing")
  check(problems { $0.payment.card = .init(enabled: true, link: "square.link/x") } == ["payment.card: The payment link must start with https://"], "validate: card link must be https")
  check(problems { $0.payment.card = .init(enabled: true, link: "https://square.link/x") }.isEmpty, "validate: a good card link")
  check(problems { $0.payment.other = .init(enabled: true, text: "") } == ["payment.other: Fill in the payment instructions."], "validate: other")

  // What the review screen shows about them.
  var open = good
  open.customer.name = ""
  open.lines.append(CreateDraft.Line(description: "Materiales", quantity: "1", price: "120", source: .suggested, confirmed: false))
  open.lines.append(CreateDraft.Line(description: "Otro", quantity: "1", price: "80", source: .suggested, confirmed: false))
  open.payment = PaymentMethods()
  let p = R.problems(open, lang: es)
  check(!p.isEmpty && p.unconfirmed && p.inTerms, "problems: something is open, a price is unconfirmed, the details need a look")
  check(p.reason == "Falta el nombre del cliente.", "problems: the client comes first")
  check(p.sentences == ["Falta el nombre del cliente.", "Confirma o cambia los precios sugeridos para continuar.", "Escoge por lo menos una forma de pago."], "problems: page order, unconfirmed prices said once")
  check(p.sentence("customer.name") == "Falta el nombre del cliente." && p.sentence("customer.email") == nil, "problems: by field")
  check(p.sentences(under: "payment") == ["Escoge por lo menos una forma de pago."] && p.termsSentences == ["Escoge por lo menos una forma de pago."], "problems: under a field")
  open.customer.name = "Juan"
  check(R.problems(open, lang: es).reason == "Confirma o cambia los precios sugeridos para continuar.", "problems: the web's line for unconfirmed prices")
  check(R.problems(open, lang: .en).reason == "Confirm or change the suggested prices to continue.", "problems: in English")
  check(R.problems(good, lang: es).isEmpty && R.problems(good, lang: es).reason == nil, "problems: none")

  // The details, in plain words.
  check(R.termsLine(good, lang: es) == "Vence en 15 días · Recordatorio cada 7 días · Sin impuesto · Zelle, efectivo", "terms: the sample invoice")
  check(R.termsLine(good, lang: .en) == "Due in 15 days · A reminder every 7 days · No sales tax · Zelle, cash · Document in Spanish", "terms: in English, with the document's language when it differs")
  var terms = good
  terms.dueDays = 0
  terms.reminderDays = 0
  terms.taxEnabled = true
  terms.taxRate = "6"
  terms.lateFee = .percent(percent: 1.5, graceDays: 5)
  terms.payment = PaymentMethods(check: .init(enabled: true, payableTo: "x"), cash: .init(enabled: true))
  check(R.termsLine(terms, lang: es) == "Vence al recibirla · Sin recordatorios · Impuesto de 6% · Recargo de 1.5% al mes tras 5 días de gracia · Cheque, efectivo", "terms: on receipt, tax, late fee")
  terms.kind = .estimate
  terms.dueDays = 30
  terms.notes = "No incluye materiales"
  check(R.termsLine(terms, lang: es) == "Vale por 30 días · Impuesto de 6% · Cheque, efectivo", "terms: an estimate has no reminders or late fee")
  check(R.terms(terms, lang: es).last?.text == "Notas: No incluye materiales", "terms: notes get their own line")
  check(R.payLine(PaymentMethods(), lang: es) == "Falta cómo te pagan", "terms: no way to get paid")

  // Naming a draft, and knowing when there's work to lose.
  check(good.label(lang: es) == "Factura para Juan · $2,200.00", "label, the web's way")
  check(CreateDraft(settings: sampleSettings(), lang: es, kind: .estimate).label(lang: .en) == "Estimate", "label of an empty estimate")
  check(good.hasWork && !hand.hasWork, "an empty hand-typed draft isn't work yet")
}

/// Talking to Loro: what the server answers for a turn, and Loro's own words reaching the app.
@MainActor
private func voiceTurnChecks() {
  func reply(_ json: String) -> VoiceReply? { try? JSONDecoder().decode(VoiceReply.self, from: Data(json.utf8)) }
  check(reply(#"{"intent":"chat","say":"¡De nada, causa!"}"#) == .talk(say: "¡De nada, causa!"), "voice turn: talk comes back as words to say")
  check(reply(#"{"intent":"again","say":"Perdón, no te agarré bien."}"#) == .talk(say: "Perdón, no te agarré bien."), "voice turn: 'again' is said like talk")
  let job = #"{"intent":"job","parsed":{"kind":"invoice","customerName":"Ana","items":[{"description":"Pintura interior de sala","detail":"Se realizó la pintura.","quantity":1,"unitPriceCents":120000,"source":"said","needsConfirm":false}],"notes":"","questions":[],"say":"Ya quedó la de Ana: la pintura de la sala, $1,200.","model":"m","promptVersion":"v"}}"#
  guard case .job(let parsed)? = reply(job) else { return check(false, "voice turn: a job decodes with its draft") }
  check(parsed.say == "Ya quedó la de Ana: la pintura de la sala, $1,200.", "voice turn: Loro's own words come with the draft")
  let model = CreateModel(service: SampleService(), settings: Sample.settings, lang: .es)
  let out = model.take(parsed, transcript: "pinté la sala de Ana 1200", chosenKind: nil)
  check(out == .ready(summary: "Ya quedó la de Ana: la pintura de la sala, $1,200."), "the draft is ready and Loro says his own words, not the template")
  check(model.draft.lines.first?.description == "Pintura interior de sala" && model.draft.transcript == "pinté la sala de Ana 1200", "the draft and what was said are kept")
  // Without his words (an older server, or a line that didn't pass the check) the plain summary is said.
  var plain = parsed; plain.say = nil
  if case .ready(let summary) = CreateModel(service: SampleService(), settings: Sample.settings, lang: .es).take(plain, transcript: "x y z", chosenKind: nil) {
    check(summary.hasPrefix("Listo. Una factura para Ana"), "no words from the server: the plain summary")
  } else { check(false, "a draft without Loro's words is still ready") }
  var asking = parsed
  asking.questions = [FollowUp(question: "¿Cuántas manos?", options: ["Una", "Dos"])]
  asking.say = "Va, una cosita: ¿cuántas manos fueron?"
  let m2 = CreateModel(service: SampleService(), settings: Sample.settings, lang: .es)
  check(m2.take(asking, transcript: "pinté la sala", chosenKind: nil) == .questions(asking.questions) && m2.spokenLead == "Va, una cosita: ¿cuántas manos fueron?", "questions: Loro leads into the first one in his own words")
}

/// The professional sentences Loro writes under a line's title go from the server to the saved document.
@MainActor
private func createDetailChecks() {
  let json = """
  {"kind":"invoice","customerName":"Ana","items":[
    {"description":"Wall Painting Services","detail":"Provided professional wall painting services, including surface preparation, paint application and finishing work.","quantity":1,"unitPriceCents":20000,"source":"said","needsConfirm":false},
    {"description":"Materiales","quantity":1,"unitPriceCents":5000,"source":"said","needsConfirm":false}
  ],"notes":"","questions":[],"model":"m","promptVersion":"v"}
  """
  guard let p = try? JSONDecoder().decode(ParsedRequest.self, from: Data(json.utf8)) else { return check(false, "a parsed request with a line detail decodes") }
  check(p.items[0].detail?.hasPrefix("Provided professional wall painting") == true, "the detail Loro wrote is read from the server")
  check(p.items[1].detail == nil, "a line without a detail still decodes")
  let line = CreateDraft.Line(p.items[0])
  check(line.detail == p.items[0].detail, "the review line carries the detail")
  check(CreateDraft.Line(p.items[1]).detail.isEmpty, "a line without one starts empty")
  var draft = CreateDraft(settings: Sample.settings, lang: .es)
  draft.lines = [line, CreateDraft.Line(p.items[1]), CreateDraft.Line(description: "Extra", price: "10", detail: "   ")]
  let doc = draft.newDocument()
  check(doc.items[0].detail == p.items[0].detail, "the saved document keeps the detail")
  check(doc.items[1].detail == nil && doc.items[2].detail == nil, "no detail, or only spaces, sends none")
  let sent = String(data: (try? JSONEncoder().encode(doc.items[1])) ?? Data(), encoding: .utf8) ?? ""
  check(!sent.contains("detail"), "a line without a detail doesn't send the field")
  let saved = "{\"description\":\"Wall Painting Services\",\"detail\":\"Painted the wall.\",\"quantity\":1,\"unitPriceCents\":20000,\"source\":\"said\"}"
  check((try? JSONDecoder().decode(LineItem.self, from: Data(saved.utf8)))?.detail == "Painted the wall.", "a saved document's line shows its detail")
  let old = "{\"description\":\"Pintar\",\"quantity\":1,\"unitPriceCents\":20000,\"source\":\"said\"}"
  check((try? JSONDecoder().decode(LineItem.self, from: Data(old.utf8)))?.detail == nil, "an older document's line has none")
}

/// A reply from /api/parse, built from JSON the way the server sends it.
private func parsed(kind: String = "invoice", customer: String, prices: [Int], questions: [String] = [], suggested: Bool = false) -> ParsedRequest {
  let items = prices.enumerated().map { i, cents in
    "{\"description\":\"Trabajo \(i + 1)\",\"quantity\":1,\"unitPriceCents\":\(cents),\"source\":\"\(suggested ? "suggested" : "said")\",\"needsConfirm\":\(suggested)}"
  }
  let qs = questions.map { "{\"question\":\"\($0)\",\"options\":[\"Sí\",\"No\"]}" }
  let json = "{\"kind\":\"\(kind)\",\"customerName\":\"\(customer)\",\"items\":[\(items.joined(separator: ","))],\"notes\":\"\",\"questions\":[\(qs.joined(separator: ","))],\"model\":\"m\",\"promptVersion\":\"v\"}"
  return try! JSONDecoder().decode(ParsedRequest.self, from: Data(json.utf8))
}

// MARK: The model

/// A stand-in server that answers what each check tells it to and remembers what it was asked.
private final class Scripted: LoroService, @unchecked Sendable {
  let base = SampleService()
  var replies: [Result<ParsedRequest, APIError>] = []
  var parseCalls: [(transcript: String, answers: [Answer]?)] = []
  var saveFails: APIError?
  var saved: [NewDocument] = []
  var found: [Customer] = []

  func parse(transcript: String, answers: [Answer]?) async throws -> ParsedRequest {
    parseCalls.append((transcript, answers))
    return try replies.removeFirst().get()
  }
  func createDocument(_ body: NewDocument) async throws -> String {
    if let saveFails { throw saveFails }
    saved.append(body)
    return "doc-1"
  }
  func searchCustomers(_ q: String) async throws -> [Customer] { found }

  func login(email: String, password: String) async throws { try await base.login(email: email, password: password) }
  func logout() async throws { try await base.logout() }
  func signup(_ body: SignupBody) async throws { try await base.signup(body) }
  func forgot(email: String, lang: Lang) async throws { try await base.forgot(email: email, lang: lang) }
  func me() async throws -> Me { try await base.me() }
  func setup(_ body: SetupBody) async throws { try await base.setup(body) }
  func uploadLogo(_ data: Data, mime: String) async throws { try await base.uploadLogo(data, mime: mime) }
  func businessHelp(wants: String) async throws { try await base.businessHelp(wants: wants) }
  func saveSettings(_ changes: [String: JSONValue]) async throws { try await base.saveSettings(changes) }
  func transcribe(audio: Data, mime: String, filename: String) async throws -> String { try await base.transcribe(audio: audio, mime: mime, filename: filename) }
  func readPhotos(_ photos: [Data]) async throws -> String { try await base.readPhotos(photos) }
  func wip() async throws -> Wip? { try await base.wip() }
  func clearWip() async throws { try await base.clearWip() }
  func documents(kind: DocKind?, status: String, q: String, page: Int) async throws -> DocList { try await base.documents(kind: kind, status: status, q: q, page: page) }
  func document(_ id: String) async throws -> DocDetail { try await base.document(id) }
  func setStatus(_ id: String, status: DocStatus, via: String?) async throws { try await base.setStatus(id, status: status, via: via) }
  func send(_ id: String, channel: String) async throws { try await base.send(id, channel: channel) }
  func convert(_ id: String) async throws -> String { try await base.convert(id) }
  func pdf(_ id: String) async throws -> Data { try await base.pdf(id) }
  func clients() async throws -> [ClientCard] { try await base.clients() }
  func chat(path: String, messages: [ChatTurn]) async throws -> String { try await base.chat(path: path, messages: messages) }
  func chatSuggestions(path: String) async throws -> [String] { try await base.chatSuggestions(path: path) }
  func speak(_ text: String) async throws -> Data { try await base.speak(text) }
  func registerPush(token: String) async throws {}
  func unregisterPush(token: String) async throws {}
  var web: WebSession? { nil }
}

@MainActor
private func createModelChecks() async {
  let es = Lang.es
  func make(_ replies: [Result<ParsedRequest, APIError>] = []) -> (CreateModel, Scripted) {
    let s = Scripted()
    s.replies = replies
    return (CreateModel(service: s, settings: sampleSettings(), lang: es), s)
  }
  let job = "Factura para Juan por pintar la cocina dos mil doscientos"

  // Too little: nothing is sent.
  do {
    let (m, s) = make()
    let out = await m.understand(" Hola Loro ", chosenKind: nil, spoken: true)
    check(out == .tooLittle(sayThis: "Necesito un poco más. Dime el cliente, el trabajo y el precio."), "model: two spoken words are too little")
    check(s.parseCalls.isEmpty && m.phase == .stopped(out), "model: too little sends nothing")
    check(m.notice.hasPrefix("Solo escuché «Hola Loro»."), "model: the on-screen line for too little")
    check(m.draft.transcript.isEmpty, "model: too little clears the words")
    let none = await m.understand("", chosenKind: nil, spoken: true)
    check(none == .tooLittle(sayThis: "No te escuché. Toca el círculo y dime el cliente, el trabajo y el precio."), "model: nothing heard")
  }
  // Typed text needs three characters, not three words.
  do {
    let (m, s) = make([.success(parsed(customer: "Juan", prices: [20000]))])
    let out = await m.understand("Juan $200", chosenKind: nil, spoken: false)
    check(s.parseCalls.count == 1 && s.parseCalls[0].transcript == "Juan $200" && s.parseCalls[0].answers == nil, "model: two typed words are sent, without answers")
    if case .ready = out {} else { check(false, "model: two typed words can be a job") }
    let (m2, s2) = make()
    let short = await m2.understand("ok", chosenKind: nil, spoken: false)
    check(short == .tooLittle(sayThis: "Necesito un poco más. Dime el cliente, el trabajo y el precio.") && s2.parseCalls.isEmpty, "model: two typed characters are too little")
  }
  // Not a job (spoken only).
  do {
    let (m, s) = make([.success(parsed(customer: "", prices: [0]))])
    let out = await m.understand("Hola Loro cómo estás hoy", chosenKind: nil, spoken: true)
    check(out == .tooLittle(sayThis: "No escuché un trabajo. Dime el cliente, el trabajo y el precio."), "model: a spoken greeting isn't a job")
    check(s.parseCalls.count == 1 && m.notice.hasPrefix("No escuché un trabajo en «Hola Loro cómo estás hoy»."), "model: it was asked, and the screen says so")
    check(m.draft.lines.isEmpty && m.draft.transcript.isEmpty && m.phase == .stopped(out), "model: nothing opens for no job")
    let (typed, _) = make([.success(parsed(customer: "", prices: [0]))])
    if case .ready = await typed.understand("Hola Loro cómo estás hoy", chosenKind: nil, spoken: false) {} else { check(false, "model: typed text isn't judged that way") }
  }
  // Straight to the draft.
  do {
    let (m, _) = make([.success(parsed(kind: "estimate", customer: "Juan", prices: [220_000, 35000]))])
    let out = await m.understand("  \(job)  ", chosenKind: nil, spoken: true)
    let summary = "Listo. Un estimado para Juan: Trabajo 1, $2,200; Trabajo 2, $350. Total: $2,550."
    check(out == .ready(summary: summary) && m.summary == summary, "model: ready, with Loro's summary")
    check(m.phase == .review && m.draft.kind == .estimate && m.draft.customer.name == "Juan" && m.draft.lines.count == 2, "model: the draft is on screen")
    check(m.draft.transcript == job && m.draft.ai == NewDocument.AI(model: "m", promptVersion: "v") && m.spoken, "model: keeps the words and the model")
    check(m.canContinue && m.hasWork, "model: a complete draft can be saved")
    m.setKind(.invoice)
    check(m.draft.kind == .invoice && m.summary.hasPrefix("Listo. Una factura para Juan:"), "model: switching kind says the summary again")
  }
  // The kind picked on screen wins.
  do {
    let (m, _) = make([.success(parsed(kind: "invoice", customer: "Juan", prices: [1000]))])
    await m.understand(job, chosenKind: .estimate, spoken: false)
    check(m.draft.kind == .estimate && m.chosenKind == .estimate, "model: the chosen kind wins")
  }
  // Questions, then the second pass with only the answered ones.
  do {
    let first = parsed(customer: "Juan", prices: [220_000], questions: ["¿Cuántas manos?", "¿Incluye techo?"])
    let second = parsed(customer: "Juan", prices: [220_000, 5000])
    let (m, s) = make([.success(first), .success(second)])
    let out = await m.understand(job, chosenKind: nil, spoken: false)
    check(out == .questions(first.questions) && m.phase == .questions && m.questions == first.questions, "model: the first pass asks")
    check(m.draft.lines.isEmpty, "model: nothing is shown until the questions are done")
    let done = await m.answer([Answer(question: "¿Cuántas manos?", answer: " Dos "), Answer(question: "¿Incluye techo?", answer: "")])
    check(s.parseCalls.count == 2 && s.parseCalls[1].transcript == job, "model: the second pass sends the same words")
    check(s.parseCalls[1].answers == [Answer(question: "¿Cuántas manos?", answer: "Dos")], "model: …with only the answered question")
    if case .ready = done {} else { check(false, "model: the second pass is ready") }
    check(m.phase == .review && m.draft.lines.count == 2, "model: the second pass is what's shown")
  }
  // Nothing answered: the first pass is used as it is.
  do {
    let first = parsed(customer: "Juan", prices: [220_000], questions: ["¿Cuántas manos?"])
    let (m, s) = make([.success(first)])
    await m.understand(job, chosenKind: nil, spoken: false)
    let done = await m.skipQuestions()
    check(s.parseCalls.count == 1, "model: no answers, no second request")
    check(done == .ready(summary: "Listo. Una factura para Juan: Trabajo 1, $2,200. Total: $2,200.") && m.draft.lines.count == 1, "model: the first pass is shown")
  }
  // The second pass fails: the questions stay.
  do {
    let first = parsed(customer: "Juan", prices: [220_000], questions: ["¿Cuántas manos?"])
    let (m, _) = make([.success(first), .failure(APIError(code: "ai_failed", status: 502))])
    await m.understand(job, chosenKind: nil, spoken: false)
    let out = await m.answer([Answer(question: "¿Cuántas manos?", answer: "Dos")])
    check(out == .failed(message: "Algo salió mal. Inténtalo otra vez.") && m.phase == .questions, "model: a failed second pass keeps the questions")
    check(m.questionError == "Algo salió mal. Inténtalo otra vez.", "model: …and says why")
  }
  // Failures, in the web's words.
  do {
    func fail(_ e: APIError) async -> (CreateModel.Outcome, CreateModel) {
      let (m, _) = make([.failure(e)])
      return (await m.understand(job, chosenKind: nil, spoken: false), m)
    }
    var (out, m) = await fail(APIError(code: "limit_ai", status: 402))
    check(out == .failed(message: "Llegaste al límite de pedidos al asistente de tu plan este mes. Puedes escribir la factura a mano."), "model: a plan limit is explained")
    check(m.phase == .stopped(out) && m.lastError?.code == "limit_ai", "model: stopped, and the error is kept")
    (out, _) = await fail(APIError(code: "trial_over", status: 402))
    check(out == .failed(message: Words(es).message(for: "trial_over")), "model: trial over")
    (out, _) = await fail(APIError(code: "not_understood", status: 422))
    check(out == .failed(message: "No entendí los conceptos. Dilo otra vez con cada cosa y su precio, o escríbelos tú."), "model: not understood")
    (out, _) = await fail(APIError(code: "ai_failed", status: 502))
    check(out == .failed(message: "Algo salió mal. Inténtalo otra vez."), "model: anything else is the web's general line")
    (out, _) = await fail(.offline)
    check(out == .failed(message: "No hay conexión. Revisa tu internet e intenta otra vez."), "model: offline says so")
    (out, m) = await fail(APIError(code: "ai_setup", status: 501))
    check(out == .notSetUp(message: "Loro no está conectado todavía. Mientras tanto, puedes escribir los conceptos tú."), "model: AI not set up")
    m.startByHand()
    check(m.phase == .review && m.draft.lines.count == 1 && m.draft.transcript == job, "model: from there, by hand keeps the words")
  }
  // By hand.
  do {
    let (m, s) = make()
    m.startByHand(kind: .estimate)
    check(m.phase == .review && m.draft.kind == .estimate && m.summary.isEmpty, "by hand: straight to review")
    check(m.draft.lines.count == 1 && m.draft.lines[0].isBlank && m.draft.lines[0].quantity == "1" && m.draft.lines[0].source == .typed && m.draft.lines[0].confirmed, "by hand: one empty typed line")
    check(m.draft.ai == nil && !m.canContinue && !m.hasWork, "by hand: nothing to save or lose yet")
    check(m.problems.reason == "Falta el nombre del cliente.", "by hand: says what's missing")
    let refused = await m.save()
    if case .failure(let e) = refused { check(!e.sentences.isEmpty && e.message.contains("Falta el nombre del cliente."), "by hand: saving too early is refused in words") } else { check(false, "by hand: saving too early is refused") }
    check(s.saved.isEmpty, "by hand: nothing was sent")
    m.draft.customer.name = "Ana"
    m.draft.lines[0].description = "Baño completo"
    let only = m.draft.lines[0].id
    m.draft.setPrice(only, "8,500")
    check(m.canContinue && m.hasWork, "by hand: filled in, it can be saved")
    let ok = await m.save()
    check(ok == .success("doc-1") && m.savedId == "doc-1" && !m.canContinue && !m.hasWork, "by hand: saved")
    check(s.saved.count == 1 && s.saved[0] == m.draft.newDocument() && s.saved[0].ai == nil && s.saved[0].items[0].unitPriceCents == 850_000, "by hand: what was sent is the draft's body")
    _ = await m.save()
    check(s.saved.count == 1, "saving twice doesn't make two documents")
  }
  // Saving what Loro wrote: suggested prices first.
  do {
    let (m, s) = make([.success(Sample.parsed)])
    await m.understand(Sample.transcript, chosenKind: nil, spoken: true)
    // The sample asks one question; skipping it shows the first pass.
    await m.skipQuestions()
    check(!m.canContinue && m.problems.unconfirmed && m.problems.reason == "Confirma o cambia los precios sugeridos para continuar.", "save: waits for suggested prices")
    let early = await m.save()
    if case .failure(let e) = early { check(e.sentences == ["Confirma o cambia los precios sugeridos para continuar."], "save: refused with the reason") } else { check(false, "save: refused") }
    check(s.saved.isEmpty && m.saveErrors == ["Confirma o cambia los precios sugeridos para continuar."], "save: nothing sent, the reason is kept")
    let second = m.draft.lines[1].id
    m.draft.setConfirmed(second, true)
    m.clearSaveErrors()
    check(m.canContinue && m.saveErrors.isEmpty, "save: confirmed, it can go")
    // The server refuses: its checks come back in Spanish.
    s.saveFails = APIError(code: "invalid", status: 400, errors: ["customer.email: That email doesn't look right.", "payment: Choose at least one way to get paid.", "odd: Something new."])
    var result = await m.save()
    if case .failure(let e) = result {
      check(e.sentences == ["Ese correo no se ve bien.", "Escoge por lo menos una forma de pago.", "Something new."], "save: a 400's errors, in words")
    } else { check(false, "save: a 400 is a failure") }
    check(m.savedId == nil && !m.saving && m.saveErrors.count == 3, "save: still a draft after a refusal")
    s.saveFails = APIError(code: "limit_documents", status: 402)
    result = await m.save()
    if case .failure(let e) = result { check(e.message == "Llegaste al límite de facturas de tu plan este mes. Mira tu uso en Mi cuenta.", "save: a plan limit is explained") } else { check(false, "save: a 402 is a failure") }
    s.saveFails = APIError(code: "save_failed", status: 500)
    result = await m.save()
    if case .failure(let e) = result { check(e.sentences == ["Algo salió mal. Inténtalo otra vez."], "save: anything else is the general line") } else { check(false, "save: a 500 is a failure") }
    s.saveFails = nil
    result = await m.save()
    check(result == .success("doc-1") && s.saved.first?.ai == NewDocument.AI(model: "sample", promptVersion: "sample") && m.saveErrors.isEmpty, "save: then it works")
  }
  // Saved clients.
  do {
    let (m, s) = make([.success(parsed(customer: "María", prices: [1000]))])
    s.found = [Sample.customer]
    await m.understand("Factura para María cien", chosenKind: nil, spoken: false)
    for _ in 0..<50 where m.suggestions.isEmpty { try? await Task.sleep(nanoseconds: 10_000_000) }
    check(m.suggestions == [Sample.customer] && m.visibleSuggestions == [Sample.customer], "clients: the heard name is looked up")
    m.pick(Sample.customer)
    check(m.draft.customer.name == "María Fernanda Rodríguez" && m.draft.customer.company == "Restaurante La Esquina" && m.draft.customer.email == "maria@example.com" && m.draft.customer.phone == "(301) 555-0100", "clients: a pick fills all four fields")
    check(m.suggestions.isEmpty && m.problems.isEmpty, "clients: and the suggestions go away")
    m.draft.customer.name = "M"
    m.customerNameChanged()
    try? await Task.sleep(nanoseconds: 450_000_000)
    check(m.suggestions.isEmpty, "clients: one letter isn't looked up")
    m.draft.customer.name = "Mar"
    m.customerNameChanged()
    try? await Task.sleep(nanoseconds: 450_000_000)
    check(m.suggestions == [Sample.customer], "clients: typing a name looks it up a moment later")
  }
  // An outcome obtained elsewhere.
  do {
    let (m, _) = make()
    m.adopt(.failed(message: "x"))
    check(m.phase == .stopped(.failed(message: "x")), "adopt: a failure stops the flow")
    m.adopt(.ready(summary: "Listo."))
    check(m.phase == .review && m.summary == "Listo.", "adopt: ready opens the review")
  }
}
