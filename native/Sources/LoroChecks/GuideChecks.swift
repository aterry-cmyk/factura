import Foundation
import LoroCreate
import LoroDocs
import LoroKit
import LoroOnboarding
import LoroVoice

// Checks for the three things testers asked for on Dec 30: where the work is done (the job
// address), Loro's price guide (in Mis precios and under a document's line), and Loro waiting
// longer before he takes the turn. The numbers are the website's (lib/price-guide.ts and
// tests/price-guide.test.ts), one for one. Call `guideChecks()` from main.swift.

func guideChecks() {
  MainActor.assumeIsolated {
    decodeNewFields()
    addressRules()
    guideNumbers()
    guideWords()
    pauseRule()
    let finished = Flag()
    Task { @MainActor in
      await guideWire()
      await addressModel()
      await lineGuideModel()
      await priceListGuideModel()
      await setupGuideModel()
      finished.on = true
    }
    while !finished.on { RunLoop.main.run(mode: .default, before: Date(timeIntervalSinceNow: 0.01)) }
  }
}

private final class Flag { var on = false }

private func decode<T: Decodable>(_ json: String, as: T.Type = T.self) -> T? { try? JSONDecoder().decode(T.self, from: Data(json.utf8)) }
private func encoded<T: Encodable>(_ value: T) -> NSDictionary? {
  (try? JSONEncoder().encode(value)).flatMap { (try? JSONSerialization.jsonObject(with: $0)) as? NSDictionary }
}

// MARK: Old and new answers both read

