import Foundation
import LoroKit
import Observation

/// The state of the sign-up questions. Nothing goes to the server until the last step.
@MainActor
@Observable
public final class SignupModel {
  public let service: LoroService
  public let lang: Lang
  /// How they came in: by email (every question), or with a phone or Apple proof (fewer).
  public let method: SignupMethod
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
  public init(service: LoroService, lang: Lang, method: SignupMethod = .email, step: SignupStep = .name, answers: SignupAnswers = SignupAnswers(), errorCode: String? = nil, busy: Bool = false, inviteOnly: Bool = false, today: Date = Date()) {
    var answers = answers
    // Apple gives the name once, the first time: it saves typing it, and can still be changed.
    if case .apple(_, _, let name) = method, answers.name.trimmingCharacters(in: .whitespaces).isEmpty { answers.name = name }
    self.service = service; self.lang = lang; self.method = method; self.answers = answers; self.errorCode = errorCode; self.busy = busy; self.inviteOnly = inviteOnly; self.today = today
    // A step this way of coming in doesn't ask is never shown.
    self.step = method.steps.contains(step) ? step : .name
  }

  public var words: Words { Words(lang) }
  /// The questions still to ask, in order: seven by email, fewer with a proof.
  public var steps: [SignupStep] { method.steps }
  /// 1…total, for the progress bar.
  public var number: Int { (steps.firstIndex(of: step) ?? 0) + 1 }
  public var total: Int { steps.count }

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
  /// The proof ran out, or the number or Apple account got an account meanwhile: back to the first screen.
  public var mustStartOver: Bool { Signup.mustStartOver(errorCode) }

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
    guard let at = steps.firstIndex(of: step), at + 1 < steps.count else { return false }
    step = steps[at + 1]
    Haptic.select()
    return true
  }

  /// Goes back one step. False at the first one: the caller leaves the flow.
  @discardableResult
  public func back() -> Bool {
    guard !busy else { return true }
    errorCode = nil
    guard let at = steps.firstIndex(of: step), at > 0 else { return false }
    step = steps[at - 1]
    return true
  }

  /// Creates the account. True when it exists and the person is signed in.
  public func finish(whatsapp: Bool) async -> Bool {
    guard !busy else { return false }
    // The same checks as each step, so a bad answer never costs a round trip.
    for s in steps {
      if let code = Signup.problem(s, answers, today: today) {
        fail(code)
        return false
      }
    }
    busy = true
    errorCode = nil
    defer { busy = false }
    do {
      try await service.signup(Signup.body(answers, lang: lang, whatsapp: whatsapp, method: method))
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
    // Only to a step this sign-up has: a proved phone has no cell or email step to go back to.
    if let owner = Signup.step(forError: code), steps.contains(owner) { step = owner }
    errorCode = code
    Haptic.error()
  }
}
