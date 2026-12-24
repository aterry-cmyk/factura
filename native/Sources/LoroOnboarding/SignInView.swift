import LoroKit
import SwiftUI

// Coming back: email and password, with the way to a new password and to a new account.

/// A number proved with a code that an account has on file but never proved: signing in once with
/// that account's email connects the number, so from then on the phone alone signs in.
public struct PhoneLink: Hashable, Sendable {
  public let proof: String
  /// "j•••@gmail.com": enough to recognise the account, not enough to give it away.
  public let hint: String
  public init(proof: String, hint: String) { self.proof = proof; self.hint = hint }

  /// The sentence above the form.
  public func sentence(_ w: Words) -> String {
    let which = hint.isEmpty ? "" : " (\(hint))"
    return w("Ya tienes una cuenta con este número. Entra una vez con tu correo\(which) y conectamos tu teléfono.", "You already have an account with this number. Sign in once with your email\(which) and we'll connect your phone.")
  }
}

public struct SignInView: View {
  let service: LoroService
  let lang: Lang
  /// Set when he got here from a phone code: the sign-in also connects that number.
  let link: PhoneLink?
  let frozenAt: Double?
  let onSignedIn: () -> Void
  let onForgot: (String) -> Void
  let onCreateAccount: () -> Void
  let onBack: () -> Void
  @State private var email: String
  @State private var password: String
  @State private var errorCode: String?
  @State private var busy: Bool

  /// `onSignedIn` runs once the server has accepted the password: the caller refreshes the app
  /// (`await app.refresh()`). `onForgot` gets the email typed so far.
  public init(service: LoroService, lang: Lang, link: PhoneLink? = nil, email: String = "", password: String = "", errorCode: String? = nil, busy: Bool = false, frozenAt: Double? = nil, onSignedIn: @escaping () -> Void, onForgot: @escaping (String) -> Void, onCreateAccount: @escaping () -> Void, onBack: @escaping () -> Void) {
    self.service = service; self.lang = lang; self.link = link; self.frozenAt = frozenAt
    self.onSignedIn = onSignedIn; self.onForgot = onForgot; self.onCreateAccount = onCreateAccount; self.onBack = onBack
    self._email = State(initialValue: email); self._password = State(initialValue: password)
    self._errorCode = State(initialValue: errorCode); self._busy = State(initialValue: busy)
  }

  /// The same screen from the app's shared state.
  @MainActor
  public init(app: AppModel, link: PhoneLink? = nil, frozenAt: Double? = nil, onSignedIn: @escaping () -> Void, onForgot: @escaping (String) -> Void, onCreateAccount: @escaping () -> Void, onBack: @escaping () -> Void) {
    self.init(service: app.service, lang: app.lang, link: link, frozenAt: frozenAt, onSignedIn: onSignedIn, onForgot: onForgot, onCreateAccount: onCreateAccount, onBack: onBack)
  }

  private var ready: Bool { !email.trimmingCharacters(in: .whitespaces).isEmpty && !password.isEmpty }
  private var mood: LoroMood { busy ? .thinking : errorCode != nil ? .sorry : .attentive }

