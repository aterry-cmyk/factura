import Foundation

// The one door to Loro's server. Sign-in is the server's own session cookie, kept by URLSession;
// every call either returns what was asked for or throws an APIError the screens can put into words.

public struct APIError: Error, Equatable, Sendable {
  /// The server's code: "wrong_login", "invalid", "limit_ai"… or "offline" / "bad_reply" from here.
  public var code: String
  public var status: Int
  /// Field-by-field problems on a 400 ("field: English message").
  public var errors: [String]
  /// Seconds to wait before asking again, when the server says so (429 "wait" on a phone code).
  public var wait: Int?
  public init(code: String, status: Int = 0, errors: [String] = [], wait: Int? = nil) { self.code = code; self.status = status; self.errors = errors; self.wait = wait }

  public var signedOut: Bool { status == 401 && code == "signed_out" }
  /// A plan limit: the app explains it rather than calling it an error.
  public var planBlock: Bool { status == 402 }
  /// The service behind this isn't switched on at the server: fall back, never fake.
  public var notSetUp: Bool { status == 501 }
  public static let offline = APIError(code: "offline")
}

/// What the screens need from the server. The live client and the previews' stand-in both do this.
public protocol LoroService: Sendable {
  // Signing in and out
  func login(email: String, password: String) async throws
  func logout() async throws
  func signup(_ body: SignupBody) async throws
  func forgot(email: String, lang: Lang) async throws
  func me() async throws -> Me
  // Signing in with a phone code or with Apple (the same door signs in or starts a sign-up)
  /// Texts a 6-digit code to a US or Canadian cell. Answers the same whether or not it has an account.
  func startPhoneCode(phone: String, lang: Lang) async throws -> PhoneCodeSent
  /// The code he typed: signed in, a new number (go on with the questions), or a number an account
  /// has on file but never proved (sign in once with the email, sending the proof).
  func checkPhoneCode(phone: String, code: String) async throws -> PhoneCheck
  /// Apple's signed token plus the RAW nonce the app made (Apple was given its SHA-256).
  func appleSignIn(identityToken: String, nonce: String, name: String?) async throws -> AppleCheck
  /// Email and password, connecting a number proved a moment ago. True when it was connected.
  @discardableResult func login(email: String, password: String, phoneProof: String?) async throws -> Bool
  // Setup
  func setup(_ body: SetupBody) async throws
  func uploadLogo(_ data: Data, mime: String) async throws
  func businessHelp(wants: String) async throws
  func saveSettings(_ changes: [String: JSONValue]) async throws
  // Making a document
  func parse(transcript: String, answers: [Answer]?) async throws -> ParsedRequest
  /// One turn of the voice conversation: `said` is what he just said, `transcript` everything said
  /// about the job so far, `log` the last things said by both. Talk comes back as words to say; work
  /// as the draft. A server without it answers 404 or 501, and the app reads the words as a job itself.
  func voiceTurn(said: String, transcript: String, log: [SpokenTurn]) async throws -> VoiceReply
  func transcribe(audio: Data, mime: String, filename: String) async throws -> String
  func readPhotos(_ photos: [Data]) async throws -> String
  func searchCustomers(_ q: String) async throws -> [Customer]
  func createDocument(_ body: NewDocument) async throws -> String
  func wip() async throws -> Wip?
  func clearWip() async throws
  // Documents
  func documents(kind: DocKind?, status: String, q: String, page: Int) async throws -> DocList
  func document(_ id: String) async throws -> DocDetail
  func setStatus(_ id: String, status: DocStatus, via: String?) async throws
  func send(_ id: String, channel: String) async throws
  func convert(_ id: String) async throws -> String
  func pdf(_ id: String) async throws -> Data
  func clients() async throws -> [ClientCard]
  // Changing a document, the client's contact, sending later, and Loro's follow-ups. A server
  // from before these answers 404: the screens say "not available yet" and carry on.
  /// Saves changes to a draft or a sent, unpaid document (the same body as creating one).
  func updateDocument(_ id: String, _ body: NewDocument) async throws -> DocEdit
  /// The client's cell and email on this document and on the saved client. Nil leaves a field as
  /// it is; "" clears it. Answers the client as the server now has it.
  func saveContact(_ id: String, phone: String?, email: String?) async throws -> Customer
  /// Sends it later, by "email", "sms" or "whatsapp". One schedule per document: again replaces it.
  func schedule(_ id: String, at: Date, channel: String) async throws -> ScheduledSend
  func cancelSchedule(_ id: String) async throws
  /// Switches Loro's automatic follow-ups on or off for one document. Answers how it now stands.
  func setFollowUps(_ id: String, on: Bool) async throws -> Bool
  // His own price list
  func myPrices() async throws -> MyPrices
  /// Saves lines (adding or changing; never removing others) and returns the whole list.
  func saveMyPrices(_ lines: [PriceDraft]) async throws -> [PriceItem]
  func deleteMyPrice(_ id: String) async throws
  /// Turns what he said or typed ("cobro 3 el pie de pintura, 65 la hora") into lines. Saves nothing.
  func readMyPrices(_ text: String) async throws -> [PriceDraft]
  /// Loro's price guide for 1 to 12 jobs: the typical range for one unit of each in his state,
  /// with his own number beside it when he has one. Saves nothing; counts as one AI request.
  /// A server from before the guide answers 404.
  func priceGuide(_ items: [GuideAsk]) async throws -> GuideAnswer
  // Writing to the Loro team
  /// His own messages to the team, newest first, each with its answer when there is one.
  func supportTickets() async throws -> [SupportTicket]
  /// Sends a message to the team. Answers with the number it goes by ("S-0012").
  func sendSupport(_ body: SupportBody) async throws -> SupportSent
  // Loro
  func chat(path: String, messages: [ChatTurn]) async throws -> String
  func chatSuggestions(path: String) async throws -> [String]
  func speak(_ text: String) async throws -> Data
  func registerPush(token: String) async throws
  func unregisterPush(token: String) async throws
  /// Where Loro's web pages live and the cookie that keeps them signed in; nil in previews.
  var web: WebSession? { get }
}

