import LoroKit
import SwiftUI

// "Soporte": he writes to the Loro team (a problem, a question or an idea) and reads their answers
// in the same place. The box is always ready; his earlier messages sit under it, newest first,
// each with where it stands and the team's answer when there is one.

public struct SupportView: View {
  @Bindable var model: SupportModel
  let onBack: () -> Void
  var frozenAt: Double?
  var startAt: UnitPoint?
  @State private var shown = false
  /// Long messages he opened to read whole.
  @State private var opened: Set<String> = []
  @FocusState private var writing: Bool

  /// - Parameters:
  ///   - startAt: where the page starts scrolled to, for pictures of its lower half.
  public init(model: SupportModel, onBack: @escaping () -> Void, frozenAt: Double? = nil, startAt: UnitPoint? = nil) {
    self.model = model; self.onBack = onBack; self.frozenAt = frozenAt; self.startAt = startAt
  }

  private var w: Words { Words(model.lang) }
  private var lang: Lang { model.lang }
  private var visible: Bool { shown || frozenAt != nil }

  public var body: some View {
    Screen {
      VStack(spacing: 0) {
        PushedBar(w("Soporte", "Support"), lang: lang, onBack: onBack) { refreshButton }
        ScrollView {
          VStack(alignment: .leading, spacing: Space.lg) {
            // The flag for a short screen is only known inside `Screen`.
            CompactReader { compact in compose(compact: compact) }
              .arrives(0, shown: visible)
            history.arrives(1, shown: visible)
          }
          .padding(.horizontal, Space.screen)
          .padding(.top, Space.xs)
          .padding(.bottom, Space.xl)
        }
        .scrollBounceBehavior(.basedOnSize)
        .dismissesKeyboardOnScroll()
        .defaultScrollAnchor(startAt)
        .refreshable { await model.refresh() }
        .safeAreaInset(edge: .bottom, spacing: 0) { bottomBar }
      }
    }
    .task { await model.load() }
    .onAppear { shown = true }
    .motion(Motion.move, value: model.phase)
    .motion(Motion.move, value: model.tickets.map(\.id))
    .motion(Motion.quick, value: model.notice)
    .motion(Motion.quick, value: model.boxError)
    .motion(Motion.quick, value: model.counter)
  }

  /// Asks for the list again; turns into a spinner while it's on its way.
  @ViewBuilder private var refreshButton: some View {
    if model.refreshing {
      ProgressView().controlSize(.small).tint(Palette.sunDeep)
        .frame(width: Size.tap, height: Size.tap)
        .accessibilityLabel(w("Actualizando", "Refreshing"))
    } else {
      IconButton("arrow.clockwise", label: w("Actualizar", "Refresh"), look: .plain) {
        Task { await model.refresh() }
      }
    }
  }

  // MARK: Writing

  private func compose(compact: Bool) -> some View {
    VStack(alignment: .leading, spacing: compact ? Space.sm : Space.md) {
      HStack(alignment: .center, spacing: Space.sm) {
        MascotBadge(model.mood, diameter: compact ? 52 : 64, frozenAt: frozenAt)
        VStack(alignment: .leading, spacing: 2) {
          Text(w("Cuéntanos qué pasó", "Tell us what happened")).loroText(.title)
            .lineLimit(2).minimumScaleFactor(0.8)
            .fixedSize(horizontal: false, vertical: true)
            .accessibilityAddTraits(.isHeader)
          Text(w("Le llega al equipo de Loro.", "It goes to the Loro team."))
            .loroText(.support, color: Palette.muted).fixedSize(horizontal: false, vertical: true)
        }
      }
      VStack(alignment: .leading, spacing: Space.xxs) {
        // Chips carry their own air above and below, so the rows need none between them.
        FlowLayout(spacing: Space.xs, lineSpacing: 0) {
          ForEach(SupportTopic.allCases, id: \.self) { topic in
            Chip(SupportLogic.topicName(topic, w), on: model.topic == topic) { model.topic = topic }
          }
        }
        .disabled(model.sending)
        .accessibilityElement(children: .contain)
        .accessibilityLabel(w("De qué se trata", "What it's about"))
        box(compact: compact)
        underBox
      }
    }
  }

