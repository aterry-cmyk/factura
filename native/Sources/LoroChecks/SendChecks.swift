import Foundation
import LoroCreate
import LoroDocs
import LoroKit

// Checks for editing a saved document, the client's cell and email, sending later and Loro's
// automatic follow-ups: the rules (Sources/LoroDocs/SendLogic.swift), what goes over the wire
// (Sources/LoroKit/API/LoroAPI.swift) and the two models that drive the screens.
// Call `sendChecks()` from main.swift.

func sendChecks() {
  MainActor.assumeIsolated {
    editRuleChecks()
    contactRuleChecks()
    laterRuleChecks()
    followUpRuleChecks()
    newFieldDecodeChecks()
    let finished = Flag()
    Task { @MainActor in
      await wireChecks()
      await editModelChecks()
      await documentModelChecks()
      finished.on = true
    }
    while !finished.on { RunLoop.main.run(mode: .default, before: Date(timeIntervalSinceNow: 0.01)) }
  }
}

private final class Flag { var on = false }

/// `check` for something that has to be waited for.
@MainActor
private func verify(_ ok: @autoclosure () async -> Bool, _ what: String, file: StaticString = #fileID, line: UInt = #line) async {
  let passed = await ok()
  check(passed, what, file: file, line: line)
}

private func at(_ iso: String) -> Date { ISO8601DateFormatter().date(from: iso)! }
private func calendar(_ zone: String) -> Calendar {
  var c = Calendar(identifier: .gregorian)
  c.timeZone = TimeZone(identifier: zone)!
  return c
}
/// Monday 21 December 2026, 7:30 in the morning in New York.
private let monday = at("2026-12-21T12:30:00Z")
private let eastern = calendar("America/New_York")
/// "a. m." with the spaces that don't break, as the app writes it.
private func nb(_ s: String) -> String { s.replacingOccurrences(of: "~", with: "\u{00A0}") }

// MARK: Editing

@MainActor
private func editRuleChecks() {
  let es = Words(.es), en = Words(.en)
  typealias L = DocsLogic

  // Until it's paid: drafts and sent documents can be changed; paid, void and accepted are locked.
  check(EditLogic.canEdit(kind: .invoice, status: .draft) && EditLogic.canEdit(kind: .invoice, status: .sent), "an invoice can be changed until it's paid")
  check(EditLogic.canEdit(kind: .estimate, status: .draft) && EditLogic.canEdit(kind: .estimate, status: .sent), "an estimate can be changed until it's accepted")
  check(!EditLogic.canEdit(kind: .invoice, status: .paid) && !EditLogic.canEdit(kind: .invoice, status: .void), "paid and void are locked")
  check(!EditLogic.canEdit(kind: .estimate, status: .accepted) && !EditLogic.canEdit(kind: .estimate, status: .void), "an accepted estimate is locked")
  for kind in DocKind.allCases {
    for status in DocStatus.allCases {
      check(L.actions(kind: kind, status: status).all.contains(.edit) == EditLogic.canEdit(kind: kind, status: status), "\(kind) \(status): Editar shows exactly when it can be changed")
    }
  }
  check(L.actions(kind: .invoice, status: .sent).quiet.first == .edit && L.actions(kind: .estimate, status: .sent).quiet.first == .edit, "Editar leads the quiet actions of a sent document")
  check(L.actions(kind: .invoice, status: .sent).quiet.contains(.resend), "a sent invoice can still be sent again")
  check(EditLogic.resendQuestion(kind: .invoice, es) == "Guardada. ¿Se la mandas otra vez?", "the question after changing a sent invoice")
  check(EditLogic.resendQuestion(kind: .estimate, es) == "Guardado. ¿Se lo mandas otra vez?", "…and a sent estimate")
  check(EditLogic.resendYes(es) == "Enviar de nuevo" && EditLogic.resendNo(es) == "Ahora no", "its two answers")
  check(EditLogic.resendQuestion(kind: .invoice, en) == "Saved. Send it to them again?", "in English")

  // dueDays is counted from the document's own issue date.
  typealias R = CreateRules
  check(R.dueDays(issueDate: "2026-12-20", dueDate: "2027-01-04") == 15, "15 days from issue to due, across a new year")
  check(R.dueDays(issueDate: "2026-12-20", dueDate: "2026-12-20") == 0, "due on receipt is 0")
  check(R.dueDays(issueDate: "2026-12-20T15:00:00Z", dueDate: "2027-01-19") == 30, "a timestamp counts as its day")
  check(R.dueDays(issueDate: "2026-03-01", dueDate: "2026-03-31") == 30, "a month with a clock change is still whole days")
  check(R.dueDays(issueDate: "2026-12-20", dueDate: "2026-12-10") == 0, "never negative")
  check(R.dueDays(issueDate: "2026-01-01", dueDate: "2026-12-31") == 120, "never more than the server takes")
  check(R.dueDays(issueDate: "", dueDate: "2026-12-31") == nil, "no date, no answer")
  check(R.day("2026-12-20", plus: 15) == "2027-01-04" && R.day("2026-12-20", plus: 0) == "2026-12-20" && R.day("junk", plus: 3) == nil, "a day plus days")

  // The review screen, filled in from the document.
  var doc = Sample.doc
  doc.items = [
    LineItem(description: "Pintura de sala", quantity: 1.5, unitPriceCents: 123_050, source: .said, detail: "Dos manos, con preparación."),
    LineItem(description: "Materiales", quantity: 2, unitPriceCents: 12_000, source: .suggested, basis: "Precio parecido."),
  ]
  doc.taxRate = 6
  doc.lateFee = .flat(amountCents: 2_500, graceDays: 5)
  doc.lang = .en
  let d = CreateDraft(doc: doc, settings: Sample.settings, lang: .es)
  check(d.kind == .invoice && d.customer.name == "María Fernanda Rodríguez" && d.customer.company == "Restaurante La Esquina", "the client comes across")
  check(d.customer.phone == "(301) 555-0100" && d.customer.email == "maria@example.com", "the cell shows without +1, the email as it is")
  check(d.lines.count == 2 && d.lines[0].description == "Pintura de sala" && d.lines[0].quantity == "1.5" && d.lines[0].price == "1230.50", "a line's quantity and price as typed text")
  check(d.lines[0].detail == "Dos manos, con preparación." && d.lines[1].detail == "", "each line keeps its detail")
  check(d.lines[1].source == .suggested && d.lines[1].confirmed && !d.lines[1].needsConfirm && d.lines[1].basis == "Precio parecido.", "a saved suggested price was already confirmed")
  check(d.notes == "Gracias por su preferencia." && d.dueDays == 15 && d.reminderDays == 7, "notes, due days from the dates, reminders")
  check(d.taxEnabled && d.taxRate == "6" && d.lateFee == .flat(amountCents: 2_500, graceDays: 5) && d.payment == doc.paymentMethods, "tax, late fee and the ways to pay")
  check(d.docLang == .en && d.state == "MD" && d.business == doc.business, "the document's own language, state and business")
  check(d.transcript.isEmpty && d.ai == nil, "nothing is claimed about what was said")
  check(CreateRules.validate(d).isEmpty, "a saved document opens with nothing to fix")
  let body = d.newDocument()
  check(body.kind == .invoice && body.dueDays == 15 && body.items[0].unitPriceCents == 123_050 && body.items[0].quantity == 1.5 && body.items[0].detail == "Dos manos, con preparación.", "what goes back is what came")
  check(body.customer.phone == "(301) 555-0100" && body.taxEnabled && body.taxRate == 6 && body.lang == .en, "…with the client's contact and the terms")
  var noTax = Sample.doc
  noTax.kind = .estimate; noTax.reminderDays = 0
  let e = CreateDraft(doc: noTax, settings: Sample.settings, lang: .es)
  check(!e.taxEnabled && e.taxRate == "" && e.newDocument().reminderDays == 0 && e.newDocument().lateFee == .none, "an estimate without tax stays that way")
  var odd = Sample.doc
  odd.dueDate = "junk"; odd.customer.phone = ""
  check(CreateDraft(doc: odd, settings: Sample.settings, lang: .es).dueDays == Sample.settings.dueDays, "a date that can't be read falls back to the usual days")
  check(CreateDraft(doc: odd, settings: Sample.settings, lang: .es).customer.phone == "", "no cell stays empty")

  // A sent document's days count from when it was issued, so the details say the date.
  check(CreateRules.terms(d, lang: .es, issuedOn: "2026-12-20").first?.text == "Vence el 4 de enero de 2027", "a sent invoice says its due date")
  check(CreateRules.terms(d, lang: .es).first?.text == "Vence en 15 días", "a new one says the days")
  check(CreateRules.terms(e, lang: .es, issuedOn: "2026-12-20").first?.text == "Vale hasta el 4 de enero de 2027", "a sent estimate says until when")
  check(CreateRules.terms(d, lang: .en, issuedOn: "2026-12-20").first?.text == "Due January 4, 2027", "in English")

  // Why a save of changes was refused.
  check(R.editFailure(APIError(code: "closed", status: 409), kind: .invoice, lang: .es) == "Esta ya está pagada o anulada.", "closed: the wording the app already has")
  check(R.editFailure(APIError(code: "not_draft", status: 409), kind: .invoice, lang: .es) == es.notYet, "an older server refuses a sent one: not available yet")
  check(R.editFailure(APIError(code: "kind_changed", status: 400), kind: .invoice, lang: .es)?.contains("estimado") == true, "the kind can't change")
  check(R.editFailure(APIError(code: "not_found", status: 404), kind: .estimate, lang: .es) == "Ese estimado ya no existe.", "gone")
  check(R.editFailure(APIError(code: "setup", status: 501), kind: .invoice, lang: .es) == es.notYet, "a stand-in without it: not available yet")
  check(R.editFailure(APIError.offline, kind: .invoice, lang: .es) == nil && R.editFailure(APIError(code: "save_failed", status: 500), kind: .invoice, lang: .es) == nil, "the rest use the general words")
  check(es.notYet == "Todavía no está disponible. Actualiza Loro en unos días." && en.notYet.hasPrefix("Not available yet."), "the not-yet sentence")
}

