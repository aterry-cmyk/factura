import SwiftUI

// Loro himself. The same felt parrot as everywhere else in the brand: his pictures are never
// redrawn or replaced, only moved. He breathes, sways, blinks and leans in, and each mood changes
// how he moves, so he reads as alive without a different animation on every screen.

/// What Loro is doing or feeling right now.
public enum LoroMood: Equatable {
  /// Nothing going on: breathing, the odd look around.
  case idle
  /// Saying hello: a small happy bounce.
  case hello
  /// Waiting for an answer he cares about: leaning in a little.
  case attentive
  /// A question he's curious about: head to one side.
  case curious
  /// Good news: quick little hops.
  case excited
  /// The microphone is open: still, leaning toward you.
  case listening
  /// Working something out: slow rock from side to side.
  case thinking
  /// His voice is playing. `level` is how loud, 0 to 1.
  case talking(level: Double)
  /// Something went well.
  case celebrating
  /// Something went wrong.
  case sorry

  /// Which of his pictures to show.
  var pose: String {
    switch self {
    case .thinking: "loro-escribe"
    case .celebrating, .excited: "loro-pagada"
    default: "loro-hola"
    }
  }
}

public struct Mascot: View {
  let mood: LoroMood
  let size: CGFloat
  /// A fixed moment, for still pictures and tests. Nil runs live.
  let frozenAt: Double?
  @Environment(\.accessibilityReduceMotion) private var reduce

  public init(_ mood: LoroMood = .idle, size: CGFloat = 160, frozenAt: Double? = nil) {
    self.mood = mood; self.size = size; self.frozenAt = frozenAt
  }

  public var body: some View {
    Group {
      if let frozenAt {
        figure(at: frozenAt)
      } else if reduce {
        figure(at: 0)
      } else {
        TimelineView(.animation(minimumInterval: 1.0 / 60.0)) { context in
          figure(at: context.date.timeIntervalSinceReferenceDate)
        }
      }
    }
    .frame(width: size, height: size)
    .accessibilityHidden(true)
  }

  private func figure(at t: Double) -> some View {
    let m = motion(at: t)
    return ZStack {
      // His shadow stays on the ground and tightens when he hops.
      Ellipse()
        .fill(Palette.forest.opacity(0.12))
        .frame(width: size * 0.42 * (1 - m.lift * 0.9), height: size * 0.055)
        .blur(radius: size * 0.02)
        .offset(y: size * 0.435)
      ZStack {
        BundleImage(m.beakOpen ? "loro-habla" : mood.pose)
          .resizable()
          .interpolation(.high)
          .scaledToFit()
        if mood.pose == "loro-hola" {
          // A blink: his own green closing over the eye for an instant.
          Ellipse()
            .fill(Color(hex: 0x53B91F))
            .frame(width: size * 0.082, height: size * 0.082 * m.blink)
            .position(x: size * (350.0 / 720), y: size * (235.0 / 720) - size * 0.041 * (1 - m.blink))
            .opacity(m.blink > 0.02 ? 1 : 0)
        }
      }
      .frame(width: size, height: size)
      // Breathing: taller and a touch narrower, from the feet.
      .scaleEffect(x: 1 - m.breath * 0.012, y: 1 + m.breath * 0.02, anchor: .bottom)
      .rotationEffect(.degrees(m.tilt), anchor: UnitPoint(x: 0.5, y: 0.9))
      .offset(x: m.lean * size, y: -m.lift * size)
    }
  }

  private struct Pose { var breath = 0.0, tilt = 0.0, lean = 0.0, lift = 0.0, blink = 0.0; var beakOpen = false }

