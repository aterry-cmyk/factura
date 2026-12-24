import LoroKit
import SwiftUI

// The terms and the privacy page: the line that names them (on the first screen and at the end of
// the sign-up), and the sheet that opens either one inside the app.

/// One of the two pages a person agrees to by going on.
public enum LegalPage: String, Identifiable, Hashable, Sendable {
  case terms, privacy
  public var id: String { rawValue }

  /// The page on Loro's own server, in the person's language (app/terms, app/privacy).
  public func path(_ lang: Lang) -> String {
    let base = self == .terms ? "/terms" : "/privacy"
    return lang == .es ? base : base + "?lang=en"
  }
  /// The sheet's title.
  public func title(_ lang: Lang) -> String {
    let w = Words(lang)
    return self == .terms ? w("Términos", "Terms") : w("Privacidad", "Privacy")
  }
  /// The words that are the link, inside the sentence.
  public func linkWords(_ lang: Lang) -> String {
    let w = Words(lang)
    return self == .terms ? w("Términos", "Terms") : w("Política de privacidad", "Privacy Policy")
  }
}

public enum DoorLinks {
  public static func privacy(_ lang: Lang) -> String { LegalPage.privacy.path(lang) }
  public static func terms(_ lang: Lang) -> String { LegalPage.terms.path(lang) }
}

/// "Al continuar aceptas los Términos y la Política de privacidad", each name opening its page.
/// Two rows on purpose: the sentence's start, then the two links side by side, so each link is a
/// full tap tall and wide instead of a few underlined letters in the middle of a paragraph.
struct LegalLine: View {
  let lang: Lang
  let open: (LegalPage) -> Void

  var body: some View {
    let w = Words(lang)
    // The first row sits in the air the links already carry above their words.
    VStack(spacing: -Space.sm) {
      Text(w("Al continuar aceptas los", "By continuing you accept the"))
        .loroText(.caption, color: Palette.muted)
        .lineLimit(1).minimumScaleFactor(0.8)
      HStack(spacing: 0) {
        // A short word ("Terms") is narrower than a tap: its extra room goes to the outside, so
        // the sentence still reads with even gaps.
        link(.terms, edge: .trailing)
        Text(w(" y la ", " and the ")).loroText(.caption, color: Palette.muted).fixedSize()
        link(.privacy, edge: .leading)
      }
    }
    .frame(maxWidth: .infinity)
    .accessibilityElement(children: .contain)
  }

  private func link(_ page: LegalPage, edge: Alignment) -> some View {
    Button {
      Haptic.tap()
      open(page)
    } label: {
      Text(page.linkWords(lang)).underline()
        .loroText(.caption, color: Palette.ink)
        .lineLimit(1).minimumScaleFactor(0.8)
        .frame(minWidth: Size.tap, minHeight: Size.tap, alignment: edge)
        .contentShape(Rectangle())
    }
    .buttonStyle(PressScale(0.98))
  }
}

/// The terms or the privacy page from Loro's site, in a sheet with a way to close it.
struct LegalSheet: View {
  let page: LegalPage
  let service: LoroService
  let lang: Lang
  let close: () -> Void
  var body: some View {
    let w = Words(lang)
    Screen {
      VStack(spacing: 0) {
        HStack(spacing: Space.xs) {
          Text(page.title(lang)).loroText(.title).lineLimit(1).minimumScaleFactor(0.7)
            .accessibilityAddTraits(.isHeader)
          Spacer(minLength: Space.xs)
          IconButton("xmark", label: w("Cerrar", "Close"), action: close)
        }
        .padding(.horizontal, Space.screen)
        .padding(.vertical, Space.sm)
        Rectangle().fill(Palette.line).frame(height: 1)
        WebPage(path: page.path(lang), web: service.web, lang: lang)
      }
    }
  }
}
