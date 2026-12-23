import LoroRoot
import SwiftUI
import UIKit
import UserNotifications

// The iPhone app: a thin shell around the Swift package. Built by Xcode on GitHub.

@main
struct LoroAIApp: App {
  @UIApplicationDelegateAdaptor(AppDelegate.self) private var delegate

  var body: some Scene {
    WindowGroup {
      LoroRootView()
        .onOpenURL { url in
          // loroai://open/<path> opens that place in the app.
          guard url.scheme == "loroai" else { return }
          let path = url.path.isEmpty ? "/" : url.path
          PushCenter.shared.opened(path: path)
        }
    }
  }
}

final class AppDelegate: NSObject, UIApplicationDelegate, UNUserNotificationCenterDelegate {
  func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
    UNUserNotificationCenter.current().delegate = self
    return true
  }

  func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
    let hex = deviceToken.map { String(format: "%02x", $0) }.joined()
    Task { @MainActor in PushCenter.shared.deviceToken(hex) }
  }

  func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {}

  // A notification that arrives while the app is open still shows.
  func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions {
    [.banner, .sound, .list]
  }

  // Tapping one opens the place it points at.
  func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse) async {
    guard let path = response.notification.request.content.userInfo["url"] as? String else { return }
    await MainActor.run { PushCenter.shared.opened(path: path) }
  }
}
