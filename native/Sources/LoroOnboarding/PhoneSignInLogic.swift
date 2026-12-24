import CryptoKit
import Foundation
import LoroKit

// "Continue with phone" and "Continue with Apple" as plain rules, so they can be checked without a
// screen: how a number is shaped while it's typed, what the six boxes do with each key and each
// answer from the server, the countdown to another code, and the random text Apple signs.

// MARK: The number

public enum PhoneEntry {
  /// The digits of the number so far, ten at most. The "+1" is fixed in front of the field, so a
  /// leading 1 (typed, pasted or filled in by the phone as "+1 703…") is the country code, not part
  /// of the number: no US or Canadian area code starts with 1.
  public static func digits(_ text: String) -> String {
    var d = text.filter { ("0"..."9").contains($0) }
    if d.hasPrefix("1") { d.removeFirst() }
    return String(d.prefix(10))
  }

  /// "(201) 555-0123" as far as the digits go: "201", "(201) 5", "(201) 555-01".
  public static func format(_ digits: String) -> String {
    let d = digits.prefix(10)
    let a = d.prefix(3), b = d.dropFirst(3).prefix(3), c = d.dropFirst(6)
    return d.count > 6 ? "(\(a)) \(b)-\(c)" : d.count > 3 ? "(\(a)) \(b)" : String(a)
  }

  /// What the field should show after an edit. Typing and pasting are simply reshaped. Deleting a
  /// bracket, space or dash would otherwise put it straight back, so it takes the digit before it.
  public static func edited(from old: String, to new: String) -> String {
    var d = digits(new)
    if new.count < old.count, d == digits(old), !d.isEmpty { d.removeLast() }
    return format(d)
  }

  /// Ten digits: the code can be sent.
  public static func ready(_ text: String) -> Bool { digits(text).count == 10 }

  /// "+17035550123", what the server is sent. Nil until the number is whole.
  public static func e164(_ text: String) -> String? {
    let d = digits(text)
    return d.count == 10 ? "+1" + d : nil
  }
}

// MARK: The code

/// The six boxes: what has been typed, what is happening to it, and when another code can be asked
/// for. Every change goes through one of the functions, so the screen can't get into a state the
/// rules don't know.
public struct CodeEntry: Equatable, Sendable {
  public static let length = 6

  public enum Phase: Hashable, Sendable {
    /// Waiting for digits.
    case typing
    /// Six digits are with the server.
    case checking
    /// The server said no. The boxes are empty again and the reason is shown until he types.
    case refused(String)
    /// The server said yes: the flow moves on.
    case accepted(PhoneCheck)
  }

  public private(set) var digits = ""
  public private(set) var phase: Phase = .typing
  /// Goes up by one with each refusal: what the boxes shake on.
  public private(set) var shakes = 0
  /// When another code can be asked for.
  public private(set) var resendAt: Date

  /// A code was just sent at `now`; the server said how long until another (30 seconds).
  public init(sentAt now: Date, resendIn: Int = 30) {
    resendAt = now.addingTimeInterval(TimeInterval(max(0, resendIn)))
  }

  /// What the hidden field now holds (typed, pasted, or filled in from the text message). Anything
  /// that isn't a digit is dropped. Returns the code to send when the sixth digit arrives, once.
  public mutating func type(_ text: String) -> String? {
    switch phase {
    case .checking, .accepted: return nil
    case .typing, .refused: break
    }
    let d = String(text.filter { ("0"..."9").contains($0) }.prefix(Self.length))
    guard d != digits else { return nil }
    digits = d
    // The reason stays under empty boxes; the first new digit clears it.
    if !d.isEmpty { phase = .typing }
    guard d.count == Self.length else { return nil }
    phase = .checking
    return d
  }

  /// The server refused (wrong, expired, too many tries, no connection): the boxes empty and shake.
  public mutating func refuse(_ code: String) {
    digits = ""
    shakes += 1
    phase = .refused(code)
  }

  public mutating func accept(_ result: PhoneCheck) { phase = .accepted(result) }

  /// A new code is on its way: empty boxes, no error, and the countdown starts again.
  public mutating func resent(at now: Date, resendIn: Int) {
    digits = ""
    phase = .typing
    resendAt = now.addingTimeInterval(TimeInterval(max(0, resendIn)))
  }

  /// The server said to wait this long before another code (it keeps its own clock).
  public mutating func mustWait(_ seconds: Int, from now: Date) {
    resendAt = now.addingTimeInterval(TimeInterval(max(0, seconds)))
  }

