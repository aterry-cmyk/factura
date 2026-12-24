import Foundation
import LoroDocs
import LoroKit
import LoroOnboarding
import LoroRoot

// Checks for Más → Soporte: when a message can go, what goes with it, the server's two answers read
// exactly as the contract writes them (through the live client, against a stand-in for the network),
// what each refusal says in both languages, and the screen's model from typing to the ticket on top.
// Called from main.swift.

func supportChecks() {
  final class Flag: @unchecked Sendable { var done = false }
  let flag = Flag()
  Task { @MainActor in
    supportRuleChecks()
    await supportClientChecks()
    await supportModelChecks()
    flag.done = true
  }
  while !flag.done { RunLoop.main.run(mode: .default, before: Date(timeIntervalSinceNow: 0.01)) }
}

private func decode<T: Decodable>(_ json: String, as: T.Type = T.self) -> T? {
  try? JSONDecoder().decode(T.self, from: Data(json.utf8))
}

private func json<T: Encodable>(_ value: T) -> [String: Any] {
  ((try? JSONSerialization.jsonObject(with: JSONEncoder().encode(value))) as? [String: Any]) ?? [:]
}

// MARK: The rules

@MainActor
private func supportRuleChecks() {
  typealias S = SupportLogic
  let es = Words(.es), en = Words(.en)

  // When a message can go
  check(S.problem("") == "message_missing" && S.problem("    \n ") == "message_missing", "support: nothing written is missing")
  check(S.problem("Hola") == "message_missing" && S.problem("  Hola  ") == "message_missing", "support: four letters are too few, spaces around don't count")
  check(S.problem("Hola.") == nil && S.problem("ayuda") == nil, "support: five is enough")
  check(S.problem(String(repeating: "a", count: 2000)) == nil, "support: 2,000 is the most")
  check(S.problem(String(repeating: "a", count: 2001)) == "message_long", "support: one more is too long")
  check(S.problem(String(repeating: "a", count: 2000) + "   ") == nil, "support: spaces at the end don't make it long")
  // The server counts the JavaScript way, where one emoji is two.
  check(S.length("👍👍") == 4 && S.problem("👍👍") == "message_missing" && S.problem("👍👍👍") == nil, "support: counted the way the server counts")
  check(S.problem(String(repeating: "👍", count: 1000)) == nil && S.problem(String(repeating: "👍", count: 1001)) == "message_long", "support: so an emoji message is never accepted here and refused there")
  check(!S.hasText("") && !S.hasText(" \n") && S.hasText("a"), "support: Enviar wakes up with the first letter")

  // The counter near the limit
  check(S.counter(String(repeating: "a", count: 1799), es) == nil, "support: no counter while there is room")
  check(S.counter(String(repeating: "a", count: 1800), es) == "1,800 de 2,000" && S.counter(String(repeating: "a", count: 1800), en) == "1,800 of 2,000", "support: the counter appears 200 from the end")
  check(S.counter(String(repeating: "a", count: 2013), es) == "2,013 de 2,000" && S.overLimit(String(repeating: "a", count: 2013)) && !S.overLimit(String(repeating: "a", count: 2000)), "support: past the limit it says by how much")

  // What goes to the server
  let client = SupportClient(appVersion: "2.0 (17)", device: "iPhone15,2 · iOS 18.2")
  let body = S.body(text: "  No me llega el código.\n", topic: .question, client: client)
  check(body == SupportBody(message: "No me llega el código.", topic: .question, screen: "Más → Soporte", appVersion: "2.0 (17)", device: "iPhone15,2 · iOS 18.2"), "support: the body is his words trimmed, the topic, and what he was using")
  let sent = json(body)
  check(Set(sent.keys) == ["message", "topic", "screen", "appVersion", "device"], "support: the five keys the contract names")
  check(sent["message"] as? String == "No me llega el código." && sent["topic"] as? String == "question" && sent["screen"] as? String == "Más → Soporte", "support: with the contract's values")
  check(json(S.body(text: "Una idea", topic: .idea, client: client))["topic"] as? String == "idea" && json(S.body(text: "Un problema", topic: .problem, client: client))["topic"] as? String == "problem", "support: each topic by the server's name")
  let bare = json(S.body(text: "Hola, Loro", topic: .problem, client: SupportClient(appVersion: " ", device: "")))
  check(Set(bare.keys) == ["message", "topic", "screen"], "support: an unknown version or device isn't sent as an empty string")
  let long = S.body(text: "Hola, Loro", topic: .problem, client: SupportClient(appVersion: String(repeating: "9", count: 60), device: String(repeating: "x", count: 120)))
  check(long.appVersion?.count == 40 && long.device?.count == 80 && (long.screen?.count ?? 99) <= 80, "support: nothing longer than the server allows")

  // What the app says about itself
  check(S.appVersion(["CFBundleShortVersionString": "2.0", "CFBundleVersion": "17"]) == "2.0 (17)", "support: the version and the build")
  check(S.appVersion(["CFBundleShortVersionString": "2.0"]) == "2.0" && S.appVersion(["CFBundleVersion": "17"]) == "(17)" && S.appVersion(nil) == "" && S.appVersion([:]) == "", "support: whichever part there is, or nothing")
  check(S.device(machine: "iPhone15,2", system: "iOS", version: OperatingSystemVersion(majorVersion: 18, minorVersion: 2, patchVersion: 0)) == "iPhone15,2 · iOS 18.2", "support: the model and the system")
  check(S.device(machine: "iPhone17,1", system: "iOS", version: OperatingSystemVersion(majorVersion: 18, minorVersion: 3, patchVersion: 1)) == "iPhone17,1 · iOS 18.3.1", "support: with the patch when there is one")
  check(S.device(machine: "", system: "iOS", version: OperatingSystemVersion(majorVersion: 17, minorVersion: 0, patchVersion: 0)) == "iOS 17.0", "support: no model, still the system")
  check(!S.thisDevice().isEmpty && S.thisDevice().count <= 80 && S.thisDevice().contains(" · "), "support: this machine names itself")

  // The words
  check(SupportTopic.allCases.map { S.topicName($0, es) } == ["Problema", "Pregunta", "Idea"], "support: the three chips")
  check(SupportTopic.allCases.map { S.topicName($0, en) } == ["Problem", "Question", "Idea"], "support: the three chips in English")
  check(Set(SupportTopic.allCases.map { S.placeholder($0, es) }).count == 3 && S.placeholder(.problem, es) == "¿Qué estabas haciendo y qué pasó?", "support: each topic asks its own question in the box")
  check(S.statusName(.open, es) == "Abierto" && S.statusName(.answered, es) == "Respondido" && S.statusName(.closed, es) == "Cerrado", "support: status labels")
  check(S.statusName(.open, en) == "Open" && S.statusName(.answered, en) == "Answered" && S.statusName(.closed, en) == "Closed", "support: status labels in English")
  check(S.statusTone(.open) == .wait && S.statusTone(.answered) == .good && S.statusTone(.closed) == .neutral, "support: waiting is amber, answered green, closed quiet")
  check(S.received(es) == "Recibido. Te respondemos aquí mismo." && S.received(en) == "Got it. We'll answer you right here.", "support: the line after sending, as the contract words it")
  check(S.label(Sample.tickets[0], es) == "Problema · S-0012" && S.label(SupportTicket(id: "x", number: "", topic: .idea, message: "m", createdAt: ""), en) == "Idea", "support: the topic and the number, or just the topic")

  // What each refusal says
  func says(_ code: String, _ status: Int, _ w: Words) -> (underBox: Bool, text: String)? { S.failure(APIError(code: code, status: status), w) }
  check(says("message_missing", 400, es)?.text == "Cuéntanos un poco más: por lo menos 5 letras." && says("message_missing", 400, es)?.underBox == true, "support: message_missing, under the box")
  check(says("message_missing", 400, en)?.text == "Tell us a little more: at least 5 characters.", "support: message_missing in English")
  check(says("message_long", 400, es)?.text == "Tu mensaje es muy largo. Acórtalo a 2,000 caracteres." && says("message_long", 400, es)?.underBox == true, "support: message_long, under the box")
  check(says("message_long", 400, en)?.text == "Your message is too long. Shorten it to 2,000 characters.", "support: message_long in English")
  check(says("too_many", 429, es)?.text == "Ya nos escribiste 10 veces hoy. Mañana puedes mandar más; los que ya llegaron los vamos a responder." && says("too_many", 429, es)?.underBox == false, "support: too_many is about the day, not about what he wrote")
  check(says("too_many", 429, en)?.text == "You've written to us 10 times today. You can send more tomorrow; we'll answer the ones we already have.", "support: too_many in English")
  check(says("too_many", 429, es)?.text != es.message(for: "too_many"), "support: and not the sign-in's \"wait 15 minutes\"")
  check(says("setup", 501, es)?.text == "El soporte todavía no está conectado aquí. Intenta más tarde." && says("failed", 404, en)?.text == "Support isn't connected here yet. Try again later.", "support: a server without support says so")
  check(says("offline", 0, es) == nil && says("signed_out", 401, es) == nil && says("save_failed", 500, es) == nil, "support: everything else gets the app's own sentence")
  check(S.failure(NSError(domain: "x", code: 1), es) == nil, "support: an unknown error too")

  // The trial's end sends him here
  check(es.message(for: "trial_over").contains("Más → Soporte") && en.message(for: "trial_over").contains("More → Support"), "trial_over tells him to write from Más → Soporte")
  check(es.message(for: "trial_over") == "Tu prueba gratis de 14 días terminó. Para seguir creando facturas, escríbenos desde Más → Soporte y activamos tu plan (Loro Invoicing o Loro CRM).", "in the server's own words")
  check(!es.message(for: "trial_over").contains("Mi cuenta"), "and no longer to a page where nothing can be paid")

  // Dates, on his own clock
  var utc = Calendar(identifier: .gregorian)
  utc.timeZone = TimeZone(identifier: "UTC")!
  let now = ISO8601DateFormatter().date(from: "2026-12-21T12:30:00Z")!
  func when(_ iso: String, _ lang: Lang = .es, _ cal: Calendar? = nil) -> String { S.when(iso, lang: lang, now: now, calendar: cal ?? utc) }
  check(when("2026-12-21T09:42:00.000Z") == "Hoy" && when("2026-12-21T09:42:00.000Z", .en) == "Today", "support: today")
  check(when("2026-12-20T15:10:00.000Z") == "Ayer" && when("2026-12-20T15:10:00Z", .en) == "Yesterday", "support: yesterday, with or without fractions of a second")
  check(when("2026-12-18T22:05:00.000Z") == "18 dic" && when("2026-12-18T22:05:00.000Z", .en) == "Dec 18", "support: earlier this year, the day and the month")
  check(when("2025-11-30T16:00:00.000Z") == "30 nov 2025" && when("2025-11-30T16:00:00.000Z", .en) == "Nov 30 2025", "support: another year says which")
  check(when("") == "" && when("ayer") == "", "support: no date, no words")
  // 03:30 UTC on the 21st is still the evening of the 20th in New York.
  var newYork = Calendar(identifier: .gregorian)
  newYork.timeZone = TimeZone(identifier: "America/New_York")!
  check(when("2026-12-21T03:30:00.000Z", .es, newYork) == "Ayer" && when("2026-12-21T03:30:00.000Z") == "Hoy", "support: the day is the one on his clock, not the server's")

  // The list after sending
  let fresh = S.ticket(SupportSent(id: "new", number: "S-0013"), body: body, now: now)
  check(fresh == SupportTicket(id: "new", number: "S-0013", topic: .question, message: "No me llega el código.", status: .open, reply: "", createdAt: "2026-12-21T12:30:00Z", answeredAt: nil), "support: the ticket shown is his words and the server's number, open")
  check(S.adding(fresh, to: Sample.tickets).map(\.id) == ["new", "t1", "t2", "t3"], "support: it goes on top")
  check(S.adding(fresh, to: [fresh] + Sample.tickets).map(\.id) == ["new", "t1", "t2", "t3"], "support: never twice")
  let thirty = (1...30).map { SupportTicket(id: "n\($0)", number: "S-\($0)", message: "m", createdAt: "") }
  check(S.adding(fresh, to: thirty).count == 30 && S.adding(fresh, to: thirty).last?.id == "n29", "support: the list never grows past the server's thirty")

  // Más: the rows that lead here, and the legal pages beside them
  check(MoreView.supportPath == "app:support" && MoreView.supportPath != MoreView.pricesPath && MoreView.supportPath != MoreView.storyPath, "Más: Soporte is a screen of the app, not a web page")
  check(WebScreen.title(for: "/terms", es) == "Términos de servicio" && WebScreen.title(for: "/terms?lang=en", en) == "Terms of service", "Más: the terms page has its title")
  check(WebScreen.title(for: "/privacy", es) == "Política de privacidad" && WebScreen.title(for: "/support?lang=en", en) == "Common questions", "Más: so do privacy and the questions page")
  check(AppLink(path: "/terms") == .web("/terms"), "link: the terms open as a page inside the app")
  check(AppLink(path: "/support") == .support && AppLink(path: "/support?lang=en") == .support && AppLink(path: "support") == .support, "link: \"Loro te respondió\" lands on the Soporte screen, not on a web page")
  check(AppLink(path: "/support/other") == .web("/support/other") && AppLink(path: "/admin/support") == .web("/admin/support"), "link: the team's own page stays a web page")
}

