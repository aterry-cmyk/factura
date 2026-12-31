import LoroKit
import QuickLook
import SwiftUI
#if canImport(UIKit)
import UIKit
#elseif canImport(AppKit)
import AppKit
#endif

// One invoice or estimate: whether the client has seen it, the document itself, the one thing to
// do next, the quieter things, and its history.

public struct DocumentView: View {
  @Bindable var model: DocumentModel
  let onBack: () -> Void
  let onOpen: (String) -> Void
  let onEdit: ((String) -> Void)?
  let onOpenWeb: ((String) -> Void)?
  var now: Date?
  var frozenAt: Double?
  var startAt: UnitPoint?
  @Environment(\.openURL) private var openURL
  @Environment(\.compact) private var compact
  @State private var confirmVoid = false

  /// - Parameters:
  ///   - onBack: leave this page.
  ///   - onOpen: show another document (the invoice just made from this estimate).
  ///   - onEdit: open a draft in the creator; nil hides "Editar".
  ///   - onOpenWeb: open one of Loro's web pages (the project of an accepted estimate); nil hides it.
  ///   - now: a fixed "now", for pictures.
  ///   - startAt: where the page starts scrolled to, for pictures of its lower half.
  public init(model: DocumentModel, onBack: @escaping () -> Void, onOpen: @escaping (String) -> Void, onEdit: ((String) -> Void)? = nil, onOpenWeb: ((String) -> Void)? = nil, now: Date? = nil, frozenAt: Double? = nil, startAt: UnitPoint? = nil) {
    self.model = model; self.onBack = onBack; self.onOpen = onOpen; self.onEdit = onEdit; self.onOpenWeb = onOpenWeb; self.now = now; self.frozenAt = frozenAt; self.startAt = startAt
  }

  private var w: Words { Words(model.lang) }
  private var clock: Date { now ?? Date() }

  public var body: some View {
    Screen {
      VStack(spacing: 0) {
        PushedBar(title, lang: model.lang, onBack: onBack) {
          if let doc = model.doc {
            let overdue = DocsLogic.isOverdue(kind: doc.kind, status: doc.status, dueDate: doc.dueDate, today: DocsLogic.todayIso(clock))
            let pill = StatusPill(DocsLogic.statusLabel(kind: doc.kind, status: doc.status, overdue: overdue, w),
                                  tone: DocsLogic.statusTone(kind: doc.kind, status: doc.status, overdue: overdue))
            // "Editar" is also up here, in sight, for as long as the document can be changed. On
            // a narrow phone the title keeps its number and the pencil stays down with the rest.
            if onEdit != nil, model.phase == .ready, model.plan.all.contains(.edit) {
              ViewThatFits(in: .horizontal) {
                HStack(spacing: Space.xs) {
                  IconButton("pencil", label: DocsLogic.title(.edit, kind: doc.kind, w), look: .surface) { run(.edit) }
                    .disabled(model.working)
                  pill
                }
                pill
              }
            } else {
              pill
            }
          }
        }
        switch model.phase {
        case .loading:
          LoadingNote(text: w("Abriendo…", "Opening…"))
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
          if let detail = model.detail { page(detail) }
        }
      }
    }
    .task { await model.load() }
    // Good news says its piece and leaves; a problem stays until the next thing is tried.
    .task(id: model.notice) {
      guard let n = model.notice, n.kind == .ok else { return }
      try? await Task.sleep(nanoseconds: 4_000_000_000)
      if !Task.isCancelled, model.notice == n { model.notice = nil }
    }
    .motion(Motion.move, value: model.phase)
    .motion(Motion.move, value: model.notice)
    .motion(Motion.move, value: model.askShared)
    .motion(Motion.move, value: model.askResend)
    .motion(Motion.move, value: model.doc?.scheduledSendAt)
    .motion(Motion.quick, value: model.detail?.followUps)
    .sheet(isPresented: $model.showSend) {
      SendSheet(model: model, now: now) { openOwnWhatsApp() }
        // The ways fit in half the screen; typing a number or picking a time gets all of it.
        .presentationDetents(model.sendStep == .ways ? [.medium, .large] : [.large])
        .presentationDragIndicator(.visible)
    }
    .onChange(of: model.showSend) { _, showing in
      if !showing { model.sheetClosed() }
    }
    .confirmationDialog(voidQuestion, isPresented: $confirmVoid, titleVisibility: .visible) {
      Button(w("Anular", "Void"), role: .destructive) { Task { await model.perform(.void) } }
      Button(w("No, dejarla", "No, keep it"), role: .cancel) {}
    } message: {
      Text(w("No se puede deshacer.", "This can't be undone."))
    }
    .quickLookPreview($model.pdfFile)
  }

  private var title: String {
    guard let doc = model.doc else { return w("Documento", "Document") }
    return "\(doc.kind == .invoice ? w("Factura", "Invoice") : w("Estimado", "Estimate")) \(doc.number)"
  }

  private var voidQuestion: String {
    guard let doc = model.doc else { return w("¿Anular?", "Void?") }
    return doc.kind == .invoice ? w("¿Anular la factura \(doc.number)?", "Void invoice \(doc.number)?") : w("¿Anular el estimado \(doc.number)?", "Void estimate \(doc.number)?")
  }

  // MARK: The page

