import Foundation
import LoroKit

// The rules around sending and changing a document, as plain functions (no screen, no server):
// which documents can be edited, the client's cell and email asked for before a send, sending
// later, and Loro's automatic follow-ups. Checked in Sources/LoroChecks/SendChecks.swift.
// The Android app has the same rules in docs/SendLogic.kt.

// MARK: A server that doesn't have it yet

public enum NotYet {
  /// True when the answer means "this server has no such thing yet": the new routes answer 404
  /// (or 405) on an older server, and a stand-in that doesn't do them answers 501.
  public static func applies(_ error: Error) -> Bool {
    guard let e = error as? APIError else { return false }
    return e.status == 404 || e.status == 405 || e.status == 501
  }
}

// MARK: Editing

public enum EditLogic {
  /// A document can be changed until it is paid, accepted or void.
  public static func canEdit(kind: DocKind, status: DocStatus) -> Bool { status == .draft || status == .sent }

  /// "Guardada. ¿Se la mandas otra vez?" after changing one that had already gone out.
  public static func resendQuestion(kind: DocKind, _ w: Words) -> String {
    kind == .invoice ? w("Guardada. ¿Se la mandas otra vez?", "Saved. Send it to them again?") : w("Guardado. ¿Se lo mandas otra vez?", "Saved. Send it to them again?")
  }
  public static func resendYes(_ w: Words) -> String { w("Enviar de nuevo", "Send again") }
  public static func resendNo(_ w: Words) -> String { w("Ahora no", "Not now") }
  /// The short "it's saved" for a draft, which has nobody to be sent to again yet.
  public static func saved(kind: DocKind, _ w: Words) -> String { kind == .invoice ? w("Guardada", "Saved") : w("Guardado", "Saved") }
}

// MARK: The client's cell and email

public enum ContactLogic {
  public enum Field: String, Hashable, Sendable { case phone, email }

  /// What a way of sending needs: the email for email, the cell for a text and both WhatsApps.
  public static func needs(_ way: DocsLogic.SendWay) -> Field { way == .email ? .email : .phone }
  /// The same, by the server's name for the way ("email", "sms", "whatsapp").
  public static func needs(channel: String) -> Field { channel == "email" ? .email : .phone }

  public static func has(_ field: Field, _ c: Customer) -> Bool {
    !(field == .phone ? c.phone : c.email).trimmingCharacters(in: .whitespaces).isEmpty
  }
  /// The client can't be reached at all: Enviar asks for a cell or an email first.
  public static func missing(_ c: Customer) -> Bool { !has(.phone, c) && !has(.email, c) }

  /// What is wrong with what was typed, as the server's own code and the field it is about.
  public struct Problem: Equatable, Sendable {
    public var code: String
    public var field: Field?
    public init(code: String, field: Field?) { self.code = code; self.field = field }
  }

  /// Nil when it can be saved. `need` is the field the chosen way of sending can't go without.
  public static func problem(phone: String, email: String, need: Field?) -> Problem? {
    let p = phone.trimmingCharacters(in: .whitespaces), e = email.trimmingCharacters(in: .whitespaces)
    if need == .phone, p.isEmpty { return Problem(code: "phone_missing", field: .phone) }
    if need == .email, e.isEmpty { return Problem(code: "email_missing", field: .email) }
    if p.isEmpty, e.isEmpty { return Problem(code: "contact_missing", field: nil) }
    if !p.isEmpty, Phone.digits(p) == nil { return Problem(code: "phone_invalid", field: .phone) }
    if !e.isEmpty, !Email.valid(e) { return Problem(code: "invalid_email", field: .email) }
    return nil
  }

  /// What goes to the server: only what changed. Nil leaves a field as it is; "" clears it.
  public struct Change: Equatable, Sendable {
    public var phone: String?
    public var email: String?
    public init(phone: String?, email: String?) { self.phone = phone; self.email = email }
    public var nothing: Bool { phone == nil && email == nil }
  }

  /// The cell goes as its ten digits (the server also takes "+1…"); the email trimmed and in lower case.
  public static func change(from customer: Customer, phone: String, email: String) -> Change {
    func digits(_ s: String) -> String { Phone.digits(s) ?? s.trimmingCharacters(in: .whitespaces) }
    let p = digits(phone), e = email.trimmingCharacters(in: .whitespaces).lowercased()
    return Change(phone: p == digits(customer.phone) ? nil : p, email: e == customer.email.trimmingCharacters(in: .whitespaces).lowercased() ? nil : e)
  }

