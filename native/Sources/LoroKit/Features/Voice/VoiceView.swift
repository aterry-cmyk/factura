import SwiftUI

// Talking with Loro, full screen. He is the screen: he leans in while you talk, rocks while he
// thinks, and moves with his own voice. Every state looks different, so you always know whose turn it is.

/// Where the conversation is right now.
public enum VoicePhase: Hashable {
  /// Open, nothing happening yet.
  case idle
  /// The microphone is opening (shown the instant the button is touched).
  case starting
  /// Listening, quiet so far.
  case listening
  /// Words are arriving.
  case hearing
  /// Turning the recording into words.
  case transcribing
  /// Loro is working out the answer.
  case thinking
  /// Loro's voice is playing.
  case speaking
  /// He was cut off; the microphone is opening again.
  case interrupted
  case error(String)
  /// Done: the invoice is ready.
  case done

  var mood: LoroMood {
    switch self {
    case .idle: .idle
    case .starting, .listening, .hearing, .interrupted: .listening
    case .transcribing, .thinking: .thinking
    case .speaking: .talking(level: 0.6)
    case .error: .sorry
    case .done: .celebrating
    }
  }
  var micOpen: Bool { self == .starting || self == .listening || self == .hearing || self == .interrupted }
  var busy: Bool { self == .transcribing || self == .thinking }
}

public struct VoiceState: Equatable {
  public var phase: VoicePhase
  public var lang: Lang
  /// What he has said so far, as it arrives.
  public var heard: String
  /// Loro's last line.
  public var reply: String
  /// How loud the voice in the air is right now, 0 to 1: his while listening, Loro's while speaking.
  public var level: Double
  public var kind: DocKind?
  public init(phase: VoicePhase = .idle, lang: Lang = .es, heard: String = "", reply: String = "", level: Double = 0, kind: DocKind? = nil) {
    self.phase = phase; self.lang = lang; self.heard = heard; self.reply = reply; self.level = level; self.kind = kind
  }
}

public struct VoiceView: View {
  @Binding var state: VoiceState
  let actions: Actions
  var frozenAt: Double?

  public struct Actions {
    var talk: () -> Void = {}
    var done: () -> Void = {}
    var keyboard: () -> Void = {}
    var close: () -> Void = {}
    public init(talk: @escaping () -> Void = {}, done: @escaping () -> Void = {}, keyboard: @escaping () -> Void = {}, close: @escaping () -> Void = {}) {
      self.talk = talk; self.done = done; self.keyboard = keyboard; self.close = close
    }
  }

  public init(state: Binding<VoiceState>, actions: Actions = Actions(), frozenAt: Double? = nil) {
    self._state = state; self.actions = actions; self.frozenAt = frozenAt
  }

  private var w: Words { Words(state.lang) }

  public var body: some View {
    Screen {
      VoiceLayout(top: top, stage: { stage($0) }, words: words, controls: { controls($0) })
    }
    .motion(Motion.move, value: state.phase)
  }

  // MARK: Top — close, and what we're making

  private var top: some View {
    HStack(spacing: Space.xs) {
      IconButton("xmark", label: w("Cerrar", "Close"), look: .surface, action: actions.close)
      HStack(spacing: 0) {
        kindChip(nil, w("Loro decide", "Loro decides"))
        kindChip(.invoice, w("Factura", "Invoice"))
        kindChip(.estimate, w("Estimado", "Estimate"))
      }
      .padding(.horizontal, Space.xxs)
      .background(Capsule().fill(Palette.surfaceSoft).frame(height: Size.buttonCompact + Space.xs))
    }
    .padding(.horizontal, Space.sm)
  }

  private func kindChip(_ k: DocKind?, _ title: String) -> some View {
    Button {
      Haptic.select()
      state.kind = k
    } label: {
      Text(title)
        .loroText(.caption, color: state.kind == k ? Palette.forest : Palette.muted)
        .fontWeight(state.kind == k ? .bold : .medium)
        .lineLimit(1).minimumScaleFactor(0.8)
        .padding(.horizontal, Space.xs)
        .frame(maxWidth: .infinity, minHeight: Size.buttonCompact)
        .background(Capsule().fill(state.kind == k ? Palette.sun : .clear))
        .frame(minHeight: Size.tap)
        .contentShape(Rectangle())
    }
    .buttonStyle(PressScale())
    .accessibilityAddTraits(state.kind == k ? .isSelected : [])
  }

  // MARK: Stage — Loro, and the sound around him

