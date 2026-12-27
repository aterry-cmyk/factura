import LoroKit
import SwiftUI

// The Facturas tab: what's owed and what came in, then every invoice or estimate, newest first.

public struct DocumentsView: View {
  @Bindable var model: DocumentsModel
  let onOpen: (String) -> Void
  let onCreate: () -> Void
  var frozenAt: Double?
  @Environment(\.compact) private var compact
  @State private var shown = false

  /// - Parameters:
  ///   - model: keep it in the tab's own state, so the list is still there when a document closes.
  ///   - onOpen: a row was tapped; the id of the document to show.
  ///   - onCreate: "make a new one" (the plus, and the button on the empty page).
  public init(model: DocumentsModel, onOpen: @escaping (String) -> Void, onCreate: @escaping () -> Void, frozenAt: Double? = nil) {
    self.model = model; self.onOpen = onOpen; self.onCreate = onCreate; self.frozenAt = frozenAt
  }

  private var w: Words { Words(model.lang) }
  private var visible: Bool { shown || frozenAt != nil }
  /// This side has nothing at all (not "nothing matches"): Loro offers to make the first one.
  private var nothingYet: Bool { model.phase == .ready && model.rows.isEmpty && !model.filtered && !model.reloading }

  public var body: some View {
    Screen {
      VStack(spacing: 0) {
        TopBar(w("Facturas", "Invoices")) {
          // Yellow marks the one main thing to do; on the empty page that is the button under Loro.
          IconButton("plus", label: w("Nueva factura o estimado", "New invoice or estimate"), look: nothingYet ? .surface : .sun, action: onCreate)
        }
        SegmentSwitch(
          options: [(DocKind.invoice, w("Facturas", "Invoices")), (DocKind.estimate, w("Estimados", "Estimates"))],
          selection: Binding(get: { model.kind }, set: { model.setKind($0) }))
          .padding(.horizontal, Space.screen)
          .padding(.bottom, Space.xs)
        content
      }
    }
    .task { await model.load() }
    .onAppear { shown = true }
    .motion(Motion.move, value: model.phase)
    .motion(Motion.quick, value: model.kind)
    .motion(Motion.quick, value: model.searching)
  }

  @ViewBuilder private var content: some View {
    switch model.phase {
    case .loading:
      VStack(spacing: Space.md) {
        TotalsCard(model: model, w: w, placeholder: true)
        LoadingNote(text: w("Buscando tus facturas…", "Getting your invoices…"))
        Spacer(minLength: 0)
      }
      .padding(.horizontal, Space.screen)
      .padding(.top, Space.xs)
    case .failed(let sentence):
      ScrollView {
        LoroNote(mood: .sorry, text: sentence, actionTitle: w("Intentar otra vez", "Try again"), frozenAt: frozenAt) {
          Task { await model.retry() }
        }
        .padding(.horizontal, Space.screen)
      }
      .scrollBounceBehavior(.basedOnSize)
    case .ready:
      list
    }
  }

  private var list: some View {
    ScrollView {
      LazyVStack(spacing: Space.sm) {
        // The numbers step aside while searching, and on an account with nothing in it yet.
        if !model.searching && !(nothingYet && model.accountEmpty) {
          TotalsCard(model: model, w: w, placeholder: false)
            .padding(.horizontal, Space.screen)
            .arrives(0, shown: visible)
        }
        if !nothingYet {
          SearchField(text: $model.query, placeholder: w("Buscar cliente, número o concepto", "Search client, number or item"), clearLabel: w("Borrar", "Clear"))
            .padding(.horizontal, Space.screen)
            .arrives(1, shown: visible)
          chips.arrives(2, shown: visible)
        }
        rows
        if model.loadingMore {
          ProgressView().tint(Palette.sunDeep).padding(.vertical, Space.sm)
        }
        if let e = model.moreError {
          VStack(spacing: Space.xs) {
            NoticeLine(kind: .bad, text: e)
            LoroButton(w("Intentar otra vez", "Try again"), kind: .quiet, size: .compact, fill: false) {
              Task { if model.hasMore { await model.loadMore() } else { await model.refresh() } }
            }
          }
          .padding(.horizontal, Space.screen)
        }
      }
      .padding(.top, Space.xs)
      .padding(.bottom, Space.xl)
    }
    .scrollBounceBehavior(.basedOnSize)
    .dismissesKeyboardOnScroll()
    .refreshable { await model.refresh() }
  }