  /// Whole seconds until another code can be asked for; 0 when it can.
  public func secondsLeft(now: Date) -> Int { max(0, Int(resendAt.timeIntervalSince(now).rounded(.up))) }
  public func canResend(now: Date) -> Bool { secondsLeft(now: now) == 0 && phase != .checking && !isAccepted }

  /// The server's code for why the last one was refused, while it's showing.
  public var errorCode: String? {
    if case .refused(let code) = phase { return code }
    return nil
  }
  public var isChecking: Bool { phase == .checking }
  public var isAccepted: Bool {
    if case .accepted = phase { return true }
    return false
  }
  /// The code on file is dead (ten minutes, or five wrong tries): typing again can't help, only a new one.
  public var needsNewCode: Bool { errorCode == "code_expired" }
  /// The box the next digit goes in, or nil when they're full or nothing can be typed.
  public var activeBox: Int? {
    switch phase {
    case .typing, .refused: return digits.count < Self.length ? digits.count : nil
    case .checking, .accepted: return nil
    }
  }
}

public enum PhoneWords {
  /// The sentence for one of the phone door's error codes. Two differ from the same code elsewhere:
  /// "wait" carries its seconds, and "too_many" is about codes (an hour), not passwords (15 minutes).
  public static func message(_ code: String, wait: Int? = nil, _ w: Words) -> String {
    switch code {
    case "wait": return wait.map { w.waitForCode($0) } ?? w.message(for: "wait")
    case "too_many": return w.message(for: "too_many_codes")
    // Texting isn't switched on at the server (501 from a stand-in too).
    case "setup": return w.message(for: "sms_setup")
    default: return w.message(for: code)
    }
  }

  /// "Reenviar código" once it can be pressed; "Reenviar código en 0:23" until then.
  public static func resend(secondsLeft: Int, _ w: Words) -> String {
    guard secondsLeft > 0 else { return w("Reenviar código", "Resend code") }
    let clock = String(format: "%d:%02d", secondsLeft / 60, secondsLeft % 60)
    return w("Reenviar código en \(clock)", "Resend code in \(clock)")
  }

  /// "Lo enviamos al (703) 555-0123".
  public static func sentTo(_ phone: String, _ w: Words) -> String {
    w("Lo enviamos al \(Phone.pretty(phone))", "We sent it to \(Phone.pretty(phone))")
  }
}

// MARK: Where each answer leads

/// What happens after the server answers a phone code or Apple: the three places the door leads.
public enum DoorNext: Hashable, Sendable {
  /// The session cookie is in: the app asks the server who this is and goes in.
  case signedIn
  /// A new person: the sign-up questions that are left, finishing with the proof.
  case signUp(SignupMethod)
  /// An account has this number on file but never proved it: the email sign-in, sending the proof.
  case connect(PhoneLink)

  public init(phone result: PhoneCheck) {
    switch result {
    case .signedIn: self = .signedIn
    case .new(let proof, let phone): self = .signUp(.phone(proof: proof, phone: phone))
    case .link(let proof, _, let hint): self = .connect(PhoneLink(proof: proof, hint: hint))
    }
  }

  public init(apple result: AppleCheck) {
    switch result {
    case .signedIn: self = .signedIn
    case .new(let proof, let email, let name): self = .signUp(.apple(proof: proof, email: email, name: name))
    }
  }
}

// MARK: Apple

public enum AppleNonce {
  /// A fresh random text for one Apple sign-in. The app keeps it, gives Apple only its SHA-256, and
  /// sends this raw text to the server with Apple's token: the server hashes it and compares with
  /// what Apple signed, which proves the token was made for this attempt and nobody replayed it.
  public static func make() -> String {
    var g = SystemRandomNumberGenerator()
    let letters = Array("0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ")
    return String((0..<32).map { _ in letters[Int.random(in: 0..<letters.count, using: &g)] })
  }

  /// SHA-256 as lowercase hex: what goes in the request to Apple.
  public static func sha256Hex(_ text: String) -> String {
    SHA256.hash(data: Data(text.utf8)).map { String(format: "%02x", $0) }.joined()
  }

  /// "José Hernández" from the parts Apple gives (only the first time someone signs in). Nil when
  /// it gave none.
  public static func fullName(given: String?, family: String?) -> String? {
    let name = [given, family].compactMap { $0?.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }.joined(separator: " ")
    return name.isEmpty ? nil : name
  }
}