  private func page(_ detail: DocDetail) -> some View {
    let doc = detail.doc
    let plan = model.plan
    return ScrollView {
      VStack(spacing: Space.md) {
        DocHero(detail: detail, w: w, now: clock, frozenAt: frozenAt)
        if model.askResend && doc.status == .sent {
          resendQuestion(doc).transition(.rise)
        }
        if let line = scheduledLine(doc) {
          scheduled(line).transition(.rise)
        }
        if model.askShared && doc.status == .draft {
          sharedQuestion(doc).transition(.rise)
        }
        if FollowUpLogic.shows(detail), let follow = detail.followUps {
          followUps(follow, doc)
        }
        if doc.kind == .estimate, doc.status == .accepted, let onOpenWeb { projectOffer(detail, onOpenWeb) }
        // No address yet on a document that can still be changed: the editor has the field.
        if onEdit != nil, plan.all.contains(.edit), DocsLogic.offersJobAddress(doc) {
          LoroButton(.quiet, size: .compact, fill: false) {
            run(.edit)
          } label: {
            Label(DocsLogic.addJobAddress(w), systemImage: "mappin.and.ellipse")
          }
          .disabled(model.working)
          .frame(maxWidth: .infinity, alignment: .leading)
        }
        DocPaper(detail: detail, appLang: model.lang)
        if let strong = plan.strong {
          LoroButton(DocsLogic.title(strong, kind: doc.kind, w), kind: .strong, size: .regular, busy: model.busy == strong) { run(strong) }
            .disabled(model.working)
        }
        quietActions(detail, plan.quiet)
        if let danger = plan.danger {
          LoroButton(DocsLogic.title(danger, kind: doc.kind, w), kind: .danger, size: .regular, busy: model.busy == danger) { run(danger) }
            .disabled(model.working)
        }
        history(detail)
      }
      .padding(.horizontal, Space.screen)
      .padding(.top, Space.xs)
      .padding(.bottom, Space.xl)
    }
    .scrollBounceBehavior(.basedOnSize)
    .defaultScrollAnchor(startAt)
    .refreshable { await model.load() }
    .safeAreaInset(edge: .bottom, spacing: 0) { bottomBar(doc, plan) }
  }

  /// What just happened, and the one main thing to do next.
  @ViewBuilder private func bottomBar(_ doc: Doc, _ plan: DocsLogic.ActionPlan) -> some View {
    if plan.primary != nil || model.notice != nil {
      VStack(spacing: Space.xs) {
        if let n = model.notice {
          NoticeLine(kind: n.kind == .ok ? .ok : n.kind == .warn ? .warn : .bad, text: n.text).transition(.rise)
        }
        if let primary = plan.primary {
          LoroButton(DocsLogic.title(primary, kind: doc.kind, w), busy: model.busy == primary) { run(primary) }
            .disabled(model.working)
        }
      }
      .padding(.horizontal, Space.screen)
      .padding(.top, Space.xs)
      .padding(.bottom, Space.sm)
      .background(Palette.page)
    }
  }

  // MARK: Pieces

  private func sharedQuestion(_ doc: Doc) -> some View {
    Card(.sun) {
      VStack(alignment: .leading, spacing: Space.sm) {
        Text(w(doc.kind == .invoice ? "¿Ya se la mandaste?" : "¿Ya se lo mandaste?", "Did you send it?")).loroText(.bodyStrong)
        let yes = LoroButton(w(doc.kind == .invoice ? "Sí, marcar como enviada" : "Sí, marcar como enviado", "Yes, mark it sent"), kind: .strong, size: .compact, fill: false, busy: model.busy == .send) {
          Task { await model.confirmShared() }
        }
        .fixedSize()
        let no = LoroButton(w("Todavía no", "Not yet"), kind: .quiet, size: .compact, fill: false) { model.askShared = false }
          .fixedSize()
        // Side by side when there's room; one under the other on a narrow phone, never cut.
        ViewThatFits(in: .horizontal) {
          HStack(spacing: Space.xs) { yes; no }
          VStack(alignment: .leading, spacing: 0) { yes; no }
        }
      }
    }
  }

  /// A sent document was just changed: "Guardada. ¿Se la mandas otra vez?"
  private func resendQuestion(_ doc: Doc) -> some View {
    Card(.sun) {
      VStack(alignment: .leading, spacing: Space.sm) {
        Text(EditLogic.resendQuestion(kind: doc.kind, w)).loroText(.bodyStrong).fixedSize(horizontal: false, vertical: true)
        let yes = LoroButton(EditLogic.resendYes(w), kind: .strong, size: .compact, fill: false) { model.openSend() }
          .fixedSize()
        let no = LoroButton(EditLogic.resendNo(w), kind: .quiet, size: .compact, fill: false) { model.askResend = false }
          .fixedSize()
        ViewThatFits(in: .horizontal) {
          HStack(spacing: Space.xs) { yes; no }
          VStack(alignment: .leading, spacing: 0) { yes; no }
        }
      }
    }
  }

  /// "Programada: mañana a las 8:00 a. m., por texto", only while the document can still go out.
  private func scheduledLine(_ doc: Doc) -> String? {
    guard doc.status == .draft || doc.status == .sent else { return nil }
    return LaterLogic.scheduledLine(kind: doc.kind, at: doc.scheduledSendAt, channel: doc.scheduledChannel, now: clock, lang: model.lang, calendar: model.calendar)
  }

  private func scheduled(_ line: String) -> some View {
    Card(.sun) {
      VStack(alignment: .leading, spacing: Space.sm) {
        HStack(alignment: .firstTextBaseline, spacing: Space.xs) {
          Image(systemName: "clock.fill").font(.system(size: 14, weight: .semibold)).foregroundStyle(Palette.warn)
            .accessibilityHidden(true)
          Text(line).loroText(.bodyStrong).fixedSize(horizontal: false, vertical: true)
        }
        let change = LoroButton(w("Cambiar", "Change"), kind: .quiet, size: .compact, fill: false) { model.openLater(now: clock) }
          .fixedSize()
        let cancel = LoroButton(w("Cancelar", "Cancel"), kind: .quiet, size: .compact, fill: false, busy: model.cancelling) {
          Task { await model.cancelSchedule() }
        }
        .fixedSize()
        ViewThatFits(in: .horizontal) {
          HStack(spacing: Space.xs) { change; cancel }
          VStack(alignment: .leading, spacing: 0) { change; cancel }
        }
        .disabled(model.working)
      }
    }
  }