  /// "¿A dónde se la mandamos?"
  public static func title(kind: DocKind, _ w: Words) -> String {
    kind == .invoice ? w("¿A dónde se la mandamos?", "Where should we send it?") : w("¿A dónde se lo mandamos?", "Where should we send it?")
  }

  /// The line under the title: one is enough, or the one this way of sending can't go without.
  public static func hint(need: Field?, kind: DocKind, _ w: Words) -> String {
    let it = kind == .invoice ? "la" : "lo"
    switch need {
    case nil: return w("Con uno basta: su celular para mandárse\(it) por texto, o su correo.", "One is enough: their cell to text it, or their email.")
    case .phone?: return w("Para mandárse\(it) por texto o WhatsApp me falta su celular.", "To text it or send it on WhatsApp I need their cell number.")
    case .email?: return w("Para mandárse\(it) por correo me falta su correo.", "To email it I need their email.")
    }
  }

  /// The button: what happens once it is saved.
  public static func saveTitle(then: DocumentModel.Pending?, _ w: Words) -> String {
    switch then {
    case nil: w("Guardar", "Save")
    case .send?: w("Guardar y enviar", "Save and send")
    case .schedule?: w("Guardar y programar", "Save and schedule")
    }
  }

  /// The sentence for one of the codes above, or the server's.
  public static func sentence(_ code: String, _ w: Words) -> String? {
    switch code {
    case "contact_missing": w("Escribe su celular o su correo.", "Enter their cell number or their email.")
    case "phone_missing": w("Escribe su celular.", "Enter their cell number.")
    case "email_missing": w("Escribe su correo.", "Enter their email.")
    case "phone_invalid": w("Pon un celular de 10 dígitos.", "Enter a 10-digit cell number.")
    case "invalid_email": w("Ese correo no se ve bien.", "That email doesn't look right.")
    case "recheck": w("Revísalo: con este dato no se pudo enviar.", "Check this: it couldn't be sent there.")
    default: nil
    }
  }

  /// The sentence for a refused save and the field it belongs under; nil when the general words fit.
  public static func failure(_ error: Error, _ w: Words) -> (field: Field?, text: String)? {
    guard let e = error as? APIError else { return nil }
    if e.code == "phone_invalid" { return (.phone, sentence(e.code, w) ?? w.generic) }
    if e.code == "invalid_email" { return (.email, sentence(e.code, w) ?? w.generic) }
    if e.code == "invalid" { return (nil, sentence("contact_missing", w) ?? w.generic) }
    if e.code == "closed" { return (nil, w.message(for: "closed")) }
    if NotYet.applies(e) { return (nil, w.notYet) }
    return nil
  }
}

// MARK: Sending later

public enum LaterLogic {
  /// Times are offered in steps of this many minutes.
  public static let step = 15
  /// The server wants at least five minutes' notice, and at most sixty days.
  public static let lead: TimeInterval = 5 * 60
  public static let maxDays = 60
  /// The times one tap away: morning, noon, the end of the day (minutes after midnight).
  public static let quickTimes = [8 * 60, 12 * 60, 17 * 60]
  static let lastStep = 24 * 60 - step

  /// The first quarter of an hour that is at least five minutes away.
  public static func earliest(now: Date) -> Date {
    let size = Double(step * 60)
    return Date(timeIntervalSince1970: ((now.timeIntervalSince1970 + lead) / size).rounded(.up) * size)
  }
  /// The last moment the server takes.
  public static func latest(now: Date) -> Date { now.addingTimeInterval(Double(maxDays) * 86_400) }

  /// Minutes after midnight of a moment, on the phone's own clock.
  public static func minutes(of date: Date, calendar: Calendar) -> Int {
    let c = calendar.dateComponents([.hour, .minute], from: date)
    return (c.hour ?? 0) * 60 + (c.minute ?? 0)
  }

  /// The moment picked: that day at that many minutes after midnight, on the phone's own clock.
  public static func instant(day: Date, minutes: Int, calendar: Calendar) -> Date {
    let start = calendar.startOfDay(for: day)
    return calendar.date(bySettingHour: minutes / 60, minute: minutes % 60, second: 0, of: start) ?? start.addingTimeInterval(Double(minutes) * 60)
  }

