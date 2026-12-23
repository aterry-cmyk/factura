import Foundation
import Observation

// Who is signed in and where the app should be: the one piece of state every screen shares.

@MainActor
@Observable
public final class AppModel {
  public enum Phase: Equatable {
    /// Finding out whether there's a session.
    case loading
    case signedOut
    /// Signed in, but the business questions aren't answered yet.
    case setup
    case ready
    /// The server couldn't be reached at launch.
    case offline
  }

  public let service: LoroService
  public private(set) var phase: Phase = .loading
  public private(set) var me: Me?
  /// The language before anyone signs in (their pick on the welcome screen); the account's after.
  public var lang: Lang {
    didSet { UserDefaults.standard.set(lang.rawValue, forKey: "loro.lang") }
  }

  public init(service: LoroService, me: Me? = nil) {
    self.service = service
    self.me = me
    let saved = UserDefaults.standard.string(forKey: "loro.lang").flatMap(Lang.init(rawValue:))
    let device = Locale.preferredLanguages.first?.hasPrefix("en") == true ? Lang.en : Lang.es
    self.lang = me?.lang ?? saved ?? device
    if let me { phase = me.settings.onboarded ? .ready : .setup }
  }

  public var words: Words { Words(lang) }

  /// Asks the server who this is and goes to the right place. Call at launch and after signing in.
  public func refresh() async {
    do {
      let me = try await service.me()
      self.me = me
      lang = me.lang
      phase = me.settings.onboarded ? .ready : .setup
    } catch let e as APIError where e.signedOut || e.status == 401 {
      me = nil
      phase = .signedOut
    } catch {
      // Keep what's on screen if we already know who it is; otherwise say we couldn't connect.
      if me == nil { phase = .offline }
    }
  }

  public func signOut() async {
    try? await service.logout()
    me = nil
    phase = .signedOut
  }

  /// Any screen can pass a failed call here: an ended session sends the app back to sign-in.
  @discardableResult
  public func handle(_ error: Error) -> String {
    if let e = error as? APIError, e.signedOut {
      me = nil
      phase = .signedOut
    }
    return words.error(error)
  }

  /// Applies a change the app just saved, without another round trip.
  public func update(_ change: (inout Me) -> Void) {
    guard var m = me else { return }
    change(&m)
    me = m
    lang = m.lang
    if phase == .setup, m.settings.onboarded { phase = .ready }
  }
}
