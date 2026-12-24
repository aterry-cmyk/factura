import AuthenticationServices
import LoroKit
import SwiftUI

// "Continue with Apple". The real button is Apple's own (it must be: Apple reviews how it looks),
// and it is only shown on an iPhone. The Mac that draws the review pictures shows a look-alike.
//
// How the nonce works: a fresh random text is made for every attempt. Apple is given only its
// SHA-256 and signs that into the token; the server is sent the raw text with the token, hashes it,
// and compares. So a token copied from one attempt can't be used for another.

/// Apple's button, wired to hand back what the server needs: the token, the raw nonce, and the
/// person's name when Apple gives it (only the first time they ever sign in to this app).
struct AppleSignInButton: View {
  /// (identityToken, raw nonce, full name or nil)
  let onToken: (String, String, String?) -> Void
  /// Apple or the phone refused, with one of the server's own codes to put into words.
  let onFailure: (String) -> Void
  @Environment(\.colorScheme) private var scheme
  /// The raw nonce of the attempt in progress. A class, so `onRequest` can set it without asking
  /// SwiftUI to redraw the button in the middle of Apple's sheet.
  @State private var attempt = Attempt()

  final class Attempt { var nonce = "" }

  var body: some View {
    SignInWithAppleButton(.continue) { request in
      let raw = AppleNonce.make()
      attempt.nonce = raw
      request.requestedScopes = [.fullName, .email]
      request.nonce = AppleNonce.sha256Hex(raw)
    } onCompletion: { result in
      switch result {
      case .success(let authorization):
        guard
          let credential = authorization.credential as? ASAuthorizationAppleIDCredential,
          let data = credential.identityToken,
          let token = String(data: data, encoding: .utf8),
          !attempt.nonce.isEmpty
        else {
          onFailure("apple_invalid")
          return
        }
        let name = AppleNonce.fullName(given: credential.fullName?.givenName, family: credential.fullName?.familyName)
        onToken(token, attempt.nonce, name)
      case .failure(let error):
        // Closing Apple's sheet isn't an error: nothing is said.
        if let e = error as? ASAuthorizationError, e.code == .canceled { return }
        onFailure("apple_invalid")
      }
    }
    // White on a dark page, black on a light one, the same height and corners as Loro's own button.
    .signInWithAppleButtonStyle(scheme == .dark ? .white : .black)
    .frame(maxWidth: .infinity)
    .frame(height: Size.buttonLarge)
    .clipShape(RoundedRectangle(cornerRadius: Radius.lg, style: .continuous))
    // Apple's button keeps the style it was made with, so a new one is made when the mode changes.
    .id(scheme)
  }
}

/// What stands in for Apple's button where the real one isn't shown: the Mac's review pictures.
/// Same size, same colours, same words; it does nothing.
struct AppleButtonLookalike: View {
  let lang: Lang
  @Environment(\.colorScheme) private var scheme
  var body: some View {
    let dark = scheme == .dark
    HStack(spacing: Space.xs) {
      Image(systemName: "apple.logo").font(.system(size: 19, weight: .medium))
      Text(Words(lang)("Continuar con Apple", "Continue with Apple")).font(.system(size: 19, weight: .medium))
    }
    // Apple's own black and white, not Loro's palette: this imitates their button.
    .foregroundStyle(dark ? Color.black : Color.white)
    .frame(maxWidth: .infinity)
    .frame(height: Size.buttonLarge)
    .background(RoundedRectangle(cornerRadius: Radius.lg, style: .continuous).fill(dark ? Color.white : Color.black))
    .accessibilityHidden(true)
  }
}
