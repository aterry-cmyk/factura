import Foundation
import LoroKit
import Observation
import UserNotifications
#if os(iOS)
import UIKit
#endif

// Notifications: asking permission, handing the phone's token to the server, and opening the right
// place when one is tapped. The app delegate (App/Sources) passes Apple's callbacks in here.

@MainActor
@Observable
public final class PushCenter {
  public static let shared = PushCenter()

  /// The phone's token as hex, once Apple has given one.
  public private(set) var token: String?
  /// The web path a tapped notification points at ("/documents/<id>"); the root view opens it and clears it.
  public var openPath: String?
  private var service: LoroService?
  private var sentToken: String?

  /// Call when someone is signed in: asks once for permission, then registers with Apple.
  public func start(service: LoroService) {
    self.service = service
    // Notifications need a real app around them (the picture tool on the Mac isn't one).
    guard Bundle.main.bundleIdentifier != nil else { return }
    Task {
      let center = UNUserNotificationCenter.current()
      let settings = await center.notificationSettings()
      var allowed = settings.authorizationStatus == .authorized || settings.authorizationStatus == .provisional
      if settings.authorizationStatus == .notDetermined {
        allowed = (try? await center.requestAuthorization(options: [.alert, .sound, .badge])) ?? false
      }
      guard allowed else { return }
      #if os(iOS)
      UIApplication.shared.registerForRemoteNotifications()
      #endif
      await send()
    }
  }

  /// From the app delegate: Apple's token for this phone.
  public func deviceToken(_ hex: String) {
    token = hex
    Task { await send() }
  }

  /// From the app delegate: a notification was tapped.
  public func opened(path: String) {
    openPath = path
  }

  /// Before signing out: this phone stops getting that account's notices.
  public func stop() async {
    if let token, let service { try? await service.unregisterPush(token: token) }
    sentToken = nil
    service = nil
  }

  private func send() async {
    guard let token, let service, sentToken != token else { return }
    if (try? await service.registerPush(token: token)) != nil { sentToken = token }
  }
}

/// A web path from a notification or a link, as a place in the app.
public enum AppLink: Equatable {
  case document(String)
  case documents
  /// Writing to the Loro team: where "Loro te respondió" lands.
  case support
  case web(String)

  public init(path: String) {
    let clean = path.split(separator: "?").first.map(String.init) ?? path
    let parts = clean.split(separator: "/").map(String.init)
    if parts.count == 2, parts[0] == "documents", parts[1].count >= 8 {
      self = .document(parts[1])
    } else if parts == ["documents"] {
      self = .documents
    } else if parts == ["support"] {
      // The server's notification for an answered ticket points at the website's /support; in the
      // app that is the Soporte screen, where the answer is.
      self = .support
    } else {
      self = .web(clean.hasPrefix("/") ? clean : "/" + clean)
    }
  }
}
