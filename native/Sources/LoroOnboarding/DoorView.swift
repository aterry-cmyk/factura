import LoroKit
import SwiftUI

// The first screen, signed out: the moving collage of Loro and what he does, one line that says it
// all, and the ways in. Apple (on an iPhone), a phone number, or email. The same buttons sign
// someone in or start their account, so nobody has to know which one they need.

public struct DoorView: View {
  @Binding var lang: Lang
  let service: LoroService
  let frozenAt: Double?
  /// Whether "Continue with Apple" is offered: on an iPhone, and in the review pictures.
  let showsApple: Bool
  let onPhone: () -> Void
  let onEmail: () -> Void
  let onApple: (AppleCheck) -> Void
  @State private var shown = false
  @State private var appleBusy: Bool
  @State private var errorCode: String?
  @State private var showPrivacy = false
  @Environment(\.colorScheme) private var scheme

  /// `onApple` gets the server's answer once Apple has vouched for the person: signed in (the caller
  /// refreshes the app) or new (the sign-up questions, with the proof). `onPhone` and `onEmail` open
  /// those two doors.
  public init(lang: Binding<Lang>, service: LoroService, frozenAt: Double? = nil, showsApple: Bool = DoorView.appleByDefault, appleBusy: Bool = false, errorCode: String? = nil, onPhone: @escaping () -> Void, onEmail: @escaping () -> Void, onApple: @escaping (AppleCheck) -> Void) {
    self._lang = lang; self.service = service; self.frozenAt = frozenAt; self.showsApple = showsApple
    self.onPhone = onPhone; self.onEmail = onEmail; self.onApple = onApple
    self._appleBusy = State(initialValue: appleBusy); self._errorCode = State(initialValue: errorCode)
  }

  /// Apple's button belongs on Apple's phones only.
  public static var appleByDefault: Bool {
    #if os(iOS)
    true
    #else
    false
    #endif
  }

  public var body: some View {
    let w = Words(lang)
    let arrived = shown || frozenAt != nil
    ZStack {
      Palette.page.ignoresSafeArea()
      // The one place the height is needed: a short phone gets a smaller headline, not a cut-off button.
      GeometryReader { geo in
        let compact = geo.size.height < 620
        VStack(spacing: 0) {
          // No tiles behind the clock: its colour is fixed, and a dark tile would hide it.
          Collage(lang: lang, frozenAt: frozenAt, topClear: geo.safeAreaInsets.top)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            // The fade runs on behind the headline, so the tiles melt into the words.
            .padding(.bottom, -Space.xl)
            .ignoresSafeArea(edges: .top)
          VStack(spacing: compact ? Space.sm : Space.md) {
            VStack(spacing: -Space.xs) {
              Text(w("Tú hablas,", "You talk,")).loroText(compact ? .title : .display)
              Text(w("Loro factura.", "Loro invoices.")).loroText(compact ? .title : .display, color: sunLine)
            }
            .multilineTextAlignment(.center)
            .lineLimit(1).minimumScaleFactor(0.7)
            .accessibilityElement(children: .combine)
            .accessibilityAddTraits(.isHeader)
            .arrives(0, shown: arrived)
            VStack(spacing: Space.sm) {
              if let errorCode { ErrorNote(w.message(for: errorCode)) }
              if showsApple { apple }
              LoroButton(w("Continuar con teléfono", "Continue with phone"), action: onPhone)
                .disabled(appleBusy)
              // The quiet way in and the legal line: each a full tap tall, so they need no gap between.
              VStack(spacing: 0) {
                Button(action: onEmail) {
                  Text(w("Continuar con correo", "Continue with email"))
                    .loroText(.bodyStrong)
                    .frame(maxWidth: .infinity, minHeight: Size.tap)
                    .contentShape(Rectangle())
                }
                .buttonStyle(PressScale())
                .disabled(appleBusy)
                legal(w)
              }
            }
            .arrives(1, shown: arrived)
          }
          .padding(.horizontal, Space.screen)
          .frame(maxWidth: Size.column)
          // The words and buttons take the room they need; the collage gets what is left. (Left to
          // share the height, the stack squeezes the buttons' tap areas and they crowd together.)
          .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity)
      }
    }
    .overlay(alignment: .topTrailing) { languages.arrives(0, shown: arrived) }
    .onAppear { shown = true }
    .motion(Motion.quick, value: lang)
    .motion(Motion.quick, value: errorCode)
    .sheet(isPresented: $showPrivacy) { PrivacySheet(service: service, lang: lang) { showPrivacy = false } }
  }