  private var chips: some View {
    ScrollViewReader { proxy in
      ScrollView(.horizontal) {
        HStack(spacing: Space.xs) {
          ForEach(DocsLogic.filters(kind: model.kind, w)) { f in
            Chip(f.label, on: model.filter == f.key) { model.setFilter(f.key) }
              .id(f.key)
          }
        }
        .padding(.horizontal, Space.screen)
      }
      .scrollIndicators(.hidden)
      // The chosen filter is always in view, also when it was set from the numbers above.
      .onAppear { proxy.scrollTo(model.filter, anchor: .center) }
      .onChange(of: model.filter) { withAnimation(Motion.move) { proxy.scrollTo(model.filter, anchor: .center) } }
    }
  }

  @ViewBuilder private var rows: some View {
    if model.rows.isEmpty {
      if model.reloading {
        LoadingNote(text: w("Buscando…", "Searching…"))
      } else if model.filtered {
        LoroNote(mood: .curious, text: w("Nada coincide con estos filtros.", "Nothing matches these filters."), small: true, frozenAt: frozenAt)
          .padding(.horizontal, Space.screen)
      } else {
        LoroNote(
          mood: .hello,
          text: model.accountEmpty
            ? w("Todavía no hay facturas ni estimados.", "No invoices or estimates yet.")
            : model.kind == .invoice ? w("Todavía no hay facturas.", "No invoices yet.") : w("Todavía no hay estimados.", "No estimates yet."),
          detail: w("Dime el trabajo y te hago \(model.kind == .invoice ? "la primera" : "el primero").", "Tell me the job and I'll make the first one."),
          actionTitle: model.kind == .invoice ? w("Hacer una factura", "Make an invoice") : w("Hacer un estimado", "Make an estimate"),
          actionKind: .primary, frozenAt: frozenAt, action: onCreate)
          .padding(.horizontal, Space.screen)
      }
    } else {
      ForEach(Array(model.rows.enumerated()), id: \.element.id) { index, row in
        Button {
          Haptic.tap()
          onOpen(row.id)
        } label: {
          DocRowView(row: row, w: w)
        }
        .buttonStyle(PressScale(0.98))
        .padding(.horizontal, Space.screen)
        .opacity(model.reloading ? 0.5 : 1)
        .arrives(min(index, 8) + 3, shown: visible)
        .onAppear {
          if row.id == model.rows.last?.id { Task { await model.loadMore() } }
        }
      }
    }
  }
}

// MARK: The numbers at the top

struct TotalsCard: View {
  let model: DocumentsModel
  let w: Words
  let placeholder: Bool
  @Environment(\.compact) private var compact

  var body: some View {
    let t = model.totals
    Card(.forest, padding: 0) {
      VStack(spacing: 0) {
        HStack(alignment: .top, spacing: Space.sm) {
          if model.kind == .invoice {
            number(w("Por cobrar", "To collect"), t.owed.cents) { model.setFilter("sent") }
            number(w("Cobrado · este mes", "Collected · this month"), t.collected.cents) { model.setFilter("paid") }
          } else {
            number(w("Esperando respuesta", "Awaiting an answer"), t.estimatesOpen.cents) { model.setFilter("sent") }
            number(w("Aceptados · este mes", "Accepted · this month"), t.estimatesAccepted.cents) { model.setFilter("accepted") }
          }
        }
        .padding(.horizontal, Space.card)
        .padding(.vertical, compact ? Space.sm : Space.card)
        if model.kind == .invoice, !placeholder, t.overdue.cents > 0 {
          Rectangle().fill(Palette.onForest.opacity(0.14)).frame(height: 1)
          Button {
            Haptic.select()
            model.setFilter("overdue")
          } label: {
            HStack(spacing: Space.xs) {
              Image(systemName: "exclamationmark.circle.fill").font(.system(size: 15, weight: .semibold)).foregroundStyle(Palette.sun)
              Text(w("Vencido", "Overdue")).loroText(.caption, color: Palette.onForestMuted).fontWeight(.semibold)
              Text(Money.format(t.overdue.cents, lang: model.lang, whole: true)).loroText(.bodyStrong, color: Palette.onForest)
                .lineLimit(1).fixedSize()
              Spacer(minLength: Space.xs)
              Text(w("Ver", "See")).loroText(.caption, color: Palette.sun).fontWeight(.bold)
              Image(systemName: "chevron.right").font(.system(size: 11, weight: .bold)).foregroundStyle(Palette.sun)
            }
            .padding(.horizontal, Space.card)
            .frame(minHeight: Size.tap)
            .contentShape(Rectangle())
          }
          .buttonStyle(PressScale(0.98))
          .accessibilityLabel(w("Vencido", "Overdue") + " " + Money.format(t.overdue.cents, lang: model.lang, whole: true))
        }
      }
    }
  }

