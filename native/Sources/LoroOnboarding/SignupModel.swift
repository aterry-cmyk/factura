import Foundation
import LoroKit
import Observation

/// The state of the sign-up questions. Nothing goes to the server until the last step.
@MainActor
@Observable
public final class SignupModel {
  public let service: LoroService
  public let lang: Lang
  public var answers: SignupAnswers {
    didSet { if answers != oldValue { errorCode = nil } }
  }
  public private(set) var step: SignupStep
  public private(set) var busy: Bool
  /// The server's code for what's wrong on the step being shown, or nil.
  public private(set) var errorCode: String?
  /// Sign-ups are closed and this email has no invitation: the flow shows that instead of the questions.
  public private(set) var inviteOnly: Bool
  /// "Today", for the birthday's range. Fixed in pictures and checks.
  public var today: Date

  /// Starts at any step with any answers, so each screen can be drawn and checked on its own.
  public init(service: LoroService, lang: Lang, step: SignupStep = .name, answers: SignupAnswers = SignupAnswers(), errorCode: String? = nil, busy: Bool = false, inviteOnly: Bool = false, today: Date = Date()) {
    self.service = service; self.lang = lang; self.step = step; self.answers = answers; self.errorCode = errorCode; self.busy = busy; self.inviteOnly = inviteOnly; self.today = today
  }

  public var words: Words { Words(lang) }
  /// 1…7, for the progress bar.
  public var number: Int { step.rawValue + 1 }
  public var total: Int { SignupStep.allCases.count }

  /// False only while the step's one required answer is still blank.
  public var hasAnswer: Bool { Signup.hasAnswer(step, answers) }

  /// The sentence to put under a field of the current step, when the error is about that field.
  public func error(under field: SignupField) -> String? {
    guard let code = errorCode, Signup.field(forError: code) == field else { return nil }
    return words.message(for: code)
  }
  /// The sentence for an error that isn't about one field (no connection, too many tries).
  public var note: String? {
    guard let code = errorCode, Signup.field(forError: code) == nil else { return nil }
    return words.message(for: code)
  }
  /// The account already exists: the screen offers the way to sign in.
  public var emailTaken: Bool { errorCode == "email_taken" }

  /// How Loro looks on a step: it follows what is being asked, and what just happened.
  public func mood(for step: SignupStep) -> LoroMood {
    if step == self.step {
      if busy { return .thinking }
      if errorCode != nil { return .sorry }
    }
    switch step {
    case .name: return .attentive
    case .birthday: return .curious
    case .company: return .hello
    case .phone: return .attentive
    case .account: return .idle
    case .plan: return .excited
    case .whatsapp: return .curious
    }
  }

  /// Moves on when the step's answer is fine; otherwise says what's wrong. Returns whether it moved.
  @discardableResult
  public func next() -> Bool {
    guard !busy else { return false }
    if let code = Signup.problem(step, answers, today: today) {
      errorCode = code
      Haptic.warning()
      return false
    }
    errorCode = nil
    guard let after = SignupStep(rawValue: step.rawValue + 1) else { return false }
    step = after
    Haptic.select()
    return true
  }

  /// Goes back one step. False at the first one: the caller leaves the flow.
  @discardableResult
  public func back() -> Bool {
    guard !busy else { return true }
    errorCode = nil
    guard let before = SignupStep(rawValue: step.rawValue - 1) else { return false }
    step = before
    return true
  }

  /// Creates the account. True when it exists and the person is signed in.
  public func finish(whatsapp: Bool) async -> Bool {
    guard !busy else { return false }
    // The same checks as each step, so a bad answer never costs a round trip.
    for s in SignupStep.allCases {
      if let code = Signup.problem(s, answers, today: today) {
        fail(code)
        return false
      }
    }
    busy = true
    errorCode = nil
    defer { busy = false }
    do {
      try await service.signup(Signup.body(answers, lang: lang, whatsapp: whatsapp))
      Haptic.success()
      return true
    } catch let e as APIError where e.code == "invite_needed" {
      inviteOnly = true
      return false
    } catch {
      fail((error as? APIError)?.code ?? "failed")
      return false
    }
  }

  /// Shows an error on the step that owns it.
  func fail(_ code: String) {
    if let owner = Signup.step(forError: code) { step = owner }
    errorCode = code
    Haptic.error()
  }
}
