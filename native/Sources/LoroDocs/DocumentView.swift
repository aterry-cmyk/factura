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
            StatusPill(DocsLogic.statusLabel(kind: doc.kind, status: doc.status, overdue: overdue, w),
                       tone: DocsLogic.statusTone(kind: doc.kind, status: doc.status, overdue: overdue))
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
    .sheet(isPresented: $model.showSend) {
      SendSheet(model: model) { openOwnWhatsApp() }
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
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
        if model.askShared && doc.status == .draft {
          sharedQuestion(doc).transition(.rise)
        }
        if doc.kind == .estimate, doc.status == .accepted, let onOpenWeb { projectOffer(detail, onOpenWeb) }
        DocPaper(detail: detail)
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
      model.notice = nil
      model.showSend = true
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

/// The invoice or estimate as a clean sheet, worded in the document's own language like the PDF.
struct DocPaper: View {
  let detail: DocDetail
  private var doc: Doc { detail.doc }
  private var w: Words { Words(doc.lang) }
  private var lang: Lang { doc.lang }

  var body: some View {
    Card(padding: 0) {
      VStack(alignment: .leading, spacing: 0) {
        head.padding(Space.card)
        rule
        parties.padding(Space.card)
        rule
        lines.padding(.horizontal, Space.card).padding(.vertical, Space.xs)
        rule
        totals.padding(Space.card)
        if !extras.isEmpty {
          rule
          VStack(alignment: .leading, spacing: Space.md) {
            ForEach(extras, id: \.title) { e in
              VStack(alignment: .leading, spacing: Space.xxs) {
                Text(e.title).loroText(.caption, color: Palette.muted).fontWeight(.semibold)
                ForEach(e.lines, id: \.self) { line in
                  Text(line).loroText(.support).fixedSize(horizontal: false, vertical: true)
                }
              }
            }
          }
          .padding(Space.card)
          .frame(maxWidth: .infinity, alignment: .leading)
        }
      }
    }
  }

  private var rule: some View { Rectangle().fill(Palette.line.opacity(0.7)).frame(height: 1) }

  private var head: some View {
    // The business as it signs the document: its name, then who and where on one quiet line.
    // Each piece stays whole (a phone number never breaks in two): lines break at the dots.
    let under = ([doc.business.ownerName] + DocsLogic.businessLines(doc.business)).filter { !$0.isEmpty }
      .map { $0.contains("@") || $0.count > 24 ? $0 : $0.replacingOccurrences(of: " ", with: "\u{00A0}") }
      .joined(separator: " · ")
    return VStack(alignment: .leading, spacing: Space.xxs) {
      Text((doc.kind == .invoice ? w("Factura", "Invoice") : w("Estimado", "Estimate")).uppercased())
        .loroText(.caption, color: Palette.muted).fontWeight(.bold).tracking(1)
      Text(doc.business.name.isEmpty ? w("Tu negocio", "Your business") : doc.business.name)
        .loroText(.heading).fixedSize(horizontal: false, vertical: true)
      if !under.isEmpty {
        Text(under).loroText(.caption, color: Palette.muted).fixedSize(horizontal: false, vertical: true)
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }

  private var parties: some View {
    VStack(alignment: .leading, spacing: Space.sm) {
      VStack(alignment: .leading, spacing: 2) {
        Text(w("Para", "Bill to")).loroText(.caption, color: Palette.muted).fontWeight(.semibold)
        Text(doc.customer.name).loroText(.bodyStrong).fixedSize(horizontal: false, vertical: true)
        if !doc.customer.company.isEmpty { Text(doc.customer.company).loroText(.support).fixedSize(horizontal: false, vertical: true) }
        if !doc.customer.email.isEmpty { Text(doc.customer.email).loroText(.caption, color: Palette.muted).lineLimit(1).truncationMode(.middle) }
        if !doc.customer.phone.isEmpty { Text(Phone.pretty(doc.customer.phone)).loroText(.caption, color: Palette.muted) }
      }
      VStack(spacing: Space.xxs) {
        pair(w("Número", "Number"), doc.number)
        pair(w("Fecha", "Date"), Dates.long(doc.issueDate, lang: lang))
        pair(doc.kind == .invoice ? w("Vence", "Due") : w("Válido hasta", "Valid until"), Dates.long(doc.dueDate, lang: lang))
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }

  private func pair(_ label: String, _ value: String) -> some View {
    HStack(alignment: .firstTextBaseline, spacing: Space.sm) {
      Text(label).loroText(.support, color: Palette.muted).lineLimit(1)
      Spacer(minLength: Space.xs)
      Text(value).loroText(.support).lineLimit(1).minimumScaleFactor(0.8)
    }
  }

  private var lines: some View {
    VStack(spacing: 0) {
      ForEach(Array(doc.items.enumerated()), id: \.offset) { index, item in
        if index > 0 { Rectangle().fill(Palette.line.opacity(0.5)).frame(height: 1) }
        // The description gets the whole width; the sum sits under it, beside how it was worked out.
        VStack(alignment: .leading, spacing: 2) {
          Text(item.description).loroText(item.detail?.isEmpty == false ? .bodyStrong : .body).fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
          if let detail = item.detail, !detail.isEmpty {
            Text(detail).loroText(.support, color: Palette.muted).fixedSize(horizontal: false, vertical: true)
              .frame(maxWidth: .infinity, alignment: .leading)
          }
          HStack(alignment: .firstTextBaseline, spacing: Space.sm) {
            Text(DocsLogic.quantityLine(quantity: item.quantity, unitPriceCents: item.unitPriceCents, lang: lang))
              .loroText(.caption, color: Palette.muted).lineLimit(1).minimumScaleFactor(0.7)
            Spacer(minLength: Space.xs)
            Text(Money.format(item.totalCents, lang: lang)).loroText(.bodyStrong).lineLimit(1).fixedSize().layoutPriority(1)
          }
        }
        .padding(.vertical, Space.sm)
      }
    }
  }

  private var totals: some View {
    let late = doc.kind == .invoice && doc.status != .paid && doc.status != .void ? detail.lateFeeCents : 0
    return VStack(spacing: Space.xs) {
      amount(w("Subtotal", "Subtotal"), doc.subtotalCents)
      if doc.taxCents > 0 { amount(DocsLogic.taxLabel(rate: doc.taxRate, state: doc.state, lang: lang), doc.taxCents) }
      if late > 0 {
        amount(w("Total", "Total"), doc.totalCents)
        amount(w("Recargo por pago tardío (hoy)", "Late fee (today)"), late, color: Palette.bad)
        big(w("Total a pagar", "Amount due"), detail.amountDueCents)
      } else {
        big(w("Total", "Total"), doc.totalCents)
      }
    }
  }

  private func amount(_ label: String, _ cents: Int, color: Color = Palette.ink) -> some View {
    HStack(alignment: .firstTextBaseline, spacing: Space.sm) {
      Text(label).loroText(.support, color: Palette.muted).fixedSize(horizontal: false, vertical: true)
      Spacer(minLength: Space.xs)
      Text(Money.format(cents, lang: lang)).loroText(.support, color: color).lineLimit(1).fixedSize().layoutPriority(1)
    }
  }

  /// The number that matters, big. On a narrow phone with a long amount it goes under its label
  /// rather than shrinking.
  private func big(_ label: String, _ cents: Int) -> some View {
    let figure = Text(Money.format(cents, lang: lang)).loroText(.figure).lineLimit(1).fixedSize()
    let title = Text(label).loroText(.bodyStrong).lineLimit(1).fixedSize()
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

/// The sheet behind "Enviar": each way to send, where it goes, or why it can't go that way.
public struct SendSheet: View {
  let model: DocumentModel
  let onOwnWhatsApp: () -> Void

  public init(model: DocumentModel, onOwnWhatsApp: @escaping () -> Void) {
    self.model = model; self.onOwnWhatsApp = onOwnWhatsApp
  }

  private var w: Words { Words(model.lang) }

  public var body: some View {
    let doc = model.doc
    let name = DocsLogic.firstName(doc?.customer.name ?? "")
    ScrollView {
      VStack(alignment: .leading, spacing: Space.md) {
        VStack(alignment: .leading, spacing: Space.xxs) {
          Text(w("¿Cómo se \(doc?.kind == .estimate ? "lo" : "la") mando\(name.isEmpty ? "" : " a \(name)")?", "How should I send it\(name.isEmpty ? "" : " to \(name)")?"))
            .loroText(.heading).fixedSize(horizontal: false, vertical: true)
          Text(w("Le llega con el enlace para ver\(doc?.kind == .estimate ? "lo" : "la y pagarla").", "It arrives with the link to see it\(doc?.kind == .estimate ? "" : " and pay")."))
            .loroText(.support, color: Palette.muted).fixedSize(horizontal: false, vertical: true)
        }
        RowGroup(items: model.sendOptions) { option in
          NavRow(icon: icon(option.way), tint: option.enabled ? (option.way == .email || option.way == .sms ? .sun : .green) : .neutral,
                 title: option.title, detail: option.blocked ?? option.detail,
                 titleColor: option.enabled ? Palette.ink : Palette.muted,
                 busy: model.sending == option.way, chevron: option.enabled) {
            if option.way == .whatsappMine { onOwnWhatsApp() } else { Task { await model.send(option.way) } }
          }
          .disabled(!option.enabled || model.working)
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
    .background(Palette.page)
    .motion(Motion.move, value: model.notice)
  }

  private func icon(_ way: DocsLogic.SendWay) -> String {
    switch way {
    case .email: "envelope"
    case .sms: "message"
    case .whatsappLoro: "bubble.left.and.bubble.right"
    case .whatsappMine: "phone.bubble"
    }
  }
}