// A stand-in that doesn't do price lists, support or the phone and Apple doors says so, rather than each one having to.
public extension LoroService {
  func voiceTurn(said: String, transcript: String, log: [SpokenTurn]) async throws -> VoiceReply { throw APIError(code: "setup", status: 501) }
  func startPhoneCode(phone: String, lang: Lang) async throws -> PhoneCodeSent { throw APIError(code: "setup", status: 501) }
  func checkPhoneCode(phone: String, code: String) async throws -> PhoneCheck { throw APIError(code: "setup", status: 501) }
  func appleSignIn(identityToken: String, nonce: String, name: String?) async throws -> AppleCheck { throw APIError(code: "setup", status: 501) }
  @discardableResult func login(email: String, password: String, phoneProof: String?) async throws -> Bool { throw APIError(code: "setup", status: 501) }
  func myPrices() async throws -> MyPrices { throw APIError(code: "setup", status: 501) }
  func saveMyPrices(_ lines: [PriceDraft]) async throws -> [PriceItem] { throw APIError(code: "setup", status: 501) }
  func deleteMyPrice(_ id: String) async throws { throw APIError(code: "setup", status: 501) }
  func readMyPrices(_ text: String) async throws -> [PriceDraft] { throw APIError(code: "setup", status: 501) }
  func priceGuide(_ items: [GuideAsk]) async throws -> GuideAnswer { throw APIError(code: "setup", status: 501) }
  func supportTickets() async throws -> [SupportTicket] { throw APIError(code: "setup", status: 501) }
  func sendSupport(_ body: SupportBody) async throws -> SupportSent { throw APIError(code: "setup", status: 501) }
  func updateDocument(_ id: String, _ body: NewDocument) async throws -> DocEdit { throw APIError(code: "setup", status: 501) }
  func saveContact(_ id: String, phone: String?, email: String?) async throws -> Customer { throw APIError(code: "setup", status: 501) }
  func schedule(_ id: String, at: Date, channel: String) async throws -> ScheduledSend { throw APIError(code: "setup", status: 501) }
  func cancelSchedule(_ id: String) async throws { throw APIError(code: "setup", status: 501) }
  func setFollowUps(_ id: String, on: Bool) async throws -> Bool { throw APIError(code: "setup", status: 501) }
}

