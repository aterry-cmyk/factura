import Foundation
import LoroKit
import LoroCreate
import LoroDocs
import LoroOnboarding

// Checks for "Mis precios": the list's rules (LoroDocs/PricesLogic.swift) and its model, the
// setup's prices step (LoroOnboarding/SetupPrices.swift), and "Guardar como mi precio" in the
// review (LoroCreate/SavePrice.swift). Called from main.swift.

/// Some checks wait on a stand-in server, so this turns the main run loop until they finish.
func pricesChecks() {
  final class Flag: @unchecked Sendable { var done = false }
  let flag = Flag()
  Task { @MainActor in
    priceRuleChecks()
    await priceModelChecks()
    await setupPriceChecks()
    await reviewPriceChecks()
    flag.done = true
  }
  while !flag.done { RunLoop.main.run(mode: .default, before: Date(timeIntervalSinceNow: 0.01)) }
}

// MARK: The list's rules

@MainActor
private func priceRuleChecks() {
  typealias P = PricesLogic
  let items = Sample.prices.items
  let lines = items.map(PriceLine.init)

  // A typed price
  check(P.cents("3") == 300 && P.cents(" 65.50 ") == 6550 && P.cents("$1,250") == 125_000, "prices: what Money.parse accepts")
  check(P.cents("") == nil && P.cents("0") == nil && P.cents("0.00") == nil && P.cents("tres") == nil && P.cents(".") == nil, "prices: nothing, zero and words aren't a price")
  check(P.cents("1000000") == 100_000_000 && P.cents("1000000.01") == nil, "prices: up to $1,000,000 a unit")
  check(P.cleanPrice("3,5") == "3.5" && P.cleanPrice("3,") == "3." && P.cleanPrice("0,75") == "0.75", "prices: the number pad's comma is the decimal key")
  check(P.cleanPrice("1,250") == "1250" && P.cleanPrice("1,250.00") == "1250.00" && P.cleanPrice("12,500,000") == "12500000", "prices: a thousands comma is dropped")
  check(P.cleanPrice("$ 65.509") == "65.50" && P.cleanPrice("6.5.5") == "6.55" && P.cleanPrice("abc") == "" && P.cleanPrice("450") == "450", "prices: digits and one dot, two decimals")

  // A saved line reads as it is, and isn't "unsaved" until something changes
  check(lines[0].price == "3" && lines[0].cents == 300 && lines[1].price == "450" && !lines[0].isNew, "a saved line fills its fields from the server")
  check(lines.allSatisfy { !P.changed($0) && P.complete($0) && P.draft($0) == nil }, "saved lines have nothing to send")
  var edited = lines[0]
  edited.price = "3.50"
  check(P.changed(edited) && P.draft(edited) == PriceDraft(id: "p1", description: "Pintura interior", unit: .sqft, unitPriceCents: 350, trade: "painting"), "a changed price is sent with the line's id")
  edited.price = "3.00"
  check(!P.changed(edited), "typing the same amount another way isn't a change")
  edited.unit = .lf
  check(P.changed(edited) && P.draft(edited)?.unit == .lf, "a changed unit is a change")
  edited = lines[0]
  edited.description = "  Pintura interior  "
  check(!P.changed(edited), "spaces around the description don't count")
  edited.price = ""
  check(P.changed(edited) && P.missing(edited) == [.price] && !P.complete(edited) && P.draft(edited) == nil, "a line without a price is incomplete and isn't sent")

  // New lines
  var new = PriceLine()
  check(new.isNew && P.isBlank(new) && P.missing(new) == [.description, .price] && P.draft(new) == nil, "a new line starts empty and incomplete")
  new.description = " Lavado a presión "
  check(P.missing(new) == [.price] && !P.isBlank(new), "with a name it still needs a price")
  new.price = "0"
  check(P.missing(new) == [.price], "zero isn't a price")
  new.price = "95"; new.unit = .hour
  check(P.complete(new) && P.draft(new) == PriceDraft(description: "Lavado a presión", unit: .hour, unitPriceCents: 9500), "a complete new line is sent without an id or a trade")
  check(PricesLogic.Missing.description.message(.es) == "Escribe el trabajo." && PricesLogic.Missing.price.message(.en) == "Enter a price above zero.", "what's missing, in words")

  // What goes to the server
  var mixed = lines
  mixed[1].price = "475"
  mixed.append(new)
  mixed.append(PriceLine(description: "Sin precio"))
  mixed.append(PriceLine(price: "20"))
  let sent = P.drafts(mixed)
  check(sent.count == 2 && sent[0].id == "p2" && sent[0].unitPriceCents == 47_500 && sent[1].description == "Lavado a presión", "only complete, unsaved lines are sent")
  let starters = Sample.prices.starters
  let withStarters = P.drafts(lines, starters: starters, prices: ["painting.exterior": "4.25", "drywall.patch": "0", "drywall.hang": ""])
  check(withStarters == [PriceDraft(description: "Pintura exterior", unit: .sqft, unitPriceCents: 425, trade: "painting")], "a common job with a price is a line to save; zero and empty aren't")
  check(P.draft(starters[0], price: "") == nil && P.draft(starters[2], price: "85")?.trade == "drywall", "a common job keeps its trade")

  // Common jobs already in the list aren't offered again
  let has = lines + [PriceLine(description: "PINTURA  exterior", price: "4", unit: .sqft)]
  check(P.openStarters(starters, lines: has).map(\.key) == ["painting.cabinets", "drywall.patch", "drywall.hang"], "a common job already listed (any capitals) is not offered")
  check(P.openStarters(starters, lines: lines + [PriceLine(description: "Pintura exterior", price: "400", unit: .job)]).count == 4, "the same name with another unit is a different job")
  check(P.key("  Pintura   Interior ", .sqft) == P.key("pintura interior", .sqft) && P.key("Pintura interior", .sqft) != P.key("Pintura interior", .room), "same job: description and unit, whatever the capitals and spaces")

  // What Loro read
  let read = [
    PriceDraft(description: "pintura INTERIOR", unit: .sqft, unitPriceCents: 350),
    PriceDraft(description: "Mano de obra", unit: .hour, unitPriceCents: 6500),
    PriceDraft(description: "Pintura exterior", unit: .sqft, unitPriceCents: 425),
    PriceDraft(description: "Lavado a presión", unit: .job, unitPriceCents: 28_000, trade: "cleaning"),
    PriceDraft(description: "lavado a presión", unit: .job, unitPriceCents: 30_000),
    PriceDraft(description: "   ", unit: .job, unitPriceCents: 100),
  ]
  let merged = P.merge(read, into: lines, starters: starters)
  check(merged.count == 5, "read lines: no second row for a job already there, none for an empty one")
  check(merged[0].id == "p1" && merged[0].price == "3.50" && merged[0].description == "Pintura interior" && P.changed(merged[0]), "read lines: a job he has gets the new price, and is now unsaved")
  check(!P.changed(merged[2]), "read lines: the same price as saved changes nothing")
  check(merged[3].isNew && merged[3].description == "Pintura exterior" && merged[3].trade == "painting" && merged[3].price == "4.25", "read lines: a new one that is a common job takes its trade")
  check(merged[4].isNew && merged[4].trade == "cleaning" && merged[4].price == "300", "read lines: said twice, the last price wins")
  check(P.openStarters(starters, lines: merged).count == 3, "read lines: what was read is no longer offered as a common job")
  check(P.merge([PriceDraft(description: "Algo", unit: .each, unitPriceCents: 0)], into: [])[0].price == "", "read lines: no price heard leaves the price to fill in")

  // After the server answers
  let afterSave = P.refreshed(mixed, with: items + [PriceItem(id: "n1", description: "Lavado a presión", unit: .hour, unitPriceCents: 9500)]) { !P.complete($0) }
  check(afterSave.map(\.id).prefix(4) == ["p1", "p2", "p3", "n1"] && afterSave.count == 6, "after a save: the server's list, then the lines that couldn't be sent")
  check(afterSave[4].description == "Sin precio" && afterSave[5].price == "20" && !afterSave[3].isNew, "after a save: incomplete lines stay; sent ones are now saved")
  var half = lines
  half[0].price = ""
  let kept = P.refreshed(half, with: items) { !P.complete($0) }
  check(kept[0].price == "" && kept[0].saved?.id == "p1" && P.changed(kept[0]), "after a save: a saved line left without a price stays as he left it")
  let refreshed = P.refreshed(mixed, with: Array(items.dropFirst())) { _ in true }
  check(refreshed.map(\.id).prefix(2) == ["p2", "p3"] && refreshed[0].price == "475" && refreshed.count == 5, "after a refresh: unsaved changes and new lines are kept; a line removed elsewhere is gone")

  // Groups
  check(P.tradeIds == Trade.all.map(\.id), "trades: the same twelve ids the setup offers, in its order")
  check(Trade.all.allSatisfy { P.tradeName($0.id, .es) == $0.name(.es) && P.tradeName($0.id, .en) == $0.name(.en) }, "trades: the same names as the setup, in both languages")
  check(P.tradeName("", .es) == "General" && P.tradeName("carpentry", .en) == "General", "trades: none, or one the app doesn't know, is General")
  let all = [
    PriceLine(PriceItem(id: "a", description: "Mano de obra", unit: .hour, unitPriceCents: 6500)),
    PriceLine(PriceItem(id: "b", description: "Parche", unit: .each, unitPriceCents: 8500, trade: "drywall")),
    PriceLine(description: "Nuevo", price: "10"),
    PriceLine(PriceItem(id: "c", description: "Pintura interior", unit: .sqft, unitPriceCents: 300, trade: "painting")),
    PriceLine(PriceItem(id: "d", description: "Otra cosa", unit: .job, unitPriceCents: 100, trade: "carpentry")),
  ]
  let groups = P.groups(all, lang: .es)
  check(groups.map(\.id) == ["new", "painting", "drywall", "general"] && groups.map(\.title) == ["Nuevos", "Pintura", "Drywall", "General"], "groups: not saved yet, then the trades in order, then General")
  check(groups[3].lines.map(\.id) == ["a", "d"] && groups[0].lines.count == 1, "groups: no trade and unknown trades share General")
  check(P.groups(all, lang: .en).map(\.title) == ["New", "Painting", "Drywall", "General"] && P.groups([], lang: .es).isEmpty, "groups: in English; none for an empty list")
  var changedSaved = all
  changedSaved[3].price = "3.25"
  check(P.groups(changedSaved, lang: .es)[1].lines[0].id == "c", "groups: a saved line being changed stays in its trade")

  // Why reading failed
  let es = Words(.es)
  check(P.readFailure(APIError(code: "limit_ai", status: 402), es) == es.message(for: "limit_ai"), "reading: a plan limit uses the plan's own sentence")
  check(P.readFailure(APIError(code: "not_understood", status: 422), es)?.hasPrefix("No encontré precios ahí.") == true, "reading: nothing found says how to say it")
  check(P.readFailure(APIError(code: "ai_setup", status: 501), Words(.en)) == "Loro isn't connected yet. You can type your prices below.", "reading: not connected says he can type them")
  check(P.readFailure(APIError.offline, es) == nil, "reading: anything else falls to the usual sentence")

  // "Más": his prices are a screen of the app; material prices are the web page
  check(MoreView.pricesPath == "app:prices" && MoreView.pricesPath != MoreView.storyPath, "more: the path the app's root shows MyPricesView for")
  check(WebScreen.title(for: "/prices", es) == "Precios de materiales", "more: the web page is named for what it is")
}