  /// Loro's automatic follow-ups: what he will do next, and the switch to stop him for this one.
  private func followUps(_ follow: FollowUps, _ doc: Doc) -> some View {
    Card(padding: 0) {
      VStack(alignment: .leading, spacing: 0) {
        // The title and the switch share a line; what Loro will do gets the whole width under them.
        HStack(alignment: .center, spacing: 0) {
          Text(FollowUpLogic.title(w)).loroText(.bodyStrong).lineLimit(1).minimumScaleFactor(0.8)
          Spacer(minLength: Space.xs)
          LoroSwitch(on: follow.on, label: FollowUpLogic.switchLabel(on: follow.on, w)) { on in
            Task { await model.setFollowUps(on) }
          }
          .disabled(model.working)
        }
        Text(FollowUpLogic.line(follow, kind: doc.kind, lang: model.lang, now: clock, calendar: model.calendar))
          .loroText(.caption, color: Palette.muted).fixedSize(horizontal: false, vertical: true)
          .frame(maxWidth: .infinity, alignment: .leading)
      }
      .padding(.horizontal, Space.card)
      .padding(.top, Space.xs)
      .padding(.bottom, Space.sm)
    }
  }

  private func projectOffer(_ detail: DocDetail, _ open: @escaping (String) -> Void) -> some View {
    Card(.sun) {
      VStack(alignment: .leading, spacing: Space.sm) {
        if let project = detail.projectId {
          Text(w("Este estimado ya es un proyecto.", "This estimate is already a project.")).loroText(.support)
            .fixedSize(horizontal: false, vertical: true)
          LoroButton(w("Ver el proyecto", "View the project"), kind: .quiet, size: .compact, fill: false) { open("/projects/\(project)") }
        } else {
          Text(w("Aceptado. Conviértelo en un proyecto para cobrarlo por hitos y mandar fotos del avance.", "Accepted. Turn it into a project to invoice it by milestones and send progress photos."))
            .loroText(.support).fixedSize(horizontal: false, vertical: true)
          LoroButton(w("Crear proyecto", "Create project"), kind: .quiet, size: .compact, fill: false) { open("/projects/new?from=\(detail.doc.id)") }
        }
      }
    }
  }

  private struct ActionItem: Identifiable {
    let action: DocsLogic.Action
    var id: String { action.rawValue }
  }

  @ViewBuilder private func quietActions(_ detail: DocDetail, _ actions: [DocsLogic.Action]) -> some View {
    let shown = actions.filter { $0 != .edit || onEdit != nil }.map(ActionItem.init)
    if !shown.isEmpty {
      RowGroup(items: shown) { item in
        let a = item.action
        if a == .shareLink, let url = URL(string: detail.publicUrl) {
          ShareLink(item: url) {
            NavRowLabel(icon: icon(a), title: DocsLogic.title(a, kind: detail.doc.kind, w), chevron: false)
          }
          .buttonStyle(PressScale(0.98))
          .disabled(model.working)
        } else {
          NavRow(icon: icon(a), tint: a == .markPaid || a == .markAccepted ? .green : .neutral,
                 title: DocsLogic.title(a, kind: detail.doc.kind, w), busy: model.busy == a, chevron: false) { run(a) }
            .disabled(model.working)
        }
      }
    }
  }

  private func icon(_ a: DocsLogic.Action) -> String {
    switch a {
    case .send, .resend: "paperplane"
    case .markPaid, .markAccepted: "checkmark.circle"
    case .markUnpaid: "arrow.uturn.backward"
    case .convert: "doc.badge.plus"
    case .edit: "pencil"
    case .shareLink: "square.and.arrow.up"
    case .copyLink: "link"
    case .viewAsClient: "eye"
    case .pdf: "arrow.down.doc"
    case .void: "xmark.circle"
    }
  }

  @ViewBuilder private func history(_ detail: DocDetail) -> some View {
    if !detail.events.isEmpty {
      VStack(spacing: Space.xs) {
        SectionLabel(w("Historial", "History"))
        Card(padding: 0) {
          VStack(spacing: 0) {
            ForEach(Array(detail.events.enumerated()), id: \.offset) { index, event in
              if index > 0 { Rectangle().fill(Palette.line.opacity(0.7)).frame(height: 1).padding(.leading, Space.card) }
              HStack(alignment: .firstTextBaseline, spacing: Space.sm) {
                Text(event.text).loroText(.support).fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: Space.xs)
                Text(Dates.ago(event.at, lang: model.lang, now: clock)).loroText(.caption, color: Palette.muted)
                  .lineLimit(1).fixedSize()
              }
              .padding(.horizontal, Space.card)
              .padding(.vertical, Space.sm)
            }
          }
        }
      }
      .padding(.top, Space.xs)
    }
  }

  // MARK: Doing

  private func run(_ action: DocsLogic.Action) {
    guard let detail = model.detail else { return }
    switch action {
    case .send, .resend:
      model.openSend()
    case .markPaid, .markUnpaid, .markAccepted:
      Task { await model.perform(action) }
    case .void:
      confirmVoid = true
    case .convert:
      Task { if let id = await model.convert() { onOpen(id) } }
    case .edit:
      onEdit?(detail.doc.id)
    case .copyLink:
      Task {
        guard let link = await model.linkToShare() else { return }
        copyToClipboard(link)
        model.linkCopied()
      }
    case .shareLink:
      break // a ShareLink, handled by the system
    case .viewAsClient:
      if let url = URL(string: detail.publicUrl) { openURL(url) }
    case .pdf:
      Task { await model.downloadPdf() }
    }
  }

  private func openOwnWhatsApp() {
    guard let link = model.detail?.whatsappShare, let url = URL(string: link) else { return }
    openURL(url)
    model.openedOwnWhatsApp()
  }

  private func copyToClipboard(_ text: String) {
    #if os(iOS)
    UIPasteboard.general.string = text
    #else
    NSPasteboard.general.clearContents()
    NSPasteboard.general.setString(text, forType: .string)
    #endif
  }
}