// MARK: The client's cell and email

@MainActor
private func contactRuleChecks() {
  let es = Words(.es), en = Words(.en)
  typealias C = ContactLogic
  typealias L = DocsLogic
  let both = Customer(name: "María", email: "maria@example.com", phone: "+13015550100")
  let phoneOnly = Customer(name: "Juan", phone: "+13015550111")
  let emailOnly = Customer(name: "Ana", email: "ana@example.com")
  let nobody = Customer(name: "Sofía")

  // Which contact a way needs.
  check(C.needs(.email) == .email && C.needs(.sms) == .phone && C.needs(.whatsappLoro) == .phone && C.needs(.whatsappMine) == .phone, "email needs the email; text and WhatsApp need the cell")
  check(C.needs(channel: "email") == .email && C.needs(channel: "sms") == .phone && C.needs(channel: "whatsapp") == .phone, "the same by the server's names")
  check(C.has(.phone, both) && C.has(.email, both) && !C.has(.email, phoneOnly) && !C.has(.phone, emailOnly), "what a client has")
  check(!C.has(.phone, Customer(name: "X", phone: "  ")), "spaces aren't a number")
  check(C.missing(nobody) && !C.missing(phoneOnly) && !C.missing(emailOnly) && !C.missing(both), "nobody to send to only with neither")

  // What is wrong with what was typed.
  check(C.problem(phone: "", email: "", need: nil) == .init(code: "contact_missing", field: nil), "one of the two is needed")
  check(C.problem(phone: "(301) 555-0100", email: "", need: nil) == nil && C.problem(phone: "", email: "a@b.co", need: nil) == nil, "one is enough")
  check(C.problem(phone: "+1 301 555 0100", email: "a@b.co", need: nil) == nil, "+1 is fine")
  check(C.problem(phone: "301 555", email: "", need: nil) == .init(code: "phone_invalid", field: .phone), "too few digits")
  check(C.problem(phone: "", email: "maria@restaurante", need: nil) == .init(code: "invalid_email", field: .email), "an email with no ending")
  check(C.problem(phone: "3015550100", email: "", need: .email) == .init(code: "email_missing", field: .email), "sending by email needs the email, even with a cell")
  check(C.problem(phone: "", email: "a@b.co", need: .phone) == .init(code: "phone_missing", field: .phone), "sending by text needs the cell, even with an email")
  check(C.problem(phone: "3015550100", email: "a@b.co", need: .email) == nil, "both given")

  // Only what changed goes to the server.
  check(C.change(from: nobody, phone: "(301) 555-0100", email: "") == .init(phone: "3015550100", email: nil), "a new cell goes as ten digits; the untouched email isn't sent")
  check(C.change(from: phoneOnly, phone: "(301) 555-0111", email: " Juan@Example.com ") == .init(phone: nil, email: "juan@example.com"), "the same cell isn't sent again; the email is trimmed, lower case")
  check(C.change(from: both, phone: "", email: "maria@example.com") == .init(phone: "", email: nil), "an emptied cell is cleared with \"\"")
  check(C.change(from: both, phone: "301-555-0100", email: "maria@example.com").nothing, "nothing changed, nothing sent")
  check(C.change(from: nobody, phone: "+1 (301) 555-0100", email: "a@b.co") == .init(phone: "3015550100", email: "a@b.co"), "both new")

  // The words.
  check(C.title(kind: .invoice, es) == "¿A dónde se la mandamos?" && C.title(kind: .estimate, es) == "¿A dónde se lo mandamos?", "the sheet's question")
  check(C.hint(need: nil, kind: .invoice, es).hasPrefix("Con uno basta") && C.hint(need: .email, kind: .invoice, es).contains("correo") && C.hint(need: .phone, kind: .estimate, es).contains("mandárselo"), "its hint")
  check(C.sentence("phone_invalid", es) == "Pon un celular de 10 dígitos." && C.sentence("invalid_email", es) == "Ese correo no se ve bien.", "the server's two refusals, in words")
  check(C.sentence("contact_missing", es) == "Escribe su celular o su correo." && C.sentence("other", es) == nil, "nothing typed")
  check(C.sentence("phone_invalid", en) == "Enter a 10-digit cell number.", "in English")
  check(C.saveTitle(then: nil, es) == "Guardar" && C.saveTitle(then: .send(.sms), es) == "Guardar y enviar" && C.saveTitle(then: .schedule, es) == "Guardar y programar", "the button says what happens next")
  let bad = C.failure(APIError(code: "phone_invalid", status: 400), es)
  check(bad?.field == .phone && bad?.text == "Pon un celular de 10 dígitos.", "the server's phone_invalid goes under the cell")
  check(C.failure(APIError(code: "invalid_email", status: 400), es)?.field == .email, "invalid_email goes under the email")
  check(C.failure(APIError(code: "failed", status: 404), es)?.text == es.notYet && C.failure(APIError(code: "setup", status: 501), es)?.text == es.notYet, "a server without the route: not available yet")
  check(C.failure(APIError(code: "closed", status: 409), es)?.text == "Esta ya está pagada o anulada.", "a void document")
  check(C.failure(APIError.offline, es) == nil, "the rest use the general words")

  // The ways to send: a way the client has nothing for stays open and asks.
  let all = L.sendOptions(customer: nobody, emailReady: true, smsReady: true, whatsappLoro: true, whatsappShare: "", es)
  check(all.map(\.way) == [.email, .sms, .whatsappLoro, .whatsappMine] && all.allSatisfy(\.enabled), "nobody: every way is open")
  check(all.map(\.needs) == [.email, .phone, .phone, .phone], "…and each says what it will ask for")
  check(all[0].detail == "Falta su correo: te lo pido ahora" && all[1].detail == "Falta su celular: te lo pido ahora", "…in words")
  let some = L.sendOptions(customer: phoneOnly, emailReady: true, smsReady: true, whatsappLoro: false, whatsappShare: "https://wa.me/13015550111", es)
  check(some.map(\.needs) == [.email, nil, nil] && some[1].detail == "(301) 555-0111", "a cell only: just the email is asked for")
  let off = L.sendOptions(customer: nobody, emailReady: false, smsReady: false, whatsappLoro: false, whatsappShare: "", es)
  check(off[0].blocked == "El correo todavía no está conectado." && off[0].needs == nil && off[1].blocked != nil && off[1].needs == nil, "a way that isn't connected doesn't ask for anything")
  check(off[2].enabled && off[2].needs == .phone, "his own WhatsApp only needs the cell")
  check(L.sendOptions(customer: phoneOnly, emailReady: true, smsReady: true, whatsappLoro: false, whatsappShare: "", es)[2].blocked != nil, "a cell but no link from the server: closed, with the reason")
}