  public var body: some View {
    let w = Words(lang)
    Screen {
      VStack(spacing: 0) {
        BackBar(label: w("Atrás", "Back"), action: onBack)
        ScrollView {
          VStack(alignment: .leading, spacing: Space.lg) {
            if let link {
              // The sentence is the reason he's on this screen, so it stays on a short phone too.
              AuthHeader(mood: mood, title: w("¡Hola de nuevo!", "Welcome back!"), text: link.sentence(w), keepsText: true, frozenAt: frozenAt)
            } else {
              AuthHeader(mood: mood, title: w("¡Hola de nuevo!", "Welcome back!"), text: w("Entra para hacer tus facturas con la voz.", "Sign in to make your invoices by voice."), keepsText: false, frozenAt: frozenAt)
            }
            VStack(alignment: .leading, spacing: Space.md) {
              LoroField(w("Tu email", "Your email"), text: $email, placeholder: w("tu@correo.com", "you@email.com"), kind: .email)
              LoroField(w("Contraseña", "Password"), text: $password, kind: .password, onSubmit: signIn)
              // Right under the fields, so it's in view on the shortest phone too.
              if let errorCode { ErrorNote(w.message(for: errorCode)) }
            }
            VStack(spacing: Space.xxs) {
              Button(w("¿Olvidaste tu contraseña?", "Forgot your password?")) { onForgot(email.trimmingCharacters(in: .whitespaces)) }
                .buttonStyle(.loro(.quiet, size: .compact, fill: false))
              // Someone connecting a number already has an account: no "create one" here.
              if link == nil {
                ViewThatFits(in: .horizontal) {
                  HStack(spacing: Space.xs) {
                    Text(w("¿Todavía no tienes cuenta?", "Don't have an account yet?")).loroText(.support, color: Palette.muted).lineLimit(1).fixedSize()
                    createButton(w)
                  }
                  VStack(spacing: 0) {
                    Text(w("¿Todavía no tienes cuenta?", "Don't have an account yet?")).loroText(.support, color: Palette.muted)
                    createButton(w)
                  }
                }
              }
            }
            .frame(maxWidth: .infinity)
          }
          .padding(.horizontal, Space.screen)
          .padding(.top, Space.xs)
          .padding(.bottom, Space.xl)
          .frame(maxWidth: .infinity, alignment: .leading)
        }
        .scrollBounceBehavior(.basedOnSize)
      }
      .safeAreaInset(edge: .bottom, spacing: 0) {
        LoroButton(busy ? w("Entrando…", "Signing in…") : w("Entrar", "Sign in"), busy: busy, action: signIn)
          .disabled(!ready)
          .padding(.horizontal, Space.screen)
          .padding(.vertical, Space.sm)
          .background(Palette.page)
      }
    }
    .motion(Motion.quick, value: errorCode)
    .onChange(of: email) { errorCode = nil }
    .onChange(of: password) { errorCode = nil }
  }

  private func createButton(_ w: Words) -> some View {
    LoroButton(w("Crear cuenta", "Create account"), kind: .quiet, size: .compact, fill: false, action: onCreateAccount)
  }

  private func signIn() {
    guard ready, !busy else { return }
    busy = true
    errorCode = nil
    Task {
      do {
        // With a proved number the same sign-in also connects it; without one, nothing changes.
        if let link {
          try await service.login(email: email, password: password, phoneProof: link.proof)
        } else {
          try await service.login(email: email, password: password)
        }
        busy = false
        Haptic.success()
        onSignedIn()
      } catch {
        busy = false
        // 500 login_failed and anything unknown read as "something failed on our side".
        errorCode = (error as? APIError)?.code ?? "failed"
        Haptic.error()
      }
    }
  }
}

/// Loro small at the top of a signed-out screen, with its one big line and a few words.
struct AuthHeader: View {
  let mood: LoroMood
  let title: String
  var style: TypeStyle = .display
  let text: String
  /// The words under the line can go on a short screen when they only set the mood.
  var keepsText = true
  let frozenAt: Double?
  @Environment(\.compact) private var compact
  var body: some View {
    VStack(alignment: .leading, spacing: Space.sm) {
      if compact {
        // A short screen (or the keyboard is up): Loro sits beside the line instead of above it.
        HStack(alignment: .center, spacing: Space.sm) {
          MascotBadge(mood, diameter: 60, frozenAt: frozenAt)
          heading
        }
      } else {
        MascotBadge(mood, diameter: 96, frozenAt: frozenAt)
        heading
      }
      if keepsText || !compact {
        Text(text).loroText(.body, color: Palette.muted).fixedSize(horizontal: false, vertical: true)
      }
    }
  }
  private var heading: some View {
    Text(title).loroText(compact ? .title : style).fixedSize(horizontal: false, vertical: true)
      .accessibilityAddTraits(.isHeader)
  }
}

// MARK: Forgot password

public struct ForgotPasswordView: View {
  let service: LoroService
  let lang: Lang
  let frozenAt: Double?
  let onBack: () -> Void
  @State private var email: String
  @State private var sent: Bool
  @State private var errorCode: String?
  @State private var busy = false