/// What a web page opened inside the app needs: the site, and the sign-in cookie.
public struct WebSession: Sendable {
  public let base: URL
  public let cookies: [HTTPCookie]
  public init(base: URL, cookies: [HTTPCookie]) { self.base = base; self.cookies = cookies }
}

/// A code is on its way: the number as the server keeps it, and how long until another can be asked for.
public struct PhoneCodeSent: Codable, Equatable, Sendable {
  public var phone: String
  public var resendIn: Int
  public init(phone: String, resendIn: Int = 30) { self.phone = phone; self.resendIn = resendIn }
}

/// What a correct code leads to (POST /api/auth/phone/verify).
public enum PhoneCheck: Hashable, Sendable, Decodable {
  /// The number already signs someone in: the session cookie came with the answer.
  case signedIn
  /// Nobody has this number: the sign-up questions go on, and finish with `proof` (good for 45 minutes).
  case new(proof: String, phone: String)
  /// An account has this number on file but never proved it: its owner signs in once with the email
  /// (`hint` is "j•••@gmail.com") and sends `proof`, which connects the number.
  case link(proof: String, phone: String, hint: String)

  private enum Keys: String, CodingKey { case status, proof, phone, hint }
  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: Keys.self)
    switch try c.decode(String.self, forKey: .status) {
    case "signed_in": self = .signedIn
    case "new": self = .new(proof: try c.decode(String.self, forKey: .proof), phone: try c.decode(String.self, forKey: .phone))
    case "link": self = .link(proof: try c.decode(String.self, forKey: .proof), phone: try c.decode(String.self, forKey: .phone), hint: try c.decodeIfPresent(String.self, forKey: .hint) ?? "")
    default: throw DecodingError.dataCorruptedError(forKey: .status, in: c, debugDescription: "unknown status")
    }
  }
}

/// What Apple's token leads to (POST /api/auth/apple).
public enum AppleCheck: Hashable, Sendable, Decodable {
  case signedIn
  /// A new person: the questions go on (name filled in when Apple gave one) and finish with `proof`.
  case new(proof: String, email: String, name: String)

  private enum Keys: String, CodingKey { case status, proof, email, name }
  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: Keys.self)
    switch try c.decode(String.self, forKey: .status) {
    case "signed_in": self = .signedIn
    case "new": self = .new(proof: try c.decode(String.self, forKey: .proof), email: try c.decodeIfPresent(String.self, forKey: .email) ?? "", name: try c.decodeIfPresent(String.self, forKey: .name) ?? "")
    default: throw DecodingError.dataCorruptedError(forKey: .status, in: c, debugDescription: "unknown status")
    }
  }
}

public struct SignupBody: Codable, Equatable, Sendable {
  public struct Profile: Codable, Equatable, Sendable {
    public var birthday: String?
    public var phone: String
    public var company: String
    public var plan: String
    public var whatsapp: Bool
    public init(birthday: String?, phone: String, company: String, plan: String, whatsapp: Bool) {
      self.birthday = birthday; self.phone = phone; self.company = company; self.plan = plan; self.whatsapp = whatsapp
    }
  }
  public var name: String
  /// "" when he came in by phone or Apple and gave none (the server takes Apple's own).
  public var email: String
  /// Nil with a proof: there is no password to choose, and none is sent.
  public var password: String?
  public var lang: Lang
  public var profile: Profile
  /// Instead of a password: the number he proved with a code, or the Apple person Apple vouched for.
  public var phoneProof: String?
  public var appleProof: String?
  public init(name: String, email: String, password: String?, lang: Lang, profile: Profile, phoneProof: String? = nil, appleProof: String? = nil) {
    self.name = name; self.email = email; self.password = password; self.lang = lang; self.profile = profile
    self.phoneProof = phoneProof; self.appleProof = appleProof
  }
}

