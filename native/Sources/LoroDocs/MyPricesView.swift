import LoroKit
import SwiftUI

// "Mis precios": what he charges for one unit of each job. Loro uses these before guessing a
// price. He can tell Loro his prices in a sentence, fill in a number beside a common job, or add
// a line by hand; nothing is saved until Guardar.

public struct MyPricesView: View {
  @Bindable var model: MyPricesModel
  let onBack: () -> Void
  var frozenAt: Double?
  var startAt: UnitPoint?
  @State private var shown = false
  @State private var asking: String?

  /// - Parameters:
  ///   - startAt: where the page starts scrolled to, for pictures of its lower half.
  public init(model: MyPricesModel, onBack: @escaping () -> Void, frozenAt: Double? = nil, startAt: UnitPoint? = nil) {
    self.model = model; self.onBack = onBack; self.frozenAt = frozenAt; self.startAt = startAt
  }

  private var w: Words { Words(model.lang) }
  private var lang: Lang { model.lang }
  private var visible: Bool { shown || frozenAt != nil }
  /// Nothing saved yet: Loro says so, and the common jobs come first.
  private var empty: Bool { !model.lines.contains { !$0.isNew } }

  public var body: some View {
    Screen {
      VStack(spacing: 0) {
        PushedBar(w("Mis precios", "My prices"), lang: lang, onBack: onBack)
        switch model.phase {
        case .loading:
          intro.padding(.horizontal, Space.screen)
          LoadingNote(text: w("Buscando tus precios…", "Getting your prices…"))
          Spacer(minLength: 0)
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
    }
    .task { await model.load() }
    .onAppear { shown = true }
    .motion(Motion.move, value: model.phase)
    .confirmationDialog(w("¿Quitar este precio?", "Remove this price?"), isPresented: Binding(get: { asking != nil }, set: { if !$0 { asking = nil } }), titleVisibility: .visible) {
      Button(w("Quitar", "Remove"), role: .destructive) {
        if let id = asking { Task { await model.remove(id) } }
        asking = nil
      }
      Button(w("Cancelar", "Cancel"), role: .cancel) { asking = nil }
    } message: {
      Text(w("Loro deja de usarlo cuando hagas una factura.", "Loro stops using it when you make an invoice."))
    }
  }

  /// The one quiet line under the title.
  private var intro: some View {
    Text(w("Lo que tú cobras. Loro usa estos precios cuando no dices uno.", "What you charge. Loro uses these prices when you don't say one."))
      .loroText(.support, color: Palette.muted)
      .fixedSize(horizontal: false, vertical: true)
      .frame(maxWidth: .infinity, alignment: .leading)
  }

  // MARK: The page

  private var list: some View {
    ScrollViewReader { proxy in
      ScrollView {
        VStack(alignment: .leading, spacing: Space.lg) {
          intro.arrives(0, shown: visible)
          if empty {
            LoroNote(
              mood: .hello, text: w("Todavía no tienes precios.", "You don't have prices yet."),
              detail: w("Agrega los tuyos y Loro los usa.", "Add yours and Loro uses them."), small: true, frozenAt: frozenAt)
              .arrives(1, shown: visible)
            common.arrives(2, shown: visible)
            tell(badge: false).arrives(3, shown: visible)
            groups
            addButton
          } else {
            tell(badge: true).arrives(1, shown: visible)
            groups
            addButton
            common
          }
        }
        .padding(.horizontal, Space.screen)
        .padding(.top, Space.xxs)
        .padding(.bottom, Space.xl)
      }
      .scrollBounceBehavior(.basedOnSize)
      .dismissesKeyboardOnScroll()
      .defaultScrollAnchor(startAt)
      .refreshable { await model.load() }
      .onAppear {
        if let id = model.editing { proxy.scrollTo(id, anchor: .top) }
      }
      // A line just added (by hand, or read by Loro) comes into view.
      .onChange(of: model.editing) { _, id in
        if let id { withAnimation(Motion.move) { proxy.scrollTo(id, anchor: .top) } }
      }
      .onChange(of: model.lines.filter(\.isNew).count) { old, new in
        if new > old, model.editing == nil { withAnimation(Motion.move) { proxy.scrollTo("new", anchor: .top) } }
      }
    }
    .safeAreaInset(edge: .bottom, spacing: 0) { bottomBar }
    .motion(Motion.move, value: model.lines.map(\.id))
    .motion(Motion.move, value: model.editing)
    .motion(Motion.quick, value: model.notice)
  }

  private func tell(badge: Bool) -> some View {
    TellLoroBox(w: w, text: $model.text, reading: model.reading, canRead: model.canRead, error: model.readError, badge: badge, frozenAt: frozenAt) {
      Task { await model.read() }
    }
  }

  /// His list: the ones not saved yet, then a group per trade.
  @ViewBuilder private var groups: some View {
    ForEach(Array(model.groups.enumerated()), id: \.element.id) { index, group in
      VStack(spacing: Space.xs) {
        SectionLabel(group.title)
        RowGroup(items: group.lines) { line in
          if model.editing == line.id {
            PriceEditor(
              line: binding(line.id), lang: lang, missing: model.missing(line), removing: model.removing == line.id,
              remove: { if model.asksBeforeRemoving(line.id) { asking = line.id } else { Task { await model.remove(line.id) } } },
              done: { model.closeEditor() })
              .id(line.id)
              .transition(.opacity)
          } else {
            PriceRow(line: line, lang: lang, missing: model.missing(line)) { model.edit(line.id) }
              .id(line.id)
          }
        }
      }
      .id(group.id)
      .arrives(min(index, 6) + 2, shown: visible)
    }
  }

  private var addButton: some View {
    LoroButton(.quiet, size: .regular) {
      model.add()
    } label: {
      Label(w("Agregar un precio", "Add a price"), systemImage: "plus")
    }
  }

  /// "Trabajos comunes": jobs for his trades with the unit already there and the price to fill in.
  @ViewBuilder private var common: some View {
    let open = model.openStarters
    if !open.isEmpty {
      VStack(alignment: .leading, spacing: Space.xs) {
        SectionLabel(w("Trabajos comunes", "Common jobs"))
        Text(w("Pon solo el precio. Los que llenes se guardan con tu lista.", "Just add the price. The ones you fill in are saved with your list."))
          .loroText(.caption, color: Palette.muted).fixedSize(horizontal: false, vertical: true)
          .padding(.horizontal, Space.xxs)
        RowGroup(items: open) { starter in
          StarterRow(
            starter: starter, lang: lang,
            price: Binding(get: { model.starterPrices[starter.key] ?? "" }, set: { model.starterPrices[starter.key] = $0 }),
            problem: model.starterProblem(starter))
        }
      }
    }
  }

  private func binding(_ id: String) -> Binding<PriceLine> {
    Binding(
      get: { model.lines.first { $0.id == id } ?? PriceLine(id: id) },
      set: { new in
        if let i = model.lines.firstIndex(where: { $0.id == id }) { model.lines[i] = new }
      })
  }

  // MARK: The button

  private var bottomBar: some View {
    VStack(spacing: Space.xs) {
      if let notice = model.notice {
        NoticeLine(kind: notice.ok ? .ok : .bad, text: notice.text).transition(.rise)
      }
      LoroButton(model.saving ? w("Guardando…", "Saving…") : w("Guardar", "Save"), busy: model.saving) {
        Task { await model.save() }
      }
      .disabled(!model.canSave && !model.saving)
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
