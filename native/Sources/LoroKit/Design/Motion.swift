import SwiftUI
#if os(iOS)
import UIKit
#endif

// One motion language. Every animation in the app uses one of these; nothing sets its own timing.

public enum Motion {
  /// A finger going down or up on a control.
  public static let press = Animation.spring(response: 0.22, dampingFraction: 0.72)
  /// Small state changes: a tick, a chip turning on, a field taking focus.
  public static let quick = Animation.spring(response: 0.3, dampingFraction: 0.85)
  /// Things arriving or leaving: steps, cards, messages, sheets.
  public static let move = Animation.spring(response: 0.42, dampingFraction: 0.86)
  /// Loro himself and celebrations: a little bounce.
  public static let lively = Animation.spring(response: 0.5, dampingFraction: 0.62)
  /// Slow, endless: breathing, idle.
  public static func breathe(_ seconds: Double = 3.2) -> Animation { .easeInOut(duration: seconds).repeatForever(autoreverses: true) }
  /// The gap between one item arriving and the next.
  public static let stagger: Double = 0.045
}

public extension AnyTransition {
  /// A step or card arriving from the right and leaving to the left.
  static var step: AnyTransition {
    .asymmetric(
      insertion: .move(edge: .trailing).combined(with: .opacity),
      removal: .move(edge: .leading).combined(with: .opacity))
  }
  /// Going back: the mirror of `step`.
  static var stepBack: AnyTransition {
    .asymmetric(
      insertion: .move(edge: .leading).combined(with: .opacity),
      removal: .move(edge: .trailing).combined(with: .opacity))
  }
  /// A message or row rising into place.
  static var rise: AnyTransition { .offset(y: 14).combined(with: .opacity) }
  /// Something popping in: a tick, Loro's reaction.
  static var pop: AnyTransition { .scale(scale: 0.82).combined(with: .opacity) }
}

/// Runs an animation only when the person hasn't asked the phone to reduce motion.
public struct Calm: ViewModifier {
  @Environment(\.accessibilityReduceMotion) private var reduce
  let animation: Animation
  let value: AnyHashable
  public func body(content: Content) -> some View {
    content.animation(reduce ? .easeOut(duration: 0.15) : animation, value: value)
  }
}

public extension View {
  /// `animation(_:value:)` that turns into a plain fade under Reduce Motion.
  func motion<V: Hashable>(_ animation: Animation, value: V) -> some View {
    modifier(Calm(animation: animation, value: AnyHashable(value)))
  }
  /// Rises in after `index` beats, for lists that arrive one by one.
  func arrives(_ index: Int, shown: Bool) -> some View {
    opacity(shown ? 1 : 0).offset(y: shown ? 0 : 12)
      .animation(Motion.move.delay(Double(index) * Motion.stagger), value: shown)
  }
}

// MARK: Haptics

/// The feel of the app in the hand. One call per meaning, so the same thing always feels the same.
@MainActor
public enum Haptic {
  /// A control was pressed.
  public static func tap() { impact(.light) }
  /// A choice was made: a chip, a tab, a step forward.
  public static func select() {
    #if os(iOS)
    UISelectionFeedbackGenerator().selectionChanged()
    #endif
  }
  /// The microphone opened or closed.
  public static func mic() { impact(.medium) }
  /// Something finished well: saved, sent, paid.
  public static func success() { notify(.success) }
  /// Something needs attention.
  public static func warning() { notify(.warning) }
  public static func error() { notify(.error) }

  enum Weight { case light, medium }
  enum Note { case success, warning, error }
  static func impact(_ w: Weight) {
    #if os(iOS)
    UIImpactFeedbackGenerator(style: w == .light ? .light : .medium).impactOccurred()
    #endif
  }
  static func notify(_ n: Note) {
    #if os(iOS)
    UINotificationFeedbackGenerator().notificationOccurred(n == .success ? .success : n == .warning ? .warning : .error)
    #endif
  }
}
