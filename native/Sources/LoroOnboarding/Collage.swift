import LoroKit
import SwiftUI

// The moving picture at the top of the first screen: three columns of rounded tiles drifting slowly
// upward at different speeds, forever, fading into the page at the bottom. Half the tiles are Loro
// himself (his cut-out pictures on brand colours, never in a white box); the other half are small
// drawings of what he does: an invoice that got paid, a voice note, a message sent, money collected.
// Everything is placed from the clock alone, so one moment can be drawn again exactly (pictures),
// and a phone that asks for less motion gets the same collage standing still.

/// One tile. `ratio` is its height as a multiple of the column's width.
enum CollageTile: Hashable {
  enum Tone: Hashable { case sun, forest, leafSoft, sunSoft }
  case loro(pose: String, tone: Tone)
  case invoice, estimate, voice, sent, collected

  var ratio: CGFloat {
    switch self {
    case .loro: 1.16
    case .invoice, .estimate: 1.3
    case .voice: 0.84
    case .sent: 0.6
    case .collected: 0.74
    }
  }
}

struct Collage: View {
  let lang: Lang
  /// A fixed moment, for still pictures. Nil runs live.
  let frozenAt: Double?
  /// Points at the top kept clear of tiles: the status bar and whatever sits under it.
  var topClear: CGFloat = 0
  @Environment(\.accessibilityReduceMotion) private var reduce
  @State private var born = Date()

  /// A column: its tiles from the top, how fast it drifts (points a second), and where its first
  /// tile starts (in column widths; negative is above the top edge), so the columns never line up.
  struct Column { let tiles: [CollageTile]; let speed: Double; let start: CGFloat }
  static let columns = [
    Column(tiles: [.loro(pose: "loro-hola", tone: .sun), .invoice, .loro(pose: "loro-escribe", tone: .leafSoft), .sent], speed: 13, start: -0.2),
    Column(tiles: [.voice, .loro(pose: "loro-habla", tone: .forest), .collected, .loro(pose: "loro-hola", tone: .sunSoft)], speed: 20, start: -0.48),
    Column(tiles: [.loro(pose: "loro-escribe", tone: .sunSoft), .estimate, .loro(pose: "loro-pagada", tone: .forest), .voice], speed: 16, start: -0.62),
  ]
  /// The widest a column gets, so a big screen shows more tiles rather than giant ones.
  static let widest: CGFloat = 150
  static let gap = Space.sm

  var body: some View {
    GeometryReader { geo in
      Group {
        if let frozenAt {
          tiles(in: geo.size, t: frozenAt, age: nil)
        } else if reduce {
          tiles(in: geo.size, t: 0, age: nil)
        } else {
          TimelineView(.animation(minimumInterval: 1.0 / 60.0)) { context in
            let age = context.date.timeIntervalSince(born)
            tiles(in: geo.size, t: age, age: age)
          }
        }
      }
      .frame(width: geo.size.width, height: geo.size.height, alignment: .topLeading)
      .clipped()
      // Into the page at the bottom, where the headline starts, and at the top, so the clock and
      // the language choice sit on a clean page while the tiles rise away behind them.
      .mask(LinearGradient(stops: Self.fade(height: geo.size.height, topClear: topClear), startPoint: .top, endPoint: .bottom))
    }
    // The tiles are small drawings at a fixed size: the phone's text-size setting doesn't apply.
    .dynamicTypeSize(.large)
    .accessibilityHidden(true)
    .onAppear { born = Date() }
  }

  /// Where the collage shows and where it has melted into the page, top to bottom: nothing behind
  /// the status bar (`topClear`), fully there just under it, and gone again by the bottom edge. A
  /// short collage (a small phone) gets a shorter fade, so most of it is still at full strength.
  static func fade(height: CGFloat, topClear: CGFloat) -> [Gradient.Stop] {
    let h = max(height, 1)
    let sink = min(170, h * 0.36)
    let clear = min(topClear, h * 0.2) * 0.8
    let full = min(topClear + Space.md, h - sink - 1)
    return [
      .init(color: .clear, location: 0),
      .init(color: .clear, location: clear / h),
      .init(color: Palette.forest, location: full / h),
      .init(color: Palette.forest, location: (h - sink) / h),
      .init(color: .clear, location: (h - Space.xl) / h),
      .init(color: .clear, location: 1),
    ]
  }

