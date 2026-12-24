import Foundation
import LoroKit
import Observation

/// The state of the business questions after the first sign-in.
@MainActor
@Observable
public final class SetupModel {
  public enum Asked: Equatable, Sendable { case busy, sent, failed }

  public let service: LoroService
  public var answers: SetupAnswers {
    didSet { if answers != oldValue { serverErrors = [] } }
  }
  public private(set) var step: SetupStep
  /// Saving the answers (step 6).
  public private(set) var busy: Bool
  /// Steps where Next was pressed with something missing: their problems show until fixed.
  public private(set) var attempted: Set<SetupStep>
  /// What the server refused, as sentences, shown on the step it sent the person back to.
  public private(set) var serverErrors: [String]
  /// The logo just uploaded, to show it.
  public private(set) var logo: Data?
  /// The account already had a logo before this.
  public let hadLogo: Bool
  public private(set) var logoBusy: Bool
  public private(set) var logoError: String?
  /// The help asked for, by kind ("website", "ein").
  public private(set) var asked: [String: Asked]
  /// The "¿Cuánto cobras?" step: the common jobs, what he typed, saving them.
  public let prices: SetupPricesModel
  /// Called with any failed call, so the app can notice an ended session.
  public var onError: ((Error) -> Void)? {
    didSet { prices.onError = onError }
  }

  /// Starts from what the account already has.
  public convenience init(service: LoroService, settings: Settings, ownerName: String, lang: Lang? = nil, step: SetupStep = .hello) {
    self.init(service: service, answers: SetupAnswers(settings: settings, ownerName: ownerName, lang: lang), hadLogo: settings.hasLogo, step: step)
  }

  /// Starts at any step in any state, so each screen can be drawn and checked on its own.
  public init(service: LoroService, answers: SetupAnswers, hadLogo: Bool = false, step: SetupStep = .hello, busy: Bool = false, attempted: Set<SetupStep> = [], serverErrors: [String] = [], logo: Data? = nil, logoBusy: Bool = false, logoError: String? = nil, asked: [String: Asked] = [:], prices: SetupPricesModel? = nil) {
    self.service = service; self.answers = answers; self.hadLogo = hadLogo; self.step = step; self.busy = busy; self.attempted = attempted
    self.serverErrors = serverErrors; self.logo = logo; self.logoBusy = logoBusy; self.logoError = logoError; self.asked = asked
    self.prices = prices ?? SetupPricesModel(service: service)
  }

  public var lang: Lang { answers.lang }
  public var words: Words { Words(answers.lang) }
  /// 1…7 for the progress bar (the prices step doesn't count; the help offer stays at 7).
  public var number: Int { step.progress }
  public var hasLogo: Bool { logo != nil || hadLogo }
  public var offers: Setup.Offers { Setup.offers(answers) }

  /// What the step being shown still needs, once Next has been tried on it.
  public func issues(on step: SetupStep) -> [SetupIssue] {
    attempted.contains(step) ? Setup.issues(step, answers) : []
  }
  public func has(_ issue: SetupIssue, on step: SetupStep) -> Bool { issues(on: step).contains(issue) }
  public func message(_ issue: SetupIssue, on step: SetupStep) -> String? {
    has(issue, on: step) ? issue.message(lang) : nil
  }
  public var hasAnswer: Bool { Setup.hasAnswer(step, answers) }

  /// How Loro looks on a step.
  public func mood(for step: SetupStep) -> LoroMood {
    if step == self.step {
      if busy || logoBusy { return .thinking }
      if !serverErrors.isEmpty || logoError != nil { return .sorry }
      if step == .prices {
        if prices.busy { return .thinking }
        if prices.saveError != nil || prices.readError != nil { return .sorry }
      }
    }
    switch step {
    case .hello: return .hello
    case .business: return .attentive
    case .registered: return .curious
    case .contact: return .attentive
    case .place: return .curious
    case .payment: return .excited
    case .voice: return .talking(level: 0.4)
    case .prices: return .curious
    // Attentive, not curious: the prices step before it already is.
    case .logo: return logo != nil ? .excited : .attentive
    case .help: return .hello
    case .done: return .celebrating
    }
  }

  // MARK: Moving

