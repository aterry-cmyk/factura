import SwiftUI
import CoreText

// Loro's type: Baloo 2 for headings (round, friendly), DM Sans for everything you read.
// Eight styles, no others. Each follows the iPhone's text-size setting (Dynamic Type).

public enum LoroFonts {
  /// Registers the bundled fonts. Call once at launch (safe to call again).
  public static func register() {
    guard !registered else { return }
    registered = true
    for name in faces {
      guard let url = Bundle.module.url(forResource: name, withExtension: "ttf") else { continue }
      CTFontManagerRegisterFontsForURL(url as CFURL, .process, nil)
    }
  }
  nonisolated(unsafe) private static var registered = false
  /// One file per weight (not one variable file): every weight has its own plain name, which is
  /// what an iPhone looks fonts up by. The first iPhone build showed the variable DM Sans falling
  /// back to the system font.
  public static let faces = ["Baloo2-Bold", "Baloo2-ExtraBold", "DMSans-Regular", "DMSans-Medium", "DMSans-SemiBold", "DMSans-Bold"]

  /// True when a face really is installed under that name (not silently replaced by another font).
  public static func available(_ face: String) -> Bool {
    let font = CTFontCreateWithName(face as CFString, 16, nil)
    return (CTFontCopyPostScriptName(font) as String) == face
  }
}

public enum TypeStyle: CaseIterable {
  /// The one big line on a screen: "¿Qué hacemos hoy?"
  case display
  /// A screen's title or a question in a wizard.
  case title
  /// A section or card heading.
  case heading
  /// Big numbers: money totals.
  case figure
  /// Emphasised body: row titles, button labels.
  case bodyStrong
  /// What you read.
  case body
  /// Supporting lines under a title.
  case support
  /// Labels, chips, timestamps.
  case caption

  var size: CGFloat {
    switch self {
    case .display: 32
    case .title: 26
    case .heading: 20
    case .figure: 28
    case .bodyStrong, .body: 17
    case .support: 15
    case .caption: 13
    }
  }
  var face: String {
    switch self {
    case .display: "Baloo2-ExtraBold"
    case .title, .heading, .figure: "Baloo2-Bold"
    case .bodyStrong: "DMSans-SemiBold"
    case .body, .support: "DMSans-Regular"
    case .caption: "DMSans-Medium"
    }
  }
  /// The font file's own name for this style.
  public var faceName: String { face }
  var relativeTo: Font.TextStyle {
    switch self {
    case .display: .largeTitle
    case .title, .figure: .title
    case .heading: .title3
    case .bodyStrong, .body: .body
    case .support: .subheadline
    case .caption: .footnote
    }
  }
  /// Extra space between lines, on top of the font's own.
  var lineSpacing: CGFloat {
    switch self {
    case .display, .title, .heading, .figure: 0
    case .body, .bodyStrong: 3
    case .support: 2
    case .caption: 1
    }
  }
  var tracking: CGFloat {
    switch self {
    case .display, .title: -0.3
    default: 0
    }
  }
  public var font: Font { .custom(face, size: size, relativeTo: relativeTo) }
}

public extension View {
  /// Sets one of Loro's eight text styles.
  func loroText(_ style: TypeStyle, color: Color = Palette.ink) -> some View {
    font(style.font).tracking(style.tracking).lineSpacing(style.lineSpacing).foregroundStyle(color)
  }
}

public extension Font {
  static func loro(_ style: TypeStyle) -> Font { style.font }
}