  /// The times that can be picked on a day, as minutes after midnight; nil when that day has none
  /// (today, late at night; or a day past the sixty).
  public static func bounds(day: Date, now: Date, calendar: Calendar) -> ClosedRange<Int>? {
    let start = calendar.startOfDay(for: day)
    let first = earliest(now: now), last = latest(now: now)
    var low = 0, high = lastStep
    if calendar.isDate(first, inSameDayAs: start) { low = minutes(of: first, calendar: calendar) } else if first > start { return nil }
    if calendar.isDate(last, inSameDayAs: start) { high = minutes(of: last, calendar: calendar) / step * step } else if last < start { return nil }
    return low <= high ? low...high : nil
  }

  /// The days that can be picked (each at its midnight): from the first with a time left, sixty days on.
  public static func days(now: Date, calendar: Calendar) -> [Date] {
    let today = calendar.startOfDay(for: now)
    return (0...maxDays).compactMap { calendar.date(byAdding: .day, value: $0, to: today) }
      .filter { bounds(day: $0, now: now, calendar: calendar) != nil }
  }

  /// A time moved into what that day allows, on a quarter of an hour.
  public static func clamp(minutes: Int, day: Date, now: Date, calendar: Calendar) -> Int {
    let stepped = min(max(0, (minutes + step - 1) / step * step), lastStep)
    guard let b = bounds(day: day, now: now, calendar: calendar) else { return stepped }
    return min(max(stepped, b.lowerBound), b.upperBound)
  }

  /// A step earlier or later, kept inside what that day allows.
  public static func stepped(_ minutes: Int, by steps: Int, day: Date, now: Date, calendar: Calendar) -> Int {
    clamp(minutes: minutes + steps * step, day: day, now: now, calendar: calendar)
  }

  /// What the picker opens on: tomorrow at 8:00 in the morning, the time most people mean by
  /// "later"; before noon, today at 5:00 in the afternoon.
  public static func defaultChoice(now: Date, calendar: Calendar) -> (day: Date, minutes: Int) {
    let today = calendar.startOfDay(for: now)
    let morning = calendar.component(.hour, from: now) < 12
    let day = morning ? today : (calendar.date(byAdding: .day, value: 1, to: today) ?? today)
    return (day, clamp(minutes: morning ? 17 * 60 : 8 * 60, day: day, now: now, calendar: calendar))
  }

  /// The server's code for a time it won't take; nil when it will.
  public static func problem(at: Date, now: Date) -> String? {
    at < now.addingTimeInterval(lead) || at > latest(now: now) ? "bad_time" : nil
  }