public struct SetupBody: Codable, Equatable, Sendable {
  public var business: Business
  public var legalEntity: String?
  public var hasEin: Bool?
  public var trade: String
  public var state: String
  public var taxRate: Double
  public var dueDays: Int
  public var reminderDays: Int
  public var paymentMethods: PaymentMethods
  public var country: String
  public var voiceGender: String
  public var lang: Lang
  public init(business: Business, legalEntity: String?, hasEin: Bool?, trade: String, state: String, taxRate: Double, dueDays: Int, reminderDays: Int, paymentMethods: PaymentMethods, country: String, voiceGender: String, lang: Lang) {
    self.business = business; self.legalEntity = legalEntity; self.hasEin = hasEin; self.trade = trade; self.state = state; self.taxRate = taxRate
    self.dueDays = dueDays; self.reminderDays = reminderDays; self.paymentMethods = paymentMethods; self.country = country; self.voiceGender = voiceGender; self.lang = lang
  }
  // The server wants `legalEntity` and `hasEin` present even when unanswered (null).
  public func encode(to encoder: Encoder) throws {
    var c = encoder.container(keyedBy: CodingKeys.self)
    try c.encode(business, forKey: .business); try c.encode(legalEntity, forKey: .legalEntity); try c.encode(hasEin, forKey: .hasEin)
    try c.encode(trade, forKey: .trade); try c.encode(state, forKey: .state); try c.encode(taxRate, forKey: .taxRate)
    try c.encode(dueDays, forKey: .dueDays); try c.encode(reminderDays, forKey: .reminderDays); try c.encode(paymentMethods, forKey: .paymentMethods)
    try c.encode(country, forKey: .country); try c.encode(voiceGender, forKey: .voiceGender); try c.encode(lang, forKey: .lang)
  }
}

/// A loose JSON value, for the few bodies that are "any of these keys".
public enum JSONValue: Codable, Equatable, Sendable {
  case string(String), number(Double), bool(Bool), null
  public func encode(to encoder: Encoder) throws {
    var c = encoder.singleValueContainer()
    switch self {
    case .string(let s): try c.encode(s)
    case .number(let n): try c.encode(n)
    case .bool(let b): try c.encode(b)
    case .null: try c.encodeNil()
    }
  }
  public init(from decoder: Decoder) throws {
    let c = try decoder.singleValueContainer()
    if c.decodeNil() { self = .null } else if let b = try? c.decode(Bool.self) { self = .bool(b) } else if let n = try? c.decode(Double.self) { self = .number(n) } else { self = .string(try c.decode(String.self)) }
  }
}

// MARK: The live client

public final class LoroAPI: LoroService, @unchecked Sendable {
  public let base: URL
  public let session: URLSession
  /// Sent with every request, so the server (and the web pages opened inside the app) know it's the app.
  public static let userAgent = "LoroNative/1 (iOS)"

  public init(base: URL = URL(string: "https://factura-eight.vercel.app")!, session: URLSession? = nil) {
    self.base = base
    if let session {
      self.session = session
    } else {
      let c = URLSessionConfiguration.default
      c.httpCookieStorage = .shared
      c.httpCookieAcceptPolicy = .always
      c.httpShouldSetCookies = true
      c.timeoutIntervalForRequest = 75
      c.httpAdditionalHeaders = ["User-Agent": LoroAPI.userAgent]
      self.session = URLSession(configuration: c)
    }
  }

  /// True when a session cookie is stored. The server still has the last word (401 → signed out).
  public var hasSessionCookie: Bool {
    (HTTPCookieStorage.shared.cookies(for: base) ?? []).contains { $0.name == "loro_session" && !$0.value.isEmpty }
  }
  /// The session cookie, to hand to web pages opened inside the app.
  public var sessionCookies: [HTTPCookie] { (HTTPCookieStorage.shared.cookies(for: base) ?? []).filter { $0.name == "loro_session" } }

  public func url(_ path: String, query: [String: String] = [:]) -> URL {
    var c = URLComponents(url: base.appendingPathComponent(path), resolvingAgainstBaseURL: false)!
    let items = query.filter { !$0.value.isEmpty }.sorted { $0.key < $1.key }.map { URLQueryItem(name: $0.key, value: $0.value) }
    if !items.isEmpty { c.queryItems = items }
    return c.url!
  }

  // MARK: Plumbing

  private struct Empty: Encodable {}
  private struct OK: Decodable {}
  private struct Failure: Decodable { var error: String?; var errors: [String]?; var wait: Int? }