  /// Every tile that is on screen at time `t`. `age` is the time since the collage appeared, for the
  /// tiles' arrival one after another; nil when nothing should move.
  private func tiles(in size: CGSize, t: Double, age: Double?) -> some View {
    let count = CGFloat(Self.columns.count)
    let width = min(Self.widest, (size.width - Self.gap * (count + 1)) / count)
    let left = (size.width - width * count - Self.gap * (count - 1)) / 2
    return ZStack(alignment: .topLeading) {
      ForEach(Array(Self.columns.enumerated()), id: \.offset) { c, column in
        let loop = column.tiles.reduce(CGFloat(0)) { $0 + $1.ratio * width + Self.gap }
        let drift = CGFloat(t * column.speed).truncatingRemainder(dividingBy: loop)
        let copies = Int((size.height / loop).rounded(.up)) + 1
        ForEach(0..<copies, id: \.self) { copy in
          ForEach(Array(column.tiles.enumerated()), id: \.offset) { i, tile in
            let above = column.tiles.prefix(i).reduce(CGFloat(0)) { $0 + $1.ratio * width + Self.gap }
            let y = column.start * width - drift + CGFloat(copy) * loop + above
            let height = tile.ratio * width
            if y < size.height, y + height > 0 {
              let arrived = Self.arrived(age: age, order: c + i * Self.columns.count + copy * 4)
              CollageTileView(tile: tile, width: width, lang: lang)
                .scaleEffect(0.84 + 0.16 * arrived)
                .opacity(arrived)
                .offset(x: left + CGFloat(c) * (width + Self.gap), y: y)
            }
          }
        }
      }
    }
    .frame(width: size.width, height: size.height, alignment: .topLeading)
  }

  /// 0 → 1 as a tile arrives: each one a beat after the one before, easing out.
  static func arrived(age: Double?, order: Int) -> Double {
    guard let age else { return 1 }
    let p = (age - Double(min(order, 11)) * Motion.stagger * 1.4) / 0.5
    guard p < 1 else { return 1 }
    guard p > 0 else { return 0 }
    return 1 - pow(1 - p, 3)
  }
}

/// One tile at the column's width: a brand-coloured rounded square with Loro on it, or a small
/// drawing of the product. The drawings are laid out at one fixed size and scaled to fit, so they
/// look the same on every phone.
struct CollageTileView: View {
  let tile: CollageTile
  let width: CGFloat
  let lang: Lang
  /// The width the product drawings are laid out at.
  static let design: CGFloat = 132
  /// His four pictures, read from the app once: the collage redraws sixty times a second.
  static let pictures: [String: Image] = Dictionary(uniqueKeysWithValues: ["loro-hola", "loro-habla", "loro-escribe", "loro-pagada"].map { ($0, BundleImage($0).image) })

  var body: some View {
    let height = tile.ratio * width
    let shape = RoundedRectangle(cornerRadius: Radius.lg, style: .continuous)
    Group {
      switch tile {
      case .loro(let pose, _):
        // His feet near the bottom edge, his crest inside the top one.
        (Self.pictures[pose] ?? BundleImage(pose).image).resizable().interpolation(.high).scaledToFit()
          .frame(width: width * 1.04, height: width * 1.04)
          .offset(y: width * 0.07)
          .frame(width: width, height: height)
      default:
        art
          .frame(width: Self.design, height: tile.ratio * Self.design, alignment: .topLeading)
          .scaleEffect(width / Self.design, anchor: .topLeading)
          .frame(width: width, height: height, alignment: .topLeading)
      }
    }
    .background(shape.fill(fill))
    // The white cards need an edge on the near-white page, and the forest tiles one on the dark page.
    .overlay(shape.strokeBorder(outlined ? Palette.line.opacity(0.9) : Palette.onForest.opacity(0.07), lineWidth: 1))
    .clipShape(shape)
  }