  private static let weekEs = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"]
  private static let weekEn = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]

  /// "2026-12-28" for a day on the phone's own calendar.
  static func iso(_ day: Date, calendar: Calendar) -> String {
    let c = calendar.dateComponents([.year, .month, .day], from: day)
    return String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0)
  }

  static func isToday(_ day: Date, now: Date, calendar: Calendar) -> Bool { calendar.isDate(day, inSameDayAs: now) }
  static func isTomorrow(_ day: Date, now: Date, calendar: Calendar) -> Bool {
    guard let next = calendar.date(byAdding: .day, value: 1, to: calendar.startOfDay(for: now)) else { return false }
    return calendar.isDate(day, inSameDayAs: next)
  }

  /// A day on its chip: "Hoy", "Mañana", or "lun 28 dic" / "Mon, Dec 28".
  public static func dayLabel(_ day: Date, now: Date, lang: Lang, calendar: Calendar) -> String {
    let w = Words(lang)
    if isToday(day, now: now, calendar: calendar) { return w("Hoy", "Today") }
    if isTomorrow(day, now: now, calendar: calendar) { return w("Mañana", "Tomorrow") }
    let n = max(1, min(7, calendar.component(.weekday, from: day))) - 1
    let short = Dates.short(iso(day, calendar: calendar), lang: lang)
    return lang == .es ? "\(weekEs[n]) \(short)" : "\(weekEn[n]), \(short)"
  }

  /// "8:00 a. m." / "8:00 AM" from minutes after midnight. Its spaces don't break: a line never
  /// ends between the hour and "a. m.".
  public static func timeLabel(_ minutes: Int, lang: Lang) -> String {
    let m = ((minutes % 1440) + 1440) % 1440
    let hour = m / 60
    let twelve = hour % 12 == 0 ? 12 : hour % 12
    let half = lang == .es ? (hour < 12 ? "a.\u{00A0}m." : "p.\u{00A0}m.") : (hour < 12 ? "AM" : "PM")
    return "\(twelve):\(String(format: "%02d", m % 60))\u{00A0}\(half)"
  }

  /// "hoy a las 5:30 p. m.", "mañana a las 8:00 a. m.", "el 3 de enero a las 8:00 a. m.": a moment
  /// on the phone's own clock.
  public static func whenWords(at: Date, now: Date, lang: Lang, calendar: Calendar) -> String {
    let w = Words(lang)
    let time = timeLabel(minutes(of: at, calendar: calendar), lang: lang)
    let day: String
    if isToday(at, now: now, calendar: calendar) {
      day = w("hoy", "today")
    } else if isTomorrow(at, now: now, calendar: calendar) {
      day = w("mañana", "tomorrow")
    } else {
      let date = Dates.dayMonth(iso(at, calendar: calendar), lang: lang)
      day = w("el \(date)", "on \(date)")
    }
    // "a la 1:00", "a las 8:00".
    let one = time.hasPrefix("1:")
    return w("\(day) a la\(one ? "" : "s") \(time)", "\(day) at \(time)")
  }

  /// "por texto", "por correo", "por WhatsApp".
  public static func channelWords(_ channel: String?, _ w: Words) -> String {
    switch channel {
    case "email": w("por correo", "by email")
    case "whatsapp": w("por WhatsApp", "on WhatsApp")
    default: w("por texto", "by text")
    }
  }

  /// "Programada" on a list row and at the head of the line on the document's page.
  public static func tag(kind: DocKind, _ w: Words) -> String { kind == .invoice ? w("Programada", "Scheduled") : w("Programado", "Scheduled") }

  /// "Programada: mañana a las 8:00 a. m., por texto"; nil when nothing is scheduled, or when the
  /// time can't be read.
  public static func scheduledLine(kind: DocKind, at iso: String?, channel: String?, now: Date, lang: Lang, calendar: Calendar) -> String? {
    guard let iso, let at = Dates.instant(iso) else { return nil }
    let w = Words(lang)
    return "\(tag(kind: kind, w)): \(whenWords(at: at, now: now, lang: lang, calendar: calendar)), \(channelWords(channel, w))"
  }

  /// "Sale mañana a las 8:00 a. m., por texto.": what is about to be scheduled, and what was.
  public static func summary(at: Date, channel: String, now: Date, lang: Lang, calendar: Calendar) -> String {
    let w = Words(lang)
    let when = whenWords(at: at, now: now, lang: lang, calendar: calendar)
    return w("Sale \(when), \(channelWords(channel, w)).", "It goes out \(when), \(channelWords(channel, w)).")
  }
  public static func done(at: Date, channel: String, now: Date, lang: Lang, calendar: Calendar) -> String {
    Words(lang)("Listo. ", "Done. ") + summary(at: at, channel: channel, now: now, lang: lang, calendar: calendar)
  }
  public static func cancelled(kind: DocKind, _ w: Words) -> String {
    w(kind == .invoice ? "Cancelado: ya no se envía sola." : "Cancelado: ya no se envía solo.", "Cancelled: it won't be sent by itself.")
  }

  /// The ways a document can be sent later: the ones Loro sends himself that are connected. (His
  /// own WhatsApp is a link he taps, so it can't wait for a time.)
  public static func ways(_ options: [DocsLogic.SendOption]) -> [DocsLogic.SendOption] {
    options.filter { $0.way.channel != nil && $0.blocked == nil }
  }

  /// The way the picker opens on: the one already scheduled, else the first the client can get.
  public static func defaultWay(_ ways: [DocsLogic.SendOption], scheduled: String?) -> DocsLogic.SendWay? {
    if let scheduled, let hit = ways.first(where: { $0.way.channel == scheduled }) { return hit.way }
    return (ways.first { $0.needs == nil } ?? ways.first)?.way
  }

  /// The short name of a way on its chip: "Texto", "Correo", "WhatsApp".
  public static func wayName(_ way: DocsLogic.SendWay, _ w: Words) -> String {
    switch way {
    case .email: w("Correo", "Email")
    case .sms: w("Texto", "Text")
    case .whatsappLoro, .whatsappMine: "WhatsApp"
    }
  }

  /// The sentence for a refusal; nil when the app's general words fit.
  public static func failure(_ error: Error, _ w: Words) -> String? {
    guard let e = error as? APIError else { return nil }
    switch e.code {
    case "bad_time": return w("Escoge una hora que falte por lo menos 5 minutos, y a lo mucho 60 días.", "Pick a time at least 5 minutes from now, and at most 60 days away.")
    case "bad_channel": return w("Escoge cómo mandarla: por texto, correo o WhatsApp.", "Choose how to send it: by text, email or WhatsApp.")
    case "no_recipient": return w("A este cliente le falta el celular o el correo para mandarla así.", "This client is missing the cell number or email to send it that way.")
    case "no_consent": return w("Este cliente no ha aceptado mensajes por WhatsApp. Márcalo en su ficha de cliente.", "This client hasn't agreed to WhatsApp messages. Tick it on their client page.")
    case "closed": return w.message(for: "closed")
    case "demo": return w("Esto es una demo: aquí no se programa ni se envía nada.", "This is a demo: nothing is scheduled or sent here.")
    // The route's own 501 "setup": that way of sending isn't connected at the server.
    case "setup" where e.status == 501: return w.message(for: "setup")
    default: return NotYet.applies(e) ? w.notYet : nil
    }
  }
}