// MARK: Who, how much, and where it stands

/// The top of a document's page: the client, the amount that matters today, when it's due or
/// when it was paid, and whether the client has opened it.
struct DocHero: View {
  let detail: DocDetail
  let w: Words
  let now: Date
  var frozenAt: Double?

  var body: some View {
    let doc = detail.doc
    let today = DocsLogic.todayIso(now)
    let overdue = DocsLogic.isOverdue(kind: doc.kind, status: doc.status, dueDate: doc.dueDate, today: today)
    let late = doc.kind == .invoice && doc.status == .sent ? detail.lateFeeCents : 0
    let seen = DocsLogic.seenLine(customerName: doc.customer.name, kind: doc.kind, status: doc.status, viewCount: doc.viewCount ?? 0, lastViewedAt: doc.lastViewedAt, w, now: now)
    let opened = DocsLogic.hasBeenSeen(viewCount: doc.viewCount ?? 0)
    let happy = doc.status == .paid || doc.status == .accepted
    Card(.forest, padding: 0) {
      VStack(alignment: .leading, spacing: 0) {
        HStack(alignment: .center, spacing: Space.sm) {
          VStack(alignment: .leading, spacing: Space.xxs) {
            Text(doc.customer.company.isEmpty ? doc.customer.name : "\(doc.customer.name) · \(doc.customer.company)")
              .loroText(.bodyStrong, color: Palette.onForest).lineLimit(1).truncationMode(.middle)
            Text(Money.format(DocsLogic.headlineCents(kind: doc.kind, status: doc.status, totalCents: doc.totalCents, amountDueCents: detail.amountDueCents), lang: w.lang))
              .loroText(.figure, color: doc.status == .void ? Palette.onForestMuted : Palette.onForest)
              .lineLimit(1).minimumScaleFactor(0.5)
            HStack(alignment: .firstTextBaseline, spacing: Space.xxs) {
              if overdue {
                Image(systemName: "exclamationmark.circle.fill").font(.system(size: 12, weight: .semibold)).foregroundStyle(Palette.sun)
              }
              Text(DocsLogic.standing(kind: doc.kind, status: doc.status, dueDate: doc.dueDate, paidAt: doc.paidAt, paidVia: doc.paidVia, acceptedAt: doc.acceptedAt, lateFeeCents: late, today: today, w))
                .loroText(.caption, color: overdue ? Palette.sun : Palette.onForestMuted)
                .fixedSize(horizontal: false, vertical: true)
            }
          }
          Spacer(minLength: 0)
          if happy { Mascot(.celebrating, size: 64, frozenAt: frozenAt) }
        }
        .padding(Space.card)
        if let seen {
          Rectangle().fill(Palette.onForest.opacity(0.14)).frame(height: 1)
          HStack(alignment: .firstTextBaseline, spacing: Space.xs) {
            Image(systemName: opened ? "eye.fill" : "eye.slash")
              .font(.system(size: 13, weight: .semibold))
              .foregroundStyle(opened ? Palette.leaf : Palette.onForestMuted)
            Text(seen).loroText(.caption, color: opened ? Palette.onForest : Palette.onForestMuted)
              .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
          }
          .padding(.horizontal, Space.card)
          .padding(.vertical, Space.sm)
        }
      }
    }
    .accessibilityElement(children: .combine)
  }
}

// MARK: The document itself

/// The sheet's own colours. It is paper: white with dark ink in light and dark mode alike, and one
/// colour (Loro's ink green), the same as the PDF the client gets (lib/pdf.ts on the server).
enum Sheet {
  static let paper = Color(hex: 0xFFFFFF)
  static let ink = Color(hex: 0x1A1F24)
  static let muted = Color(hex: 0x667085)
  static let rule = Color(hex: 0xE3E7EC)
  static let soft = Color(hex: 0xF3F5F7)
  static let accent = Color(hex: 0x14261D)
  static let onAccent = Color(hex: 0xFFFFFF)
  static let onAccentSoft = Color(hex: 0xB9C9BF)
  static let hairline = Color(hex: 0x3A5145)
  static let good = Color(hex: 0x087A14)
  static let goodSoft = Color(hex: 0xE6F5E4)
  static let bad = Color(hex: 0xB3261E)
  static let badSoft = Color(hex: 0xFDECEA)
}