@MainActor
private func decodeNewFields() {
  // A document from a server of before (the saved fixture has no jobAddress) and from today's.
  let folder = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Fixtures")
  if let data = try? Data(contentsOf: folder.appendingPathComponent("document.json")), var root = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any], var doc = root["doc"] as? [String: Any] {
    let old = try? JSONDecoder().decode(DocDetail.self, from: data)
    check(old != nil && old?.doc.jobAddress == nil, "document: one without jobAddress still reads")
    check(old.map { DocsLogic.jobAddress($0.doc) } == "", "document: and counts as having no address")
    doc["jobAddress"] = "812 Maple Avenue, Rockville, MD"
    root["doc"] = doc
    let now = (try? JSONSerialization.data(withJSONObject: root)).flatMap { try? JSONDecoder().decode(DocDetail.self, from: $0) }
    check(now?.doc.jobAddress == "812 Maple Avenue, Rockville, MD", "document: jobAddress is read")
    doc["jobAddress"] = ""
    root["doc"] = doc
    let none = (try? JSONSerialization.data(withJSONObject: root)).flatMap { try? JSONDecoder().decode(DocDetail.self, from: $0) }
    check(none?.doc.jobAddress == "" && none.map { DocsLogic.jobAddress($0.doc) } == "", "document: an empty jobAddress is read as none")
  } else {
    check(false, "fixture document.json is missing")
  }

  // What Loro understood, with and without the address.
  let parsedOld = #"{"kind":"invoice","customerName":"María","items":[],"notes":"","questions":[],"model":"m","promptVersion":"p"}"#
  let parsedNew = #"{"kind":"estimate","customerName":"María","items":[],"notes":"","jobAddress":"812 Maple Avenue, Rockville","questions":[],"model":"m","promptVersion":"p","say":"Listo."}"#
  check(decode(parsedOld, as: ParsedRequest.self).map { $0.jobAddress == nil } == true, "parse: an answer without jobAddress still reads")
  check(decode(parsedNew, as: ParsedRequest.self)?.jobAddress == "812 Maple Avenue, Rockville", "parse: jobAddress is read")
  let turn = decode(#"{"intent":"job","parsed":\#(parsedNew)}"#, as: VoiceReply.self)
  if case .job(let p)? = turn { check(p.jobAddress == "812 Maple Avenue, Rockville", "voice turn: the address comes with the draft") } else { check(false, "voice turn: a job with an address reads") }

  // The client search: rows from before have no address; today's do. It is never sent back.
  let rows = decode(#"[{"id":"c1","name":"Ana","company":"","email":"","phone":""},{"id":"c2","name":"Luis","company":"","email":"","phone":"","address":"9 Oak St, Bowie, MD"},{"id":"c3","name":"Eva","company":"","email":"","phone":"","address":""}]"#, as: [Customer].self)
  check(rows?.map(\.address) == [nil, "9 Oak St, Bowie, MD", ""], "customers: address is read when it is there")
  let sent = encoded(Customer(name: "Luis", address: "9 Oak St, Bowie, MD"))
  check(sent?["address"] == nil && Set((sent?.allKeys as? [String]) ?? []) == ["name", "company", "email", "phone"], "customers: a document's client goes out without an address")

  // The guide's answer: ranges, nothing, his own numbers, his state.
  let full = decode(#"{"guides":[{"lowCents":250,"highCents":450,"note":"Sube con techos altos y mucha preparación."},null],"yours":[{"cents":300,"unit":"sqft","from":"list"},null],"state":"MD"}"#, as: GuideAnswer.self)
  check(full?.guides == [PriceGuide(lowCents: 250, highCents: 450, note: "Sube con techos altos y mucha preparación."), nil], "guide: a range, and null for a job with no guide")
  check(full?.yours == [OwnPrice(cents: 300, unit: .sqft, from: "list"), nil] && full?.state == "MD", "guide: his own number and his state")
  check(full?.guide(0)?.lowCents == 250 && full?.guide(1) == nil && full?.guide(7) == nil && full?.own(0)?.fromList == true && full?.own(7) == nil, "guide: read by position, never out of bounds")
  let bare = decode(#"{"guides":[{"lowCents":6000,"highCents":9500}]}"#, as: GuideAnswer.self)
  check(bare?.guides == [PriceGuide(lowCents: 6000, highCents: 9500, note: "")] && bare?.yours == [] && bare?.state == "", "guide: yours, state and note may be missing")
  let odd = decode(#"{"guides":[{"lowCents":900,"highCents":450,"note":""},{"lowCents":0,"highCents":50,"note":""},"junk",{"lowCents":"x"},{"lowCents":100,"highCents":100,"note":7}],"yours":["junk",{"cents":0,"unit":"job","from":"past"},{"cents":220000,"unit":"furlong","from":"past"}],"state":5}"#, as: GuideAnswer.self)
  check(odd?.guides == [nil, nil, nil, nil, PriceGuide(lowCents: 100, highCents: 100)], "guide: an upside-down, zero or unreadable range is no guide")
  check(odd?.yours == [nil, nil, OwnPrice(cents: 220_000, unit: .job, from: "past")] && odd?.state == "", "guide: an unreadable own price is none; an unknown unit reads as the job")
  check(decode(#"{"state":"MD"}"#, as: GuideAnswer.self) == nil, "guide: an answer with no guides at all is a bad reply")

  // What goes out.
  let ask = encoded(GuideAsk(description: "Pintura interior", unit: .sqft))
  check(ask == ["description": "Pintura interior", "unit": "sqft"], "guide: a job is sent with its unit, and no quantity unless there is one")
  check(encoded(GuideAsk(description: "Ventanas", unit: .job, quantity: 3))?["quantity"] as? Double == 3, "guide: a line's quantity is sent")
  var body = CreateDraft(settings: Sample.settings, lang: .es).newDocument()
  check(encoded(body)?["jobAddress"] as? String == "", "save: the address key is always sent, empty when there is none")
  body.jobAddress = nil
  check(encoded(body)?["jobAddress"] == nil, "save: a body without an address has no key (what older builds send)")
}

// MARK: Where the work is done

@MainActor
private func addressRules() {
  typealias R = CreateRules
  check(R.cleanAddress("  812  Maple\tAvenue,\r\n Rockville \u{2028}MD\u{0007} ") == "812 Maple Avenue, Rockville MD", "address: one clean line")
  check(R.cleanAddress("") == "" && R.cleanAddress(" \n ") == "", "address: nothing is nothing")
  let long = String(repeating: "Calle Ocho ", count: 40)
  check(R.cleanAddress(long).utf16.count <= 300 && R.cleanAddress(long).hasPrefix("Calle Ocho Calle") && !R.cleanAddress(long).hasSuffix(" "), "address: cut at 300, ends trimmed")
  check(R.cleanAddress(String(repeating: "a", count: 299) + "🏠🏠").utf16.count == 299, "address: never half a character")
  check(R.maxAddressChars == 300, "address: 300 characters at most")
  check(R.typedAddress("812 Maple \nAvenue ") == "812 Maple  Avenue ", "address: typing keeps its spaces, never a line break")
  check(R.typedAddress(String(repeating: "x", count: 400)).count == 300, "address: typing stops at 300")

  // The client's own address, offered in one tap.
  let found = [Customer(name: "María López", address: "  9 Oak St,\nBowie, MD "), Customer(name: "Mario López", address: "1 Elm St"), Customer(name: "Ana Ruiz"), Customer(name: "Eva Paz", address: "  ")]
  check(R.clientAddress(named: " maría lópez ", among: found) == R.ClientAddress(name: "María López", address: "9 Oak St, Bowie, MD"), "offer: the saved client with exactly this name, capitals aside")
  check(R.clientAddress(named: "María", among: found) == nil, "offer: part of a name is not that client")
  check(R.clientAddress(named: "Ana Ruiz", among: found) == nil && R.clientAddress(named: "Eva Paz", among: found) == nil, "offer: a client with no address has none to offer")
  check(R.clientAddress(named: "M", among: [Customer(name: "M", address: "1 Elm St")]) == nil, "offer: one letter isn't a name")
  let hers = R.ClientAddress(name: "María López", address: "9 Oak St, Bowie, MD")
  check(R.addressOffer(typed: "  ", clientName: "María López", client: hers) == hers, "offer: shows while the job's address is empty")
  check(R.addressOffer(typed: "812 Maple", clientName: "María López", client: hers) == nil, "offer: gone once an address is typed")
  check(R.addressOffer(typed: "", clientName: "Mario López", client: hers) == nil && R.addressOffer(typed: "", clientName: "María López", client: nil) == nil, "offer: only for the client on screen")

  // The draft: filled from what he said, kept when he said none, sent clean.
  var d = CreateDraft(settings: Sample.settings, lang: .es)
  check(d.jobAddress.isEmpty, "draft: starts with no address")
  var parsed = Sample.parsed
  parsed.jobAddress = " 812 Maple Avenue,  Rockville "
  d.apply(parsed, chosenKind: nil)
  check(d.jobAddress == "812 Maple Avenue, Rockville", "draft: the address he said fills the field")
  parsed.jobAddress = ""
  d.apply(parsed, chosenKind: nil)
  check(d.jobAddress == "812 Maple Avenue, Rockville", "draft: saying none keeps what is there")
  parsed.jobAddress = nil
  d.jobAddress = "Typed by hand"
  d.apply(parsed, chosenKind: nil)
  check(d.jobAddress == "Typed by hand", "draft: an older server's answer keeps what is typed")
  d.jobAddress = "  1200 Main St \n Apt 4  "
  check(d.newDocument().jobAddress == "1200 Main St Apt 4", "draft: sent as one clean line")
  for line in d.lines { d.setConfirmed(line.id, true) }
  d.customer = Customer(name: "María", email: "", phone: "")
  let withAddress = CreateRules.problems(d, lang: .es)
  d.jobAddress = ""
  check(withAddress.isEmpty && CreateRules.problems(d, lang: .es).isEmpty, "draft: with or without an address, nothing stops the save")
  d.jobAddress = String(repeating: "Avenida ", count: 100)
  check(CreateRules.problems(d, lang: .es).isEmpty && (d.newDocument().jobAddress ?? "").utf16.count <= 300, "draft: a very long address is cut, never refused")

  // A saved document opened to be changed.
  let open = CreateDraft(doc: Sample.doc, settings: Sample.settings, lang: .es)
  check(open.jobAddress == Sample.jobAddress && open.customer.address == nil, "edit: opens with the document's address")
  var older = Sample.doc
  older.jobAddress = nil
  check(CreateDraft(doc: older, settings: Sample.settings, lang: .es).jobAddress.isEmpty, "edit: a document from an older server opens with none")

  // On the document's page.
  typealias L = DocsLogic
  var doc = Sample.doc
  check(L.jobAddress(doc) == Sample.jobAddress && !L.offersJobAddress(doc), "page: a document with an address shows it")
  doc.jobAddress = "  "
  check(L.jobAddress(doc).isEmpty && L.offersJobAddress(doc), "page: a sent one with none offers to add it")
  for status in DocStatus.allCases {
    doc.status = status
    check(L.offersJobAddress(doc) == (status == .draft || status == .sent), "page: \(status) offers the address only while it can be changed")
  }
  check(L.jobAddressLabel(Words(.es)) == "Dirección del trabajo" && L.jobAddressLabel(Words(.en)) == "Job address", "page: the heading")
  check(L.addJobAddress(Words(.es)) == "Agregar la dirección del trabajo" && L.addJobAddress(Words(.en)) == "Add the job address", "page: the words to add one")
  check(L.mapsURL("812 Maple Avenue, Rockville, MD 20850")?.absoluteString == "https://maps.apple.com/?q=812%20Maple%20Avenue%2C%20Rockville%2C%20MD%2020850", "maps: the address, escaped")
  check(L.mapsURL("Calle 8 #12 & Peña + Río")?.absoluteString == "https://maps.apple.com/?q=Calle%208%20%2312%20%26%20Pe%C3%B1a%20%2B%20R%C3%ADo", "maps: #, &, + and accents stay part of the address")
  check(L.mapsURL("  ") == nil && L.mapsURL("") == nil, "maps: no address, no link")
  check(L.addressFitsInHalf(Sample.jobAddress) && !L.addressFitsInHalf(String(repeating: "x", count: 49)), "page: a long address gets the sheet's whole width")
}

@MainActor
private func addressModel() async {
  // Opening a saved document looks for its client's own address; nothing is suggested unasked.
  let server = SampleService()
  var doc = Sample.doc
  doc.jobAddress = ""
  server.detail.doc = doc
  let m = CreateModel(service: server, settings: Sample.settings, lang: .es, editing: doc)
  check(m.addressOffer == nil && !m.changed, "edit: no offer before the client is looked up")
  await m.lookUpClientAddress()
  check(m.addressOffer == CreateRules.ClientAddress(name: Sample.customer.name, address: "455 Hungerford Dr, Rockville, MD 20850"), "edit: her own address is offered")
  check(m.suggestions.isEmpty && m.visibleSuggestions.isEmpty && !m.changed, "edit: looking it up suggests no clients and changes nothing")
  m.useClientAddress()
  check(m.draft.jobAddress == "455 Hungerford Dr, Rockville, MD 20850" && m.addressOffer == nil && m.changed && m.canContinue, "edit: one tap fills it, and it can be saved")
  let saved = await m.save()
  check((try? saved.get()) == doc.id && server.lastEdit?.jobAddress == "455 Hungerford Dr, Rockville, MD 20850", "edit: the address goes with the changes")
  check(server.detail.doc.jobAddress == "455 Hungerford Dr, Rockville, MD 20850", "edit: and the document has it")

  // Emptying the field clears it on the server ("" is sent, not left out).
  let again = CreateModel(service: server, settings: Sample.settings, lang: .es, editing: server.detail.doc)
  again.draft.jobAddress = "   "
  check(again.changed, "edit: emptying the address is a change")
  _ = await again.save()
  check(server.lastEdit?.jobAddress == "" && server.detail.doc.jobAddress == "", "edit: an emptied address is cleared")
  // A body from a build of before (no key) leaves the address alone.
  server.detail.doc.jobAddress = "9 Oak St"
  var old = CreateDraft(doc: server.detail.doc, settings: Sample.settings, lang: .es).newDocument()
  old.jobAddress = nil
  old.notes = "Otra nota"
  _ = try? await server.updateDocument(doc.id, old)
  check(server.detail.doc.jobAddress == "9 Oak St" && server.detail.doc.notes == "Otra nota", "sample server: a missing key keeps the address")

  // A new document: said, typed over, and saved.
  let maker = CreateModel(service: server, settings: Sample.settings, lang: .es)
  var parsed = Sample.parsed
  parsed.questions = []
  parsed.jobAddress = "812 Maple Avenue, Rockville"
  maker.take(parsed, transcript: Sample.transcript, chosenKind: nil)
  check(maker.draft.jobAddress == "812 Maple Avenue, Rockville" && maker.phase == .review, "create: the address he said is on the review")
  for line in maker.draft.lines { maker.draft.setConfirmed(line.id, true) }
  _ = await maker.save()
  check(server.lastCreate?.jobAddress == "812 Maple Avenue, Rockville", "create: and is saved with the document")

  // Picking a saved client: their address is offered, never put on the document's client.
  let picker = CreateModel(service: server, settings: Sample.settings, lang: .es)
  picker.startByHand()
  picker.pick(Sample.savedClient)
  check(picker.draft.customer.address == nil && picker.draft.customer.name == Sample.customer.name, "pick: the client goes on the draft without their address")
  check(picker.addressOffer?.address == "455 Hungerford Dr, Rockville, MD 20850", "pick: and it is offered for the job")
  picker.draft.customer.name = "Otra Persona"
  check(picker.addressOffer == nil, "pick: another name on screen, no offer")
  picker.draft.customer.name = Sample.customer.name
  picker.draft.jobAddress = "Somewhere else"
  picker.useClientAddress()
  check(picker.draft.jobAddress == "Somewhere else", "pick: an address already typed is never replaced")
}

// MARK: The guide's numbers and words

@MainActor
private func guideNumbers() {
  typealias G = GuideLogic
  // His price against the guide (tests/price-guide.test.ts).
  let g = PriceGuide(lowCents: 25_000, highCents: 45_000)
  check(G.against(30_000, g) == .ok, "against: inside the range")
  check(G.against(15_000, g) == .ok, "against: exactly 60% of the low end is still fine")
  check(G.against(14_999, g) == .low, "against: under 60% of the low end is far under")
  check(G.against(72_000, g) == .ok, "against: exactly 160% of the high end is still fine")
  check(G.against(72_001, g) == .high, "against: over 160% of the high end is far over")
  check(G.warning(30_000, g, .es) == nil && G.warning(15_000, g, .en) == nil, "warning: silent within reason")
  check(G.warning(9_000, g, .es) == "Tu precio está muy por debajo de lo típico. Revisa que cubra tu tiempo y los materiales.", "warning: far under, Spanish")
  check(G.warning(9_000, g, .en) == "Your price is well under what's typical. Check that it covers your time and materials.", "warning: far under, English")
  check(G.warning(90_000, g, .es) == "Tu precio está muy por encima de lo típico. Si es por algo especial del trabajo, dilo en el detalle.", "warning: far over, Spanish")
  check(G.warning(90_000, g, .en) == "Your price is well over what's typical. If the job calls for it, say why in the detail.", "warning: far over, English")

  // The round middle: quarters under $10, dollars under $100, fives under $1,000, twenty-fives above.
  check(G.mid(PriceGuide(lowCents: 250, highCents: 450)) == 350, "mid: $2.50–$4.50 → $3.50")
  check(G.mid(PriceGuide(lowCents: 6000, highCents: 9500)) == 7800, "mid: $77.50 → $78")
  check(G.mid(PriceGuide(lowCents: 45_000, highCents: 90_000)) == 67_500, "mid: $675")
  check(G.mid(PriceGuide(lowCents: 380_000, highCents: 700_000)) == 540_000, "mid: $5,400")
  check(G.mid(PriceGuide(lowCents: 110, highCents: 120)) == 120, "mid: never outside the range")
  check(G.mid(PriceGuide(lowCents: 100, highCents: 110)) == 100, "mid: $1.05 → $1.00, kept inside")
  check(G.mid(PriceGuide(lowCents: 900, highCents: 1100)) == 1000, "mid: at $10 the step is a dollar")
  check(G.mid(PriceGuide(lowCents: 9_900, highCents: 10_100)) == 10_000, "mid: at $100 the step is five dollars")
  check(G.mid(PriceGuide(lowCents: 99_000, highCents: 101_000)) == 100_000, "mid: at $1,000 the step is twenty-five dollars")
  check(G.mid(PriceGuide(lowCents: 180_000, highCents: 320_000)) == 250_000, "mid: $1,800–$3,200 → $2,500")
  check(G.mid(PriceGuide(lowCents: 1225, highCents: 1250)) == 1225, "mid: $12.375 rounds to $12, kept inside the range: the low end")
  check(G.amounts(PriceGuide(lowCents: 250, highCents: 450)) == [250, 350, 450], "amounts: low, the round middle, high")
  check(G.amounts(PriceGuide(lowCents: 110, highCents: 120)) == [110, 120] && G.amounts(PriceGuide(lowCents: 500, highCents: 500)) == [500], "amounts: each once")

  // Which guide belongs to which line.
  check(G.key("  Pintura Interior ", .sqft) == "pintura interior|sqft" && G.key("Pintura interior", .hour) != G.key("Pintura interior", .sqft), "key: the job's name and its unit")
  check(G.lineKey(" Pintura   Interior ", quantity: 1) == "pintura interior|1" && G.lineKey("Ventanas", quantity: 2.5) == "ventanas|2.5", "line key: the description and the quantity")
  check(G.quantity(nil) == 1 && G.quantity(0) == 1 && G.quantity(3) == 3 && G.quantity(.nan) == 1, "quantity: empty or zero counts as one")
  check(G.askedQuantity(1) == nil && G.askedQuantity(400) == 400 && G.askedQuantity(-2) == nil && G.askedQuantity(0.5) == 0.5, "quantity: sent only when it isn't 1")
  check(G.job("  Pintura \n interior ") == "Pintura interior" && !G.askable("ab") && !G.askable("  a   ") && G.askable("IVA"), "job: three characters or more can be asked about")
  check(G.atOnce == 12 && G.minChars == 3, "ask: twelve at once, three characters")

  // Which lines one tap asks: a name, no guide yet, the ones without a price first, twelve at most.
  let rows = (1...15).map { n in G.Row(id: "r\(n)", description: n == 3 ? "ab" : "Trabajo \(n)", unit: .job, priced: n % 2 == 1) }
  let first = G.toAsk(rows) { _ in false }
  check(first.count == 12, "ask: twelve per tap")
  check(first.prefix(7).map(\.id) == ["r2", "r4", "r6", "r8", "r10", "r12", "r14"], "ask: the lines without a price go first")
  check(first.suffix(5).map(\.id) == ["r1", "r5", "r7", "r9", "r11"], "ask: then the priced ones, in order, skipping one with no name")
  let asked = Set(first.map(\.id))
  check(G.toAsk(rows) { asked.contains($0.id) }.map(\.id) == ["r13", "r15"], "ask: a second tap asks for the rest")
  check(G.toAsk(rows) { _ in true }.isEmpty, "ask: nothing left once every line has its guide")
  check(G.asks([G.Row(id: "a", description: "  Pintura interior ", unit: .sqft, priced: true)]) == [GuideAsk(description: "Pintura interior", unit: .sqft)], "ask: the name trimmed, the unit, no quantity")
}

@MainActor
private func guideWords() {
  typealias G = GuideLogic
  check(G.money(250, .es) == "$2.50" && G.money(45_000, .es) == "$450" && G.money(220_000, .en) == "$2,200", "money: no .00 on whole dollars")
  check(G.range(PriceGuide(lowCents: 250, highCents: 450), unit: .sqft, state: "MD", lang: .es) == "$2.50–$4.50 por pie² en MD", "range: Spanish, with the state")
  check(G.range(PriceGuide(lowCents: 45_000, highCents: 90_000), unit: .job, state: "", lang: .en) == "$450–$900 per job", "range: English, without a state")
  check(PriceUnit.allCases.map { G.per($0, .es) } == ["por trabajo", "por hora", "por día", "por pie²", "por pie lineal", "por cuarto", "cada uno"], "units: the website's Spanish")
  check(PriceUnit.allCases.map { G.per($0, .en) } == ["per job", "per hour", "per day", "per sq ft", "per linear ft", "per room", "each"], "units: the website's English")
  check(G.typical("$2.50–$4.50 por pie² en MD", .es) == "Lo típico: $2.50–$4.50 por pie² en MD." && G.typical("$450–$900 per job", .en) == "Typical: $450–$900 per job.", "typical: the line that is read first")
  let big = PriceGuide(lowCents: 180_000, highCents: 320_000)
  check(G.lineRange(big, quantity: 1, state: "MD", lang: .es) == "$1,800–$3,200 en MD", "line: the range for one")
  check(G.lineRange(big, quantity: 3, state: "MD", lang: .es) == "$1,800–$3,200 por unidad en MD" && G.lineRange(big, quantity: 3, state: "", lang: .en) == "$1,800–$3,200 per unit", "line: per unit when there are several")
  check(G.ownText(OwnPrice(cents: 300, unit: .sqft, from: "list"), .es) == "En tu lista: $3 por pie².", "own: from his list")
  check(G.ownText(OwnPrice(cents: 300, unit: .sqft, from: "list"), .en) == "On your list: $3 per sq ft.", "own: from his list, English")
  check(G.ownText(OwnPrice(cents: 220_000, unit: .job, from: "past"), .en) == "You charged $2,200 for this before." && G.ownText(OwnPrice(cents: 220_000, unit: .job, from: "past"), .es) == "Cobraste $2,200 por esto antes.", "own: what he charged before")
  check(G.button(.es) == "Guía de precios de Loro" && G.button(.en) == "Loro's price guide", "words: the button")
  check(G.ask(.es) == "¿Cuánto cobrar?" && G.ask(.en) == "What to charge?", "words: the link under a line")
  check(G.noneForUnit(.es) == "Loro no tiene una guía para este trabajo con esta unidad." && G.noneForUnit(.en) == "Loro has no guide for this job with this unit.", "words: no guide, in the list")
  check(G.noneForLine(.es) == "Loro no tiene una guía para este trabajo. Descríbelo con más detalle y pregunta otra vez.", "words: no guide, on a line")
  check(G.caution(.es) == "La guía es lo que se cobra normalmente por un trabajo así, según Loro. No es una cotización: tu precio lo decides tú.", "words: the caution")
  check(G.caution(.en) == "The guide is what's normally charged for a job like this, according to Loro. It isn't a quote: you decide your price.", "words: the caution, English")
  check(G.lineCaution(.es) == "Es una guía de Loro, no una cotización: tu precio lo decides tú." && G.lineCaution(.en) == "This is Loro's guide, not a quote: you decide your price.", "words: the caution on a line")
  check(G.checking(.es) == "Loro está viendo qué se cobra…" && G.checking(.en) == "Loro is checking what's typical…", "words: while he looks")

  // Why it didn't come.
  let es = Words(.es)
  check(G.failure(APIError(code: "limit_ai", status: 402), .es) == es.message(for: "limit_ai"), "failure: the plan's own words on a limit")
  check(G.failure(APIError(code: "trial_over", status: 402), .en) == Words(.en).message(for: "trial_over"), "failure: the trial that ended")
  check(G.failure(APIError(code: "ai_setup", status: 501), .es) == "Loro no está conectado todavía (falta la clave de IA).", "failure: the AI isn't set up")
  check(G.failure(APIError(code: "ai_key", status: 501), .es) == es.message(for: "ai_key") && G.failure(APIError(code: "setup", status: 501), .es) == es.message(for: "ai_setup"), "failure: any 501 says Loro isn't connected")
  check(G.failure(APIError(code: "failed", status: 404), .es) == "Todavía no está disponible. Actualiza Loro en unos días." && G.failure(APIError(code: "failed", status: 405), .en) == "Not available yet. Update Loro in a few days.", "failure: a server from before the guide")
  check(G.failure(APIError.offline, .es) == es.message(for: "offline"), "failure: no connection")
  check(G.failure(APIError(code: "guide_failed", status: 502), .es) == "Loro no pudo dar la guía esta vez. Intenta otra vez." && G.failure(APIError(code: "invalid", status: 400), .en) == "Loro couldn't give the guide this time. Try again.", "failure: anything else")

  // The words in the list: his own number is only said when it comes from an earlier document.
  let listed = GuideLogic.listWords(PriceGuide(lowCents: 250, highCents: 450, note: "Sube con techos altos."), yours: OwnPrice(cents: 300, unit: .sqft, from: "list"), unit: .sqft, state: "MD", lang: .es)
  check(listed.typical == "Lo típico: $2.50–$4.50 por pie² en MD." && listed.more == "Sube con techos altos.", "list: the range and the note")
  let before = GuideLogic.listWords(PriceGuide(lowCents: 45_000, highCents: 90_000), yours: OwnPrice(cents: 60_000, unit: .job, from: "past"), unit: .job, state: "", lang: .es)
  check(before.typical == "Lo típico: $450–$900 por trabajo." && before.more == "Cobraste $600 por esto antes.", "list: what he charged before is said")
}

// MARK: Over the wire

private final class GuideWire: URLProtocol {
  struct Asked { var method: String; var path: String; var body: Data }
  nonisolated(unsafe) static var asked: [Asked] = []
  nonisolated(unsafe) static var status = 200
  nonisolated(unsafe) static var reply = "{}"

  override class func canInit(with request: URLRequest) -> Bool { true }
  override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
  override func startLoading() {
    var body = request.httpBody ?? Data()
    if let stream = request.httpBodyStream {
      stream.open()
      var buffer = [UInt8](repeating: 0, count: 4096)
      while stream.hasBytesAvailable {
        let n = stream.read(&buffer, maxLength: buffer.count)
        if n <= 0 { break }
        body.append(buffer, count: n)
      }
      stream.close()
    }
    GuideWire.asked.append(Asked(method: request.httpMethod ?? "", path: request.url?.path ?? "", body: body))
    let response = HTTPURLResponse(url: request.url!, statusCode: GuideWire.status, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": "application/json"])!
    client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
    client?.urlProtocol(self, didLoad: Data(GuideWire.reply.utf8))
    client?.urlProtocolDidFinishLoading(self)
  }
  override func stopLoading() {}
  static func json(_ a: Asked?) -> NSDictionary? { a.flatMap { (try? JSONSerialization.jsonObject(with: $0.body)) as? NSDictionary } }
}

@MainActor
private func guideWire() async {
  let config = URLSessionConfiguration.ephemeral
  config.protocolClasses = [GuideWire.self]
  let api = LoroAPI(base: URL(string: "https://loro.test")!, session: URLSession(configuration: config))
  func answer(_ status: Int, _ body: String) { GuideWire.asked = []; GuideWire.status = status; GuideWire.reply = body }
  func code(_ work: () async throws -> Void) async -> APIError? {
    do { try await work(); return nil } catch { return error as? APIError }
  }

  answer(200, #"{"guides":[{"lowCents":250,"highCents":450,"note":"Sube con techos altos y mucha preparación."},null],"yours":[{"cents":300,"unit":"sqft","from":"list"},null],"state":"MD"}"#)
  let got = try? await api.priceGuide([GuideAsk(description: "Pintura interior", unit: .sqft, quantity: 400), GuideAsk(description: "Cambio de inodoro", unit: .job)])
  check(GuideWire.asked.first?.method == "POST" && GuideWire.asked.first?.path == "/api/prices/guide", "POST /api/prices/guide")
  let items = GuideWire.json(GuideWire.asked.first)?["items"] as? [NSDictionary]
  check(items == [["description": "Pintura interior", "unit": "sqft", "quantity": 400], ["description": "Cambio de inodoro", "unit": "job"]], "guide: the jobs as the server reads them")
  check(got?.guide(0) == PriceGuide(lowCents: 250, highCents: 450, note: "Sube con techos altos y mucha preparación.") && got?.guide(1) == nil && got?.state == "MD", "guide: the answer")
  answer(200, #"{"guides":[]}"#)
  _ = try? await api.priceGuide((1...20).map { GuideAsk(description: "Trabajo \($0)", unit: .job) })
  check((GuideWire.json(GuideWire.asked.first)?["items"] as? [Any])?.count == 12, "guide: never more than twelve in one question")

  answer(402, #"{"error":"limit_ai"}"#)
  let limit = await code { _ = try await api.priceGuide([GuideAsk(description: "Pintura", unit: .job)]) }
  check(limit?.planBlock == true && limit?.code == "limit_ai", "guide: a plan limit comes back as its code")
  answer(501, #"{"error":"ai_setup"}"#)
  let setup = await code { _ = try await api.priceGuide([GuideAsk(description: "Pintura", unit: .job)]) }
  check(setup?.notSetUp == true && setup?.code == "ai_setup", "guide: the AI not set up")
  answer(404, "<html>Not found</html>")
  let older = await code { _ = try await api.priceGuide([GuideAsk(description: "Pintura", unit: .job)]) }
  check(older?.status == 404 && older.map { GuideLogic.failure($0, .es) } == Words(.es).notYet, "guide: a server from before answers 404, said as not available yet")
  answer(200, "not json")
  let bad = await code { _ = try await api.priceGuide([GuideAsk(description: "Pintura", unit: .job)]) }
  check(bad?.code == "bad_reply", "guide: an answer that can't be read")

  // A document's address goes out on create and on change, and the search's address comes in.
  answer(200, #"{"id":"d9"}"#)
  var draft = CreateDraft(doc: Sample.doc, settings: Sample.settings, lang: .es)
  draft.jobAddress = " 812 Maple Avenue,\nRockville "
  _ = try? await api.createDocument(draft.newDocument())
  check(GuideWire.asked.first?.path == "/api/documents" && GuideWire.json(GuideWire.asked.first)?["jobAddress"] as? String == "812 Maple Avenue, Rockville", "POST /api/documents carries jobAddress")
  check((GuideWire.json(GuideWire.asked.first)?["customer"] as? NSDictionary)?["address"] == nil, "POST: the client goes without an address of their own")
  answer(200, #"{"id":"d1","wasSent":true}"#)
  draft.jobAddress = ""
  _ = try? await api.updateDocument("d1", draft.newDocument())
  check(GuideWire.asked.first?.method == "PUT" && GuideWire.json(GuideWire.asked.first)?["jobAddress"] as? String == "", "PUT sends \"\" to clear the address")
  answer(200, #"[{"id":"c1","name":"María López","company":"","email":"","phone":"+13015550100","address":"9 Oak St, Bowie, MD"}]"#)
  let found = try? await api.searchCustomers("María")
  check(found?.first?.address == "9 Oak St, Bowie, MD", "GET /api/customers?q= rows carry the client's address")
}

// MARK: Under a document's line

@MainActor
private func lineGuideModel() async {
  let server = SampleService()
  var draft = CreateDraft(settings: Sample.settings, lang: .es)
  draft.customer.name = "Juan Pérez"
  draft.lines = [
    .init(description: "Pintura interior de sala y comedor", quantity: "1", price: "450", source: .said),
    .init(description: "Pintura de un cuarto", quantity: "3", price: "", source: .suggested, basis: "Precio estimado.", confirmed: false),
    .init(description: "Retiro de escombros", quantity: "1", price: "200", source: .typed),
    .init(description: "ab", quantity: "1", price: "5", source: .typed),
  ]
  let m = CreateModel(service: server, settings: Sample.settings, lang: .es, draft: draft)
  let ids = m.draft.lines.map(\.id)
  check(m.draft.lines.map { m.offersGuide($0) } == [true, true, true, false], "line: the link shows from three characters")
  check(m.draft.lines.allSatisfy { m.lineGuide(for: $0) == nil }, "line: nothing shows until it is asked")

  await m.askLineGuide(ids[0])
  check(server.guideAsks.last == [GuideAsk(description: "Pintura interior de sala y comedor", unit: .job)], "line: asked for the whole job, with no quantity when it is 1")
  if case .ok(let g, let yours, let place)? = m.lineGuide(for: m.draft.lines[0]) {
    check(g == Sample.guides["pintura interior de sala y comedor"] && yours == OwnPrice(cents: 42_000, unit: .job, from: "past") && place == "MD", "line: the range, what he charged before, his state")
    let words = CreateRules.guideWords(g, yours: yours, place: place, line: m.draft.lines[0], lang: .es)
    check(words.typical == "Lo típico: $350–$650 en MD." && words.more == "Depende del tamaño de los cuartos y de la preparación. Cobraste $420 por esto antes.", "line: the words")
  } else { check(false, "line: the guide arrives") }
  check(m.draft.lines[0].price == "450" && m.draft.lines[0].source == .said, "line: asking changes nothing on the line")

  await m.askLineGuide(ids[1])
  check(server.guideAsks.last == [GuideAsk(description: "Pintura de un cuarto", unit: .job, quantity: 3)], "line: the quantity goes along when it isn't 1")
  if case .ok(let g, let yours, let place)? = m.lineGuide(for: m.draft.lines[1]) {
    let words = CreateRules.guideWords(g, yours: yours, place: place, line: m.draft.lines[1], lang: .es)
    check(words.typical == "Lo típico: $350–$650 por unidad en MD." && words.more == "Depende del tamaño y de cuántas manos. En tu lista: $450 por cuarto.", "line: per unit, and his list's price")
  } else { check(false, "line: the guide for several arrives") }
  // Tapping an amount is him choosing it: typed, confirmed, no longer a suggestion.
  check(m.draft.lines[1].needsConfirm, "line: a suggestion still waits before the tap")
  m.useGuide(ids[1], cents: 50_000)
  check(m.draft.lines[1].price == "500" && m.draft.lines[1].source == .typed && m.draft.lines[1].confirmed && m.draft.lines[1].basis == nil, "line: a tapped amount is his own price")
  check(m.lineGuide(for: m.draft.lines[1]) != nil, "line: the guide stays while the price changes")

  await m.askLineGuide(ids[2])
  check(m.lineGuide(for: m.draft.lines[2]) == LineGuide.State.none, "line: a job Loro has no guide for says so")
  let before = server.guideAsks.count
  await m.askLineGuide(ids[3])
  check(server.guideAsks.count == before && m.lineGuide(for: m.draft.lines[3]) == nil, "line: two letters are never asked about")

  // The guide is for the words and the quantity it was asked about.
  m.draft.lines[0].description = "Pintura interior de sala, comedor y pasillo"
  check(m.lineGuide(for: m.draft.lines[0]) == nil, "line: changing the description brings the link back")
  m.draft.lines[0].description = "Pintura interior de sala y comedor"
  check(m.lineGuide(for: m.draft.lines[0]) != nil, "line: the same words again, the same guide")
  m.draft.lines[0].quantity = "2"
  check(m.lineGuide(for: m.draft.lines[0]) == nil, "line: changing the quantity brings the link back")
  m.draft.lines[0].quantity = "1"

  // When it doesn't come.
  for (error, said) in [
    (APIError(code: "limit_ai", status: 402), Words(.es).message(for: "limit_ai")),
    (APIError(code: "ai_setup", status: 501), "Loro no está conectado todavía (falta la clave de IA)."),
    (APIError(code: "failed", status: 404), "Todavía no está disponible. Actualiza Loro en unos días."),
    (APIError(code: "guide_failed", status: 502), "Loro no pudo dar la guía esta vez. Intenta otra vez."),
  ] {
    let down = SampleService(failWith: error)
    let f = CreateModel(service: down, settings: Sample.settings, lang: .es, draft: draft)
    await f.askLineGuide(ids[0])
    check(f.lineGuide(for: f.draft.lines[0]) == .failed(said) && f.lastError == error, "line: \(error.status) says \(said)")
    check(f.draft == draft, "line: a failed guide changes nothing")
  }
  // A stand-in that has no guide at all (the protocol's own answer) reads as "not connected".
  check(GuideLogic.failure(APIError(code: "setup", status: 501), .en) == "Loro isn't connected yet (the AI key is missing).", "line: no guide on the server, in English")
}

// MARK: In Mis precios

@MainActor
private func priceListGuideModel() async {
  let server = SampleService()
  let m = MyPricesModel(service: server, lang: .es, preloaded: Sample.prices)
  var painting: PriceGroup { m.groups.first { $0.id == "painting" }! }
  var general: PriceGroup { m.groups.first { $0.id == "general" }! }
  check(m.offersGuide(painting) && m.canAskGuide(painting) && !m.guideBusy(painting) && !m.showsGuideCaution, "list: each group offers the guide; no caution before one shows")
  check(m.lines.allSatisfy { m.guide(for: $0) == nil }, "list: nothing shows until it is asked")

  await m.askGuide(painting)
  check(server.guideAsks == [[GuideAsk(description: "Pintura interior", unit: .sqft), GuideAsk(description: "Pintura de un cuarto", unit: .room)]], "list: one question for the group's lines, each with its unit")
  check(m.guide(for: m.lines[0]) == .ok(guide: PriceGuide(lowCents: 250, highCents: 450, note: "Sube con techos altos y mucha preparación."), yours: OwnPrice(cents: 300, unit: .sqft, from: "list")), "list: the range under the line")
  check(m.guideState == "MD" && m.showsGuideCaution && !m.canAskGuide(painting) && m.canAskGuide(general), "list: his state, the caution, and the group has nothing left to ask")
  check(m.guide(for: m.lines[2]) == nil, "list: another group's lines weren't asked")
  await m.askGuide(painting)
  check(server.guideAsks.count == 1, "list: a group with every guide isn't asked again")

  // Nothing is saved or filled in by the guide; a tapped amount fills the box and waits for Guardar.
  check(!m.canSave && m.lines[0].price == "3", "list: the guide alone changes nothing")
  m.useGuide(350, line: "p1")
  check(m.lines[0].price == "3.50" && m.lines[0].saved?.unitPriceCents == 300 && PricesLogic.changed(m.lines[0]) && m.pending.count == 1 && m.canSave, "list: a tapped amount is in the box, not saved until Guardar")
  check(m.guide(for: m.lines[0]) != nil, "list: the guide stays when the price changes")

  // A guide belongs to the job name and the unit it was asked for.
  m.lines[0].unit = .hour
  check(m.guide(for: m.lines[0]) == nil && m.canAskGuide(painting), "list: change the unit and the guide is gone (and can be asked again)")
  m.lines[0].unit = .sqft
  check(m.guide(for: m.lines[0]) != nil, "list: the same unit again, the same guide")
  m.lines[0].description = "Pintura interior de casa"
  check(m.guide(for: m.lines[0]) == nil, "list: change the name and the guide is gone")
  m.lines[0].description = "Pintura interior"

  // No guide for a job with that unit is said plainly.
  let odd = MyPricesModel(service: server, lang: .es, preloaded: MyPrices(items: [PriceItem(id: "x1", description: "Lavado a presión", unit: .day, unitPriceCents: 28_000)], starters: []))
  await odd.askGuide(odd.groups[0])
  check(odd.guide(for: odd.lines[0]) == PriceGuideView.none && !odd.showsGuideCaution, "list: no guide is its own state, and brings no caution")

  // Twelve per tap, the lines without a price first; tap again for the rest.
  let big = MyPricesModel(service: server, lang: .es, preloaded: MyPrices())
  for n in 1...11 { big.lines.append(PriceLine(description: "Trabajo \(n)", price: "\(10 * n)", unit: .each)) }
  for n in 1...3 { big.lines.append(PriceLine(description: "Nuevo \(n)", price: n == 2 ? "40" : "", unit: .hour)) }
  big.lines.append(PriceLine(description: "ab", price: "", unit: .hour))
  var all: PriceGroup { big.groups.first { $0.id == "new" }! }
  check(big.groups.count == 1 && all.lines.count == 15, "list: lines not saved yet are one group")
  server.guides["nuevo 2"] = PriceGuide(lowCents: 3000, highCents: 6000)
  await big.askGuide(all)
  let firstTap = server.guideAsks.last ?? []
  check(firstTap.count == 12 && firstTap.prefix(2).map(\.description) == ["Nuevo 1", "Nuevo 3"] && firstTap[2].description == "Trabajo 1", "list: twelve at most, the ones without a price first")
  check(!firstTap.contains { $0.description == "ab" }, "list: a line with no real name isn't asked about")
  check(big.canAskGuide(all), "list: the rest waits for another tap")
  await big.askGuide(all)
  check(server.guideAsks.last?.map(\.description) == ["Trabajo 11", "Nuevo 2"] && !big.canAskGuide(all), "list: the second tap asks for the rest, and then there is nothing left")
  check(big.guide(for: big.lines[12]) == .ok(guide: PriceGuide(lowCents: 3000, highCents: 6000), yours: nil), "list: a new line gets its guide too")

  // The common jobs (a name and a unit, no price yet) are asked the same way.
  let starters = MyPricesModel(service: server, lang: .es, preloaded: MyPrices(items: [], starters: Sample.prices.starters))
  check(starters.offersStarterGuide && starters.canAskStarterGuide, "starters: the common jobs offer the guide")
  await starters.askStarterGuide()
  check(server.guideAsks.last?.map(\.description) == Sample.prices.starters.map(\.description) && server.guideAsks.last?.map(\.unit) == Sample.prices.starters.map(\.unit), "starters: asked with their own units")
  let exterior = Sample.prices.starters[0]
  check(starters.guide(for: exterior) == .ok(guide: Sample.guides["pintura exterior"]!, yours: nil) && starters.guide(for: Sample.prices.starters[1]) == PriceGuideView.none, "starters: a range, or none, under each")
  starters.useGuide(450, starter: exterior)
  check(starters.starterPrices[exterior.key] == "4.50" && starters.pending == [PriceDraft(description: "Pintura exterior", unit: .sqft, unitPriceCents: 450, trade: "painting")], "starters: a tapped amount is the price to save")
  check(!starters.canAskStarterGuide && starters.showsGuideCaution, "starters: nothing left to ask, and the caution shows")

  // When it doesn't come: the sentence above Guardar, nothing left "looking", and the app is told.
  var told = 0
  let down = MyPricesModel(service: SampleService(failWith: APIError(code: "limit_ai", status: 402)), lang: .es, preloaded: Sample.prices, explain: { _ in told += 1; return "explained" })
  await down.askGuide(down.groups[0])
  check(down.notice == .init(ok: false, text: Words(.es).message(for: "limit_ai")) && told == 1, "list: a plan limit is said in the plan's words")
  check(down.guides.isEmpty && down.canAskGuide(down.groups[0]) && !down.showsGuideCaution, "list: a failed question leaves nothing behind and can be asked again")
  let older = MyPricesModel(service: SampleService(failWith: APIError(code: "failed", status: 404)), lang: .en, preloaded: Sample.prices)
  await older.askGuide(older.groups[0])
  check(older.notice?.text == "Not available yet. Update Loro in a few days.", "list: an older server says not available yet")
  let off = MyPricesModel(service: SampleService(failWith: APIError(code: "ai_setup", status: 501)), lang: .es, preloaded: Sample.prices)
  await off.askGuide(off.groups[0])
  check(off.notice?.text == "Loro no está conectado todavía (falta la clave de IA).", "list: the AI not set up says so")

  // The sample server refuses what the real one would.
  let none = try? await server.priceGuide([])
  let short = try? await server.priceGuide([GuideAsk(description: "ab", unit: .job)])
  check(none == nil && short == nil, "sample server: no jobs, or a two-letter job, is refused")
}

// MARK: In the first-time prices step

@MainActor
private func setupGuideModel() async {
  let server = SampleService()
  let p = SetupPricesModel(service: server, starters: Sample.prices.starters)
  check(p.offersGuide && p.canAskGuide && !p.guideBusy && !p.showsGuideCaution && p.lines.allSatisfy { p.guide(for: $0) == nil }, "setup: the common jobs offer the guide; nothing shows yet")
  p.lines[2].price = "85"
  await p.askGuide(lang: .es)
  check(server.guideAsks.last?.map(\.description) == ["Pintura exterior", "Pintura de gabinetes", "Instalación de drywall", "Reparación de drywall"], "setup: the jobs without a price are asked first")
  check(server.guideAsks.last?.map(\.unit) == [.sqft, .each, .sqft, .each], "setup: each with its own unit")
  check(p.guide(for: p.lines[0]) == .ok(guide: Sample.guides["pintura exterior"]!, yours: nil) && p.guide(for: p.lines[1]) == PriceGuideView.none, "setup: a range, or none, under each job")
  check(p.guideState == "MD" && p.showsGuideCaution && !p.canAskGuide && p.guideError == nil, "setup: his state, the caution, nothing left to ask")
  check(SetupPrices.drafts(p.lines).count == 1, "setup: the guide alone fills nothing in")
  p.useGuide(450, line: p.lines[0].id)
  check(p.lines[0].price == "4.50" && SetupPrices.drafts(p.lines).count == 2, "setup: a tapped amount is the price, saved with the rest on Next")
  // A line he adds by hand joins the question once it has a name; changing its unit drops its guide.
  let id = p.add()
  check(!p.canAskGuide, "setup: an empty new line has nothing to ask about")
  let i = p.lines.firstIndex { $0.id == id }!
  p.lines[i].description = "Pintura interior"
  p.lines[i].unit = .sqft
  check(p.canAskGuide, "setup: once it has a name, it can be asked about")
  await p.askGuide(lang: .es)
  check(server.guideAsks.last == [GuideAsk(description: "Pintura interior", unit: .sqft)] && p.guide(for: p.lines[i])?.found == true, "setup: only the line without a guide is asked")
  p.lines[i].unit = .hour
  check(p.guide(for: p.lines[i]) == nil && p.canAskGuide, "setup: another unit, no guide")

  var heard = 0
  let down = SetupPricesModel(service: SampleService(failWith: APIError(code: "ai_setup", status: 501)), starters: Sample.prices.starters)
  down.onError = { _ in heard += 1 }
  await down.askGuide(lang: .es)
  check(down.guideError == "Loro no está conectado todavía (falta la clave de IA)." && down.guides.isEmpty && down.canAskGuide && heard == 1, "setup: a failed guide says why and leaves nothing looking")
  let older = SetupPricesModel(service: SampleService(failWith: APIError(code: "failed", status: 404)), starters: Sample.prices.starters)
  await older.askGuide(lang: .en)
  check(older.guideError == "Not available yet. Update Loro in a few days.", "setup: an older server says not available yet")
}

// MARK: How long Loro waits

@MainActor
private func pauseRule() {
  typealias P = VoicePause
  check(P.unfinished == 3.6 && P.finished == 2.4 && P.fewWords == 4, "pause: 3.6 seconds while unfinished, 2.4 otherwise")

  // Spanish
  check(P.after("pinté", lang: .es) == 3.6 && P.after("factura para Juan", lang: .es) == 3.6, "pause es: fewer than four words is still the start")
  check(P.after("pinté la cocina de Juan por cuatrocientos cincuenta", lang: .es) == 2.4, "pause es: a whole thought")
  check(P.after("pinté la cocina de Juan y", lang: .es) == 3.6, "pause es: ending on «y»")
  check(P.after("Pinté la cocina de Juan Y,", lang: .es) == 3.6, "pause es: capitals and a comma don't matter")
  check(P.after("pinté la cocina y también", lang: .es) == 3.6 && P.after("pinté la cocina y tambien", lang: .es) == 3.6, "pause es: «también», with or without its accent")
  check(P.after("pinté la cocina y también el pasillo.", lang: .es) == 2.4, "pause es: the thought that follows is finished")
  check(P.after("la sala y el comedor son", lang: .es) == 3.6 && P.after("la sala y el comedor en total", lang: .es) == 3.6, "pause es: «son», «total» wait for the number")
  check(P.after("cuatro ventanas y cada una cuesta", lang: .es) == 3.6 && P.after("ayer le cobré", lang: .es) == 3.6, "pause es: «cuesta», and a short start")
  check(P.after("factura para Juan Pérez por pintar la cocina, cuatrocientos", lang: .es) == 2.4, "pause es: ending on an amount")
  check(P.after("cambié dos ventanas de la sala…", lang: .es) == 2.4 && P.after("cambié dos ventanas de la", lang: .es) == 3.6, "pause es: «la» asks for more; an ellipsis alone doesn't")
  check(P.after("le puse piso nuevo a la cocina —", lang: .es) == 2.4, "pause es: a dash by itself isn't a word")
  check(P.after("le puse piso nuevo al", lang: .es) == 3.6 && P.after("son dos cuartos más", lang: .es) == 3.6 && P.after("son dos cuartos mas", lang: .es) == 3.6, "pause es: «al», «más»")

  // English
  check(P.after("invoice for John", lang: .en) == 3.6, "pause en: fewer than four words")
  check(P.after("I painted the kitchen for four hundred", lang: .en) == 2.4, "pause en: a whole thought")
  check(P.after("I painted the kitchen and", lang: .en) == 3.6 && P.after("I painted the kitchen, and", lang: .en) == 3.6, "pause en: ending on \"and\"")
  check(P.after("two windows and the total is", lang: .en) == 3.6 && P.after("two windows and each one costs", lang: .en) == 3.6, "pause en: \"is\", \"costs\" wait for the number")
  check(P.after("I replaced two windows plus", lang: .en) == 3.6 && P.after("I replaced two windows plus trim.", lang: .en) == 2.4, "pause en: \"plus\", then what follows")
  check(P.after("that's the price for the", lang: .en) == 3.6 && P.after("estimate for the Smith house on Maple", lang: .en) == 2.4, "pause en: \"the\"; a street name ends it")

  // People mix the two: both lists count whatever language he is listening in.
  check(P.after("I painted the kitchen y", lang: .en) == 3.6 && P.after("pinté la cocina de Juan and", lang: .es) == 3.6, "pause: Spanish and English words both count, in either language")
  let es = "y e o u ni de del la el los las un una unos unas para por con en a al que más mas también tambien pero como son es cuesta cuestan vale cobré cobre total precio"
  let en = "and or the a an for to of with in at plus also but is was costs cost price total by"
  check(es.split(separator: " ").allSatisfy { P.after("uno dos tres cuatro \($0)", lang: .es) == 3.6 }, "pause es: every word on the list waits longer")
  check(en.split(separator: " ").allSatisfy { P.after("one two three four \($0)", lang: .en) == 3.6 }, "pause en: every word on the list waits longer")
  check(es.split(separator: " ").count == 37 && en.split(separator: " ").count == 21, "pause: the lists are the contract's")
  check(P.after("uno dos tres cuatro cocina", lang: .es) == 2.4 && P.after("one two three four kitchen", lang: .en) == 2.4, "pause: any other word is the shorter wait")

  // What counts as a word.
  check(P.words("¿Cuánto, Juan?  —  $450.") == ["cuánto", "juan", "450"], "pause: punctuation off, lower case, nothing for a lone dash")
  check(P.words("") == [] && P.after("", lang: .es) == 3.6 && P.after("...", lang: .en) == 3.6, "pause: nothing heard yet is unfinished")
  check(P.looksUnfinished("uno dos tres", lang: .es) && !P.looksUnfinished("uno dos tres cuatro", lang: .es), "pause: four words is where a thought can end")
}