  private func stage(_ side: CGFloat) -> some View {
    VStack(spacing: Space.sm) {
      ZStack {
        Rings(level: state.level, open: state.phase.micOpen, speaking: state.phase == .speaking, frozenAt: frozenAt)
        Button {
          if state.phase.micOpen { actions.done() } else if !state.phase.busy { Haptic.mic(); actions.talk() }
        } label: {
          Mascot(mood, size: side * 0.73, frozenAt: frozenAt)
        }
        .buttonStyle(PressScale(0.97))
        .disabled(state.phase.busy)
        .accessibilityLabel(state.phase.micOpen ? w("Terminé", "Done") : state.phase == .speaking ? w("Interrumpir y hablar", "Cut in and talk") : w("Hablar", "Talk"))
      }
      .frame(width: side, height: side)
      VStack(spacing: Space.xs) {
        if state.phase.busy {
          ThinkingDots(frozenAt: frozenAt).transition(.pop)
        } else if state.phase.micOpen || state.phase == .speaking {
          Waveform(level: state.level, tint: state.phase == .speaking ? Palette.green : Palette.sunDeep, frozenAt: frozenAt).transition(.pop)
        }
        Text(status).loroText(.bodyStrong, color: statusColor).multilineTextAlignment(.center)
          .contentTransition(.opacity)
          .accessibilityAddTraits(.updatesFrequently)
      }
      .frame(minHeight: 64)
    }
  }

  private var mood: LoroMood {
    if state.phase == .speaking { return .talking(level: state.level) }
    return state.phase.mood
  }

  private var status: String {
    switch state.phase {
    case .idle: state.heard.isEmpty ? w("Toca a Loro para hablar", "Tap Loro to talk") : w("Toca a Loro para seguir hablando", "Tap Loro to keep talking")
    case .starting: w("Te escucho…", "Listening…")
    case .listening, .hearing: w("Te escucho", "I'm listening")
    case .transcribing: w("Escribiendo lo que dijiste…", "Writing down what you said…")
    case .thinking: w("Armando tu factura…", "Putting it together…")
    case .speaking: w("Toca a Loro para interrumpir", "Tap Loro to cut in")
    case .interrupted: w("Dime", "Go ahead")
    case .error(let m): m
    case .done: w("¡Listo!", "Done!")
    }
  }
  private var statusColor: Color {
    if case .error = state.phase { return Palette.bad }
    return state.phase == .done ? Palette.green : Palette.muted
  }

  // MARK: Words — his, then Loro's

  private var words: some View {
    VStack(spacing: Space.sm) {
      if !state.reply.isEmpty && (state.phase == .speaking || state.phase == .idle || state.phase == .done) {
        Text(state.reply)
          .loroText(.heading).multilineTextAlignment(.center)
          .fixedSize(horizontal: false, vertical: true)
          .transition(.rise)
      } else if !state.heard.isEmpty {
        Text(state.heard)
          .loroText(.heading, color: state.phase.busy ? Palette.muted : Palette.ink)
          .multilineTextAlignment(.center)
          .lineLimit(5).truncationMode(.head)
          .transition(.rise)
      } else if state.phase.micOpen || state.phase == .idle {
        Text(w("Dime el trabajo como se lo dirías a tu cliente", "Say the job the way you'd tell your client"))
          .loroText(.body, color: Palette.muted).multilineTextAlignment(.center)
          .fixedSize(horizontal: false, vertical: true)
      }
    }
    .padding(.horizontal, Space.xl)
    .frame(maxWidth: .infinity, alignment: .top)
  }

  // MARK: Controls — type instead, finish, start over

  private func controls(_ big: CGFloat) -> some View {
    HStack(spacing: Space.xl) {
      IconButton("keyboard", label: w("Escribir", "Type"), look: .surface, diameter: big * 0.7, action: actions.keyboard)
      Button {
        Haptic.mic()
        if state.phase.micOpen { actions.done() } else { actions.talk() }
      } label: {
        Image(systemName: state.phase.micOpen ? "checkmark" : "mic.fill")
          .font(.system(size: big * 0.38, weight: .bold))
          .foregroundStyle(Palette.forest)
          .contentTransition(.symbolEffect(.replace))
          .frame(width: big, height: big)
          .background(Circle().fill(state.phase.busy ? Palette.sunSoft : Palette.sun))
          .elevation(state.phase.busy ? Elevation(color: .clear, radius: 0, y: 0) : .sun)
      }
      .buttonStyle(PressScale(0.92))
      .disabled(state.phase.busy)
      .accessibilityLabel(state.phase.micOpen ? w("Listo", "Done") : w("Hablar", "Talk"))
      IconButton("arrow.counterclockwise", label: w("Empezar de nuevo", "Start over"), look: .surface, diameter: big * 0.7, action: actions.close)
        .opacity(state.heard.isEmpty ? 0.35 : 1)
    }
  }
}