// MARK: The list's model

/// A stand-in server that remembers what it was asked about prices.
private final class PriceServer: LoroService, @unchecked Sendable {
  let base = SampleService()
  var list = Sample.prices
  var fails: APIError?
  var readReply: [PriceDraft] = []
  var saved: [[PriceDraft]] = []
  var deleted: [String] = []
  var setups = 0
  var loads = 0

  func myPrices() async throws -> MyPrices {
    loads += 1
    if let fails { throw fails }
    return list
  }
  func saveMyPrices(_ lines: [PriceDraft]) async throws -> [PriceItem] {
    if let fails { throw fails }
    saved.append(lines)
    for (n, l) in lines.enumerated() {
      if let i = list.items.firstIndex(where: { $0.id == l.id }) {
        list.items[i].description = l.description; list.items[i].unit = l.unit; list.items[i].unitPriceCents = l.unitPriceCents
      } else {
        list.items.append(PriceItem(id: "s\(saved.count)-\(n)", description: l.description, unit: l.unit, unitPriceCents: l.unitPriceCents, trade: l.trade ?? ""))
      }
    }
    return list.items
  }
  func deleteMyPrice(_ id: String) async throws {
    if let fails { throw fails }
    deleted.append(id)
    list.items.removeAll { $0.id == id }
  }
  func readMyPrices(_ text: String) async throws -> [PriceDraft] {
    if let fails { throw fails }
    return readReply
  }