// MARK: Sending later

@MainActor
private func laterRuleChecks() {
  let es = Words(.es), en = Words(.en)
  typealias T = LaterLogic
  let cal = eastern
  let today = cal.startOfDay(for: monday)
  func day(_ n: Int) -> Date { cal.date(byAdding: .day, value: n, to: today)! }

  // The next quarter of an hour at least five minutes away.
  check(T.earliest(now: monday) == at("2026-12-21T12:45:00Z"), "7:30 → 7:45")
  check(T.earliest(now: at("2026-12-21T12:40:00Z")) == at("2026-12-21T12:45:00Z"), "7:40 → 7:45, exactly five minutes")
  check(T.earliest(now: at("2026-12-21T12:40:01Z")) == at("2026-12-21T13:00:00Z"), "7:40:01 → 8:00")
  check(T.earliest(now: at("2026-12-21T12:55:00Z")) == at("2026-12-21T13:00:00Z"), "7:55 → 8:00")
  check(T.earliest(now: at("2026-12-22T04:58:00Z")) == at("2026-12-22T05:15:00Z"), "11:58 at night → 12:15 the next day")
  check(T.latest(now: monday) == at("2027-02-19T12:30:00Z"), "sixty days ahead")

  // Minutes after midnight on the phone's own clock, and back.
  check(T.minutes(of: monday, calendar: cal) == 450 && T.minutes(of: monday, calendar: calendar("America/Los_Angeles")) == 270, "7:30 in New York is 4:30 in Los Angeles")
  check(T.instant(day: today, minutes: 17 * 60, calendar: cal) == at("2026-12-21T22:00:00Z"), "today at 5 in the afternoon, Eastern, is 22:00 UTC")
  check(T.instant(day: monday, minutes: 8 * 60, calendar: calendar("America/Los_Angeles")) == at("2026-12-21T16:00:00Z"), "8 in the morning, Pacific, is 16:00 UTC")
  check(T.instant(day: day(1), minutes: 495, calendar: cal) == at("2026-12-22T13:15:00Z"), "tomorrow at 8:15")

  // What can be picked on a day.
  check(T.bounds(day: today, now: monday, calendar: cal) == 465...1425, "today: from 7:45 to 11:45 at night")
  check(T.bounds(day: day(1), now: monday, calendar: cal) == 0...1425, "tomorrow: the whole day")
  check(T.bounds(day: day(-1), now: monday, calendar: cal) == nil, "yesterday: nothing")
  check(T.bounds(day: day(60), now: monday, calendar: cal) == 0...450, "the sixtieth day: until 7:30")
  check(T.bounds(day: day(61), now: monday, calendar: cal) == nil, "past sixty days: nothing")
  let night = at("2026-12-22T04:50:00Z")
  check(T.bounds(day: today, now: night, calendar: cal) == nil, "at 11:50 at night today has no time left")
  check(T.days(now: monday, calendar: cal).count == 61 && T.days(now: monday, calendar: cal).first == today, "today and sixty more")
  check(T.days(now: night, calendar: cal).first == day(1), "late at night the first day is tomorrow")
  check(T.clamp(minutes: 480, day: today, now: monday, calendar: cal) == 480, "8:00 today is fine at 7:30")
  check(T.clamp(minutes: 100, day: today, now: monday, calendar: cal) == 465, "a time that passed moves to the first one left")
  check(T.clamp(minutes: 481, day: day(1), now: monday, calendar: cal) == 495 && T.clamp(minutes: 1439, day: day(1), now: monday, calendar: cal) == 1425, "always on a quarter of an hour, inside the day")
  check(T.stepped(480, by: 1, day: today, now: monday, calendar: cal) == 495 && T.stepped(480, by: -1, day: today, now: monday, calendar: cal) == 465, "a step each way")
  check(T.stepped(465, by: -1, day: today, now: monday, calendar: cal) == 465 && T.stepped(1425, by: 1, day: today, now: monday, calendar: cal) == 1425, "no step past what the day allows")
  check(T.stepped(0, by: -1, day: day(1), now: monday, calendar: cal) == 0, "no step into the day before")

  // What the picker opens on.
  let morning = T.defaultChoice(now: monday, calendar: cal)
  check(morning.day == today && morning.minutes == 17 * 60, "in the morning: today at 5 in the afternoon")
  let afternoon = T.defaultChoice(now: at("2026-12-21T18:30:00Z"), calendar: cal)
  check(afternoon.day == day(1) && afternoon.minutes == 8 * 60, "after noon: tomorrow at 8 in the morning")
  check(T.problem(at: T.instant(day: morning.day, minutes: morning.minutes, calendar: cal), now: monday) == nil, "what it opens on can be scheduled")

  // The server's rule, checked here first.
  check(T.problem(at: monday.addingTimeInterval(4 * 60), now: monday) == "bad_time", "four minutes away is too soon")
  check(T.problem(at: monday.addingTimeInterval(5 * 60), now: monday) == nil, "five minutes is enough")
  check(T.problem(at: monday.addingTimeInterval(60 * 86_400), now: monday) == nil && T.problem(at: monday.addingTimeInterval(60 * 86_400 + 1), now: monday) == "bad_time", "sixty days at most")
  for d in T.days(now: monday, calendar: cal) {
    guard let b = T.bounds(day: d, now: monday, calendar: cal) else { check(false, "every offered day has times"); continue }
    check(T.problem(at: T.instant(day: d, minutes: b.lowerBound, calendar: cal), now: monday) == nil && T.problem(at: T.instant(day: d, minutes: b.upperBound, calendar: cal), now: monday) == nil, "every time offered is one the server takes")
  }

  // The words.
  check(T.timeLabel(480, lang: .es) == nb("8:00~a.~m.") && T.timeLabel(1050, lang: .es) == nb("5:30~p.~m."), "morning and afternoon")
  check(T.timeLabel(0, lang: .es) == nb("12:00~a.~m.") && T.timeLabel(720, lang: .es) == nb("12:00~p.~m.") && T.timeLabel(785, lang: .en) == nb("1:05~PM"), "midnight, noon, English")
  check(T.dayLabel(today, now: monday, lang: .es, calendar: cal) == "Hoy" && T.dayLabel(day(1), now: monday, lang: .es, calendar: cal) == "Mañana", "today and tomorrow")
  check(T.dayLabel(day(2), now: monday, lang: .es, calendar: cal) == "mié 23 dic" && T.dayLabel(day(2), now: monday, lang: .en, calendar: cal) == "Wed, Dec 23", "another day")
  check(T.dayLabel(day(13), now: monday, lang: .es, calendar: cal) == "dom 3 ene", "into the new year")
  check(T.whenWords(at: at("2026-12-21T22:30:00Z"), now: monday, lang: .es, calendar: cal) == nb("hoy a las 5:30~p.~m."), "today")
  check(T.whenWords(at: at("2026-12-22T13:00:00Z"), now: monday, lang: .es, calendar: cal) == nb("mañana a las 8:00~a.~m."), "tomorrow")
  check(T.whenWords(at: at("2027-01-03T13:00:00Z"), now: monday, lang: .es, calendar: cal) == nb("el 3 de enero a las 8:00~a.~m."), "another day, by its date")
  check(T.whenWords(at: at("2026-12-22T18:00:00Z"), now: monday, lang: .es, calendar: cal) == nb("mañana a la 1:00~p.~m."), "a la una")
  check(T.whenWords(at: at("2026-12-22T13:00:00Z"), now: monday, lang: .en, calendar: cal) == nb("tomorrow at 8:00~AM") && T.whenWords(at: at("2027-01-03T13:00:00Z"), now: monday, lang: .en, calendar: cal) == nb("on January 3 at 8:00~AM"), "English")
  // The same moment reads by the phone's own clock: 04:30 UTC on the 22nd is still the 21st in the US.
  let late = at("2026-12-22T04:30:00Z")
  check(T.whenWords(at: late, now: monday, lang: .es, calendar: cal) == nb("hoy a las 11:30~p.~m."), "Eastern: tonight")
  check(T.whenWords(at: late, now: monday, lang: .es, calendar: calendar("America/Los_Angeles")) == nb("hoy a las 8:30~p.~m."), "Pacific: tonight, three hours earlier")
  check(T.channelWords("sms", es) == "por texto" && T.channelWords("email", es) == "por correo" && T.channelWords("whatsapp", es) == "por WhatsApp" && T.channelWords(nil, es) == "por texto", "how it goes")
  check(T.scheduledLine(kind: .invoice, at: "2026-12-22T13:00:00Z", channel: "sms", now: monday, lang: .es, calendar: cal) == nb("Programada: mañana a las 8:00~a.~m., por texto"), "the line on the document's page")
  check(T.scheduledLine(kind: .estimate, at: "2026-12-22T13:00:00.000Z", channel: "email", now: monday, lang: .es, calendar: cal) == nb("Programado: mañana a las 8:00~a.~m., por correo"), "an estimate; a time with fractions of a second")
  check(T.scheduledLine(kind: .invoice, at: "2026-12-22T13:00:00Z", channel: "whatsapp", now: monday, lang: .en, calendar: cal) == nb("Scheduled: tomorrow at 8:00~AM, on WhatsApp"), "English")
  check(T.scheduledLine(kind: .invoice, at: nil, channel: nil, now: monday, lang: .es, calendar: cal) == nil && T.scheduledLine(kind: .invoice, at: "soon", channel: "sms", now: monday, lang: .es, calendar: cal) == nil, "nothing scheduled, or a time that can't be read: no line")
  check(T.tag(kind: .invoice, es) == "Programada" && T.tag(kind: .estimate, es) == "Programado" && T.tag(kind: .invoice, en) == "Scheduled", "the tag on a list row")
  check(T.done(at: at("2026-12-22T13:00:00Z"), channel: "sms", now: monday, lang: .es, calendar: cal) == nb("Listo. Sale mañana a las 8:00~a.~m., por texto."), "what the page says once it's scheduled")

  // The ways it can go later: the ones Loro sends himself, that are connected.
  let maria = Customer(name: "María", email: "maria@example.com", phone: "+13015550100")
  let all = DocsLogic.sendOptions(customer: maria, emailReady: true, smsReady: true, whatsappLoro: true, whatsappShare: "https://wa.me/1", es)
  check(T.ways(all).map(\.way) == [.email, .sms, .whatsappLoro], "his own WhatsApp can't wait for a time")
  let noSms = DocsLogic.sendOptions(customer: maria, emailReady: true, smsReady: false, whatsappLoro: false, whatsappShare: "https://wa.me/1", es)
  check(T.ways(noSms).map(\.way) == [.email], "a way that isn't connected isn't offered")
  check(T.ways(DocsLogic.sendOptions(customer: maria, emailReady: false, smsReady: false, whatsappLoro: false, whatsappShare: "", es)).isEmpty, "nothing connected: nothing to schedule")
  check(T.defaultWay(T.ways(all), scheduled: nil) == .email && T.defaultWay(T.ways(all), scheduled: "whatsapp") == .whatsappLoro, "it opens on the first way, or the one already set")
  let phoneOnly = DocsLogic.sendOptions(customer: Customer(name: "Juan", phone: "+13015550111"), emailReady: true, smsReady: true, whatsappLoro: false, whatsappShare: "x", es)
  check(T.defaultWay(T.ways(phoneOnly), scheduled: nil) == .sms, "…or the first the client can get")
  check(T.defaultWay([], scheduled: "sms") == nil, "no ways, no choice")
  check(T.wayName(.sms, es) == "Texto" && T.wayName(.email, es) == "Correo" && T.wayName(.whatsappLoro, es) == "WhatsApp", "the chips")

  // Refusals.
  check(T.failure(APIError(code: "bad_time", status: 400), es)?.contains("5 minutos") == true, "bad_time")
  check(T.failure(APIError(code: "no_consent", status: 409), es)?.contains("WhatsApp") == true && T.failure(APIError(code: "closed", status: 409), es) == "Esta ya está pagada o anulada.", "no_consent and closed")
  check(T.failure(APIError(code: "demo", status: 409), es)?.contains("demo") == true, "the public demo")
  check(T.failure(APIError(code: "setup", status: 501), es) == "Ese envío todavía no está conectado.", "501 setup from the route: that way isn't connected")
  check(T.failure(APIError(code: "failed", status: 404), es) == es.notYet && T.failure(APIError(code: "failed", status: 501), es) == es.notYet && T.failure(APIError(code: "failed", status: 405), en) == en.notYet, "a server without the route: not available yet")
  check(T.failure(APIError.offline, es) == nil && T.failure(APIError(code: "save_failed", status: 500), es) == nil, "the rest use the general words")
  check(NotYet.applies(APIError(code: "x", status: 404)) && NotYet.applies(APIError(code: "x", status: 501)) && !NotYet.applies(APIError(code: "x", status: 409)) && !NotYet.applies(APIError.offline), "what counts as not yet")
}