/// The invoice or estimate as the client's sheet: title and number, who it is from and for, the
/// card with the amount, the lines, the totals, and how to pay. Worded in the document's language.
struct DocPaper: View {
  let detail: DocDetail
  /// The app's language, for what is said to him rather than printed (the hint on the address).
  var appLang: Lang?
  @Environment(\.openURL) private var openURL
  private var doc: Doc { detail.doc }
  private var w: Words { Words(doc.lang) }
  private var lang: Lang { doc.lang }
  private var paid: Bool { doc.status == .paid }
  private var late: Int { doc.kind == .invoice && !paid && doc.status != .void ? detail.lateFeeCents : 0 }
  private var dueCents: Int { late > 0 ? detail.amountDueCents : doc.totalCents }
  private var dueLabel: String { doc.kind == .invoice && !paid ? w("Total a pagar", "Amount due") : w("Total", "Total") }
  @Environment(\.dynamicTypeSize) private var typeSize

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: Radius.lg, style: .continuous)
    return VStack(alignment: .leading, spacing: 0) {
      Rectangle().fill(Sheet.accent).frame(height: 6)
      VStack(alignment: .leading, spacing: Space.lg) {
        top
        Rectangle().fill(Sheet.rule).frame(height: 1)
        parties
        amountCard
        lines
        totals
        ForEach(extras, id: \.title) { e in
          VStack(alignment: .leading, spacing: Space.xxs) {
            label(e.title)
            ForEach(e.lines, id: \.self) { line in
              Text(line).loroText(.support, color: Sheet.ink).fixedSize(horizontal: false, vertical: true)
            }
          }
          .frame(maxWidth: .infinity, alignment: .leading)
        }
        Text(w("¡Gracias por su preferencia!", "Thank you for your business!"))
          .loroText(.bodyStrong, color: Sheet.accent).fixedSize(horizontal: false, vertical: true)
      }
      .padding(Space.lg)
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(Sheet.paper)
    .clipShape(shape)
    .overlay(shape.strokeBorder(Palette.line.opacity(0.7), lineWidth: 1))
    .elevation(.card)
  }

  /// A small label in capitals: "DE", "PARA", "CÓMO PAGAR".
  private func label(_ text: String, color: Color = Sheet.muted) -> some View {
    Text(text.uppercased()).loroText(.caption, color: color).fontWeight(.bold).tracking(0.8)
      .fixedSize(horizontal: false, vertical: true)
  }

  private var top: some View {
    let letters = DocsLogic.initials(doc.business.name)
    return HStack(alignment: .top, spacing: Space.sm) {
      VStack(alignment: .leading, spacing: Space.xxs) {
        Text(doc.kind == .invoice ? w("Factura", "Invoice") : w("Estimado", "Estimate"))
          .loroText(.display, color: Sheet.ink).lineLimit(1).minimumScaleFactor(0.7)
        ViewThatFits(in: .horizontal) {
          HStack(spacing: Space.xs) { number; tag }
          VStack(alignment: .leading, spacing: Space.xxs) { number; tag }
        }
      }
      Spacer(minLength: Space.xs)
      if letters != "?" {
        Text(letters).loroText(.heading, color: Sheet.onAccent).lineLimit(1)
          .frame(width: 56, height: 56)
          .background(RoundedRectangle(cornerRadius: Radius.md, style: .continuous).fill(Sheet.accent))
          .accessibilityHidden(true)
      }
    }
  }

  private var number: some View {
    Text("\(w("Número", "Number")) \(doc.number)").loroText(.support, color: Sheet.muted).lineLimit(1)
  }

  @ViewBuilder private var tag: some View {
    if paid || doc.status == .void {
      Text((paid ? w("Pagada", "Paid") : w("Anulada", "Void")).uppercased())
        .loroText(.caption, color: paid ? Sheet.good : Sheet.bad).fontWeight(.bold).tracking(0.6).lineLimit(1).fixedSize()
        .padding(.horizontal, Space.xs).padding(.vertical, 3)
        .background(Capsule().fill(paid ? Sheet.goodSoft : Sheet.badSoft))
    }
  }

  private var parties: some View {
    let from = ([doc.business.ownerName] + DocsLogic.businessLines(doc.business)).filter { !$0.isEmpty }
    var to: [String] = []
    if !doc.customer.email.isEmpty { to.append(doc.customer.email) }
    if !doc.customer.phone.isEmpty { to.append(Phone.pretty(doc.customer.phone)) }
    let business = doc.business.name.isEmpty ? w("Tu negocio", "Your business") : doc.business.name
    let de = party(w("De", "From"), business, strong: "", lines: from)
    // Where the work is done goes under the client, as on the PDF. A long address in half the
    // sheet would run to ten lines, so it gets the sheet's whole width under both instead.
    let wide = !DocsLogic.addressFitsInHalf(DocsLogic.jobAddress(doc))
    let client = party(w("Para", "Bill to"), doc.customer.name, strong: doc.customer.company, lines: to)
    let para = VStack(alignment: .leading, spacing: Space.sm) { client; jobAddress }
    // Side by side like the PDF when the names can stand in half the sheet; one under the other
    // when a long word would be broken in two, or the text is set very large.
    return Group {
      if DocsLogic.namesFitSideBySide([business, doc.customer.name]) && !typeSize.isAccessibilitySize {
        if wide {
          VStack(alignment: .leading, spacing: Space.md) {
            HStack(alignment: .top, spacing: Space.md) { de; client }
            jobAddress
          }
        } else {
          HStack(alignment: .top, spacing: Space.md) { de; para }
        }
      } else {
        VStack(alignment: .leading, spacing: Space.md) { de; para }
      }
    }
  }

  /// "DIRECCIÓN DEL TRABAJO" and the address, wrapped when long. Tapping it opens Maps.
  @ViewBuilder private var jobAddress: some View {
    let address = DocsLogic.jobAddress(doc)
    if !address.isEmpty {
      let block = VStack(alignment: .leading, spacing: 2) {
        label(DocsLogic.jobAddressLabel(w)).padding(.bottom, 2)
        Text(address).loroText(.caption, color: Sheet.ink).underline(color: Sheet.rule)
          .multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      if let url = DocsLogic.mapsURL(address) {
        Button {
          Haptic.tap()
          openURL(url)
        } label: {
          // A full finger tall, taking only its own room on the sheet.
          block.padding(.vertical, Space.xs).contentShape(Rectangle())
        }
        .buttonStyle(PressScale(0.98))
        .padding(.vertical, -Space.xs)
        .accessibilityHint(DocsLogic.openInMaps(Words(appLang ?? lang)))
      } else {
        block
      }
    }
  }

  private func party(_ heading: String, _ name: String, strong: String, lines: [String]) -> some View {
    VStack(alignment: .leading, spacing: 2) {
      label(heading).padding(.bottom, 2)
      Text(name).loroText(.bodyStrong, color: Sheet.ink).fixedSize(horizontal: false, vertical: true)
      if !strong.isEmpty { Text(strong).loroText(.caption, color: Sheet.ink).fixedSize(horizontal: false, vertical: true) }
      ForEach(lines, id: \.self) { line in
        // An email or a web address stays on one line (shortened in the middle if it must be)
        // rather than breaking after "…hernandez.co".
        if line.contains(" ") {
          Text(line).loroText(.caption, color: Sheet.muted).fixedSize(horizontal: false, vertical: true)
        } else {
          Text(line).loroText(.caption, color: Sheet.muted).lineLimit(1).truncationMode(.middle)
        }
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }

  private var amountCard: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      label(paid ? w("Pagada", "Paid") : dueLabel, color: Sheet.onAccentSoft)
      Text(Money.format(dueCents, lang: lang)).loroText(.display, color: Sheet.onAccent).lineLimit(1).minimumScaleFactor(0.5)
      Rectangle().fill(Sheet.hairline).frame(height: 1).padding(.vertical, 2)
      cardRow(w("Fecha", "Date"), Dates.shortWithYear(doc.issueDate, lang: lang))
      cardRow(doc.kind == .invoice ? w("Vence", "Due") : w("Válido hasta", "Valid until"), Dates.shortWithYear(doc.dueDate, lang: lang))
    }
    .padding(Space.md)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(RoundedRectangle(cornerRadius: Radius.md, style: .continuous).fill(Sheet.accent))
    .accessibilityElement(children: .combine)
  }

  private func cardRow(_ name: String, _ value: String) -> some View {
    HStack(alignment: .firstTextBaseline, spacing: Space.sm) {
      Text(name).loroText(.caption, color: Sheet.onAccentSoft).lineLimit(1)
      Spacer(minLength: Space.xs)
      Text(value).loroText(.caption, color: Sheet.onAccent).fontWeight(.bold).lineLimit(1).fixedSize().layoutPriority(1)
    }
  }

  private var lines: some View {
    VStack(spacing: 0) {
      HStack(spacing: Space.sm) {
        label(w("Descripción", "Description"))
        Spacer(minLength: Space.xs)
        label(w("Importe", "Amount"))
      }
      .padding(.horizontal, Space.sm).padding(.vertical, Space.xs)
      .background(RoundedRectangle(cornerRadius: Space.xs, style: .continuous).fill(Sheet.soft))
      ForEach(Array(doc.items.enumerated()), id: \.offset) { _, item in
        // The words get the whole width (a long description never ends up in a sliver beside a
        // long amount); the sum sits under them, beside how it was worked out ("2 × $175.00").
        VStack(alignment: .leading, spacing: 3) {
          Text(item.description).loroText(item.detail?.isEmpty == false ? .bodyStrong : .body, color: Sheet.ink)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
          if let more = item.detail, !more.isEmpty {
            Text(more).loroText(.caption, color: Sheet.muted).fixedSize(horizontal: false, vertical: true)
              .frame(maxWidth: .infinity, alignment: .leading)
          }
          HStack(alignment: .firstTextBaseline, spacing: Space.sm) {
            Text(DocsLogic.quantityLine(quantity: item.quantity, unitPriceCents: item.unitPriceCents, lang: lang))
              .loroText(.caption, color: Sheet.muted).lineLimit(1).minimumScaleFactor(0.7)
            Spacer(minLength: Space.xs)
            Text(Money.format(item.totalCents, lang: lang)).loroText(.bodyStrong, color: Sheet.ink).lineLimit(1).fixedSize().layoutPriority(1)
          }
        }
        .padding(.horizontal, Space.sm).padding(.vertical, Space.sm)
        Rectangle().fill(Sheet.rule).frame(height: 1)
      }
    }
  }

  private var totals: some View {
    VStack(spacing: Space.xs) {
      amount(w("Subtotal", "Subtotal"), doc.subtotalCents)
      if doc.taxCents > 0 { amount(DocsLogic.taxLabel(rate: doc.taxRate, state: doc.state, lang: lang), doc.taxCents) }
      if late > 0 {
        amount(w("Total", "Total"), doc.totalCents, strong: true)
        amount(w("Recargo por pago tardío (hoy)", "Late fee (today)"), late)
      }
      band(dueLabel, dueCents)
    }
  }

  private func amount(_ name: String, _ cents: Int, strong: Bool = false) -> some View {
    HStack(alignment: .firstTextBaseline, spacing: Space.sm) {
      Text(name).loroText(.support, color: strong ? Sheet.ink : Sheet.muted).fontWeight(strong ? .bold : .regular)
        .fixedSize(horizontal: false, vertical: true)
      Spacer(minLength: Space.xs)
      Text(Money.format(cents, lang: lang)).loroText(.support, color: Sheet.ink).fontWeight(strong ? .bold : .regular)
        .lineLimit(1).fixedSize().layoutPriority(1)
    }
    .padding(.horizontal, Space.sm)
  }

  /// The number that matters, on the band. On a narrow phone with a long amount it goes under its
  /// label rather than shrinking.
  private func band(_ name: String, _ cents: Int) -> some View {
    let figure = Text(Money.format(cents, lang: lang)).loroText(.heading, color: Sheet.onAccent).lineLimit(1).fixedSize()
    let title = Text(name).loroText(.bodyStrong, color: Sheet.onAccent).lineLimit(1).fixedSize()
    return ViewThatFits(in: .horizontal) {
      HStack(alignment: .firstTextBaseline, spacing: Space.sm) {
        title
        Spacer(minLength: Space.sm)
        figure
      }
      VStack(alignment: .trailing, spacing: 0) {
        title.frame(maxWidth: .infinity, alignment: .leading)
        figure
      }
    }
    .padding(.horizontal, Space.sm).padding(.vertical, Space.xs + 2)
    .background(RoundedRectangle(cornerRadius: Radius.sm, style: .continuous).fill(Sheet.accent))
    .padding(.top, Space.xxs)
    .accessibilityElement(children: .combine)
  }

  private var extras: [(title: String, lines: [String])] {
    var out: [(String, [String])] = []
    let pay = DocsLogic.paymentLines(doc.paymentMethods, lang: lang)
    if !pay.isEmpty { out.append((w("Cómo pagar", "How to pay"), pay)) }
    let terms = DocsLogic.lateFeeTerms(doc.lateFee, kind: doc.kind, lang: lang)
    if !terms.isEmpty { out.append((w("Recargo por pago tardío", "Late fee"), [terms])) }
    let notes = doc.notes.trimmingCharacters(in: .whitespacesAndNewlines)
    if !notes.isEmpty { out.append((w("Notas", "Notes"), [notes])) }
    return out
  }
}

