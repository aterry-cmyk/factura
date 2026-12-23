import SwiftUI

// Home: Loro, one question, and the fastest way to answer it — talk, or type.

/// What Home needs to draw itself. The app fills this from the server; previews fill it by hand.
public struct HomeState: Equatable {
  public var name: String
  public var lang: Lang
  public var draft: String
  /// Work he left half done, to pick up again.
  public var resume: Resume?
  public var examples: [String]
  public struct Resume: Hashable {
    public var kind: DocKind
    public var summary: String
    public init(kind: DocKind, summary: String) { self.kind = kind; self.summary = summary }
  }
  public init(name: String, lang: Lang = .es, draft: String = "", resume: Resume? = nil, examples: [String] = []) {
    self.name = name; self.lang = lang; self.draft = draft; self.resume = resume; self.examples = examples
  }
}

public struct HomeView: View {
  @Binding var state: HomeState
  let actions: Actions
  var frozenAt: Double?
  var now: Date
  @FocusState private var typing: Bool
  @State private var shown = false

  public struct Actions {
    var talk: () -> Void = {}
    var send: (String) -> Void = { _ in }
    var attach: () -> Void = {}
    var resume: () -> Void = {}
    var discard: () -> Void = {}
    var account: () -> Void = {}
    var chat: () -> Void = {}
    public init(talk: @escaping () -> Void = {}, send: @escaping (String) -> Void = { _ in }, attach: @escaping () -> Void = {}, resume: @escaping () -> Void = {}, discard: @escaping () -> Void = {}, account: @escaping () -> Void = {}, chat: @escaping () -> Void = {}) {
      self.talk = talk; self.send = send; self.attach = attach; self.resume = resume; self.discard = discard; self.account = account; self.chat = chat
    }
  }

  public init(state: Binding<HomeState>, actions: Actions = Actions(), frozenAt: Double? = nil, now: Date = Date()) {
    self._state = state; self.actions = actions; self.frozenAt = frozenAt; self.now = now
  }