// MARK: Follow-ups

@MainActor
private func followUpRuleChecks() {
  typealias F = FollowUpLogic
  func line(_ f: FollowUps, kind: DocKind = .invoice, lang: Lang = .es, now: Date = monday, calendar: Calendar = eastern) -> String {
    F.line(f, kind: kind, lang: lang, now: now, calendar: calendar)
  }
  check(F.title(Words(.es)) == "Seguimiento automático", "the block's title")
  check(line(FollowUps(on: true, sent: 0, next: .init(on: "2027-01-03", kind: "due_soon"))) == "Loro le escribe el 3 de enero: un día antes de que venza.", "the day before it's due")
  check(line(FollowUps(on: true, sent: 1, next: .init(on: "2027-01-04", kind: "due"))) == "Loro le escribe el 4 de enero: el día que vence.", "the day it's due")
  check(line(FollowUps(on: true, sent: 2, next: .init(on: "2027-01-11", kind: "overdue"))) == "Loro le escribe el 11 de enero, porque ya venció.", "past due")
  check(line(FollowUps(on: true, sent: 0, next: .init(on: "2026-12-24", kind: "unopened"))) == "Loro le escribe el 24 de diciembre, porque todavía no la ha abierto.", "not opened: la factura")
  check(line(FollowUps(on: true, sent: 0, next: .init(on: "2026-12-24", kind: "unopened")), kind: .estimate) == "Loro le escribe el 24 de diciembre, porque todavía no lo ha abierto.", "not opened: el estimado")
  check(line(FollowUps(on: true, sent: 0, next: .init(on: "2026-12-31", kind: "expiring")), kind: .estimate) == "Loro le escribe el 31 de diciembre: antes de que venza el estimado.", "an estimate about to expire")
  check(line(FollowUps(on: true, sent: 0, next: .init(on: "2026-12-21", kind: "due"))) == "Loro le escribe hoy: el día que vence.", "today")
  check(line(FollowUps(on: true, sent: 0, next: .init(on: "2026-12-22", kind: "due_soon"))) == "Loro le escribe mañana: un día antes de que venza.", "tomorrow")
  check(line(FollowUps(on: true, sent: 0, next: .init(on: "2027-01-03", kind: "something_new"))) == "Loro le escribe el 3 de enero.", "a reason this app doesn't know: just the day")
  // A plain date: no time zone moves it. Late in the evening in Los Angeles it is already the 4th in UTC.
  let evening = at("2027-01-04T05:30:00Z")
  check(line(FollowUps(on: true, sent: 0, next: .init(on: "2027-01-03", kind: "due_soon")), now: at("2026-12-21T07:30:00Z"), calendar: calendar("Pacific/Honolulu")) == "Loro le escribe el 3 de enero: un día antes de que venza.", "the 3rd stays the 3rd, far west")
  check(line(FollowUps(on: true, sent: 0, next: .init(on: "2027-01-03", kind: "due_soon")), now: evening, calendar: calendar("America/Los_Angeles")) == "Loro le escribe hoy: un día antes de que venza.", "today is the phone's own day")
  check(line(FollowUps(on: true, sent: 2, next: nil)) == "Loro ya le escribió 2 veces.", "nothing more planned, two sent")
  check(line(FollowUps(on: true, sent: 1, next: nil)) == "Loro ya le escribió 1 vez.", "one sent")
  check(line(FollowUps(on: true, sent: 0, next: nil)) == "Loro le escribe si hace falta.", "on, nothing planned, nothing sent")
  check(line(FollowUps(on: false, sent: 3, next: nil)) == "Apagado: Loro no le escribe a este cliente.", "off")
  check(line(FollowUps(on: false, sent: 0, next: .init(on: "2027-01-03", kind: "due"))) == "Apagado: Loro no le escribe a este cliente.", "off wins over a date")
  check(line(FollowUps(on: true, sent: 4, next: .init(on: "junk", kind: "due"))) == "Loro ya le escribió 4 veces.", "a date that can't be read is no date")
  check(line(FollowUps(on: true, sent: 0, next: .init(on: "2027-01-03", kind: "due_soon")), lang: .en) == "Loro will write to them on January 3: the day before it's due.", "English")
  check(line(FollowUps(on: false, sent: 0, next: nil), lang: .en) == "Off: Loro won't write to this client." && line(FollowUps(on: true, sent: 2, next: nil), lang: .en) == "Loro has already written to them 2 times.", "English: off, and how many")
  check(Dates.dayMonth("2027-01-03", lang: .es) == "3 de enero" && Dates.dayMonth("2027-01-03", lang: .en) == "January 3" && Dates.dayMonth("x", lang: .es) == "x", "a day with no year")

  // Where the block shows: a sent document that is still open, when the server says where it stands.
  var d = Sample.detail
  check(F.shows(d), "a sent invoice shows it")
  d.followUps = nil
  check(!F.shows(d), "an older server says nothing: nothing shows")
  d.followUps = FollowUps(on: true)
  for status in [DocStatus.draft, .paid, .void, .accepted] {
    d.doc.status = status
    check(!F.shows(d), "\(status): no follow-ups to show")
  }
  d.doc.status = .sent; d.doc.kind = .estimate
  check(F.shows(d), "a sent estimate shows it")
  check(F.failure(APIError(code: "failed", status: 404), Words(.es)) == Words(.es).notYet && F.failure(APIError.offline, Words(.es)) == nil, "a server without the switch: not available yet")
}