// MARK: The ways to send

/// The sheet behind "Enviar": each way to send and where it goes; the client's cell and email
/// when they are missing; and "later", with its day, time and way.
public struct SendSheet: View {
  @Bindable var model: DocumentModel
  var now: Date?
  let onOwnWhatsApp: () -> Void

  /// - Parameter now: a fixed "now", for pictures.
  public init(model: DocumentModel, now: Date? = nil, onOwnWhatsApp: @escaping () -> Void) {
    self.model = model; self.now = now; self.onOwnWhatsApp = onOwnWhatsApp
  }

  private var w: Words { Words(model.lang) }
  private var clock: Date { now ?? Date() }
  private var kind: DocKind { model.doc?.kind ?? .invoice }

  public var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: Space.md) {
        switch model.sendStep {
        case .ways: ways
        case .contact: contact
        case .later: later
        }
        if let n = model.notice, n.kind != .ok {
          NoticeLine(kind: n.kind == .warn ? .warn : .bad, text: n.text).transition(.rise)
        }
      }
      .padding(.horizontal, Space.screen)
      .padding(.top, Space.xl)
      .padding(.bottom, Space.md)
    }
    .scrollBounceBehavior(.basedOnSize)
    .dismissesKeyboardOnScroll()
    .safeAreaInset(edge: .bottom, spacing: 0) { bottom }
    .background(Palette.page)
    .motion(Motion.move, value: model.notice)
    .motion(Motion.move, value: model.sendStep)
    .motion(Motion.quick, value: model.contactError)
  }

  private func heading(_ title: String, _ under: String) -> some View {
    VStack(alignment: .leading, spacing: Space.xxs) {
      Text(title).loroText(.heading).fixedSize(horizontal: false, vertical: true)
        .accessibilityAddTraits(.isHeader)
      Text(under).loroText(.support, color: Palette.muted).fixedSize(horizontal: false, vertical: true)
    }
  }

  // MARK: The ways

  private enum Row: Identifiable {
    case option(DocsLogic.SendOption)
    case later
    var id: String {
      switch self {
      case .option(let o): o.id
      case .later: "later"
      }
    }
  }

  @ViewBuilder private var ways: some View {
    let name = DocsLogic.firstName(model.doc?.customer.name ?? "")
    let rows = model.sendOptions.map(Row.option) + (model.laterWays.isEmpty ? [] : [.later])
    heading(
      w("¿Cómo se \(kind == .estimate ? "lo" : "la") mando\(name.isEmpty ? "" : " a \(name)")?", "How should I send it\(name.isEmpty ? "" : " to \(name)")?"),
      w("Le llega con el enlace para ver\(kind == .estimate ? "lo" : "la y pagarla").", "It arrives with the link to see it\(kind == .estimate ? "" : " and pay")."))
    RowGroup(items: rows) { row in
      switch row {
      case .option(let option):
        NavRow(icon: icon(option.way), tint: option.enabled ? (option.way == .email || option.way == .sms ? .sun : .green) : .neutral,
               title: option.title, detail: option.blocked ?? option.detail,
               titleColor: option.enabled ? Palette.ink : Palette.muted,
               busy: model.sending == option.way, chevron: option.enabled) {
          choose(option)
        }
        .disabled(!option.enabled || model.working)
      case .later:
        NavRow(icon: "clock", title: w("Enviar más tarde", "Send later"),
               detail: w("Escoge el día y la hora", "Pick the day and the time")) {
          model.openLater(now: clock)
        }
        .disabled(model.working)
      }
    }
  }

  /// A way the client has nothing for asks for it first; the rest go straight out.
  private func choose(_ option: DocsLogic.SendOption) {
    if let need = option.needs {
      model.askContact(need: need, then: .send(option.way))
    } else if option.way == .whatsappMine {
      onOwnWhatsApp()
    } else {
      Task { await model.send(option.way) }
    }
  }

  private func icon(_ way: DocsLogic.SendWay) -> String {
    switch way {
    case .email: "envelope"
    case .sms: "message"
    case .whatsappLoro: "bubble.left.and.bubble.right"
    case .whatsappMine: "phone.bubble"
    }
  }

  // MARK: The client's cell and email

  @ViewBuilder private var contact: some View {
    let e = model.contactError
    heading(ContactLogic.title(kind: kind, w), ContactLogic.hint(need: model.contactNeed, kind: kind, w))
    LoroField(w("Celular del cliente", "Client's cell number"), text: $model.contactPhone, placeholder: "(301) 555-0100", kind: .phone,
              error: e?.field == .phone ? e?.text : nil) { saveContact() }
    LoroField(w("Correo del cliente", "Client's email"), text: $model.contactEmail, placeholder: w("correo@ejemplo.com", "name@example.com"), kind: .email,
              error: e?.field == .email ? e?.text : nil) { saveContact() }
      .onChange(of: model.contactPhone) { _, _ in model.contactChanged() }
      .onChange(of: model.contactEmail) { _, _ in model.contactChanged() }
    if let e, e.field == nil {
      NoticeLine(kind: .bad, text: e.text).transition(.rise)
    }
    Text(w("Se guarda con el cliente: la próxima vez ya lo tiene.", "It's saved with the client: next time it's already there."))
      .loroText(.caption, color: Palette.muted).fixedSize(horizontal: false, vertical: true)
      .padding(.horizontal, Space.xxs)
  }

  private func saveContact() {
    Task {
      if await model.saveContact() == .openOwnWhatsApp { onOwnWhatsApp() }
    }
  }

  // MARK: Later

  @ViewBuilder private var later: some View {
    let cal = model.calendar
    let days = LaterLogic.days(now: clock, calendar: cal)
    let bounds = LaterLogic.bounds(day: model.laterDay, now: clock, calendar: cal)
    let options = model.laterWays
    heading(
      w("¿Cuándo se \(kind == .estimate ? "lo" : "la") mando?", "When should I send it?"),
      w("Loro \(kind == .estimate ? "lo" : "la") manda solo ese día, a esa hora.", "Loro sends it by himself that day, at that time."))

    VStack(alignment: .leading, spacing: Space.xs) {
      SectionLabel(w("Día", "Day"))
      ScrollViewReader { proxy in
        ScrollView(.horizontal) {
          LazyHStack(spacing: Space.xs) {
            ForEach(days, id: \.self) { day in
              Chip(LaterLogic.dayLabel(day, now: clock, lang: model.lang, calendar: cal), on: cal.isDate(day, inSameDayAs: model.laterDay)) {
                model.pickLaterDay(day, now: clock)
              }
              .id(day)
            }
          }
          .padding(.horizontal, Space.screen)
        }
        .scrollIndicators(.hidden)
        .padding(.horizontal, -Space.screen)
        .frame(height: Size.tap)
        .onAppear { proxy.scrollTo(cal.startOfDay(for: model.laterDay), anchor: .center) }
      }
    }

    VStack(alignment: .leading, spacing: Space.xs) {
      SectionLabel(w("Hora", "Time"))
      HStack(spacing: Space.sm) {
        IconButton("minus", label: w("15 minutos antes", "15 minutes earlier")) { model.stepLaterTime(-1, now: clock) }
          .disabled(bounds.map { model.laterMinutes <= $0.lowerBound } ?? true)
        Text(LaterLogic.timeLabel(model.laterMinutes, lang: model.lang))
          .loroText(.figure).lineLimit(1).minimumScaleFactor(0.6)
          .contentTransition(.numericText())
          .frame(maxWidth: .infinity)
        IconButton("plus", label: w("15 minutos después", "15 minutes later")) { model.stepLaterTime(1, now: clock) }
          .disabled(bounds.map { model.laterMinutes >= $0.upperBound } ?? true)
      }
      .padding(.horizontal, Space.sm)
      .padding(.vertical, Space.xs)
      .background(RoundedRectangle(cornerRadius: Radius.lg, style: .continuous).fill(Palette.surface))
      .overlay(RoundedRectangle(cornerRadius: Radius.lg, style: .continuous).strokeBorder(Palette.line.opacity(0.7), lineWidth: 1))
      FlowLayout(spacing: Space.xs, lineSpacing: 0) {
        ForEach(LaterLogic.quickTimes.filter { t in bounds.map { $0.contains(t) } ?? false }, id: \.self) { t in
          Chip(LaterLogic.timeLabel(t, lang: model.lang), on: model.laterMinutes == t) { model.pickLaterTime(t, now: clock) }
        }
      }
    }
    .motion(Motion.quick, value: model.laterMinutes)

    VStack(alignment: .leading, spacing: Space.xs) {
      SectionLabel(w("Cómo", "How"))
      FlowLayout(spacing: Space.xs, lineSpacing: 0) {
        ForEach(options) { option in
          Chip(LaterLogic.wayName(option.way, w), on: model.laterWay == option.way) { model.laterWay = option.way }
        }
      }
      if let chosen = options.first(where: { $0.way == model.laterWay }) {
        Text(chosen.detail).loroText(.caption, color: Palette.muted).lineLimit(1).truncationMode(.middle)
          .padding(.horizontal, Space.xxs)
      }
    }
  }

  // MARK: The button

  @ViewBuilder private var bottom: some View {
    if model.sendStep != .ways {
      VStack(spacing: Space.xxs) {
        if model.sendStep == .later, let way = model.laterWay, let channel = way.channel {
          Text(LaterLogic.summary(at: model.laterAt, channel: channel, now: clock, lang: model.lang, calendar: model.calendar))
            .loroText(.caption, color: Palette.muted).multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity)
            .padding(.bottom, Space.xxs)
        }
        if model.sendStep == .contact {
          LoroButton(ContactLogic.saveTitle(then: model.pending, w), busy: model.savingContact || model.sending != nil || model.scheduling) { saveContact() }
            .disabled(model.working)
        } else {
          LoroButton(w("Programar envío", "Schedule it"), busy: model.scheduling) {
            Task { await model.scheduleLater(now: clock) }
          }
          .disabled(model.working || model.laterWay == nil)
        }
        if model.canGoBack {
          LoroButton(w("Volver", "Back"), kind: .quiet, size: .compact, fill: false) { model.goBack() }
            .disabled(model.working)
        }
      }
      .padding(.horizontal, Space.screen)
      .padding(.top, Space.xs)
      .padding(.bottom, Space.sm)
      .background(Palette.page)
    }
  }
}
