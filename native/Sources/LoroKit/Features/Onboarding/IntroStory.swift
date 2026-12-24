import AVFoundation
import SwiftUI

// The opening story, the first time someone opens Loro: he takes a client's call, writes the
// invoice, flies it over, and the money comes in. Four short clips of the same Loro as everywhere
// else. Skippable, seen once per phone, and left out when the phone asks for less motion.

public enum IntroStory {
  static let key = "loro.intro.seen"
  public static var seen: Bool {
    get { UserDefaults.standard.bool(forKey: key) }
    set { UserDefaults.standard.set(newValue, forKey: key) }
  }
  /// `cut`: the clip has no background of its own (Loro cut out, see-through around him), so it
  /// sits on a tile in the brand's sun colour. The flying scene is a whole picture and fills its tile.
  struct Scene { let clip: String; let cut: Bool; let es: String; let en: String }
  static let scenes = [
    Scene(clip: "intro-call", cut: true, es: "Tu cliente llama. Loro toma el trabajo.", en: "Your client calls. Loro takes the job."),
    Scene(clip: "intro-type", cut: true, es: "Loro escribe la factura por ti.", en: "Loro writes the invoice for you."),
    Scene(clip: "intro-fly", cut: false, es: "Y vuela a entregarla.", en: "And flies it over."),
    Scene(clip: "intro-cash", cut: true, es: "¡Cobrado!", en: "Paid!"),
  ]
}

public struct IntroStoryView: View {
  let lang: Lang
  let onDone: () -> Void
  /// For pictures: which scene to show, holding still.
  var startAt: Int
  var frozen: Bool
  @State private var index: Int
  @State private var cash = 0
  @Environment(\.compact) private var compact

  public init(lang: Lang, startAt: Int = 0, frozen: Bool = false, onDone: @escaping () -> Void) {
    self.lang = lang; self.onDone = onDone; self.startAt = startAt; self.frozen = frozen
    _index = State(initialValue: startAt)
  }

  public var body: some View {
    let w = Words(lang)
    let scene = IntroStory.scenes[min(index, IntroStory.scenes.count - 1)]
    Screen {
      CompactReader { compact in
        VStack(spacing: 0) {
          HStack {
            Spacer()
            Button(w("Saltar", "Skip"), action: finish)
              .buttonStyle(.loro(.quiet, size: .compact, fill: false))
          }
          .padding(.horizontal, Space.md)
          Spacer(minLength: Space.sm)
          IntroClip(name: scene.clip, cut: scene.cut, play: !frozen, onEnd: next)
            .id(scene.clip)
            .frame(maxWidth: compact ? 230 : 320)
            .aspectRatio(1, contentMode: .fit)
            .clipShape(RoundedRectangle(cornerRadius: Radius.xl + 8, style: .continuous))
            .elevation(.float)
            .padding(.horizontal, Space.xxl)
            .transition(.step)
          Spacer(minLength: Space.md)
          VStack(spacing: Space.xs) {
            Text(w(scene.es, scene.en))
              .loroText(.title).multilineTextAlignment(.center)
              .fixedSize(horizontal: false, vertical: true)
              .id(scene.clip)
              .transition(.rise)
            // On the last scene the money counts up.
            Text("+" + Money.format(cash * 100, lang: lang, whole: true))
              .loroText(.figure, color: Palette.green)
              .opacity(index == IntroStory.scenes.count - 1 ? 1 : 0)
              .contentTransition(.numericText())
          }
          .padding(.horizontal, Space.xl)
          Spacer(minLength: Space.md)
          HStack(spacing: Space.xs) {
            ForEach(0..<IntroStory.scenes.count, id: \.self) { i in
              Capsule().fill(i == index ? Palette.sun : Palette.line)
                .frame(width: i == index ? 22 : 8, height: 8)
            }
          }
          .accessibilityHidden(true)
          .padding(.bottom, Space.lg)
          LoroButton(index == IntroStory.scenes.count - 1 ? w("Empezar", "Get started") : w("Siguiente", "Next"), action: next)
            .padding(.horizontal, Space.screen)
            .padding(.bottom, Space.md)
        }
      }
    }
    .motion(Motion.move, value: index)
    .task(id: index) { await count() }
  }

  private func next() {
    if index >= IntroStory.scenes.count - 1 { finish() } else { index += 1 }
  }

  private func finish() {
    IntroStory.seen = true
    onDone()
  }

  /// "+$5,000" counting up while the last clip plays.
  private func count() async {
    guard index == IntroStory.scenes.count - 1 else { cash = 0; return }
    if frozen { cash = 5000; return }
    for step in 1...40 {
      try? await Task.sleep(nanoseconds: 30_000_000)
      if Task.isCancelled { return }
      withAnimation(Motion.quick) { cash = step * 125 }
    }
  }
}

/// One clip, playing once without sound over its own first frame (so there is never a black box).
/// A cut-out clip is drawn on the sun-coloured tile; nothing white is ever behind Loro.
struct IntroClip: View {
  let name: String
  let cut: Bool
  let play: Bool
  let onEnd: () -> Void
  @State private var player: AVPlayer?

  var body: some View {
    ZStack {
      if cut {
        Palette.sun
        // The same soft light as behind Loro's badge, so the tile isn't a flat block.
        GeometryReader { geo in
          RadialGradient(colors: [Color.white.opacity(0.45), .clear], center: UnitPoint(x: 0.3, y: 0.2), startRadius: 0, endRadius: geo.size.width * 0.8)
        }
      }
      BundleImage(name).image.resizable().scaledToFill()
      if let player { PlayerSurface(player: player) }
    }
    .onAppear {
      // Cut-out clips are HEVC with transparency (.mov); the whole-picture one is a plain .mp4.
      guard play, player == nil, let url = Bundle.module.url(forResource: name, withExtension: cut ? "mov" : "mp4") else { return }
      let p = AVPlayer(url: url)
      p.isMuted = true
      p.actionAtItemEnd = .pause
      player = p
      p.play()
    }
    .onDisappear { player?.pause() }
    .onReceive(NotificationCenter.default.publisher(for: .AVPlayerItemDidPlayToEndTime)) { note in
      guard let item = note.object as? AVPlayerItem, item === player?.currentItem else { return }
      onEnd()
    }
    .accessibilityHidden(true)
  }
}

/// Asks the player for frames that keep their transparency (without this a see-through clip plays on black).
let seeThroughFrames: [String: Any] = [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA]

#if os(iOS)
final class PlayerUIView: UIView {
  override static var layerClass: AnyClass { AVPlayerLayer.self }
  var playerLayer: AVPlayerLayer { layer as! AVPlayerLayer }
}

struct PlayerSurface: UIViewRepresentable {
  let player: AVPlayer
  func makeUIView(context: Context) -> PlayerUIView {
    let view = PlayerUIView()
    view.backgroundColor = .clear
    view.isOpaque = false
    view.playerLayer.pixelBufferAttributes = seeThroughFrames
    view.playerLayer.player = player
    view.playerLayer.videoGravity = .resizeAspectFill
    return view
  }
  func updateUIView(_ view: PlayerUIView, context: Context) {
    view.playerLayer.player = player
  }
}
#else
struct PlayerSurface: NSViewRepresentable {
  let player: AVPlayer
  func makeNSView(context: Context) -> NSView {
    let view = NSView()
    let layer = AVPlayerLayer(player: player)
    layer.pixelBufferAttributes = seeThroughFrames
    layer.videoGravity = .resizeAspectFill
    view.layer = layer
    view.wantsLayer = true
    return view
  }
  func updateNSView(_ view: NSView, context: Context) {}
}
#endif
