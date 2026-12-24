import LoroCreate
import LoroDocs
import LoroKit
import LoroOnboarding
import SwiftUI
#if os(iOS)
import UIKit
#endif

// The app itself: which screen shows when. Nothing here draws much; it decides and connects.

/// What the iPhone app shows. Made by the app's entry point with no arguments.
public struct LoroRootView: View {
  @State private var app: AppModel
  private let demo: String?

  public init() {
    LoroFonts.register()
    let args = ProcessInfo.processInfo.arguments
    // `-LoroScreen <name>` shows one screen with sample data: how the GitHub build takes its pictures.
    if let i = args.firstIndex(of: "-LoroScreen"), i + 1 < args.count {
      demo = args[i + 1]
      _app = State(initialValue: AppModel(service: SampleService(), me: Sample.me))
    } else {
      demo = nil
      var base = URL(string: "https://factura-eight.vercel.app")!
      // `-LoroBase <url>` points the app at another copy of the server (the demo, a test).
      if let i = args.firstIndex(of: "-LoroBase"), i + 1 < args.count, let u = URL(string: args[i + 1]) { base = u }
      _app = State(initialValue: AppModel(service: LoroAPI(base: base)))
    }
  }

  public var body: some View {
    Group {
      if let demo {
        DemoScreen(name: demo, app: app)
      } else {
        RootView(app: app)
      }
    }
    .tint(Palette.green)
  }
}

/// Signed out, setting up, or in: one of three worlds, crossfading between them.
public struct RootView: View {
  let app: AppModel
  @State private var started = false
  /// True while the business questions are on screen, so finishing them isn't cut short when the
  /// server marks the account ready at the save step.
  @State private var inSetup = false

  public init(app: AppModel) { self.app = app }

  public var body: some View {
    ZStack {
      Palette.page.ignoresSafeArea()
      switch app.phase {
      case .loading:
        Splash().transition(.opacity)
      case .offline:
        Offline(lang: app.lang) { Task { await app.refresh() } }.transition(.opacity)
      case .signedOut:
        SignedOutView(app: app).transition(.opacity)
      case .setup:
        setup
      case .ready:
        if inSetup { setup } else { MainView(app: app).transition(.opacity) }
      }
    }
    .motion(Motion.move, value: app.phase)
    .motion(Motion.move, value: inSetup)
    .task {
      guard !started else { return }
      started = true
      await app.refresh()
    }
  }

  private var setup: some View {
    SetupFlow(app: app) {
      inSetup = false
      Task { await app.refresh() }
    }
    .onAppear { inSetup = true }
    .transition(.opacity)
  }
}

/// Loro breathing while the app finds out who's here.
struct Splash: View {
  var body: some View {
    Screen {
      VStack(spacing: Space.lg) {
        Mascot(.idle, size: 150)
        ProgressView().tint(Palette.sunDeep)
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
  }
}

/// The server couldn't be reached at launch.
struct Offline: View {
  let lang: Lang
  let retry: () -> Void
  var body: some View {
    let w = Words(lang)
    Screen {
      VStack(spacing: Space.lg) {
        Spacer()
        Mascot(.sorry, size: 150)
        VStack(spacing: Space.xs) {
          Text(w("No hay conexión", "No connection")).loroText(.title).multilineTextAlignment(.center)
          Text(w("Revisa tu internet e intenta otra vez.", "Check your internet and try again."))
            .loroText(.body, color: Palette.muted).multilineTextAlignment(.center)
        }
        Spacer()
        LoroButton(w("Intentar otra vez", "Try again"), action: retry)
      }
      .padding(.horizontal, Space.screen)
      .padding(.bottom, Space.md)
    }
  }
}

/// Welcome, sign in, forgot password, sign up.
struct SignedOutView: View {
  let app: AppModel
  enum Place: Hashable { case intro, welcome, signIn, forgot(String), signUp }
  @State private var place: Place
  @State private var forward = true

  init(app: AppModel) {
    self.app = app
    // The story plays the first time on this phone, unless the phone asks for less motion.
    #if os(iOS)
    let calm = UIAccessibility.isReduceMotionEnabled
    #else
    let calm = false
    #endif
    _place = State(initialValue: IntroStory.seen || calm ? .welcome : .intro)
  }

  var body: some View {
    ZStack {
      switch place {
      case .intro:
        IntroStoryView(lang: app.lang) { go(.welcome) }
          .transition(.opacity)
      case .welcome:
        WelcomeView(lang: Binding(get: { app.lang }, set: { app.lang = $0 }), start: { go(.signUp) }, signIn: { go(.signIn) })
          .transition(forward ? .stepBack : .step)
      case .signIn:
        SignInView(app: app, onSignedIn: { Task { await app.refresh() } }, onForgot: { go(.forgot($0)) }, onCreateAccount: { go(.signUp) }, onBack: { go(.welcome, back: true) })
          .transition(forward ? .step : .stepBack)
      case .forgot(let email):
        ForgotPasswordView(app: app, email: email, onBack: { go(.signIn, back: true) })
          .transition(.step)
      case .signUp:
        SignupFlow(service: app.service, lang: app.lang, onDone: { Task { await app.refresh() } }, onBack: { go(.welcome, back: true) }, onSignIn: { go(.signIn) })
          .transition(forward ? .step : .stepBack)
      }
    }
    .motion(Motion.move, value: place)
  }

  private func go(_ to: Place, back: Bool = false) {
    forward = !back
    place = to
  }
}