  private func number(_ label: String, _ cents: Int, tap: @escaping () -> Void) -> some View {
    Button {
      Haptic.select()
      tap()
    } label: {
      VStack(alignment: .leading, spacing: Space.xxs) {
        Text(label).loroText(.caption, color: Palette.onForestMuted).lineLimit(1).minimumScaleFactor(0.75)
        Text(placeholder ? "—" : Money.format(cents, lang: model.lang, whole: true))
          .loroText(.figure, color: Palette.onForest)
          .lineLimit(1).minimumScaleFactor(0.5)
          .contentTransition(.numericText())
      }
      .frame(maxWidth: .infinity, minHeight: Size.tap, alignment: .leading)
      .contentShape(Rectangle())
    }
    .buttonStyle(PressScale(0.98))
    .disabled(placeholder)
  }
}

// MARK: One row

struct DocRowView: View {
  let row: DocRow
  let w: Words

  var body: some View {
    VStack(alignment: .leading, spacing: Space.xxs) {
      HStack(alignment: .firstTextBaseline, spacing: Space.sm) {
        Text(row.customer.isEmpty ? w("Sin nombre", "No name") : row.customer)
          .loroText(.bodyStrong).lineLimit(1).truncationMode(.middle)
        Spacer(minLength: 0)
        // The amount is never cut: the name gives way.
        Text(Money.format(row.totalCents, lang: w.lang)).loroText(.bodyStrong)
          .lineLimit(1).fixedSize().layoutPriority(1)
      }
      // On a narrow phone a scheduled row gives up its date first, then the tag's word (its
      // clock stays), so the number and the status are never cut.
      ViewThatFits(in: .horizontal) {
        facts(date: true, tagWord: true)
        if scheduled { facts(date: false, tagWord: true) }
        facts(date: true, tagWord: false)
      }
      if !row.summary.isEmpty {
        Text(row.summary).loroText(.support, color: Palette.muted).lineLimit(1)
      }
    }
    .padding(.horizontal, Space.card)
    .padding(.vertical, Space.sm)
    .frame(maxWidth: .infinity, minHeight: Size.tap, alignment: .leading)
    .background(shape.fill(Palette.surface))
    .overlay(shape.strokeBorder(Palette.line.opacity(0.7), lineWidth: 1))
    .contentShape(Rectangle())
    .accessibilityElement(children: .combine)
  }
  /// A send is waiting for its time (and the document can still go out).
  private var scheduled: Bool { row.scheduledSendAt?.isEmpty == false && (row.status == .draft || row.status == .sent) }

  private func facts(date: Bool, tagWord: Bool) -> some View {
    HStack(alignment: .center, spacing: Space.xs) {
      Text(date ? "\(row.number) · \(Dates.short(row.issueDate, lang: w.lang))" : row.number)
        .loroText(.caption, color: Palette.muted).lineLimit(1).fixedSize()
      if row.viewCount > 0 {
        HStack(spacing: 3) {
          Image(systemName: "eye.fill").font(.system(size: 11, weight: .semibold))
          Text("\(row.viewCount)").font(.loro(.caption))
        }
        .foregroundStyle(Palette.green)
        .fixedSize()
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(w(row.viewCount == 1 ? "Abierta 1 vez" : "Abierta \(row.viewCount) veces", row.viewCount == 1 ? "Opened once" : "Opened \(row.viewCount) times"))
      }
      if scheduled {
        HStack(spacing: 3) {
          Image(systemName: "clock.fill").font(.system(size: 11, weight: .semibold))
          if tagWord { Text(LaterLogic.tag(kind: row.kind, w)).font(.loro(.caption)).fontWeight(.semibold).lineLimit(1) }
        }
        .foregroundStyle(Palette.warn)
        .fixedSize()
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(LaterLogic.tag(kind: row.kind, w))
      }
      Spacer(minLength: 0)
      StatusPill(DocsLogic.statusLabel(kind: row.kind, status: row.status, overdue: row.overdue, w),
                 tone: DocsLogic.statusTone(kind: row.kind, status: row.status, overdue: row.overdue))
    }
  }

  private var shape: RoundedRectangle { RoundedRectangle(cornerRadius: Radius.lg, style: .continuous) }
}