  /// The second line of the headline, in Loro's yellow. On the light page the plain yellow is too
  /// pale to read, so it takes the deeper yellow the buttons rest on.
  private var sunLine: Color { scheme == .dark ? Palette.sun : Palette.sunDeep }

  /// Español / English, small, in the corner: it changes this screen and everything after it.
  /// The two choices float on their own piece of page, so they read over whatever tile is passing.
  private var languages: some View {
    HStack(spacing: 0) {
      ForEach(Lang.allCases, id: \.self) { l in
        Chip(l == .es ? "Español" : "English", on: lang == l) { lang = l }
      }
    }
    .padding(.horizontal, Space.xxs)
    .background(Capsule().fill(Palette.page))
    .overlay(Capsule().strokeBorder(Palette.line, lineWidth: 1))
    .elevation(.float)
    .padding(.horizontal, Space.sm)
    .padding(.top, Space.xxs)
  }

  @ViewBuilder private var apple: some View {
    ZStack {
      #if os(iOS)
      if frozenAt == nil {
        AppleSignInButton(onToken: appleToken, onFailure: { code in fail(code) })
      } else {
        AppleButtonLookalike(lang: lang)
      }
      #else
      AppleButtonLookalike(lang: lang)
      #endif
      if appleBusy {
        // Apple said yes; Loro's server is checking the token.
        RoundedRectangle(cornerRadius: Radius.lg, style: .continuous).fill(Palette.page.opacity(0.75))
        ProgressView().tint(Palette.sunDeep)
      }
    }
    .frame(height: Size.buttonLarge)
    .allowsHitTesting(!appleBusy)
  }

  /// One line, the whole of it tappable: it opens the privacy page.
  private func legal(_ w: Words) -> some View {
    Button {
      showPrivacy = true
    } label: {
      (Text(w("Al continuar aceptas nuestra ", "By continuing you accept our "))
        + Text(w("Política de privacidad", "Privacy Policy")).underline().foregroundStyle(Palette.ink)
        + Text("."))
        .loroText(.caption, color: Palette.muted)
        .multilineTextAlignment(.center)
        .fixedSize(horizontal: false, vertical: true)
        .frame(maxWidth: .infinity, minHeight: Size.tap)
        .contentShape(Rectangle())
    }
    .buttonStyle(PressScale(0.98))
  }

  /// Apple vouched for the person: ask Loro's server who that is.
  private func appleToken(_ token: String, _ nonce: String, _ name: String?) {
    guard !appleBusy else { return }
    appleBusy = true
    errorCode = nil
    Task {
      do {
        let result = try await service.appleSignIn(identityToken: token, nonce: nonce, name: name)
        appleBusy = false
        Haptic.success()
        onApple(result)
      } catch {
        appleBusy = false
        fail((error as? APIError)?.code ?? "failed")
      }
    }
  }

  private func fail(_ code: String) {
    errorCode = code
    Haptic.error()
  }
}

/// The privacy page from Loro's site, in a sheet with a way to close it.
struct PrivacySheet: View {
  let service: LoroService
  let lang: Lang
  let close: () -> Void
  var body: some View {
    let w = Words(lang)
    Screen {
      VStack(spacing: 0) {
        HStack(spacing: Space.xs) {
          Text(w("Privacidad", "Privacy")).loroText(.title).lineLimit(1).minimumScaleFactor(0.7)
            .accessibilityAddTraits(.isHeader)
          Spacer(minLength: Space.xs)
          IconButton("xmark", label: w("Cerrar", "Close"), action: close)
        }
        .padding(.horizontal, Space.screen)
        .padding(.vertical, Space.sm)
        Rectangle().fill(Palette.line).frame(height: 1)
        WebPage(path: DoorLinks.privacy(lang), web: service.web, lang: lang)
      }
    }
  }
}

public enum DoorLinks {
  /// The privacy page on Loro's own server, in the person's language (app/privacy/page.tsx).
  public static func privacy(_ lang: Lang) -> String { lang == .es ? "/privacy" : "/privacy?lang=en" }
}
