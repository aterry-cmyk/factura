import Foundation
import LoroKit

// "Soporte" as plain rules: when a message can be sent, what goes to the server with it, what
// each refusal says, how a ticket's status and date read. No screen, no server.

/// What the app says about itself with each message, so the team knows what he was using.
public struct SupportClient: Equatable, Sendable {
  /// "2.0 (17)": the version and the build.
  public var appVersion: String
  /// "iPhone15,2 · iOS 18.2".
  public var device: String
  public init(appVersion: String, device: String) { self.appVersion = appVersion; self.device = device }

  /// This phone and this build, read once.
  public static let current = SupportClient(appVersion: SupportLogic.appVersion(Bundle.main.infoDictionary), device: SupportLogic.thisDevice())
}

public enum SupportLogic {
  /// The server's limits on a message (POST /api/support).
  public static let minChars = 5
  public static let maxChars = 2000
  /// From here on the screen says how much room is left.
  public static let counterFrom = 1800
  /// How many messages come back at most; one more sent pushes the oldest off.
  public static let listLimit = 30
  /// Where he was when he wrote: sent as `screen`, the same in both languages so the team can count them.
  public static let screenName = "Más → Soporte"

  static func trimmed(_ s: String) -> String { s.trimmingCharacters(in: .whitespacesAndNewlines) }

  /// How long the message is, the way the server counts it: JavaScript's `length` (UTF-16 units),
  /// after trimming. Counting letters the Swift way would let a message with emoji pass here and
  /// be refused there.
  public static func length(_ text: String) -> Int { trimmed(text).utf16.count }

  /// What stops this message, as the server's own code, or nil when it can go.
  public static func problem(_ text: String) -> String? {
    let n = length(text)
    if n < minChars { return "message_missing" }
    if n > maxChars { return "message_long" }
    return nil
  }

  /// False only while nothing is written: anything else is checked on Enviar, so he is told
  /// what's wrong instead of facing a dead button.
  public static func hasText(_ text: String) -> Bool { !trimmed(text).isEmpty }

  /// "1,850 de 2,000" once the message is near the limit; nil before that.
  public static func counter(_ text: String, _ w: Words) -> String? {
    let n = length(text)
    guard n >= counterFrom else { return nil }
    return w("\(grouped(n)) de \(grouped(maxChars))", "\(grouped(n)) of \(grouped(maxChars))")
  }
  public static func overLimit(_ text: String) -> Bool { length(text) > maxChars }

  /// 1850 → "1,850": the same in both languages, the way the app writes money.
  static func grouped(_ n: Int) -> String {
    var out = ""
    for (i, ch) in String(n).reversed().enumerated() {
      if i > 0, i % 3 == 0 { out.append(",") }
      out.append(ch)
    }
    return String(out.reversed())
  }

  /// What goes to POST /api/support. A blank version or device isn't sent at all.
  public static func body(text: String, topic: SupportTopic, client: SupportClient) -> SupportBody {
    func clip(_ s: String, _ max: Int) -> String? {
      let t = trimmed(s)
      return t.isEmpty ? nil : String(t.prefix(max))
    }
    return SupportBody(message: trimmed(text), topic: topic, screen: clip(screenName, 80), appVersion: clip(client.appVersion, 40), device: clip(client.device, 80))
  }

  /// The ticket to show on top right after the server took it: his words, and the server's number.
  public static func ticket(_ sent: SupportSent, body: SupportBody, now: Date = Date()) -> SupportTicket {
    SupportTicket(id: sent.id, number: sent.number, topic: body.topic, message: body.message, status: .open, reply: "", createdAt: ISO8601DateFormatter().string(from: now), answeredAt: nil)
  }

  /// The list with a just-sent ticket on top, never twice, never longer than the server's own list.
  public static func adding(_ ticket: SupportTicket, to list: [SupportTicket]) -> [SupportTicket] {
    Array(([ticket] + list.filter { $0.id != ticket.id }).prefix(listLimit))
  }

  // MARK: Words

  public static func topicName(_ topic: SupportTopic, _ w: Words) -> String {
    switch topic {
    case .problem: w("Problema", "Problem")
    case .question: w("Pregunta", "Question")
    case .idea: w("Idea", "Idea")
    }
  }

  /// The example in the empty box: it asks for what the team needs to know for that kind of message.
  public static func placeholder(_ topic: SupportTopic, _ w: Words) -> String {
    switch topic {
    case .problem: w("¿Qué estabas haciendo y qué pasó?", "What were you doing, and what happened?")
    case .question: w("¿Qué quieres saber?", "What would you like to know?")
    case .idea: w("¿Qué te gustaría que Loro hiciera?", "What would you like Loro to do?")
    }
  }

  public static func statusName(_ status: SupportStatus, _ w: Words) -> String {
    switch status {
    case .open: w("Abierto", "Open")
    case .answered: w("Respondido", "Answered")
    case .closed: w("Cerrado", "Closed")
    }
  }

