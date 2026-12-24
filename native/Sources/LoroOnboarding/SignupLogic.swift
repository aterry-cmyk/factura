import Foundation
import LoroKit

// The sign-up questions as plain rules: what each step needs before moving on, what gets sent at the
// end, and which step owns each of the server's error codes (components/SignupWizard.tsx).

/// The steps, in order. The language isn't one of them: the welcome screen already asked.
public enum SignupStep: Int, CaseIterable, Hashable, Sendable {
  case name, birthday, company, phone, account, plan, whatsapp
}

/// How the person came in, which decides the questions that are left and what proves who they are.
public enum SignupMethod: Hashable, Sendable {
  /// Email and a password: every question.
  case email
  /// A cell number proved with a texted code: the cell isn't asked again, and there's no email or password.
  case phone(proof: String, phone: String)
  /// Apple vouched for them: no email or password; the cell is still asked. `name` is Apple's, when it gave one.
  case apple(proof: String, email: String, name: String)

  /// The questions this way of coming in still has to ask, in order.
  public var steps: [SignupStep] {
    switch self {
    case .email: SignupStep.allCases
    case .phone: [.name, .birthday, .company, .plan, .whatsapp]
    case .apple: [.name, .birthday, .company, .phone, .plan, .whatsapp]
    }
  }
}

/// Which field on a step an error belongs under.
public enum SignupField: Hashable, Sendable {
  case name, birthday, company, phone, email, password, plan
}

/// Everything the person has answered so far. Nothing is saved until the last step.
public struct SignupAnswers: Equatable, Sendable {
  public var name: String
  /// "YYYY-MM-DD", or nil when skipped.
  public var birthday: String?
  public var company: String
  public var phone: String
  public var email: String
  public var password: String
  public var plan: String

  public init(name: String = "", birthday: String? = nil, company: String = "", phone: String = "", email: String = "", password: String = "", plan: String = PlanOption.defaultId) {
    self.name = name; self.birthday = birthday; self.company = company; self.phone = phone; self.email = email; self.password = password; self.plan = plan
  }
}

public enum Signup {
  /// The birthday range the web's date field allows.
  public static let birthdayMin = "1900-01-01"
  public static let birthdayMax = "2010-12-31"
  /// Where the wheel starts before anyone touches it.
  public static let birthdayStart = "1990-06-15"

  /// The days the wheel offers: the web's range, never later than 16 years ago today (the server's rule).
  public static func birthdayRange(today: Date = Date()) -> ClosedRange<Date> {
    let low = Dates.day(birthdayMin) ?? .distantPast
    let webHigh = Dates.day(birthdayMax) ?? today
    let sixteen = utc.date(byAdding: .year, value: -16, to: utc.startOfDay(for: today)) ?? webHigh
    return low...max(low, min(webHigh, sixteen))
  }