  /// `email` starts with what was typed on the sign-in screen. `onBack` returns there.
  public init(service: LoroService, lang: Lang, email: String = "", sent: Bool = false, errorCode: String? = nil, frozenAt: Double? = nil, onBack: @escaping () -> Void) {
    self.service = service; self.lang = lang; self.frozenAt = frozenAt; self.onBack = onBack
    self._email = State(initialValue: email); self._sent = State(initialValue: sent); self._errorCode = State(initialValue: errorCode)
  }

  @MainActor
  public init(app: AppModel, email: String = "", frozenAt: Double? = nil, onBack: @escaping () -> Void) {
    self.init(service: app.service, lang: app.lang, email: email, frozenAt: frozenAt, onBack: onBack)
  }

  private var fieldError: String? { errorCode == "invalid_email" ? Words(lang).message(for: "invalid_email") : nil }
  private var note: String? {
    guard let errorCode, errorCode != "invalid_email" else { return nil }
    return Words(lang).message(for: errorCode)
  }
  private var mood: LoroMood { busy ? .thinking : sent ? .excited : errorCode != nil ? .sorry : .curious }

  public var body: some View {
    let w = Words(lang)
    Screen {
      VStack(spacing: 0) {
        BackBar(label: w("Atrás", "Back"), action: onBack)
        ScrollView {
          VStack(alignment: .leading, spacing: Space.lg) {
            AuthHeader(
              mood: mood,
              title: w("¿Olvidaste tu contraseña?", "Forgot your password?"),
              style: .title,
              text: sent
                ? w("Listo. Si ese email tiene cuenta en Loro, te llegó un enlace. Revisa también el correo no deseado. Dura 48 horas.", "Done. If that email has a Loro account, a link is on its way. Check your spam folder too. It lasts 48 hours.")
                : w("Escribe el email con el que entras y te mandamos un enlace para poner una contraseña nueva.", "Type the email you sign in with and we'll send you a link to set a new password."),
              frozenAt: frozenAt)
            if sent {
              Card(.soft) {
                HStack(spacing: Space.sm) {
                  Image(systemName: "envelope.badge")
                    .font(.system(size: Size.icon, weight: .semibold))
                    .foregroundStyle(Palette.green)
                  Text(email).loroText(.bodyStrong).lineLimit(1).minimumScaleFactor(0.7)
                }
              }
              .transition(.rise)
            } else {
              LoroField(w("Tu email", "Your email"), text: $email, placeholder: w("tu@correo.com", "you@email.com"), kind: .email, error: fieldError, onSubmit: send)
              if let note { ErrorNote(note) }
            }
          }
          .padding(.horizontal, Space.screen)
          .padding(.top, Space.xs)
          .padding(.bottom, Space.xl)
          .frame(maxWidth: .infinity, alignment: .leading)
        }
        .scrollBounceBehavior(.basedOnSize)
      }
      .safeAreaInset(edge: .bottom, spacing: 0) {
        Group {
          if sent {
            LoroButton(w("Volver a entrar", "Back to sign in"), action: onBack)
          } else {
            LoroButton(busy ? w("Enviando…", "Sending…") : w("Mandarme el enlace", "Send me the link"), busy: busy, action: send)
              .disabled(email.trimmingCharacters(in: .whitespaces).isEmpty)
          }
        }
        .padding(.horizontal, Space.screen)
        .padding(.vertical, Space.sm)
        .background(Palette.page)
      }
    }
    .motion(Motion.move, value: sent)
    .motion(Motion.quick, value: errorCode)
    .onChange(of: email) { errorCode = nil }
  }

  private func send() {
    let address = email.trimmingCharacters(in: .whitespaces)
    guard !address.isEmpty, !busy, !sent else { return }
    guard Signup.emailLooksRight(address) else {
      errorCode = "invalid_email"
      Haptic.warning()
      return
    }
    busy = true
    errorCode = nil
    Task {
      do {
        try await service.forgot(email: address, lang: lang)
        busy = false
        sent = true
        Haptic.success()
      } catch {
        busy = false
        errorCode = (error as? APIError)?.code ?? "failed"
        Haptic.error()
      }
    }
  }
}