  /// Where every part of him is at time `t`. Pure, so a moment can be drawn again exactly.
  private func motion(at t: Double) -> Pose {
    var p = Pose()
    p.breath = (sin(t * 2 * .pi / 3.4) + 1) / 2
    // He blinks about every four seconds, sometimes twice.
    let cycle = t.truncatingRemainder(dividingBy: 4.3)
    let b1 = bump(cycle, at: 0.6, width: 0.16)
    let b2 = (Int(t / 4.3) % 3 == 0) ? bump(cycle, at: 0.95, width: 0.14) : 0
    p.blink = max(b1, b2)
    let sway = sin(t * 2 * .pi / 5.2)
    switch mood {
    case .idle:
      p.tilt = sway * 1.4
      // Every so often he looks to one side and back.
      let look = t.truncatingRemainder(dividingBy: 9.0)
      p.tilt += bump(look, at: 6.2, width: 1.6) * -4
    case .hello:
      p.tilt = sway * 2 + sin(t * 2 * .pi / 0.9) * 1.2
      p.lift = abs(sin(t * 2 * .pi / 1.8)) * 0.018
    case .attentive:
      p.tilt = 2.5 + sway * 0.8
      p.lean = 0.01
    case .curious:
      p.tilt = -6 + sin(t * 2 * .pi / 4.0) * 1.5
    case .excited:
      p.lift = abs(sin(t * 2 * .pi / 0.75)) * 0.04
      p.tilt = sin(t * 2 * .pi / 1.5) * 2.5
    case .listening:
      p.tilt = 4 + sin(t * 2 * .pi / 6.0) * 0.6
      p.lean = 0.015
      p.breath *= 0.6
    case .thinking:
      p.tilt = sin(t * 2 * .pi / 2.6) * 3.2
    case .talking(let level):
      let l = min(max(level, 0), 1)
      p.lift = l * 0.022
      p.tilt = sin(t * 2 * .pi / 1.1) * (0.8 + l * 2.2)
      p.breath = l
      // His beak opens on the loud parts of his own voice, at the pace of syllables.
      p.beakOpen = l > 0.18 && sin(t * 2 * .pi * 5.2) + 0.6 * sin(t * 2 * .pi * 3.1) > -0.1
    case .celebrating:
      p.lift = abs(sin(t * 2 * .pi / 0.62)) * 0.07
      p.tilt = sin(t * 2 * .pi / 1.24) * 5
    case .sorry:
      p.tilt = -3
      p.breath *= 0.5
      p.blink = max(p.blink, 0.35)
    }
    return p
  }

  /// A smooth 0→1→0 bump centred on `at`.
  private func bump(_ x: Double, at: Double, width: Double) -> Double {
    let d = abs(x - at) / (width / 2)
    return d >= 1 ? 0 : (cos(d * .pi) + 1) / 2
  }
}

/// Loro in a round frame, the way he appears beside a question or at the top of Home.
public struct MascotBadge: View {
  let mood: LoroMood
  let diameter: CGFloat
  let frozenAt: Double?
  public init(_ mood: LoroMood = .idle, diameter: CGFloat = 120, frozenAt: Double? = nil) {
    self.mood = mood; self.diameter = diameter; self.frozenAt = frozenAt
  }
  public var body: some View {
    ZStack {
      Circle().fill(Palette.sun)
      Circle().fill(
        RadialGradient(colors: [Color.white.opacity(0.55), .clear], center: UnitPoint(x: 0.35, y: 0.25), startRadius: 0, endRadius: diameter * 0.7))
      Mascot(mood, size: diameter * 0.86, frozenAt: frozenAt).offset(y: diameter * 0.03)
    }
    .frame(width: diameter, height: diameter)
    .clipShape(Circle())
    .overlay(Circle().strokeBorder(Palette.surface, lineWidth: max(3, diameter * 0.035)))
    .elevation(.card)
  }
}

/// A picture that ships inside the app.
public struct BundleImage {
  let name: String
  public init(_ name: String) { self.name = name }
  public func resizable() -> Image { image.resizable() }
  public var image: Image {
    #if os(iOS)
    if let ui = UIImage(named: name, in: .module, with: nil) { return Image(uiImage: ui) }
    for ext in ["png", "jpg"] {
      if let url = Bundle.module.url(forResource: name, withExtension: ext), let ui = UIImage(contentsOfFile: url.path) { return Image(uiImage: ui) }
    }
    #else
    for ext in ["png", "jpg"] {
      if let url = Bundle.module.url(forResource: name, withExtension: ext), let ns = NSImage(contentsOf: url) { return Image(nsImage: ns) }
    }
    #endif
    return Image(systemName: "bird.fill")
  }
}