  private var w: Words { Words(state.lang) }
  private var hasText: Bool { !state.draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
  private var visible: Bool { shown || frozenAt != nil }

  public var body: some View {
    Screen {
      VStack(spacing: 0) {
        header
        ScrollView {
          VStack(spacing: Space.lg) {
            CompactReader { hero($0) }
            if let r = state.resume { resumeCard(r).transition(.rise) }
            if !typing && !hasText { examples }
          }
          .padding(.horizontal, Space.screen)
          .padding(.top, Space.xs)
          .padding(.bottom, Space.md)
        }
        .scrollBounceBehavior(.basedOnSize)
        .scrollDismissesKeyboardCompat()
        composer
      }
    }
    .onAppear { shown = true }
    .motion(Motion.move, value: state.resume)
    .motion(Motion.quick, value: hasText)
  }

  private var header: some View {
    HStack(spacing: Space.xs) {
      Text(Greeting.now(w, name: state.name, date: now)).loroText(.heading).lineLimit(1).minimumScaleFactor(0.75)
      Spacer(minLength: Space.xs)
      IconButton("bubble.left.and.text.bubble.right", label: w("Pregúntale a Loro", "Ask Loro"), look: .surface, diameter: 38, action: actions.chat)
      Button(action: actions.account) {
        Text(String(state.name.prefix(1)).uppercased())
          .loroText(.bodyStrong, color: Palette.onForest)
          .frame(width: 38, height: 38)
          .background(Circle().fill(Palette.forest))
          .frame(width: Size.tap, height: Size.tap)
      }
      .buttonStyle(PressScale())
      .accessibilityLabel(w("Mi cuenta", "My account"))
    }
    .padding(.horizontal, Space.screen)
    .frame(minHeight: 52)
  }

  private func hero(_ compact: Bool) -> some View {
    VStack(spacing: Space.sm) {
      MascotBadge(typing ? .attentive : .idle, diameter: compact ? 88 : 128, frozenAt: frozenAt)
        .arrives(0, shown: visible)
      VStack(spacing: Space.xxs) {
        Text(w("¿Qué hacemos hoy?", "What are we making today?")).loroText(.display).multilineTextAlignment(.center)
          .lineLimit(1).minimumScaleFactor(0.7)
        Text(w("Dime el trabajo y te hago la factura o el estimado.", "Tell me the job and I'll write the invoice or estimate."))
          .loroText(.support, color: Palette.muted).multilineTextAlignment(.center)
          .fixedSize(horizontal: false, vertical: true)
      }
      .arrives(1, shown: visible)
    }
    .frame(maxWidth: .infinity)
    .padding(.top, compact ? 0 : Space.md)
  }

  private func resumeCard(_ r: HomeState.Resume) -> some View {
    Card(.sun) {
      HStack(spacing: Space.sm) {
        VStack(alignment: .leading, spacing: 2) {
          Text(w("Te quedaste aquí", "You left off here")).loroText(.bodyStrong).lineLimit(1).minimumScaleFactor(0.75)
          Text(r.summary).loroText(.support, color: Palette.muted).lineLimit(1)
        }
        .layoutPriority(1)
        Spacer(minLength: 0)
        IconButton("xmark", label: w("Descartar", "Discard"), look: .plain, diameter: 36, action: actions.discard)
        LoroButton(w("Seguir", "Continue"), kind: .strong, size: .compact, fill: false, action: actions.resume)
          .fixedSize()
      }
    }
    .arrives(2, shown: visible)
  }

  private var examples: some View {
    VStack(spacing: Space.xs) {
      SectionLabel(w("Por ejemplo", "For example"))
      ForEach(Array(state.examples.enumerated()), id: \.offset) { i, text in
        Button {
          Haptic.select()
          state.draft = text
          typing = true
        } label: {
          HStack(spacing: Space.sm) {
            Image(systemName: "quote.opening").font(.system(size: 13, weight: .bold)).foregroundStyle(Palette.sunDeep)
            Text(text).loroText(.support).multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
          }
          .padding(.horizontal, Space.md)
          .frame(minHeight: Size.field)
          .background(RoundedRectangle(cornerRadius: Radius.md, style: .continuous).fill(Palette.surface))
          .overlay(RoundedRectangle(cornerRadius: Radius.md, style: .continuous).strokeBorder(Palette.line, lineWidth: 1))
        }
        .buttonStyle(PressScale(0.98))
        .arrives(3 + i, shown: visible)
      }
    }
    .transition(.opacity)
  }

  /// The bar you answer with: add a photo, type, or — biggest of all — talk.
  private var composer: some View {
    HStack(alignment: .bottom, spacing: Space.xs) {
      HStack(alignment: .bottom, spacing: 0) {
        IconButton("plus", label: w("Agregar foto o planos", "Add a photo or plans"), look: .plain, action: actions.attach)
        TextField("", text: $state.draft, axis: .vertical)
          .accessibilityLabel(w("Dile a Loro el trabajo", "Tell Loro the job"))
          .background(alignment: .leading) {
            if state.draft.isEmpty {
              Text(w("Dile a Loro el trabajo…", "Tell Loro the job…")).loroText(.body, color: Palette.muted.opacity(0.7)).lineLimit(1)
                .allowsHitTesting(false).accessibilityHidden(true)
            }
          }
          .textFieldStyle(.plain)
          .font(.loro(.body))
          .foregroundStyle(Palette.ink)
          .lineLimit(1...5)
          .focused($typing)
          .padding(.vertical, Space.sm + 1)
          .padding(.trailing, Space.md)
      }
      .frame(minHeight: Size.field)
      .background(RoundedRectangle(cornerRadius: Radius.xl, style: .continuous).fill(Palette.surface))
      .overlay(RoundedRectangle(cornerRadius: Radius.xl, style: .continuous).strokeBorder(typing ? Palette.sun : Palette.line, lineWidth: typing ? 2 : 1))
      .elevation(.card)
      Button {
        if hasText {
          Haptic.tap()
          actions.send(state.draft)
        } else {
          Haptic.mic()
          actions.talk()
        }
      } label: {
        Image(systemName: hasText ? "arrow.up" : "mic.fill")
          .font(.system(size: 22, weight: .bold))
          .foregroundStyle(hasText ? Palette.onForest : Palette.forest)
          .contentTransition(.symbolEffect(.replace))
          .frame(width: Size.field + 4, height: Size.field + 4)
          .background(Circle().fill(hasText ? Palette.forest : Palette.sun))
          .elevation(hasText ? .card : .sun)
      }
      .buttonStyle(PressScale(0.92))
      .accessibilityLabel(hasText ? w("Enviar", "Send") : w("Hablar con Loro", "Talk to Loro"))
    }
    .padding(.horizontal, Space.md)
    .padding(.top, Space.xs)
    .padding(.bottom, Space.sm)
    .background(Palette.page)
  }
}