// MARK: The new fields, as the server sends them (or doesn't)

@MainActor
private func newFieldDecodeChecks() {
  func object<T: Encodable>(_ value: T) -> [String: Any] {
    (try? JSONSerialization.jsonObject(with: JSONEncoder().encode(value))) as? [String: Any] ?? [:]
  }
  func decode<T: Decodable>(_ type: T.Type, _ object: [String: Any]) -> T? {
    guard let data = try? JSONSerialization.data(withJSONObject: object) else { return nil }
    return try? JSONDecoder().decode(T.self, from: data)
  }

  // A document's page from a server that knows none of this.
  var old = object(Sample.detail)
  old["followUps"] = nil
  var oldDoc = old["doc"] as? [String: Any] ?? [:]
  oldDoc["scheduledSendAt"] = nil; oldDoc["scheduledChannel"] = nil
  old["doc"] = oldDoc
  let before = decode(DocDetail.self, old)
  check(before != nil && before?.followUps == nil && before?.doc.scheduledSendAt == nil && before?.doc.scheduledChannel == nil, "an older server's document still opens, with nothing new on it")

  // …and from one that does.
  var new = object(Sample.detail)
  new["followUps"] = ["on": true, "sent": 2, "next": ["on": "2027-01-03", "kind": "due_soon"]] as [String: Any]
  var newDoc = new["doc"] as? [String: Any] ?? [:]
  newDoc["scheduledSendAt"] = "2026-12-22T13:00:00.000Z"; newDoc["scheduledChannel"] = "sms"
  new["doc"] = newDoc
  let after = decode(DocDetail.self, new)
  check(after?.followUps == FollowUps(on: true, sent: 2, next: .init(on: "2027-01-03", kind: "due_soon")), "followUps beside doc")
  check(after?.doc.scheduledSendAt == "2026-12-22T13:00:00.000Z" && after?.doc.scheduledChannel == "sms", "the schedule inside doc")
  new["followUps"] = ["on": true, "sent": 2, "next": NSNull()] as [String: Any]
  newDoc["scheduledSendAt"] = NSNull(); newDoc["scheduledChannel"] = NSNull()
  new["doc"] = newDoc
  let nulls = decode(DocDetail.self, new)
  check(nulls?.followUps == FollowUps(on: true, sent: 2, next: nil) && nulls?.doc.scheduledSendAt == nil, "nulls are nothing")
  new["followUps"] = ["on": false]
  check(decode(DocDetail.self, new)?.followUps == FollowUps(on: false, sent: 0, next: nil), "a short followUps still reads")
  new["followUps"] = ["on": true, "sent": "two", "next": ["on": "2027-01-03"], "more": 1] as [String: Any]
  check(decode(DocDetail.self, new)?.followUps == FollowUps(on: true, sent: 0, next: .init(on: "2027-01-03", kind: "")), "a mistyped or extra field never breaks the page")
  new["followUps"] = "soon"
  check(decode(DocDetail.self, new)?.followUps == FollowUps(on: false), "nor does a followUps that isn't an object")

  // A list row.
  var row = object(Sample.rows[0])
  check(decode(DocRow.self, row)?.scheduledSendAt == nil, "a row with no schedule")
  row["scheduledSendAt"] = "2026-12-22T13:00:00Z"; row["scheduledChannel"] = "email"
  check(decode(DocRow.self, row)?.scheduledSendAt == "2026-12-22T13:00:00Z" && decode(DocRow.self, row)?.scheduledChannel == "email", "a scheduled row")
  check(Sample.rows.contains { $0.scheduledSendAt != nil }, "the sample list has a scheduled row to draw")

  // The answers to the new calls.
  check(decode(DocEdit.self, ["id": "d1", "wasSent": true]) == DocEdit(id: "d1", wasSent: true), "an edit of a sent document")
  check(decode(DocEdit.self, ["id": "d1"]) == DocEdit(id: "d1", wasSent: false), "an older server only says the id")
  check(decode(ScheduledSend.self, ["scheduledSendAt": "2026-12-22T13:00:00.000Z", "scheduledChannel": "sms"]) == ScheduledSend(scheduledSendAt: "2026-12-22T13:00:00.000Z", scheduledChannel: "sms"), "a schedule")
  check(decode(ScheduledSend.self, ["ok": true])?.scheduledSendAt == "", "an answer without it doesn't throw")
  check(Dates.instant("2026-12-22T13:00:00.000Z") == at("2026-12-22T13:00:00Z") && Dates.instant("2026-12-22T13:00:00Z") == at("2026-12-22T13:00:00Z") && Dates.instant("mañana") == nil, "a moment, with or without fractions")
  check(LoroAPI.instant(at("2026-12-22T13:00:00Z")) == "2026-12-22T13:00:00Z", "a moment as the server takes it: UTC")
}