  /// The Next of every step: checks the step, saves at step 6, and moves on.
  public func next() async {
    guard !busy, !logoBusy, !prices.saving else { return }
    let missing = Setup.issues(step, answers)
    if !missing.isEmpty {
      attempted.insert(step)
      Haptic.warning()
      return
    }
    switch step {
    case .voice: await save()
    case .prices:
      // Saves what he filled in; with nothing filled in it just moves on.
      if await prices.save(lang: lang) { go(.logo) } else { Haptic.error() }
    case .logo: go(Setup.afterLogo(answers))
    case .help: go(.done)
    case .done: break
    default:
      if let after = SetupStep(rawValue: step.rawValue + 1) { go(after) }
    }
  }

  /// "Saltar" on the prices step: on to the logo, saving nothing.
  public func skipPrices() {
    guard step == .prices, !prices.saving else { return }
    go(.logo)
  }

  public func back() {
    guard !busy, !logoBusy, !prices.saving, let before = Setup.previous(step) else { return }
    serverErrors = []
    step = before
  }

  private func go(_ to: SetupStep) {
    serverErrors = []
    step = to
    if to == .done { Haptic.success() } else { Haptic.select() }
  }

  // MARK: Ways to get paid

  public func toggle(_ kind: PayKind) {
    answers.setOn(kind, !answers.isOn(kind))
  }

  // MARK: Saving

  /// Sends every answer at once. On a refusal, goes to the first step with a problem and says what.
  public func save() async {
    guard !busy else { return }
    // Every step's own check first, so a slip never costs a round trip.
    for s in SetupStep.allCases where s.rawValue <= SetupStep.lastQuestion.rawValue {
      if !Setup.issues(s, answers).isEmpty {
        attempted.insert(s)
        step = s
        Haptic.warning()
        return
      }
    }
    busy = true
    serverErrors = []
    defer { busy = false }
    do {
      try await service.setup(Setup.body(answers))
      Haptic.success()
      step = .prices
    } catch {
      onError?(error)
      let api = error as? APIError
      if let api, api.code == "invalid", !api.errors.isEmpty {
        if let first = Setup.firstStep(ofErrors: api.errors) { step = first }
        serverErrors = api.errors.map { Setup.errorText($0, lang: lang) }
      } else if let api, api.status != 400, api.code != "save_failed" {
        // No connection, not the owner, signed out: say that, not "check your details".
        serverErrors = [words.error(api)]
      } else {
        serverErrors = [words("No se pudo guardar. Revisa tus datos e intenta otra vez.", "Couldn't save. Check your details and try again.")]
      }
      Haptic.error()
    }
  }

  // MARK: Logo

  /// Checks a picked picture, makes it fit the server's rules when it can, and uploads it.
  public func uploadLogo(_ picked: Data) async {
    guard !logoBusy else { return }
    logoError = nil
    let file: (data: Data, mime: String)
    switch LogoFile.prepare(picked) {
    case .success(let f): file = f
    case .failure(let problem):
      logoError = problem.message(lang)
      Haptic.warning()
      return
    }
    logoBusy = true
    defer { logoBusy = false }
    do {
      try await service.uploadLogo(file.data, mime: file.mime)
      logo = file.data
      Haptic.success()
    } catch {
      onError?(error)
      switch (error as? APIError)?.code {
      case "too_big": logoError = LogoFile.Problem.tooBig.message(lang)
      case "bad_type": logoError = LogoFile.Problem.badType.message(lang)
      case "offline", "owner_only": logoError = words.error(error)
      default: logoError = words("No se pudo subir. Intenta otra vez.", "Couldn't upload it. Try again.")
      }
      Haptic.error()
    }
  }

  /// The picture couldn't be read from the photo library at all.
  public func logoUnreadable() {
    logoError = LogoFile.Problem.badType.message(lang)
    Haptic.warning()
  }

  // MARK: The Loro team's help

  /// Asks the Loro team to call about a website or the EIN. `wants` is "website" or "ein".
  public func askHelp(_ wants: String) async {
    guard asked[wants] != .busy, asked[wants] != .sent else { return }
    asked[wants] = .busy
    do {
      try await service.businessHelp(wants: wants)
      asked[wants] = .sent
      Haptic.success()
    } catch {
      onError?(error)
      asked[wants] = .failed
      Haptic.error()
    }
  }
}