  private func request(_ method: String, _ path: String, query: [String: String] = [:], body: Data? = nil, contentType: String? = "application/json") -> URLRequest {
    var r = URLRequest(url: url(path, query: query))
    r.httpMethod = method
    if let body {
      r.httpBody = body
      if let contentType { r.setValue(contentType, forHTTPHeaderField: "Content-Type") }
    }
    r.setValue("application/json", forHTTPHeaderField: "Accept")
    return r
  }

  private func raw(_ r: URLRequest) async throws -> Data {
    let data: Data, response: URLResponse
    do {
      (data, response) = try await session.data(for: r)
    } catch {
      throw APIError.offline
    }
    guard let http = response as? HTTPURLResponse else { throw APIError(code: "bad_reply") }
    guard (200..<300).contains(http.statusCode) else {
      let f = try? JSONDecoder().decode(Failure.self, from: data)
      throw APIError(code: f?.error ?? "failed", status: http.statusCode, errors: f?.errors ?? [], wait: f?.wait)
    }
    return data
  }

  private func send<B: Encodable, T: Decodable>(_ method: String, _ path: String, query: [String: String] = [:], _ body: B?, as: T.Type = T.self) async throws -> T {
    let data = try await raw(request(method, path, query: query, body: body.map { try! JSONEncoder().encode($0) }))
    do { return try JSONDecoder().decode(T.self, from: data) } catch { throw APIError(code: "bad_reply", status: 200) }
  }
  private func get<T: Decodable>(_ path: String, query: [String: String] = [:], as: T.Type = T.self) async throws -> T {
    try await send("GET", path, query: query, Optional<Empty>.none)
  }
  private func post<B: Encodable>(_ path: String, _ body: B) async throws {
    let _: OK = try await send("POST", path, body)
  }

  /// One or more files as a multipart form.
  private func upload(_ path: String, field: String, files: [(data: Data, mime: String, name: String)]) async throws -> Data {
    let boundary = "loro-\(UUID().uuidString)"
    var body = Data()
    for f in files {
      body.append("--\(boundary)\r\nContent-Disposition: form-data; name=\"\(field)\"; filename=\"\(f.name)\"\r\nContent-Type: \(f.mime)\r\n\r\n".data(using: .utf8)!)
      body.append(f.data)
      body.append("\r\n".data(using: .utf8)!)
    }
    body.append("--\(boundary)--\r\n".data(using: .utf8)!)
    return try await raw(request("POST", path, body: body, contentType: "multipart/form-data; boundary=\(boundary)"))
  }

  // MARK: Signing in and out

  public func login(email: String, password: String) async throws {
    try await post("api/login", ["email": email.trimmingCharacters(in: .whitespaces).lowercased(), "password": password])
  }
  // The session cookie arrives with a "signed_in" answer, the same way it does after a password.
  private struct PhoneStartBody: Encodable { var phone: String; var lang: Lang }
  public func startPhoneCode(phone: String, lang: Lang) async throws -> PhoneCodeSent {
    try await send("POST", "api/auth/phone/start", PhoneStartBody(phone: phone, lang: lang))
  }
  public func checkPhoneCode(phone: String, code: String) async throws -> PhoneCheck {
    try await send("POST", "api/auth/phone/verify", ["phone": phone, "code": code])
  }
  private struct AppleBody: Encodable { var identityToken: String; var nonce: String; var name: String? }
  public func appleSignIn(identityToken: String, nonce: String, name: String?) async throws -> AppleCheck {
    try await send("POST", "api/auth/apple", AppleBody(identityToken: identityToken, nonce: nonce, name: name))
  }
  private struct LoginBody: Encodable { var email: String; var password: String; var phoneProof: String? }
  private struct LoginReply: Decodable { var phoneConnected: Bool? }
  @discardableResult public func login(email: String, password: String, phoneProof: String?) async throws -> Bool {
    let r: LoginReply = try await send("POST", "api/login", LoginBody(email: email.trimmingCharacters(in: .whitespaces).lowercased(), password: password, phoneProof: phoneProof))
    return r.phoneConnected ?? false
  }
  public func logout() async throws { try await post("api/logout", Empty()) }
  public func signup(_ body: SignupBody) async throws { try await post("api/signup", body) }
  public func forgot(email: String, lang: Lang) async throws { try await post("api/forgot", ["email": email, "lang": lang.rawValue]) }
  public func me() async throws -> Me { try await get("api/me") }

