import SwiftUI

// Loro's design tokens. Every colour, size, space, corner and timing in the app comes from here:
// change a value once and every screen follows. Values match the web app's palette (app/globals.css).

// MARK: Colour

public extension Color {
  /// A colour that follows light and dark mode.
  static func loro(light: UInt32, dark: UInt32) -> Color {
    #if os(iOS)
    return Color(UIColor { $0.userInterfaceStyle == .dark ? UIColor(hex: dark) : UIColor(hex: light) })
    #else
    return Color(NSColor(name: nil) { $0.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua ? NSColor(hex: dark) : NSColor(hex: light) })
    #endif
  }
  init(hex: UInt32) {
    self.init(.sRGB, red: Double((hex >> 16) & 0xff) / 255, green: Double((hex >> 8) & 0xff) / 255, blue: Double(hex & 0xff) / 255, opacity: 1)
  }
}

#if os(iOS)
extension UIColor {
  convenience init(hex: UInt32) {
    self.init(red: CGFloat((hex >> 16) & 0xff) / 255, green: CGFloat((hex >> 8) & 0xff) / 255, blue: CGFloat(hex & 0xff) / 255, alpha: 1)
  }
}
#else
extension NSColor {
  convenience init(hex: UInt32) {
    self.init(srgbRed: CGFloat((hex >> 16) & 0xff) / 255, green: CGFloat((hex >> 8) & 0xff) / 255, blue: CGFloat(hex & 0xff) / 255, alpha: 1)
  }
}
#endif

/// The palette: warm ivory page, forest-green ink, golden-yellow actions.
public enum Palette {
  /// The page: a warm off-white with a breath of green.
  public static let page = Color.loro(light: 0xF5F8F3, dark: 0x0E1712)
  /// Cards and fields.
  public static let surface = Color.loro(light: 0xFFFFFF, dark: 0x15221B)
  /// A quieter surface, for grouped rows and the bottom bar.
  public static let surfaceSoft = Color.loro(light: 0xEEF1EA, dark: 0x1D2E25)
  /// Text and dark fills: deep forest green.
  public static let ink = Color.loro(light: 0x14261D, dark: 0xEAF2EC)
  /// Always the deep forest green, in both modes (for text on yellow, dark cards).
  public static let forest = Color(hex: 0x14261D)
  public static let forestSoft = Color(hex: 0x1D2E25)
  /// Supporting text.
  public static let muted = Color.loro(light: 0x56685E, dark: 0x9DB0A4)
  /// Hairlines.
  public static let line = Color.loro(light: 0xDFE7E0, dark: 0x26372D)
  /// Loro's golden yellow: the main action.
  public static let sun = Color(hex: 0xFFB81A)
  /// The pressed edge under a yellow button.
  public static let sunDeep = Color(hex: 0xF29D00)
  public static let sunSoft = Color.loro(light: 0xFFF3D6, dark: 0x3A2C0C)
  /// "Good": paid, accepted, links.
  public static let green = Color.loro(light: 0x087A14, dark: 0x45D65A)
  public static let greenSoft = Color.loro(light: 0xE6F5E4, dark: 0x163221)
  /// Loro's feathers and crest, for small accents only.
  public static let leaf = Color(hex: 0x00D30F)
  public static let crest = Color(hex: 0xED3224)
  public static let warn = Color.loro(light: 0x8A5300, dark: 0xF0B45A)
  public static let warnSoft = Color.loro(light: 0xFFF1D6, dark: 0x33270F)
  public static let bad = Color.loro(light: 0xB3261E, dark: 0xFF8A80)
  public static let badSoft = Color.loro(light: 0xFDECEA, dark: 0x3A1A18)
  /// Text on a dark (forest) surface.
  public static let onForest = Color(hex: 0xF5F8F3)
  public static let onForestMuted = Color(hex: 0x9DB0A4)
}

// MARK: Space, corners, sizes

/// The spacing scale (points). Nothing in the app uses a space that isn't here.
public enum Space {
  public static let xxs: CGFloat = 4
  public static let xs: CGFloat = 8
  public static let sm: CGFloat = 12
  public static let md: CGFloat = 16
  public static let lg: CGFloat = 20
  public static let xl: CGFloat = 24
  public static let xxl: CGFloat = 32
  public static let xxxl: CGFloat = 44
  /// Left and right edge of every screen.
  public static let screen: CGFloat = 20
  /// Inside a card.
  public static let card: CGFloat = 16
}

/// Corner radii.
public enum Radius {
  public static let sm: CGFloat = 10
  public static let md: CGFloat = 14
  public static let lg: CGFloat = 20
  public static let xl: CGFloat = 28
  public static let pill: CGFloat = 999
}

/// Fixed control sizes.
public enum Size {
  /// The smallest thing a finger can hit.
  public static let tap: CGFloat = 44
  public static let buttonLarge: CGFloat = 54
  public static let button: CGFloat = 46
  public static let buttonCompact: CGFloat = 36
  public static let field: CGFloat = 52
  public static let icon: CGFloat = 22
  /// Widest a column of content gets (iPad, landscape).
  public static let column: CGFloat = 520
}

// MARK: Depth

public struct Elevation {
  let color: Color
  let radius: CGFloat
  let y: CGFloat
  /// Resting cards.
  public static let card = Elevation(color: Color(hex: 0x14261D).opacity(0.06), radius: 14, y: 4)
  /// Things that float: the input bar, sheets.
  public static let float = Elevation(color: Color(hex: 0x14261D).opacity(0.12), radius: 24, y: 10)
  /// The yellow glow under the main voice button.
  public static let sun = Elevation(color: Color(hex: 0xF29D00).opacity(0.38), radius: 18, y: 8)
}

public extension View {
  func elevation(_ e: Elevation) -> some View { shadow(color: e.color, radius: e.radius, x: 0, y: e.y) }
}