// MARK: What goes over the wire

/// Answers every request with what the check set, and remembers what was asked.
private final class Wire: URLProtocol {
  struct Asked { var method: String; var path: String; var body: Data }
  static var asked: [Asked] = []
  static var status = 200
  static var reply = "{}"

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
    Wire.asked.append(Asked(method: request.httpMethod ?? "", path: request.url?.path ?? "", body: body))
    let response = HTTPURLResponse(url: request.url!, statusCode: Wire.status, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": "application/json"])!
    client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
    client?.urlProtocol(self, didLoad: Data(Wire.reply.utf8))
    client?.urlProtocolDidFinishLoading(self)
  }
  override func stopLoading() {}

  static func json(_ a: Asked?) -> NSDictionary? { a.flatMap { (try? JSONSerialization.jsonObject(with: $0.body)) as? NSDictionary } }
}

@MainActor
private func wireChecks() async {
  let config = URLSessionConfiguration.ephemeral
  config.protocolClasses = [Wire.self]
  let api = LoroAPI(base: URL(string: "https://loro.test")!, session: URLSession(configuration: config))
  func answer(_ status: Int, _ body: String) { Wire.asked = []; Wire.status = status; Wire.reply = body }
  func code(_ work: () async throws -> Void) async -> APIError? {
    do { try await work(); return nil } catch { return error as? APIError }
  }

  // PUT /api/documents/<id>: the same body as creating one.
  answer(200, #"{"id":"d1","wasSent":true}"#)
  let body = CreateDraft(doc: Sample.doc, settings: Sample.settings, lang: .es).newDocument()
  let edit = try? await api.updateDocument("d1", body)
  check(edit == DocEdit(id: "d1", wasSent: true), "PUT: the answer")
  check(Wire.asked.first?.method == "PUT" && Wire.asked.first?.path == "/api/documents/d1", "PUT /api/documents/<id>")
  let sent = Wire.json(Wire.asked.first)
  check(sent?["kind"] as? String == "invoice" && sent?["dueDays"] as? Int == 15 && (sent?["items"] as? [Any])?.count == 2, "PUT: kind, dueDays from the dates, the lines")
  check((sent?["customer"] as? NSDictionary)?["phone"] as? String == "(301) 555-0100" && (sent?["customer"] as? NSDictionary)?["email"] as? String == "maria@example.com", "PUT: the client's cell and email")
  let created = (try? JSONSerialization.jsonObject(with: JSONEncoder().encode(body))) as? NSDictionary
  check(sent == created, "PUT: exactly the body POST /api/documents takes")
  answer(409, #"{"error":"closed"}"#)
  let closed = await code { _ = try await api.updateDocument("d1", body) }
  check(closed?.code == "closed" && closed?.status == 409, "PUT: closed comes back as its code")

  // PATCH /api/documents/<id>/customer: only the fields that are given.
  answer(200, #"{"customer":{"name":"Sofía","company":"","email":"","phone":"+13015550100"}}"#)
  let saved = try? await api.saveContact("d6", phone: "3015550100", email: nil)
  check(saved == Customer(name: "Sofía", phone: "+13015550100"), "PATCH customer: the client as the server has it")
  check(Wire.asked.first?.method == "PATCH" && Wire.asked.first?.path == "/api/documents/d6/customer", "PATCH /api/documents/<id>/customer")
  check(Wire.json(Wire.asked.first) == ["phone": "3015550100"], "PATCH customer: a field left out isn't sent")
  answer(200, #"{"customer":{"name":"Sofía","company":"","email":"a@b.co","phone":""}}"#)
  _ = try? await api.saveContact("d6", phone: "", email: "a@b.co")
  check(Wire.json(Wire.asked.first) == ["phone": "", "email": "a@b.co"], "PATCH customer: \"\" clears a field")
  answer(400, #"{"error":"phone_invalid"}"#)
  let badPhone = await code { _ = try await api.saveContact("d6", phone: "301", email: nil) }
  check(badPhone?.code == "phone_invalid", "PATCH customer: phone_invalid")

  // POST and DELETE /api/documents/<id>/schedule.
  answer(200, #"{"scheduledSendAt":"2026-12-22T13:00:00.000Z","scheduledChannel":"sms"}"#)
  let set = try? await api.schedule("d6", at: at("2026-12-22T13:00:00Z"), channel: "sms")
  check(set == ScheduledSend(scheduledSendAt: "2026-12-22T13:00:00.000Z", scheduledChannel: "sms"), "POST schedule: the answer")
  check(Wire.asked.first?.method == "POST" && Wire.asked.first?.path == "/api/documents/d6/schedule", "POST /api/documents/<id>/schedule")
  check(Wire.json(Wire.asked.first) == ["at": "2026-12-22T13:00:00Z", "channel": "sms"], "POST schedule: the time in UTC, and the way")
  answer(200, #"{"ok":true}"#)
  let cancelled = await code { try await api.cancelSchedule("d6") }
  check(cancelled == nil && Wire.asked.first?.method == "DELETE" && Wire.asked.first?.path == "/api/documents/d6/schedule" && Wire.asked.first?.body.isEmpty == true, "DELETE /api/documents/<id>/schedule, with no body")

  // PATCH /api/documents/<id>/follow-ups.
  answer(200, #"{"followUps":false}"#)
  let now = try? await api.setFollowUps("d1", on: false)
  check(now == false && Wire.asked.first?.method == "PATCH" && Wire.asked.first?.path == "/api/documents/d1/follow-ups", "PATCH /api/documents/<id>/follow-ups")
  check(Wire.json(Wire.asked.first) == ["on": false], "PATCH follow-ups: { on }")

  // A server from before these: its 404 page isn't JSON, and nothing crashes.
  answer(404, "<!DOCTYPE html><html><body>404</body></html>")
  let missing = await code { _ = try await api.setFollowUps("d1", on: true) }
  check(missing?.status == 404 && missing.map { NotYet.applies($0) } == true, "a route the server doesn't have is a 404, read as not yet")
  let noSchedule = await code { _ = try await api.schedule("d1", at: Date(), channel: "sms") }
  check(noSchedule.map { NotYet.applies($0) } == true, "the same for the schedule")
}

// MARK: The editor's model

@MainActor
private func editModelChecks() async {
  let service = SampleService()
  let model = CreateModel(service: service, settings: Sample.settings, lang: .es, editing: Sample.doc)
  check(model.phase == .review && model.editing?.id == "d1" && model.editing?.number == "F-0012" && model.editing?.wasSent == true, "the editor opens on the review page, knowing the document")
  check(model.draft.customer.name == Sample.doc.customer.name && model.draft.lines.count == 2, "…filled in from it")
  check(!model.changed && !model.hasWork && !model.canContinue, "nothing changed yet: nothing to save, nothing to lose")
  model.setKind(.estimate)
  check(model.draft.kind == .invoice, "the kind is locked")
  check(model.terms.first?.text == "Vence el 4 de enero de 2027", "a sent invoice's details say the due date")
  if case .failure = await model.save() {} else { check(false, "an untouched document isn't sent") }
  check(service.lastEdit == nil, "…nothing went to the server")

  model.draft.setPrice(model.draft.lines[1].id, "150")
  model.draft.customer.phone = "(240) 555-0142"
  check(model.changed && model.hasWork && model.canContinue, "a change can be saved, and closing asks first")
  let result = await model.save()
  check((try? result.get()) == "d1" && model.savedId == "d1" && model.savedWasSent, "saved to the same document; it had already gone out")
  check(service.lastEdit?.items[1].unitPriceCents == 15_000 && service.lastEdit?.customer.phone == "(240) 555-0142" && service.lastEdit?.dueDays == 15, "the server got the changes, with dueDays from the issue date")
  check(service.detail.doc.totalCents == 138_000 && service.detail.doc.number == "F-0012" && service.detail.doc.status == .sent, "the document keeps its number and status, with new totals")
  check(!model.hasWork && !model.canContinue, "once saved there is nothing left to lose")

  // A draft: saved, with nobody to send it to again.
  var draftDoc = Sample.doc
  draftDoc.status = .draft
  let other = SampleService()
  other.detail.doc.status = .draft
  let draft = CreateModel(service: other, settings: Sample.settings, lang: .es, editing: draftDoc)
  check(draft.editing?.wasSent == false && draft.terms.first?.text == "Vence en 15 días", "a draft's days still count from the day it's sent")
  draft.draft.notes = "Nueva nota"
  _ = await draft.save()
  check(draft.savedId == "d1" && !draft.savedWasSent && other.lastEdit?.notes == "Nueva nota", "a draft saves quietly")

  // Refusals, in words.
  func refused(_ error: APIError) async -> [String] {
    let s = SampleService(failWith: error)
    let m = CreateModel(service: s, settings: Sample.settings, lang: .es, editing: Sample.doc)
    m.draft.notes = "x"
    _ = await m.save()
    check(m.savedId == nil, "\(error.code): nothing is marked saved")
    return m.saveErrors
  }
  await verify(await refused(APIError(code: "closed", status: 409)) == ["Esta ya está pagada o anulada."], "409 closed")
  await verify(await refused(APIError(code: "not_draft", status: 409)) == [Words(.es).notYet], "an older server: not available yet")
  await verify(await refused(APIError(code: "invalid", status: 400, errors: ["customer.name: The customer needs a name."])) == ["Falta el nombre del cliente."], "400 invalid, field by field")
  await verify(await refused(APIError.offline) == [Words(.es).message(for: "offline")], "no connection")
  let paid = SampleService()
  paid.detail.doc.status = .paid
  let late = CreateModel(service: paid, settings: Sample.settings, lang: .es, editing: Sample.doc)
  late.draft.notes = "x"
  _ = await late.save()
  check(late.saveErrors == ["Esta ya está pagada o anulada."], "paid while the editor was open: the sample server refuses like the real one")

  // A new document is untouched by all this.
  let fresh = CreateModel(service: SampleService(), settings: Sample.settings, lang: .es)
  check(fresh.editing == nil && !fresh.changed, "a new document isn't an edit")
}

// MARK: The document page's model

@MainActor
private func documentModelChecks() async {
  let es = Words(.es)
  func page(_ change: (inout DocDetail) -> Void = { _ in }) -> (SampleService, DocumentModel) {
    let s = SampleService()
    change(&s.detail)
    s.now = { monday }
    let m = DocumentModel(id: "d1", service: s, lang: .es, detail: s.detail)
    m.calendar = eastern
    return (s, m)
  }

  // Enviar with a client nobody can reach: the question, not an error.
  do {
    let (s, m) = page { $0.doc.status = .draft; $0.doc.customer = Customer(name: "Sofía Ramírez"); $0.whatsappShare = "" }
    m.openSend()
    check(m.showSend && m.sendStep == .contact && m.contactNeed == nil && m.pending == nil && !m.canGoBack, "nobody to send to: the sheet opens on the question")
    await verify(await m.saveContact() == .failed && m.contactError?.text == "Escribe su celular o su correo." && s.lastContact.isEmpty, "nothing typed: said, not sent")
    m.contactPhone = "301 555"
    await verify(await m.saveContact() == .failed && m.contactError == .init(field: .phone, text: "Pon un celular de 10 dígitos."), "a short number goes under the cell")
    m.contactChanged()
    check(m.contactError == nil, "typing again clears it")
    m.contactPhone = "(301) 555-0100"
    await verify(await m.saveContact() == .done, "one is enough")
    check(s.lastContact == ["3015550100", nil], "only the cell went to the server, as ten digits")
    check(m.doc?.customer.phone == "+13015550100" && m.sendStep == .ways && m.showSend, "saved; the ways to send show next")
    check(m.sendOptions.first { $0.way == .sms }?.needs == nil && m.sendOptions.first { $0.way == .email }?.needs == .email, "the text can go; the email would still ask")
    check(s.sends.isEmpty, "nothing was sent that wasn't asked for")
  }

  // A way the client has nothing for: asked, saved, and then sent by itself.
  do {
    let (s, m) = page { $0.doc.customer.email = "" }
    m.openSend()
    check(m.sendStep == .ways, "a client with a cell: the ways")
    await verify(await m.send(.email) == false && m.sendStep == .contact && m.contactNeed == .email && m.pending == .send(.email) && m.canGoBack, "by email with no email: the question, with a way back")
    check(m.contactPhone == "(301) 555-0100" && m.contactEmail == "", "what the client already has is filled in, without +1")
    await verify(await m.saveContact() == .failed && m.contactError == .init(field: .email, text: "Escribe su correo."), "this way needs the email")
    m.contactEmail = "maria@restaurante"
    await verify(await m.saveContact() == .failed && m.contactError?.text == "Ese correo no se ve bien.", "an email that isn't one")
    m.contactEmail = "Maria@Restaurante.com"
    await verify(await m.saveContact() == .done, "saved")
    check(s.lastContact == [nil, "maria@restaurante.com"], "only the email went; the cell wasn't touched")
    check(s.sends == ["email"] && !m.showSend && m.notice == .init(.ok, "Enviada"), "…and the send that was asked for went ahead")
    m.sheetClosed()
    check(m.sendStep == .ways && m.pending == nil, "the sheet starts fresh next time")
  }

  // His own WhatsApp is a link only the screen can open.
  do {
    let (_, m) = page { $0.doc.customer.phone = ""; $0.whatsappShare = "" }
    m.openSend()
    m.askContact(need: .phone, then: .send(.whatsappMine))
    m.contactPhone = "3015550100"
    await verify(await m.saveContact() == .openOwnWhatsApp && m.detail?.whatsappShare.isEmpty == false, "the screen is told to open his WhatsApp, with the link the server now has")
  }

  // Going back from the question.
  do {
    let (_, m) = page { $0.doc.customer.email = "" }
    m.openSend()
    await m.send(.email)
    m.goBack()
    check(m.sendStep == .ways && m.pending == nil, "Volver: the ways, and nothing waiting")
  }

  // The server's own refusals of the contact.
  do {
    let (s, m) = page { $0.doc.customer.email = "" }
    m.openSend()
    await m.send(.email)
    m.contactEmail = "a@b.co"
    s.failWith = APIError(code: "invalid_email", status: 400)
    await verify(await m.saveContact() == .failed && m.contactError == .init(field: .email, text: "Ese correo no se ve bien.") && s.sends.isEmpty, "invalid_email from the server: under the email, nothing sent")
    s.failWith = APIError(code: "failed", status: 404)
    await verify(await m.saveContact() == .failed && m.contactError?.text == es.notYet, "a server without the route: not available yet")
    s.failWith = APIError(code: "setup", status: 501)
    await verify(await m.saveContact() == .failed && m.contactError?.text == es.notYet, "501: the same")
    check(m.sendStep == .contact && m.phase == .ready, "the page is still there")
  }

  // The server says it has nothing for a way the page shows a number for: the question, not an error.
  do {
    let (s, m) = page()
    m.openSend()
    s.failWith = APIError(code: "no_recipient", status: 409)
    let went = await m.send(.sms)
    check(!went && m.sendStep == .contact && m.contactNeed == .phone && m.pending == .send(.sms), "409 no_recipient on a send: the question")
    check(m.contactError == .init(field: .phone, text: "Revísalo: con este dato no se pudo enviar.") && m.notice == nil, "…saying the number needs another look")
    s.failWith = APIError(code: "setup", status: 501)
    m.goBack()
    await m.send(.sms)
    check(m.notice?.kind == .warn && m.sendStep == .ways, "a way that isn't connected is still said as before")
  }

  // Sending later.
  do {
    let (s, m) = page { $0.doc.status = .draft }
    m.openSend()
    check(m.laterWays.map(\.way) == [.email, .sms], "the ways it can go later")
    m.openLater(now: monday)
    check(m.sendStep == .later && m.canGoBack, "from the ways: later, with a way back")
    check(m.laterDay == eastern.startOfDay(for: monday) && m.laterMinutes == 17 * 60 && m.laterWay == .email, "it opens on today at 5, by the first way")
    m.pickLaterDay(monday.addingTimeInterval(86_400), now: monday)
    m.pickLaterTime(8 * 60, now: monday)
    m.laterWay = .sms
    check(m.laterAt == at("2026-12-22T13:00:00Z"), "tomorrow at 8 in the morning, Eastern")
    await verify(await m.scheduleLater(now: monday), "scheduled")
    check(s.lastSchedule?.at == at("2026-12-22T13:00:00Z") && s.lastSchedule?.channel == "sms", "the server got the moment in UTC and the way")
    check(m.doc?.scheduledSendAt == "2026-12-22T13:00:00Z" && m.doc?.scheduledChannel == "sms" && !m.showSend, "the page has it")
    check(m.notice == .init(.ok, nb("Listo. Sale mañana a las 8:00~a.~m., por texto.")), "…and says so")
    check(m.doc?.status == .draft, "a scheduled draft is still a draft")

    // Cambiar opens on what is set.
    m.openLater(now: monday)
    check(m.laterDay == eastern.startOfDay(for: at("2026-12-22T13:00:00Z")) && m.laterMinutes == 8 * 60 && m.laterWay == .sms && !m.canGoBack, "Cambiar: the time and way already set")
    m.stepLaterTime(2, now: monday)
    check(m.laterMinutes == 8 * 60 + 30, "two steps later")
    await verify(await m.scheduleLater(now: monday) && m.doc?.scheduledSendAt == "2026-12-22T13:30:00Z", "scheduling again replaces it")

    // Cancelar.
    await m.cancelSchedule()
    check(m.doc?.scheduledSendAt == nil && m.doc?.scheduledChannel == nil && m.notice?.kind == .ok, "cancelled")
  }

  // A time that passed while the sheet was open.
  do {
    let (s, m) = page()
    m.openLater(now: monday)
    m.pickLaterTime(8 * 60, now: monday)
    let later = at("2026-12-21T13:10:00Z")
    await verify(await m.scheduleLater(now: later) == false && m.notice?.kind == .warn && s.lastSchedule == nil, "8:00 at 8:10: said, not sent")
    m.pickLaterDay(monday, now: later)
    check(m.laterMinutes == 8 * 60 + 15, "picking the day again moves it to the first time left")
  }

  // Later, for a client with nothing for that way: asked first, then scheduled.
  do {
    let (s, m) = page { $0.doc.customer.email = "" }
    m.openLater(now: monday)
    check(m.laterWay == .sms, "it opens on the way the client can get")
    m.laterWay = .email
    await verify(await m.scheduleLater(now: monday) == false && m.sendStep == .contact && m.contactNeed == .email && m.pending == .schedule && m.canGoBack, "by email with no email: the question first")
    m.goBack()
    check(m.sendStep == .later, "Volver goes back to the picker")
    await m.scheduleLater(now: monday)
    m.contactEmail = "maria@example.com"
    // The schedule that follows uses the phone's clock, so the sample server's does too.
    s.now = { Date() }
    m.pickLaterDay(Date().addingTimeInterval(2 * 86_400))
    await verify(await m.saveContact() == .done && s.lastContact == [nil, "maria@example.com"], "the email is saved")
    check(s.lastSchedule?.channel == "email" && m.doc?.scheduledChannel == "email" && !m.showSend, "…and the schedule went ahead by itself")
  }

  // The server's refusals of a schedule.
  do {
    let (s, m) = page()
    m.openLater(now: monday)
    s.failWith = APIError(code: "failed", status: 404)
    await verify(await m.scheduleLater(now: monday) == false && m.notice == .init(.warn, es.notYet) && m.showSend, "a server that can't schedule yet: not available yet, in the sheet")
    s.failWith = APIError(code: "setup", status: 501)
    await m.scheduleLater(now: monday)
    check(m.notice?.text == "Ese envío todavía no está conectado.", "501 setup: that way isn't connected")
    s.failWith = APIError(code: "closed", status: 409)
    await m.scheduleLater(now: monday)
    check(m.notice == .init(.bad, "Esta ya está pagada o anulada."), "409 closed")
    s.failWith = APIError(code: "demo", status: 409)
    await m.scheduleLater(now: monday)
    check(m.notice?.kind == .warn && m.notice?.text.contains("demo") == true, "409 demo")
    s.failWith = APIError(code: "no_recipient", status: 409)
    await m.scheduleLater(now: monday)
    check(m.sendStep == .contact && m.pending == .schedule, "409 no_recipient: the question, not an error")
    s.failWith = APIError(code: "failed", status: 404)
    m.sheetClosed()
    await m.cancelSchedule()
    check(m.notice == .init(.warn, es.notYet) && m.phase == .ready, "cancelling on an older server: not available yet")
  }

  // The follow-up switch.
  do {
    let (s, m) = page()
    check(m.detail?.followUps?.on == true, "on to start with")
    await m.setFollowUps(false)
    check(m.detail?.followUps == FollowUps(on: false, sent: 0, next: nil) && s.detail.followUps?.on == false, "off: at the server and on the page, with nothing planned")
    await m.setFollowUps(true)
    check(m.detail?.followUps?.on == true && m.detail?.followUps?.next != nil, "on again, and the document was read again")
    s.failWith = APIError(code: "failed", status: 404)
    await m.setFollowUps(false)
    check(m.detail?.followUps?.on == true && m.notice == .init(.warn, es.notYet), "an older server: the switch goes back, and the page says why")
    s.failWith = APIError.offline
    await m.setFollowUps(false)
    check(m.detail?.followUps?.on == true && m.notice?.kind == .bad, "no connection: back, with the general words")
  }

  // After an edit.
  do {
    let (_, m) = page()
    await m.edited(wasSent: true)
    check(m.askResend && m.notice == nil, "a sent document that was changed asks about sending again")
    m.openSend()
    check(!m.askResend && m.showSend && m.sendStep == .ways, "Enviar de nuevo opens the usual ways, and the question goes")
    let (_, d) = page { $0.doc.status = .draft }
    await d.edited(wasSent: false)
    check(!d.askResend && d.notice == .init(.ok, "Guardada"), "a draft just says it's saved")
  }
}