  private func box(compact: Bool) -> some View {
    ZStack(alignment: .topLeading) {
      // The example, drawn here so it is always quiet grey; it changes with the kind of message.
      Text(SupportLogic.placeholder(model.topic, w))
        .loroText(.body, color: Palette.muted.opacity(0.55))
        .fixedSize(horizontal: false, vertical: true)
        .opacity(model.text.isEmpty ? 1 : 0)
        .allowsHitTesting(false).accessibilityHidden(true)
      TextField("", text: $model.text, axis: .vertical)
        .textFieldStyle(.plain)
        .font(.loro(.body))
        .foregroundStyle(Palette.ink)
        .lineSpacing(3)
        // Past six lines the words scroll inside the box, so what's under it stays in reach.
        .lineLimit(1...6)
        .focused($writing)
    }
    // Room for a few lines from the start, so it reads as a place to explain, not a one-word field.
    .frame(maxWidth: .infinity, minHeight: compact ? 66 : 96, alignment: .topLeading)
    .padding(.horizontal, Space.md)
    .padding(.vertical, Space.sm)
    .background(boxShape.fill(Palette.surface))
    .overlay(boxShape.strokeBorder(ring, lineWidth: writing || model.boxError != nil ? 2 : 1))
    .contentShape(Rectangle())
    .onTapGesture { writing = true }
    .accessibilityLabel(w("Tu mensaje", "Your message"))
    .disabled(model.sending)
    .motion(Motion.quick, value: writing)
  }
  private var boxShape: RoundedRectangle { RoundedRectangle(cornerRadius: Radius.md, style: .continuous) }
  private var ring: Color { model.boxError != nil ? Palette.bad : writing ? Palette.green : Palette.line }

  /// Under the box: what's wrong with the message, and how much room is left once it runs low.
  @ViewBuilder private var underBox: some View {
    if model.boxError != nil || model.counter != nil {
      HStack(alignment: .firstTextBaseline, spacing: Space.xs) {
        if let error = model.boxError {
          Label(error, systemImage: "exclamationmark.circle.fill")
            .loroText(.caption, color: Palette.bad)
            .fixedSize(horizontal: false, vertical: true)
        }
        Spacer(minLength: 0)
        if let counter = model.counter {
          Text(counter).loroText(.caption, color: model.overLimit ? Palette.bad : Palette.muted)
            .fontWeight(model.overLimit ? .bold : .medium)
            .fixedSize()
        }
      }
      .padding(.top, Space.xxs)
      .padding(.horizontal, Space.xxs)
      .transition(.rise)
    }
  }

  // MARK: What he sent before