  private var fill: Color {
    switch tile {
    case .loro(_, let tone):
      switch tone {
      case .sun: Palette.sun
      case .forest: Palette.forest
      case .leafSoft: Palette.greenSoft
      case .sunSoft: Palette.sunSoft
      }
    case .invoice, .estimate: Palette.surface
    case .voice: Palette.forest
    case .sent: Palette.greenSoft
    case .collected: Palette.sunSoft
    }
  }
  private var outlined: Bool { tile == .invoice || tile == .estimate }

  @ViewBuilder private var art: some View {
    let w = Words(lang)
    switch tile {
    case .invoice:
      document(kind: w("Factura", "Invoice"), number: "F-0012", who: "Ana Ruiz", amount: "$1,200", status: w("Pagada", "Paid"), w)
    case .estimate:
      document(kind: w("Estimado", "Estimate"), number: "P-0007", who: "Luis Mora", amount: "$4,800", status: w("Aceptado", "Accepted"), w)
    case .voice:
      VStack(alignment: .leading, spacing: Space.sm) {
        HStack(spacing: Space.xs) {
          Image(systemName: "mic.fill")
            .font(.system(size: 14, weight: .semibold))
            .foregroundStyle(Palette.forest)
            .frame(width: 32, height: 32)
            .background(Circle().fill(Palette.sun))
          Waveform()
        }
        Text(w("«Pinté la sala…»", "\"I painted the living room…\""))
          .loroText(.caption, color: Palette.onForest)
          .lineLimit(2).fixedSize(horizontal: false, vertical: true)
      }
      .padding(Space.sm)
    case .sent:
      VStack(alignment: .leading, spacing: Space.xxs) {
        Text(w("Factura F-0012", "Invoice F-0012")).loroText(.caption, color: Palette.muted).lineLimit(1)
        HStack(spacing: Space.xxs) {
          Text(w("Enviada", "Sent")).loroText(.bodyStrong, color: Palette.green)
          // Two ticks, one behind the other: delivered and seen.
          ZStack {
            Image(systemName: "checkmark").offset(x: -3)
            Image(systemName: "checkmark").offset(x: 3)
          }
          .font(.system(size: 12, weight: .bold))
          .foregroundStyle(Palette.green)
          .frame(width: 22)
        }
      }
      .padding(Space.sm)
      .frame(maxHeight: .infinity, alignment: .center)
    case .collected:
      VStack(alignment: .leading, spacing: 0) {
        HStack(alignment: .firstTextBaseline, spacing: Space.xxs) {
          Text("$2,450").loroText(.figure)
          Image(systemName: "arrow.up.right")
            .font(.system(size: 13, weight: .bold))
            .foregroundStyle(Palette.green)
        }
        Text(w("cobrado este mes", "collected this month")).loroText(.caption, color: Palette.muted).lineLimit(1).minimumScaleFactor(0.7)
      }
      .padding(Space.sm)
      .frame(maxHeight: .infinity, alignment: .center)
    case .loro:
      EmptyView()
    }
  }

  /// A small invoice or estimate: what it is, who it's for, two lines of work, the total, its state.
  private func document(kind: String, number: String, who: String, amount: String, status: String, _ w: Words) -> some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      HStack(spacing: Space.xxs) {
        Text(kind).loroText(.caption, color: Palette.muted).lineLimit(1)
        Spacer(minLength: 0)
        Text(number).loroText(.caption, color: Palette.muted).lineLimit(1)
      }
      Text(who).loroText(.bodyStrong).lineLimit(1)
      VStack(alignment: .leading, spacing: Space.xxs + 2) {
        Capsule().fill(Palette.line).frame(width: 84, height: 6)
        Capsule().fill(Palette.line).frame(width: 56, height: 6)
      }
      Spacer(minLength: 0)
      Text(amount).loroText(.heading).lineLimit(1)
      StatusPill(status, tone: .good)
    }
    .padding(Space.sm)
  }
}

/// A voice note's shape: bars of different heights. Still: it is a picture of a recording.
private struct Waveform: View {
  private static let heights: [CGFloat] = [8, 16, 24, 12, 20, 28, 14, 22, 10, 18]
  var body: some View {
    HStack(spacing: 3) {
      ForEach(Array(Self.heights.enumerated()), id: \.offset) { _, h in
        Capsule().fill(Palette.sun).frame(width: 4, height: h)
      }
    }
    .frame(height: 32)
  }
}