// MARK: The live client, against a stand-in for the network

/// Answers every request the live client makes with what a check queued, and keeps what was asked.
private final class FakeNet: URLProtocol, @unchecked Sendable {
  struct Reply { var status: Int; var body: String }
  nonisolated(unsafe) static var next = Reply(status: 200, body: "{}")
  nonisolated(unsafe) static var asked: [(method: String, path: String, body: [String: Any], accept: String)] = []

  override class func canInit(with request: URLRequest) -> Bool { true }
  override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
  override func startLoading() {
    var data = request.httpBody ?? Data()
    // URLSession hands a body over as a stream.
    if data.isEmpty, let stream = request.httpBodyStream {
      stream.open()
      var buffer = [UInt8](repeating: 0, count: 4096)
      while stream.hasBytesAvailable {
        let n = stream.read(&buffer, maxLength: buffer.count)
        if n <= 0 { break }
        data.append(buffer, count: n)
      }
      stream.close()
    }
    let body = ((try? JSONSerialization.jsonObject(with: data)) as? [String: Any]) ?? [:]
    FakeNet.asked.append((request.httpMethod ?? "", request.url?.path ?? "", body, request.value(forHTTPHeaderField: "Accept") ?? ""))
    let reply = FakeNet.next
    let response = HTTPURLResponse(url: request.url!, statusCode: reply.status, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": "application/json"])!
    client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
    client?.urlProtocol(self, didLoad: Data(reply.body.utf8))
    client?.urlProtocolDidFinishLoading(self)
  }
  override func stopLoading() {}
}

@MainActor
private func supportClientChecks() async {
  let config = URLSessionConfiguration.ephemeral
  config.protocolClasses = [FakeNet.self]
  let api = LoroAPI(base: URL(string: "https://loro.test")!, session: URLSession(configuration: config))

  // GET /api/support, exactly as the contract writes it.
  FakeNet.next = .init(status: 200, body: """
    { "tickets": [
      { "id": "0cfc9f23-aaaa-bbbb-cccc-000000000001", "number": "S-0012", "topic": "problem", "message": "No le llegó el enlace.", "status": "answered", "reply": "Ya quedó.", "createdAt": "2026-12-20T15:10:00.000Z", "answeredAt": "2026-12-21T09:42:00.000Z" },
      { "id": "0cfc9f23-aaaa-bbbb-cccc-000000000002", "number": "S-0009", "topic": "idea", "message": "Fotos en el estimado.", "status": "open", "reply": "", "createdAt": "2026-12-18T22:05:00.000Z", "answeredAt": null },
      { "id": "0cfc9f23-aaaa-bbbb-cccc-000000000003", "number": "S-0004", "topic": "question", "message": "¿Y el logo?", "status": "closed", "reply": "En Ajustes.", "createdAt": "2026-12-02T18:30:00.000Z", "answeredAt": "2026-12-02T19:05:00.000Z" }
    ] }
    """)
  let list = try? await api.supportTickets()
  check(list?.count == 3, "support api: the list decodes")
  check(list?.first == SupportTicket(id: "0cfc9f23-aaaa-bbbb-cccc-000000000001", number: "S-0012", topic: .problem, message: "No le llegó el enlace.", status: .answered, reply: "Ya quedó.", createdAt: "2026-12-20T15:10:00.000Z", answeredAt: "2026-12-21T09:42:00.000Z"), "support api: an answered ticket, field for field")
  check(list?.dropFirst().first?.status == .open && list?.dropFirst().first?.reply == "" && list?.dropFirst().first?.answeredAt == nil && list?.dropFirst().first?.topic == .idea, "support api: an open one has no answer and no answer date")
  check(list?.last?.status == .closed && list?.last?.topic == .question, "support api: a closed one")
  check(FakeNet.asked.last?.method == "GET" && FakeNet.asked.last?.path == "/api/support" && FakeNet.asked.last?.accept == "application/json", "support api: asked for with GET /api/support")

  FakeNet.next = .init(status: 200, body: #"{ "tickets": [] }"#)
  let none = try? await api.supportTickets()
  check(none == [], "support api: nothing sent yet is an empty list, not an error")

  // A newer server's extras never break an older app.
  FakeNet.next = .init(status: 200, body: #"{ "tickets": [{ "id": "x", "message": "Hola", "status": "waiting_on_you", "topic": "billing", "rating": 5 }] }"#)
  let odd = try? await api.supportTickets()
  check(odd?.first?.status == .open && odd?.first?.topic == .problem && odd?.first?.number == "" && odd?.first?.reply == "", "support api: an unknown status reads as open, an unknown topic as a problem, missing extras as blank")

  // POST /api/support, exactly as the contract writes it.
  FakeNet.next = .init(status: 200, body: #"{ "ok": true, "id": "0cfc9f23-aaaa-bbbb-cccc-000000000013", "number": "S-0013" }"#)
  let body = SupportLogic.body(text: "No me llega el código.", topic: .question, client: SupportClient(appVersion: "2.0 (17)", device: "iPhone15,2 · iOS 18.2"))
  let sent = try? await api.sendSupport(body)
  check(sent == SupportSent(id: "0cfc9f23-aaaa-bbbb-cccc-000000000013", number: "S-0013"), "support api: the answer to sending decodes")
  let asked = FakeNet.asked.last
  check(asked?.method == "POST" && asked?.path == "/api/support", "support api: sent with POST /api/support")
  check(asked?.body["message"] as? String == "No me llega el código." && asked?.body["topic"] as? String == "question" && asked?.body["screen"] as? String == "Más → Soporte"
    && asked?.body["appVersion"] as? String == "2.0 (17)" && asked?.body["device"] as? String == "iPhone15,2 · iOS 18.2", "support api: with the body the contract asks for")
  check(LoroAPI.userAgent == "LoroNative/1 (iOS)", "support api: the server tells the platform from the app's name")

  // The four refusals reach the screen as the server's own codes.
  for (status, code) in [(400, "message_missing"), (400, "message_long"), (429, "too_many"), (401, "signed_out")] {
    FakeNet.next = .init(status: status, body: "{ \"error\": \"\(code)\" }")
    var caught: APIError?
    do { _ = try await api.sendSupport(body) } catch { caught = error as? APIError }
    check(caught?.code == code && caught?.status == status, "support api: \(status) \(code) comes through as itself")
    if code == "signed_out" { check(caught?.signedOut == true, "support api: and an ended session is known as one") }
  }
  FakeNet.next = .init(status: 200, body: "<html>")
  var broken: APIError?
  do { _ = try await api.sendSupport(body) } catch { broken = error as? APIError }
  check(broken?.code == "bad_reply", "support api: an answer that isn't the contract's is an error, never a made-up ticket")

  // The decoders on their own, for the same two shapes.
  check(decode(#"{ "ok": true, "id": "abc", "number": "S-0012" }"#, as: SupportSent.self) == SupportSent(id: "abc", number: "S-0012"), "support: POST's answer")
  check(decode(#"{ "ok": true }"#, as: SupportSent.self) == nil, "support: an answer without an id is not a ticket")
  check(decode(#"{ "number": "S-1", "message": "m" }"#, as: SupportTicket.self) == nil, "support: neither is a ticket without one")

  // A stand-in that doesn't do support says so instead of pretending.
  struct Bare: LoroService {
    func login(email: String, password: String) async throws {}
    func logout() async throws {}
    func signup(_ body: SignupBody) async throws {}
    func forgot(email: String, lang: Lang) async throws {}
    func me() async throws -> Me { Sample.me }
    func setup(_ body: SetupBody) async throws {}
    func uploadLogo(_ data: Data, mime: String) async throws {}
    func businessHelp(wants: String) async throws {}
    func saveSettings(_ changes: [String: JSONValue]) async throws {}
    func parse(transcript: String, answers: [Answer]?) async throws -> ParsedRequest { Sample.parsed }
    func transcribe(audio: Data, mime: String, filename: String) async throws -> String { "" }
    func readPhotos(_ photos: [Data]) async throws -> String { "" }
    func searchCustomers(_ q: String) async throws -> [Customer] { [] }
    func createDocument(_ body: NewDocument) async throws -> String { "" }
    func wip() async throws -> Wip? { nil }
    func clearWip() async throws {}
    func documents(kind: DocKind?, status: String, q: String, page: Int) async throws -> DocList { Sample.list }
    func document(_ id: String) async throws -> DocDetail { Sample.detail }
    func setStatus(_ id: String, status: DocStatus, via: String?) async throws {}
    func send(_ id: String, channel: String) async throws {}
    func convert(_ id: String) async throws -> String { "" }
    func pdf(_ id: String) async throws -> Data { Data() }
    func clients() async throws -> [ClientCard] { [] }
    func chat(path: String, messages: [ChatTurn]) async throws -> String { "" }
    func chatSuggestions(path: String) async throws -> [String] { [] }
    func speak(_ text: String) async throws -> Data { Data() }
    func registerPush(token: String) async throws {}
    func unregisterPush(token: String) async throws {}
    var web: WebSession? { nil }
  }
  var notThere: APIError?
  do { _ = try await Bare().supportTickets() } catch { notThere = error as? APIError }
  check(notThere?.notSetUp == true, "support: a service without it answers 501 for the list")
  notThere = nil
  do { _ = try await Bare().sendSupport(body) } catch { notThere = error as? APIError }
  check(notThere?.notSetUp == true, "support: and for sending")
  let unsupported = SupportModel(service: Bare(), lang: .es, client: SupportClient(appVersion: "", device: ""), text: "Hola, equipo")
  await unsupported.load()
  check(unsupported.phase == .failed("El soporte todavía no está conectado aquí. Intenta más tarde."), "support model: no support on the server is said in its own words")
  let went = await unsupported.send()
  check(!went && unsupported.notice == .init(ok: false, text: "El soporte todavía no está conectado aquí. Intenta más tarde.") && unsupported.text == "Hola, equipo" && unsupported.tickets.isEmpty, "support model: and nothing pretends to have been sent")
}

// MARK: The screen's model

@MainActor
private func supportModelChecks() async {
  let client = SupportClient(appVersion: "2.0 (17)", device: "iPhone15,2 · iOS 18.2")
  let now = ISO8601DateFormatter().date(from: "2026-12-21T12:30:00Z")!

  // Loading
  let service = SampleService()
  let model = SupportModel(service: service, lang: .es, client: client, now: { now })
  check(model.phase == .loading && model.tickets.isEmpty && model.topic == .problem && !model.canSend, "support model: opens loading, on Problema, with nothing to send")
  await model.load()
  check(model.phase == .ready && model.tickets == Sample.tickets, "support model: the list arrives")
  check(model.mood == .attentive, "support model: Loro is listening")

  // Writing
  model.text = "Hola"
  check(model.canSend && model.counter == nil, "support model: Enviar is live once something is written")
  var went = await model.send()
  check(!went && model.boxError == "Cuéntanos un poco más: por lo menos 5 letras." && service.lastSupport == nil && model.notice == nil, "support model: too short is said under the box, and nothing is sent")
  check(model.mood == .sorry, "support model: Loro is sorry about it")
  model.text = "Hola, no me llega el código de mi clienta."
  check(model.boxError == nil, "support model: typing clears what was said")
  model.topic = .question
  check(model.body == SupportBody(message: "Hola, no me llega el código de mi clienta.", topic: .question, screen: "Más → Soporte", appVersion: "2.0 (17)", device: "iPhone15,2 · iOS 18.2"), "support model: what would go")

  // Sending
  went = await model.send()
  check(went && service.lastSupport == SupportBody(message: "Hola, no me llega el código de mi clienta.", topic: .question, screen: "Más → Soporte", appVersion: "2.0 (17)", device: "iPhone15,2 · iOS 18.2"), "support model: the server gets his words, the topic, the screen, the version and the device")
  check(model.text == "" && !model.sending && !model.canSend, "support model: the box empties")
  check(model.notice == .init(ok: true, text: "Recibido. Te respondemos aquí mismo."), "support model: Recibido. Te respondemos aquí mismo.")
  check(model.tickets.count == 4 && model.tickets.first?.message == "Hola, no me llega el código de mi clienta." && model.tickets.first?.status == .open && model.tickets.first?.topic == .question, "support model: his ticket is on top, open")
  check(model.tickets.first?.number.hasPrefix("S-") == true && model.tickets.first?.createdAt == "2026-12-21T12:30:00Z", "support model: with the server's number, dated now")
  check(SupportLogic.when(model.tickets.first?.createdAt ?? "", lang: .es, now: now) == "Hoy", "support model: which reads as today")
  check(model.mood == .celebrating, "support model: Loro is glad it went")
  model.text = "O"
  check(model.notice == nil && model.mood == .attentive, "support model: writing again clears the line")
  model.text = ""

  // The refresh keeps his new ticket (the server has it too) and survives a failure.
  await model.refresh()
  check(model.tickets.count == 4 && model.tickets.first?.message == "Hola, no me llega el código de mi clienta." && !model.refreshing, "support model: a refresh brings the same list back")
  service.failWith = .offline
  await model.refresh()
  check(model.phase == .ready && model.tickets.count == 4, "support model: a failed refresh keeps the list")
  check(model.notice == .init(ok: false, text: "No hay conexión. Revisa tu internet e intenta otra vez."), "support model: and says the list couldn't be brought up to date")
  service.failWith = nil
  await model.refresh()
  check(model.notice == nil && model.tickets.count == 4, "support model: the next good refresh clears that line")

  // The server's refusals
  let busy = SupportModel(service: SampleService(failWith: APIError(code: "too_many", status: 429)), lang: .es, client: client, preloaded: Sample.tickets, text: "Otra pregunta más")
  went = await busy.send()
  check(!went && busy.notice == .init(ok: false, text: "Ya nos escribiste 10 veces hoy. Mañana puedes mandar más; los que ya llegaron los vamos a responder.") && busy.boxError == nil, "support model: too_many is said above the button")
  check(busy.text == "Otra pregunta más" && busy.tickets == Sample.tickets, "support model: his words stay in the box, and no ticket is made up")

  let refused = SupportModel(service: SampleService(failWith: APIError(code: "message_long", status: 400)), lang: .en, client: client, preloaded: [], text: "A message the server finds too long")
  went = await refused.send()
  check(!went && refused.boxError == "Your message is too long. Shorten it to 2,000 characters." && refused.notice == nil, "support model: the server's message_long goes under the box, in English")

  let offline = SupportModel(service: SampleService(failWith: .offline), lang: .es, client: client, text: "No hay internet aquí")
  await offline.load()
  check(offline.phase == .failed("No hay conexión. Revisa tu internet e intenta otra vez."), "support model: offline, the list says so")
  went = await offline.send()
  check(!went && offline.notice == .init(ok: false, text: "No hay conexión. Revisa tu internet e intenta otra vez.") && offline.text == "No hay internet aquí", "support model: and so does sending, keeping his words")
  check(offline.phase == .failed("No hay conexión. Revisa tu internet e intenta otra vez."), "support model: the list's own error stays where it was")

  // An ended session is handed to the app.
  var handed: [String] = []
  let ended = SupportModel(service: SampleService(failWith: APIError(code: "signed_out", status: 401)), lang: .es, client: client, preloaded: [], text: "Hola, equipo", explain: { error in
    handed.append((error as? APIError)?.code ?? "")
    return "Sesión terminada"
  })
  _ = await ended.send()
  await ended.load()
  check(handed == ["signed_out", "signed_out"] && ended.notice?.text == "Sesión terminada", "support model: an ended session goes to the app, both when sending and when loading")

  // Too long never leaves the phone.
  let wordy = SampleService()
  let long = SupportModel(service: wordy, lang: .es, client: client, preloaded: [], text: String(repeating: "a", count: 2001))
  check(long.counter == "2,001 de 2,000" && long.overLimit, "support model: the counter says it is over")
  went = await long.send()
  check(!went && long.boxError == "Tu mensaje es muy largo. Acórtalo a 2,000 caracteres." && wordy.lastSupport == nil, "support model: and it isn't sent")

  // A list that never loaded still shows what he just sent.
  let late = SampleService()
  let first = SupportModel(service: late, lang: .es, client: client, failed: "No hay conexión.", text: "Primera vez que escribo", now: { now })
  went = await first.send()
  check(went && first.phase == .ready && first.tickets.count == 1 && first.tickets.first?.message == "Primera vez que escribo", "support model: sending works without the list, and then the list is his ticket")

  // Two presses send once.
  let slow = SampleService(delay: 0.05)
  let twice = SupportModel(service: slow, lang: .es, client: client, preloaded: [], text: "Solo una vez, por favor")
  async let a = twice.send()
  async let b = twice.send()
  let results = await [a, b]
  check(results.filter { $0 }.count == 1 && twice.tickets.count == 1, "support model: a second press while sending does nothing")

}