  func setup(_ body: SetupBody) async throws { setups += 1 }
  func login(email: String, password: String) async throws { try await base.login(email: email, password: password) }
  func logout() async throws { try await base.logout() }
  func signup(_ body: SignupBody) async throws { try await base.signup(body) }
  func forgot(email: String, lang: Lang) async throws { try await base.forgot(email: email, lang: lang) }
  func me() async throws -> Me { try await base.me() }
  func uploadLogo(_ data: Data, mime: String) async throws { try await base.uploadLogo(data, mime: mime) }
  func businessHelp(wants: String) async throws { try await base.businessHelp(wants: wants) }
  func saveSettings(_ changes: [String: JSONValue]) async throws { try await base.saveSettings(changes) }
  func parse(transcript: String, answers: [Answer]?) async throws -> ParsedRequest { try await base.parse(transcript: transcript, answers: answers) }
  func transcribe(audio: Data, mime: String, filename: String) async throws -> String { try await base.transcribe(audio: audio, mime: mime, filename: filename) }
  func readPhotos(_ photos: [Data]) async throws -> String { try await base.readPhotos(photos) }
  func searchCustomers(_ q: String) async throws -> [Customer] { [] }
  func createDocument(_ body: NewDocument) async throws -> String { try await base.createDocument(body) }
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
private func priceModelChecks() async {
  // Loading
  let server = PriceServer()
  let m = MyPricesModel(service: server, lang: .es)
  check(m.phase == .loading && m.lines.isEmpty && !m.canSave, "model: opens loading, with nothing to save")
  await m.load()
  check(m.phase == .ready && m.lines.count == 3 && m.openStarters.count == 4 && !m.canSave, "model: the list and the common jobs arrive")
  check(m.groups.map(\.title) == ["Pintura", "General"], "model: grouped by trade")

  // Common jobs: a price beside one makes it something to save
  m.starterPrices["painting.exterior"] = "4.25"
  m.starterPrices["drywall.patch"] = "0"
  check(m.canSave && m.pending.count == 1 && m.starterProblem(Sample.prices.starters[2]) == "Pon un precio mayor que cero." && m.starterProblem(Sample.prices.starters[0]) == nil, "model: a filled common job can be saved; a zero says so")

  // Telling Loro
  server.readReply = [PriceDraft(description: "pintura interior", unit: .sqft, unitPriceCents: 350), PriceDraft(description: "Ayudante", unit: .hour, unitPriceCents: 0)]
  m.text = "  "
  await m.read()
  check(m.lines.count == 3 && !m.reading, "model: nothing typed, nothing read")
  m.text = "cobro 3.50 el pie de pintura interior"
  check(m.canRead, "model: with words in the box, Leer reads")
  await m.read()
  check(m.lines.count == 4 && m.text.isEmpty && m.readError == nil && m.groups.first?.id == "new", "model: what Loro read joins the list, not saved, at the top")
  check(server.saved.isEmpty, "model: reading saves nothing")
  let helper = m.lines[3]
  check(m.missing(helper) == [.price] && m.missing(m.lines[0]).isEmpty, "model: a read line without a price says what it needs")

  // Saving: only the complete ones go, the list becomes the server's, the rest stay
  await m.save()
  check(server.saved.count == 1 && server.saved[0].map(\.description) == ["Pintura interior", "Pintura exterior"] && server.saved[0][0].id == "p1" && server.saved[0][0].unitPriceCents == 350, "model: Guardar sends the changed line and the filled common job, nothing else")
  check(m.notice == .init(ok: true, text: "Guardado") && m.lines.count == 5 && m.lines.filter(\.isNew).map(\.description) == ["Ayudante"], "model: says Guardado; the incomplete line stays, not saved")
  check(m.openStarters.count == 3 && m.starterPrices["painting.exterior"] == nil && m.starterPrices["drywall.patch"] == "0" && !m.canSave && m.triedSave, "model: the saved common job leaves the offers; the zero stays to fix")

  // Editing in place
  let added = m.add()
  check(m.editing == added && m.lines.count == 6 && m.missing(m.lines[5]).isEmpty, "model: Agregar opens a new empty line, with no complaint yet")
  m.edit("p3")
  check(m.editing == "p3" && m.lines.count == 5, "model: opening another line closes the empty one and drops it")
  if let i = m.lines.firstIndex(where: { $0.id == "p3" }) { m.lines[i].price = "70" }
  check(m.canSave && m.pending == [PriceDraft(id: "p3", description: "Mano de obra", unit: .hour, unitPriceCents: 7000)], "model: an edited line is what Guardar would send")
  m.closeEditor()
  check(m.editing == nil && m.lines.count == 5, "model: Listo closes the editor and keeps the change")

  // Removing
  check(m.asksBeforeRemoving("p2") && !m.asksBeforeRemoving(helper.id), "model: removing asks first only when something saved would be lost")
  await m.remove(helper.id)
  check(m.lines.count == 4 && server.deleted.isEmpty, "model: an unsaved line just goes away")
  await m.remove("p2")
  check(server.deleted == ["p2"] && !m.lines.contains { $0.id == "p2" }, "model: a saved line is removed on the server too")

  // A refresh keeps what isn't saved
  await m.load()
  check(m.lines.first { $0.id == "p3" }?.price == "70" && m.canSave, "model: a refresh doesn't throw away an unsaved change")

  // Failures
  server.fails = .offline
  await m.save()
  check(m.notice == .init(ok: false, text: "No hay conexión. Revisa tu internet e intenta otra vez.") && m.canSave && !m.saving, "model: a failed save says why and keeps everything")
  await m.remove("p1")
  check(m.lines.contains { $0.id == "p1" } && m.notice?.ok == false, "model: a failed removal leaves the line")
  m.text = "algo"
  server.fails = APIError(code: "not_understood", status: 422)
  await m.read()
  check(m.readError?.hasPrefix("No encontré precios ahí.") == true && m.text == "algo", "model: nothing understood says how to say it, and keeps his words")
  server.fails = APIError(code: "limit_ai", status: 402)
  await m.read()
  check(m.readError == Words(.es).message(for: "limit_ai"), "model: a plan limit is explained")
  server.fails = nil
  server.readReply = [PriceDraft(description: "", unit: .job, unitPriceCents: 0)]
  await m.read()
  check(m.readError?.hasPrefix("No encontré precios ahí.") == true, "model: an empty answer is «no prices found», not a blank row")

  var told = 0
  let down = MyPricesModel(service: SampleService(failWith: .offline), lang: .en, explain: { _ in told += 1; return "explained" })
  await down.load()
  check(down.phase == .failed("explained") && told == 1, "model: a failed first load is the error page, in the app's words")
  let preloaded = MyPricesModel(service: SampleService(failWith: .offline), lang: .es, preloaded: Sample.prices)
  await preloaded.load()
  check(preloaded.phase == .ready && preloaded.lines.count == 3, "model: a failed refresh keeps the list")
  check(MyPricesModel(service: SampleService(), preloaded: MyPrices(), failed: "x").phase == .failed("x"), "model: can open on the error page")
}

// MARK: The setup's step

@MainActor
private func setupPriceChecks() async {
  typealias S = SetupPrices
  check(S.cents("65") == 6500 && S.cents("0") == nil && S.cents("") == nil && S.cleanPrice("3,5") == "3.5" && S.cleanPrice("1,250") == "1250", "setup prices: the same price rules as the list")
  let starters = Sample.prices.starters
  var lines = starters.map { SetupPriceLine($0) }
  check(lines.map(\.id) == starters.map { "starter-\($0.key)" } && lines.allSatisfy { $0.price.isEmpty && $0.origin == .starter } && S.drafts(lines).isEmpty, "setup prices: common jobs come with no price, and nothing to save")
  lines[0].price = "4.25"; lines[1].price = "0"
  lines.append(SetupPriceLine(description: "", price: "50"))
  lines.append(SetupPriceLine(description: " Lavado a presión ", unit: .hour, price: "95"))
  check(S.drafts(lines) == [
    PriceDraft(description: "Pintura exterior", unit: .sqft, unitPriceCents: 425, trade: "painting"),
    PriceDraft(description: "Lavado a presión", unit: .hour, unitPriceCents: 9500),
  ], "setup prices: only complete lines are saved")
  check(S.badPrice(lines[1]) && !S.badPrice(lines[0]) && !S.badPrice(lines[2]) && !S.complete(lines[4]), "setup prices: a zero is flagged; an empty price isn't")
  let merged = S.merge([
    PriceDraft(description: "pintura de GABINETES", unit: .each, unitPriceCents: 12_000),
    PriceDraft(description: "Mano de obra", unit: .hour, unitPriceCents: 6500),
    PriceDraft(description: " ", unit: .job, unitPriceCents: 5),
  ], into: lines)
  check(merged.count == lines.count + 1 && merged[1].price == "120" && merged[1].origin == .starter && merged.last?.origin == .read && merged.last?.price == "65", "setup prices: what Loro read fills a common job, or adds a line")
  check(S.readFailure(APIError(code: "not_understood", status: 422), lang: .es) == PricesLogic.readFailure(APIError(code: "not_understood", status: 422), Words(.es)), "setup prices: the same sentence as the list when nothing is found")
  check(S.readFailure(APIError(code: "ai_setup", status: 501), lang: .en) == PricesLogic.readFailure(APIError(code: "ai_setup", status: 501), Words(.en)), "setup prices: and when Loro isn't connected")

  // The step's own model
  let server = PriceServer()
  let p = SetupPricesModel(service: server)
  check(p.load == .idle && p.lines.isEmpty, "setup prices: nothing asked until the step shows")
  await p.loadStarters()
  await p.loadStarters()
  check(p.load == .ready && p.lines.count == 4 && server.loads == 1, "setup prices: the common jobs are asked for once")
  let emptyOk = await p.save(lang: .es)
  check(emptyOk && server.saved.isEmpty, "setup prices: nothing filled in saves nothing and moves on")
  server.readReply = [PriceDraft(description: "Pintura exterior", unit: .sqft, unitPriceCents: 400), PriceDraft(description: "Mano de obra", unit: .hour, unitPriceCents: 6500)]
  p.text = "cobro 4 el pie de exterior y 65 la hora"
  await p.read(lang: .es)
  check(p.lines.count == 5 && p.lines[0].price == "4" && p.text.isEmpty && p.readError == nil, "setup prices: Leer fills the step, saving nothing")
  let typed = p.add()
  check(p.lines.count == 6 && p.lines.last?.origin == .typed, "setup prices: Agregar adds an empty line to type")
  p.remove(typed)
  check(p.lines.count == 5, "setup prices: and it can be taken off")
  server.fails = .offline
  let offlineOk = await p.save(lang: .es)
  check(!offlineOk && p.saveError?.hasPrefix("No hay conexión.") == true && !p.saving, "setup prices: a failed save stays on the step and says why")
  server.fails = nil
  let savedOk = await p.save(lang: .es)
  check(savedOk && server.saved.last?.map(\.description) == ["Pintura exterior", "Mano de obra"] && p.saveError == nil, "setup prices: Next saves the filled lines")

  let failing = SetupPricesModel(service: SampleService(failWith: .offline))
  await failing.loadStarters()
  check(failing.load == .failed && failing.lines.isEmpty, "setup prices: without the common jobs the step still stands")
  check(SetupPricesModel(service: server, loadFailed: true).load == .failed && SetupPricesModel(service: server, starters: starters).load == .ready, "setup prices: can be drawn loaded or failed")

  // Inside the setup: after the answers are saved, never part of what `setup` sends
  let s = SetupAnswers(lang: .es, name: "Pintura Hernández", trade: "painting", legalEntity: "llc", hasEin: true, hasSite: false, state: "MD")
  let flowServer = PriceServer()
  let flow = SetupModel(service: flowServer, answers: s, step: .voice)
  await flow.next()
  check(flow.step == .prices && flowServer.setups == 1 && flowServer.saved.isEmpty, "setup: the answers are saved once, before the prices step")
  check(flow.mood(for: .prices) == .curious && flow.mood(for: .logo) != .curious, "setup: Loro is curious about prices, and not again on the logo")
  await flow.prices.loadStarters()
  flow.prices.lines[0].price = "4.25"
  await flow.next()
  check(flow.step == .logo && flowServer.saved == [[PriceDraft(description: "Pintura exterior", unit: .sqft, unitPriceCents: 425, trade: "painting")]] && flowServer.setups == 1, "setup: Next on the prices step saves the prices (not the setup again) and moves on")

  let stuck = SetupModel(service: flowServer, answers: s, step: .prices, prices: SetupPricesModel(service: SampleService(failWith: .offline), lines: [SetupPriceLine(description: "Algo", price: "10")]))
  var heard = 0
  stuck.onError = { _ in heard += 1 }
  await stuck.next()
  check(stuck.step == .prices && stuck.prices.saveError != nil && stuck.mood(for: .prices) == .sorry && heard == 1, "setup: a failed save of prices stays, with Loro sorry, and tells the app")
  stuck.skipPrices()
  check(stuck.step == .logo, "setup: and Saltar still gets him out")
}

// MARK: "Guardar como mi precio" in the review

@MainActor
private func reviewPriceChecks() async {
  typealias R = CreateRules
  typealias Line = CreateDraft.Line
  check(R.myPriceDraft(Line(description: " Pintar la cocina ", price: "2,200", source: .typed)) == PriceDraft(description: "Pintar la cocina", unit: .job, unitPriceCents: 220_000), "save as my price: a typed line, as the price of the job")
  check(R.myPriceDraft(Line(description: "Pintar", price: "450", source: .said)) != nil, "save as my price: a price he said")
  check(R.myPriceDraft(Line(description: "Materiales", price: "120", source: .suggested, confirmed: true)) != nil, "save as my price: a suggestion he confirmed")
  check(R.myPriceDraft(Line(description: "Materiales", price: "120", source: .suggested, confirmed: false)) == nil, "save as my price: not a suggestion still waiting")
  check(R.myPriceDraft(Line(description: "Cocina", price: "845", source: .catalog)) == nil, "save as my price: not one that came from his own list")
  check(R.myPriceDraft(Line(description: "", price: "100")) == nil && R.myPriceDraft(Line(description: "Algo", price: "")) == nil && R.myPriceDraft(Line(description: "Algo", price: "0")) == nil && R.myPriceDraft(Line(description: "Algo", price: "dos")) == nil, "save as my price: needs a description and a real price")

  let server = PriceServer()
  var draft = CreateDraft(settings: Sample.settings, lang: .es)
  draft.lines = [Line(description: "Pintar la cocina", price: "2200", source: .said), Line(description: "Gabinetes", price: "845", source: .catalog)]
  let m = CreateModel(service: server, settings: Sample.settings, lang: .es, draft: draft)
  let first = m.draft.lines[0], second = m.draft.lines[1]
  check(m.priceSave(for: first) == nil, "save as my price: nothing until it's pressed")
  await m.saveAsMyPrice(second.id)
  check(server.saved.isEmpty && m.priceSave(for: second) == nil, "save as my price: a line that doesn't offer it sends nothing")
  await m.saveAsMyPrice(first.id)
  check(server.saved == [[PriceDraft(description: "Pintar la cocina", unit: .job, unitPriceCents: 220_000)]] && m.priceSave(for: first) == .saved, "save as my price: sends the one line and says saved")
  await m.saveAsMyPrice(first.id)
  check(server.saved.count == 1, "save as my price: can't be sent again as it is")
  m.draft.setPrice(first.id, "2400")
  check(m.priceSave(for: m.draft.lines[0]) == nil, "save as my price: a changed price can be saved again")
  server.fails = .offline
  await m.saveAsMyPrice(first.id)
  check(m.priceSave(for: m.draft.lines[0]) == .failed("No hay conexión. Revisa tu internet e intenta otra vez.") && m.lastError == .offline, "save as my price: a failure says why")
  server.fails = APIError(code: "setup", status: 501)
  await m.saveAsMyPrice(first.id)
  check(m.priceSave(for: m.draft.lines[0]) == .failed("Mis precios todavía no está conectado."), "save as my price: not connected says so")
  server.fails = nil
  await m.saveAsMyPrice(first.id)
  check(m.priceSave(for: m.draft.lines[0]) == .saved && server.saved.last == [PriceDraft(description: "Pintar la cocina", unit: .job, unitPriceCents: 240_000)], "save as my price: and trying again works")
  check(m.draft == { var d = draft; d.setPrice(first.id, "2400"); return d }(), "save as my price: the document itself isn't touched")
}