  /// Waiting on the team is amber, an answer is green, a closed one is quiet.
  public static func statusTone(_ status: SupportStatus) -> StatusPill.Tone {
    switch status {
    case .open: .wait
    case .answered: .good
    case .closed: .neutral
    }
  }

  /// "Problema · S-0012"; just the word when the number didn't come.
  public static func label(_ ticket: SupportTicket, _ w: Words) -> String {
    let topic = topicName(ticket.topic, w)
    return ticket.number.isEmpty ? topic : "\(topic) · \(ticket.number)"
  }

  /// What the sent line says. The contract's own words.
  public static func received(_ w: Words) -> String { w("Recibido. Te respondemos aquí mismo.", "Got it. We'll answer you right here.") }

  /// A refusal of this screen's own, in words. `underBox` says the sentence is about what he wrote
  /// (it goes under the box); otherwise it is about sending at all. Nil: nothing special, the
  /// app's general sentence for that error is right.
  public static func failure(_ error: Error, _ w: Words) -> (underBox: Bool, text: String)? {
    guard let e = error as? APIError else { return nil }
    switch e.code {
    case "message_missing":
      return (true, w("Cuéntanos un poco más: por lo menos \(minChars) letras.", "Tell us a little more: at least \(minChars) characters."))
    case "message_long":
      return (true, w("Tu mensaje es muy largo. Acórtalo a \(grouped(maxChars)) caracteres.", "Your message is too long. Shorten it to \(grouped(maxChars)) characters."))
    // The general "too_many" is about sign-in tries and says to wait 15 minutes; here it is a day's worth of messages.
    case "too_many":
      return (false, w("Ya nos escribiste 10 veces hoy. Mañana puedes mandar más; los que ya llegaron los vamos a responder.", "You've written to us 10 times today. You can send more tomorrow; we'll answer the ones we already have."))
    default:
      // A server that doesn't have support yet (older, or the demo): say that, not "something failed".
      if e.notSetUp || e.status == 404 {
        return (false, w("El soporte todavía no está conectado aquí. Intenta más tarde.", "Support isn't connected here yet. Try again later."))
      }
      return nil
    }
  }

  // MARK: Dates

  /// A server timestamp, with or without fractions of a second (JavaScript sends them).
  public static func date(_ iso: String) -> Date? {
    let withFraction = ISO8601DateFormatter()
    withFraction.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return withFraction.date(from: iso) ?? ISO8601DateFormatter().date(from: iso)
  }

  /// "Hoy", "Ayer", "20 dic", or "20 dic 2025" for another year: the day on his own clock.
  /// "" when the server sent no date.
  public static func when(_ iso: String, lang: Lang, now: Date = Date(), calendar: Calendar = .current) -> String {
    guard let date = date(iso) else { return "" }
    let w = Words(lang)
    if calendar.isDate(date, inSameDayAs: now) { return w("Hoy", "Today") }
    if let yesterday = calendar.date(byAdding: .day, value: -1, to: now), calendar.isDate(date, inSameDayAs: yesterday) { return w("Ayer", "Yesterday") }
    let c = calendar.dateComponents([.year, .month, .day], from: date)
    let short = Dates.short(String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0), lang: lang)
    return c.year == calendar.component(.year, from: now) ? short : "\(short) \(c.year ?? 0)"
  }

  // MARK: What he is using

  /// "2.0 (17)" from the app's own Info.plist; "" when there is none (the pictures, the checks).
  public static func appVersion(_ info: [String: Any]?) -> String {
    let version = (info?["CFBundleShortVersionString"] as? String ?? "").trimmingCharacters(in: .whitespaces)
    let build = (info?["CFBundleVersion"] as? String ?? "").trimmingCharacters(in: .whitespaces)
    if version.isEmpty { return build.isEmpty ? "" : "(\(build))" }
    return build.isEmpty ? version : "\(version) (\(build))"
  }

  /// "iPhone15,2 · iOS 18.2": the model as the phone names itself, and its system.
  public static func device(machine: String, system: String, version: OperatingSystemVersion) -> String {
    let v = version.patchVersion > 0 ? "\(version.majorVersion).\(version.minorVersion).\(version.patchVersion)" : "\(version.majorVersion).\(version.minorVersion)"
    let os = "\(system) \(v)"
    return machine.isEmpty ? os : "\(machine) · \(os)"
  }

  /// This phone. The model's own code name ("iPhone15,2") tells the team more than "iPhone".
  public static func thisDevice() -> String {
    var info = utsname()
    uname(&info)
    let machine = withUnsafeBytes(of: &info.machine) { String(decoding: $0.prefix { $0 != 0 }, as: UTF8.self) }
    #if os(iOS)
    let system = "iOS"
    #else
    let system = "macOS"
    #endif
    return device(machine: machine, system: system, version: ProcessInfo.processInfo.operatingSystemVersion)
  }
}