// MARK: Loro's automatic follow-ups

public enum FollowUpLogic {
  /// The block shows on a sent document that is still open, once the server says where its
  /// follow-ups stand (an older server says nothing, and nothing is shown).
  public static func shows(_ detail: DocDetail) -> Bool { detail.followUps != nil && detail.doc.status == .sent }

  public static func title(_ w: Words) -> String { w("Seguimiento automático", "Automatic follow-up") }

  /// Why the next one goes out, after "Loro le escribe el 3 de enero: ". Nil for a reason this
  /// app doesn't know (a newer server): the line then ends at the day.
  public static func reason(_ kind: String, docKind: DocKind, _ w: Words) -> String? {
    switch kind {
    case "unopened": docKind == .invoice ? w("porque todavía no la ha abierto", "because they haven't opened it yet") : w("porque todavía no lo ha abierto", "because they haven't opened it yet")
    case "due_soon": w("un día antes de que venza", "the day before it's due")
    case "due": w("el día que vence", "the day it's due")
    case "overdue": w("porque ya venció", "because it's past due")
    case "expiring": w("antes de que venza el estimado", "before the estimate expires")
    default: nil
    }
  }

  /// The line under the title. `next.on` is a plain calendar day: it is shown as written, and
  /// called "hoy" or "mañana" by the phone's own date.
  public static func line(_ f: FollowUps, kind: DocKind, lang: Lang, now: Date, calendar: Calendar) -> String {
    let w = Words(lang)
    guard f.on else { return w("Apagado: Loro no le escribe a este cliente.", "Off: Loro won't write to this client.") }
    if let next = f.next, Dates.day(next.on) != nil {
      let day = String(next.on.prefix(10))
      let today = LaterLogic.iso(now, calendar: calendar)
      let tomorrow = calendar.date(byAdding: .day, value: 1, to: calendar.startOfDay(for: now)).map { LaterLogic.iso($0, calendar: calendar) }
      let when: String
      if day == today {
        when = w("hoy", "today")
      } else if day == tomorrow {
        when = w("mañana", "tomorrow")
      } else {
        let date = Dates.dayMonth(day, lang: lang)
        when = w("el \(date)", "on \(date)")
      }
      // "…el 3 de enero: un día antes de que venza." but "…mañana, porque todavía no la ha abierto."
      let why = reason(next.kind, docKind: kind, w).map { ($0.hasPrefix("porque") || $0.hasPrefix("because") ? ", " : ": ") + $0 } ?? ""
      return w("Loro le escribe \(when)\(why).", "Loro will write to them \(when)\(why).")
    }
    if f.sent > 0 {
      return w(f.sent == 1 ? "Loro ya le escribió 1 vez." : "Loro ya le escribió \(f.sent) veces.", f.sent == 1 ? "Loro has already written to them once." : "Loro has already written to them \(f.sent) times.")
    }
    return w("Loro le escribe si hace falta.", "Loro will write to them if it's needed.")
  }

  /// What the switch says to someone who can't see it.
  public static func switchLabel(on: Bool, _ w: Words) -> String {
    "\(title(w)): \(on ? w("encendido", "on") : w("apagado", "off"))"
  }

  /// The sentence for a refused switch; nil when the app's general words fit.
  public static func failure(_ error: Error, _ w: Words) -> String? {
    guard let e = error as? APIError else { return nil }
    if e.code == "closed" { return w.message(for: "closed") }
    return NotYet.applies(e) ? w.notYet : nil
  }
}