  /// A day as the server wants it: "1990-06-15".
  public static func iso(_ date: Date) -> String {
    let c = utc.dateComponents([.year, .month, .day], from: date)
    return String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0)
  }

  static let utc: Calendar = {
    var c = Calendar(identifier: .gregorian)
    c.timeZone = TimeZone(identifier: "UTC")!
    return c
  }()

  /// The server's rule for a password (lib/auth.ts passwordProblem): nil when it's fine, else the code.
  public static func passwordProblem(_ password: String) -> String? {
    if password.count < 8 { return "password_short" }
    if password.count > 200 { return "password_long" }
    let hasLetter = password.unicodeScalars.contains { CharacterSet.letters.contains($0) }
    let hasDigit = password.contains { $0.isASCII && $0.isNumber }
    return hasLetter && hasDigit ? nil : "password_weak"
  }

  /// The web's email check (looser than the shared one: any ending after the dot).
  public static func emailLooksRight(_ email: String) -> Bool {
    email.range(of: #"^[^\s@]+@[^\s@]+\.[^\s@]+$"#, options: .regularExpression) != nil
  }

  /// What stops this step, as one of the server's own codes, or nil when it can move on.
  public static func problem(_ step: SignupStep, _ a: SignupAnswers, today: Date = Date()) -> String? {
    switch step {
    case .name:
      return a.name.trimmingCharacters(in: .whitespaces).count > 1 ? nil : "name_missing"
    case .birthday:
      guard let b = a.birthday else { return nil }
      guard let d = Dates.day(b), iso(d) == b, birthdayRange(today: today).contains(d) else { return "birthday_invalid" }
      return nil
    case .company:
      return a.company.trimmingCharacters(in: .whitespaces).isEmpty ? "company_missing" : nil
    case .phone:
      return Phone.valid(a.phone) ? nil : "phone_invalid"
    case .account:
      if !emailLooksRight(a.email.trimmingCharacters(in: .whitespaces)) { return "invalid_email" }
      return passwordProblem(a.password)
    case .plan:
      return PlanOption.find(a.plan) == nil ? "plan_invalid" : nil
    case .whatsapp:
      return nil
    }
  }

  /// False only while the step's one required answer is still blank; everything else is checked on Next,
  /// so the person is told what's wrong instead of facing a dead button.
  public static func hasAnswer(_ step: SignupStep, _ a: SignupAnswers) -> Bool {
    func filled(_ s: String) -> Bool { !s.trimmingCharacters(in: .whitespaces).isEmpty }
    switch step {
    case .name: return filled(a.name)
    case .company: return filled(a.company)
    case .phone: return filled(a.phone)
    case .account: return filled(a.email) && !a.password.isEmpty
    case .birthday, .plan, .whatsapp: return true
    }
  }

  /// The step a server error sends the person back to (SignupWizard's `stepFor`). Nil: stay put.
  public static func step(forError code: String) -> SignupStep? {
    switch code {
    case "name_missing": .name
    case "birthday_invalid": .birthday
    case "company_missing": .company
    case "phone_invalid": .phone
    case "invalid_email", "email_taken", "password_short", "password_weak", "password_long": .account
    case "plan_invalid": .plan
    default: nil
    }
  }

  /// The field the sentence goes under. Nil: it's about the whole thing (no connection, too many tries).
  public static func field(forError code: String) -> SignupField? {
    switch code {
    case "name_missing": .name
    case "birthday_invalid": .birthday
    case "company_missing": .company
    case "phone_invalid": .phone
    case "invalid_email", "email_taken": .email
    case "password_short", "password_weak", "password_long": .password
    case "plan_invalid": .plan
    default: nil
    }
  }

  /// What goes to POST /api/signup, built the way the web wizard builds it. With a proof there is
  /// no password and no typed email; a proved number is the cell, so the typed one isn't used.
  public static func body(_ a: SignupAnswers, lang: Lang, whatsapp: Bool, method: SignupMethod = .email) -> SignupBody {
    var email = a.email.trimmingCharacters(in: .whitespaces)
    var password: String? = a.password
    var phone = a.phone.trimmingCharacters(in: .whitespaces)
    var phoneProof: String?, appleProof: String?
    switch method {
    case .email: break
    case .phone(let proof, let proven): email = ""; password = nil; phone = proven; phoneProof = proof
    // The server reads the email out of Apple's proof; nothing typed is sent in its place.
    case .apple(let proof, _, _): email = ""; password = nil; appleProof = proof
    }
    return SignupBody(
      name: a.name.trimmingCharacters(in: .whitespaces),
      email: email,
      password: password,
      lang: lang,
      profile: .init(
        birthday: (a.birthday ?? "").isEmpty ? nil : a.birthday,
        phone: phone,
        company: a.company.trimmingCharacters(in: .whitespaces),
        plan: a.plan,
        whatsapp: whatsapp),
      phoneProof: phoneProof, appleProof: appleProof)
  }

  /// The proof can't be used any more (it lasts 45 minutes), or the number or Apple account got an
  /// account meanwhile: the only way on is back to the first screen.
  public static func mustStartOver(_ code: String?) -> Bool {
    code == "proof_expired" || code == "phone_taken" || code == "apple_taken"
  }

  /// "(703) 555-0123" as the digits arrive; anything that isn't a US number is left as typed.
  /// Call it only when the text grew, so deleting never fights the person.
  public static func phoneAsTyped(_ text: String) -> String {
    guard text.allSatisfy({ $0.isNumber || " ()-+.".contains($0) }) else { return text }
    var d = text.filter(\.isNumber)
    // No US area code starts with 1, so a leading 1 is the country code.
    let country = d.hasPrefix("1")
    if country { d.removeFirst() }
    guard d.count <= 10 else { return text }
    let a = d.prefix(3), b = d.dropFirst(3).prefix(3), c = d.dropFirst(6)
    let out = d.count > 6 ? "(\(a)) \(b)-\(c)" : d.count > 3 ? "(\(a)) \(b)" : String(a)
    return country ? "+1 " + out : out
  }
}