  // MARK: Setup

  public func setup(_ body: SetupBody) async throws { try await post("api/setup", body) }
  public func uploadLogo(_ data: Data, mime: String) async throws {
    _ = try await upload("api/settings/logo", field: "logo", files: [(data, mime, mime == "image/png" ? "logo.png" : "logo.jpg")])
  }
  public func businessHelp(wants: String) async throws { try await post("api/business-help", ["wants": wants]) }
  public func saveSettings(_ changes: [String: JSONValue]) async throws { try await post("api/settings", changes) }

  // MARK: Making a document

  private struct ParseBody: Encodable { var transcript: String; var answers: [Answer]? }
  public func parse(transcript: String, answers: [Answer]?) async throws -> ParsedRequest {
    try await send("POST", "api/parse", ParseBody(transcript: transcript, answers: answers))
  }
  private struct TurnBody: Encodable { var said: String; var transcript: String; var log: [SpokenTurn] }
  public func voiceTurn(said: String, transcript: String, log: [SpokenTurn]) async throws -> VoiceReply {
    try await send("POST", "api/voice/turn", TurnBody(said: said, transcript: transcript, log: log))
  }
  private struct Heard: Decodable { var text: String }
  public func transcribe(audio: Data, mime: String, filename: String) async throws -> String {
    let data = try await upload("api/transcribe", field: "audio", files: [(audio, mime, filename)])
    return ((try? JSONDecoder().decode(Heard.self, from: data))?.text ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
  }
  public func readPhotos(_ photos: [Data]) async throws -> String {
    let data = try await upload("api/read-photo", field: "photos", files: photos.enumerated().map { ($0.element, "image/jpeg", "foto\($0.offset + 1).jpg") })
    return (try? JSONDecoder().decode(Heard.self, from: data))?.text ?? ""
  }
  public func searchCustomers(_ q: String) async throws -> [Customer] {
    guard q.trimmingCharacters(in: .whitespaces).count >= 2 else { return [] }
    return try await get("api/customers", query: ["q": q])
  }
  private struct Created: Decodable { var id: String }
  public func createDocument(_ body: NewDocument) async throws -> String {
    let c: Created = try await send("POST", "api/documents", body)
    return c.id
  }
  private struct WipReply: Decodable { var wip: Wip? }
  public func wip() async throws -> Wip? { (try await get("api/wip", as: WipReply.self)).wip }
  public func clearWip() async throws { let _: OK = try await send("DELETE", "api/wip", Optional<Empty>.none) }

  // MARK: Documents

  public func documents(kind: DocKind?, status: String, q: String, page: Int) async throws -> DocList {
    try await get("api/app/documents", query: ["kind": kind?.rawValue ?? "", "status": status == "all" ? "" : status, "q": q, "page": page > 1 ? String(page) : ""])
  }
  public func document(_ id: String) async throws -> DocDetail { try await get("api/app/documents/\(id)") }
  private struct StatusBody: Encodable { var status: DocStatus; var via: String? }
  public func setStatus(_ id: String, status: DocStatus, via: String?) async throws {
    try await post("api/documents/\(id)/status", StatusBody(status: status, via: via))
  }
  public func send(_ id: String, channel: String) async throws { try await post("api/documents/\(id)/send", ["channel": channel]) }
  public func convert(_ id: String) async throws -> String {
    let c: Created = try await send("POST", "api/documents/\(id)/convert", Empty())
    return c.id
  }
  public func pdf(_ id: String) async throws -> Data { try await raw(request("GET", "api/documents/\(id)/pdf")) }

  // MARK: Changing a document, the client's contact, sending later, follow-ups

  public func updateDocument(_ id: String, _ body: NewDocument) async throws -> DocEdit {
    try await send("PUT", "api/documents/\(id)", body)
  }
  /// Only the fields that are given are sent: a field left out is not changed.
  private struct ContactBody: Encodable { var phone: String?; var email: String? }
  private struct ContactReply: Decodable { var customer: Customer }
  public func saveContact(_ id: String, phone: String?, email: String?) async throws -> Customer {
    (try await send("PATCH", "api/documents/\(id)/customer", ContactBody(phone: phone, email: email), as: ContactReply.self)).customer
  }
  private struct ScheduleBody: Encodable { var at: String; var channel: String }
  public func schedule(_ id: String, at: Date, channel: String) async throws -> ScheduledSend {
    try await send("POST", "api/documents/\(id)/schedule", ScheduleBody(at: LoroAPI.instant(at), channel: channel))
  }
  public func cancelSchedule(_ id: String) async throws {
    let _: OK = try await send("DELETE", "api/documents/\(id)/schedule", Optional<Empty>.none)
  }
  private struct FollowBody: Encodable { var on: Bool }
  private struct FollowReply: Decodable { var followUps: Bool }
  public func setFollowUps(_ id: String, on: Bool) async throws -> Bool {
    (try await send("PATCH", "api/documents/\(id)/follow-ups", FollowBody(on: on), as: FollowReply.self)).followUps
  }
  /// A moment as the server takes it: UTC, to the second ("2026-12-27T13:00:00Z").
  public static func instant(_ date: Date) -> String {
    let f = ISO8601DateFormatter()
    f.formatOptions = [.withInternetDateTime]
    f.timeZone = TimeZone(identifier: "UTC")
    return f.string(from: date)
  }
  private struct ClientsReply: Decodable { var clients: [ClientCard] }
  public func clients() async throws -> [ClientCard] { (try await get("api/app/clients", as: ClientsReply.self)).clients }

  // MARK: His own price list

  private struct PricesBody: Encodable { var items: [PriceDraft] }
  private struct PricesReply: Decodable { var items: [PriceItem] }
  private struct DraftsReply: Decodable { var items: [PriceDraft] }
  public func myPrices() async throws -> MyPrices { try await get("api/my-prices") }
  public func saveMyPrices(_ lines: [PriceDraft]) async throws -> [PriceItem] {
    (try await send("PUT", "api/my-prices", PricesBody(items: lines), as: PricesReply.self)).items
  }
  public func deleteMyPrice(_ id: String) async throws { let _: OK = try await send("DELETE", "api/my-prices/\(id)", Optional<Empty>.none) }
  public func readMyPrices(_ text: String) async throws -> [PriceDraft] {
    (try await send("POST", "api/my-prices/parse", ["text": String(text.prefix(2000))], as: DraftsReply.self)).items
  }

  private struct GuideBody: Encodable { var items: [GuideAsk] }
  public func priceGuide(_ items: [GuideAsk]) async throws -> GuideAnswer {
    try await send("POST", "api/prices/guide", GuideBody(items: Array(items.prefix(GuideLogic.atOnce))))
  }

  // MARK: Writing to the Loro team

  private struct TicketsReply: Decodable { var tickets: [SupportTicket] }
  public func supportTickets() async throws -> [SupportTicket] { (try await get("api/support", as: TicketsReply.self)).tickets }
  // The server reads which app this is (iOS) from the User-Agent every request already carries.
  public func sendSupport(_ body: SupportBody) async throws -> SupportSent { try await send("POST", "api/support", body) }

  // MARK: Loro

  private struct ChatBody: Encodable { var path: String; var messages: [ChatTurn] }
  private struct ChatReply: Decodable { var reply: String }
  public func chat(path: String, messages: [ChatTurn]) async throws -> String {
    let r: ChatReply = try await send("POST", "api/loro", ChatBody(path: path, messages: Array(messages.suffix(20))))
    return r.reply
  }
  private struct Suggestions: Decodable { var suggestions: [String] }
  public func chatSuggestions(path: String) async throws -> [String] {
    (try await get("api/loro", query: ["path": path], as: Suggestions.self)).suggestions
  }
  public func speak(_ text: String) async throws -> Data {
    try await raw(request("POST", "api/speak", body: try! JSONEncoder().encode(["text": String(text.prefix(1500))])))
  }
  public var web: WebSession? { WebSession(base: base, cookies: sessionCookies) }
  public func registerPush(token: String) async throws { try await post("api/push/register", ["token": token]) }
  public func unregisterPush(token: String) async throws { let _: OK = try await send("DELETE", "api/push/register", ["token": token]) }
}
