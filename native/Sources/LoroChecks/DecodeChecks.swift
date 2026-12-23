import Foundation
import LoroKit

/// The server's real answers (saved by the web app's own test run into native/Fixtures) must decode
/// into the app's models: this is what catches a renamed or mistyped field before a phone does.
func decodeChecks() {
  let folder = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Fixtures")
  func load<T: Decodable>(_ name: String, as: T.Type) -> T? {
    guard let data = try? Data(contentsOf: folder.appendingPathComponent(name + ".json")) else {
      check(false, "fixture \(name).json is missing")
      return nil
    }
    do { return try JSONDecoder().decode(T.self, from: data) } catch {
      check(false, "\(name).json doesn't decode: \(error)")
      return nil
    }
  }
  struct Clients: Decodable { var clients: [ClientCard] }

  if let me = load("me", as: Me.self) {
    check(!me.user.name.isEmpty, "me: the person's name")
    check(me.user.role == "owner" || me.user.role == "member", "me: role")
    check(!me.account.planName.isEmpty, "me: plan name")
    check(me.settings.paymentMethods.anyEnabled, "me: a way to get paid")
    check(me.settings.dueDays >= 0, "me: due days")
  }
  if let list = load("documents", as: DocList.self) {
    check(!list.docs.isEmpty, "documents: rows")
    check(list.pageSize == 50, "documents: page size")
    check(list.docs.allSatisfy { !$0.number.isEmpty && $0.totalCents >= 0 }, "documents: every row has a number and a total")
  }
  if let detail = load("document", as: DocDetail.self) {
    check(!detail.doc.items.isEmpty, "document: lines")
    check(detail.publicUrl.contains("/i/"), "document: the client's link")
    check(!detail.events.isEmpty && !detail.events[0].text.isEmpty, "document: history in words")
    check(detail.doc.totalCents == detail.doc.subtotalCents + detail.doc.taxCents, "document: totals add up")
  }
  if let c = load("clients", as: Clients.self) {
    check(!c.clients.isEmpty && c.clients.allSatisfy { !$0.id.isEmpty }, "clients: rows with ids")
  }

  // What the app sends must be what the server reads.
  let fee = LateFee.percent(percent: 1.5, graceDays: 5)
  if let data = try? JSONEncoder().encode(fee), let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
    check(obj["type"] as? String == "percent" && obj["percent"] as? Double == 1.5 && obj["graceDays"] as? Int == 5, "late fee encodes the server's way")
  } else { check(false, "late fee encodes") }
  let turn = ChatTurn(role: "user", text: "hola")
  if let data = try? JSONEncoder().encode(turn), let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
    check(Set(obj.keys) == ["role", "text"], "a chat turn sends only role and text")
  } else { check(false, "chat turn encodes") }

  LoroFonts.register()
  for face in LoroFonts.faces { check(LoroFonts.available(face), "font: \(face) is installed under its own name") }
  for style in TypeStyle.allCases { check(LoroFonts.faces.contains(style.faceName), "type: \(style) uses a bundled face") }

  check(Money.parse("$2,200") == 220_000, "money: $2,200")
  check(Money.parse("49.5") == 4950, "money: 49.5")
  check(Money.parse("abc") == nil && Money.parse("") == nil && Money.parse("1.234") == nil, "money: not a price")
  check(Money.format(135_000, lang: .es) == "$1,350.00", "money: format")
  check(Money.format(135_000, lang: .es, whole: true) == "$1,350", "money: whole dollars")
  check(Money.fieldText(4950) == "49.50" && Money.fieldText(220_000) == "2200", "money: field text")
  check(Dates.long("2027-01-04", lang: .es) == "4 de enero de 2027" && Dates.long("2027-01-04", lang: .en) == "January 4, 2027", "dates: long, the same on every iOS")
  check(Dates.short("2026-12-20", lang: .es) == "20 dic" && Dates.short("2026-12-20T10:00:00Z", lang: .en) == "Dec 20", "dates: short")
  check(Dates.long("not a date", lang: .es) == "not a date", "dates: junk comes back as is")
  check(Phone.pretty("+13015550199") == "(301) 555-0199", "phone: pretty")
  check(Phone.valid("703 555 0123") && !Phone.valid("555-0123"), "phone: ten digits")
  check(Email.valid("a@b.co") && !Email.valid("a@b"), "email")
}