/// Lays the voice screen out for the height there is: Loro takes what's left after the words and
/// the buttons, within limits, so nothing is pushed off a small phone.
struct VoiceLayout<Top: View, Stage: View, WordsView: View, Controls: View>: View {
  let top: Top
  let stage: (CGFloat) -> Stage
  let words: WordsView
  let controls: (CGFloat) -> Controls
  var body: some View {
    GeometryReader { geo in
      let short = geo.size.height < 620
      let side = min(max(geo.size.height * 0.36, 150), min(280, geo.size.width - Space.xxl * 2))
      VStack(spacing: 0) {
        top
        Spacer(minLength: Space.xs)
        stage(side)
        Spacer(minLength: Space.xs)
        words.frame(minHeight: short ? 56 : 96, alignment: .top)
        Spacer(minLength: Space.xs)
        controls(short ? 68 : 80)
      }
      .padding(.bottom, Space.sm)
      .frame(width: geo.size.width, height: geo.size.height)
    }
  }
}

// MARK: Sound, drawn

/// Soft rings around Loro that swell with the voice in the air.
struct Rings: View {
  let level: Double
  let open: Bool
  let speaking: Bool
  let frozenAt: Double?
  @Environment(\.accessibilityReduceMotion) private var reduce
  var body: some View {
    Group {
      if let frozenAt { rings(at: frozenAt) }
      else if reduce { rings(at: 0) }
      else { TimelineView(.animation) { c in rings(at: c.date.timeIntervalSinceReferenceDate) } }
    }
    .allowsHitTesting(false)
  }
  private func rings(at t: Double) -> some View {
    let active = open || speaking
    let base = active ? 0.5 + 0.5 * min(max(level, 0), 1) : 0
    let tint = speaking ? Palette.leaf : Palette.sun
    return ZStack {
      ForEach(0..<3, id: \.self) { i in
        let phase = (t / 2.4 + Double(i) / 3).truncatingRemainder(dividingBy: 1)
        Circle()
          .fill(tint.opacity(active ? (0.22 - 0.2 * phase) * base : 0))
          .scaleEffect(0.72 + 0.36 * phase + 0.08 * base)
      }
      Circle().fill(Palette.sunSoft).scaleEffect(0.78)
    }
  }
}

/// Bars that move with the voice.
struct Waveform: View {
  let level: Double
  let tint: Color
  let frozenAt: Double?
  private let bars = 23
  var body: some View {
    Group {
      if let frozenAt { row(at: frozenAt) }
      else { TimelineView(.animation) { c in row(at: c.date.timeIntervalSinceReferenceDate) } }
    }
    .frame(height: 32)
    .accessibilityHidden(true)
  }
  private func row(at t: Double) -> some View {
    HStack(spacing: 3) {
      ForEach(0..<bars, id: \.self) { i in
        let x = Double(i) / Double(bars - 1)
        // Taller in the middle, each bar on its own rhythm.
        let shape = sin(x * .pi)
        let wobble = (sin(t * 9 + Double(i) * 1.7) + sin(t * 5.3 + Double(i) * 0.9)) / 4 + 0.5
        let h = 4 + 28 * shape * (0.12 + min(max(level, 0), 1) * wobble)
        Capsule().fill(tint).frame(width: 3, height: max(4, h))
      }
    }
  }
}

/// Three dots taking turns: Loro is working on it.
struct ThinkingDots: View {
  let frozenAt: Double?
  var body: some View {
    Group {
      if let frozenAt { row(at: frozenAt) }
      else { TimelineView(.animation) { c in row(at: c.date.timeIntervalSinceReferenceDate) } }
    }
    .frame(height: 32)
    .accessibilityHidden(true)
  }
  private func row(at t: Double) -> some View {
    HStack(spacing: 6) {
      ForEach(0..<3, id: \.self) { i in
        let p = (sin(t * 5 - Double(i) * 0.9) + 1) / 2
        Circle().fill(Palette.sunDeep).frame(width: 9, height: 9)
          .scaleEffect(0.7 + 0.5 * p).opacity(0.45 + 0.55 * p)
      }
    }
  }
}