  private var history: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      SectionLabel(w("Tus mensajes", "Your messages"))
      switch model.phase {
      case .loading:
        LoadingNote(text: w("Buscando tus mensajes…", "Getting your messages…"))
      case .failed(let sentence):
        // Writing still works without the list, so its failure stays small.
        VStack(alignment: .leading, spacing: Space.xs) {
          NoticeLine(kind: .bad, text: sentence)
          LoroButton(w("Intentar otra vez", "Try again"), kind: .quiet, size: .regular, fill: false) {
            Task { await model.retry() }
          }
        }
      case .ready:
        if model.tickets.isEmpty {
          Card(.soft) {
            Text(w("Todavía no nos has escrito. Lo que mandes y lo que te respondamos queda aquí.", "You haven't written to us yet. What you send and what we answer stays here."))
              .loroText(.support, color: Palette.muted)
              .fixedSize(horizontal: false, vertical: true)
          }
        } else {
          VStack(spacing: Space.sm) {
            ForEach(model.tickets) { ticket in
              TicketCard(ticket: ticket, lang: lang, now: model.now(), open: opened.contains(ticket.id)) {
                if opened.contains(ticket.id) { opened.remove(ticket.id) } else { opened.insert(ticket.id) }
              }
              .transition(.rise)
            }
          }
        }
      }
    }
  }

  // MARK: The button

  private var bottomBar: some View {
    VStack(spacing: Space.xs) {
      if let notice = model.notice {
        NoticeLine(kind: notice.ok ? .ok : .bad, text: notice.text).transition(.rise)
      }
      LoroButton(model.sending ? w("Enviando…", "Sending…") : w("Enviar", "Send"), busy: model.sending) {
        // The keyboard steps aside so the answer to "did it go?" is in view.
        writing = false
        Task { await model.send() }
      }
      .disabled(!model.canSend && !model.sending)
    }
    .padding(.horizontal, Space.screen)
    .padding(.top, Space.xs)
    .padding(.bottom, Space.sm)
    .background(alignment: .top) {
      Palette.page.ignoresSafeArea(edges: .bottom)
        .overlay(alignment: .top) { Rectangle().fill(Palette.line).frame(height: 1) }
    }
  }
}

/// One message he sent: where it stands, when, his words, and the team's answer under them.
struct TicketCard: View {
  let ticket: SupportTicket
  let lang: Lang
  let now: Date
  /// A long message shown whole.
  let open: Bool
  let toggle: () -> Void

  /// Longer than this and the card shows the start, with a way to read the rest.
  static let longFrom = 220

  var body: some View {
    let w = Words(lang)
    let long = ticket.message.count > TicketCard.longFrom
    Card {
      VStack(alignment: .leading, spacing: Space.sm) {
        HStack(alignment: .center, spacing: Space.xs) {
          StatusPill(SupportLogic.statusName(ticket.status, w), tone: SupportLogic.statusTone(ticket.status))
          Spacer(minLength: Space.xs)
          Text(SupportLogic.when(ticket.createdAt, lang: lang, now: now))
            .loroText(.caption, color: Palette.muted).lineLimit(1)
        }
        VStack(alignment: .leading, spacing: Space.xxs) {
          Text(SupportLogic.label(ticket, w)).loroText(.caption, color: Palette.muted).lineLimit(1)
          Text(ticket.message).loroText(.body)
            .lineLimit(long && !open ? 4 : nil)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
          if long {
            Button(action: toggle) {
              Text(open ? w("Ver menos", "Show less") : w("Ver todo", "Show all"))
                .loroText(.caption, color: Palette.green).fontWeight(.bold)
                .frame(minHeight: Size.tap)
                .contentShape(Rectangle())
            }
            .buttonStyle(PressScale())
          }
        }
        if !ticket.reply.isEmpty { reply(w) }
      }
    }
  }

  /// The team's answer, set apart in green so it is the first thing found on coming back.
  private func reply(_ w: Words) -> some View {
    VStack(alignment: .leading, spacing: Space.xxs) {
      HStack(alignment: .firstTextBaseline, spacing: Space.xxs + 2) {
        Image(systemName: "arrowshape.turn.up.left.fill").font(.system(size: 11, weight: .bold)).foregroundStyle(Palette.green)
        Text(w("El equipo de Loro", "The Loro team")).loroText(.caption, color: Palette.green).fontWeight(.bold).lineLimit(1)
        Spacer(minLength: Space.xs)
        if let at = ticket.answeredAt {
          Text(SupportLogic.when(at, lang: lang, now: now)).loroText(.caption, color: Palette.muted).lineLimit(1)
        }
      }
      Text(ticket.reply).loroText(.body)
        .fixedSize(horizontal: false, vertical: true)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
    .padding(Space.sm)
    .background(RoundedRectangle(cornerRadius: Radius.md, style: .continuous).fill(Palette.greenSoft))
  }
}
