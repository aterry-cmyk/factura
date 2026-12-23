import LoroKit
import Observation
import SwiftUI

// Every client, with what they owe or have paid. A client's own page is still a web page.

@MainActor
@Observable
public final class ClientsModel {
  public enum Phase: Hashable {
    case loading
    case ready
    case failed(String)
  }

  public let service: LoroService
  public var lang: Lang
  private let explainer: ((Error) -> String)?
  public private(set) var phase: Phase
  public private(set) var clients: [ClientCard]
  public var query: String

  /// `clients` draws a known list at once (pictures, or a list kept from before).
  public init(service: LoroService, lang: Lang = .es, clients: [ClientCard]? = nil, query: String = "", failed: String? = nil, explain: ((Error) -> String)? = nil) {
    self.service = service
    self.lang = lang
    self.clients = clients ?? []
    self.query = query
    self.explainer = explain
    if let failed { phase = .failed(failed) } else { phase = clients == nil ? .loading : .ready }
  }

  /// The clients that match what is typed; all of them when nothing is.
  public var shown: [ClientCard] { DocsLogic.search(clients, query) }

  public func load() async {
    do {
      clients = try await service.clients()
      phase = .ready
    } catch {
      // A failed refresh keeps the list; only a first load becomes the error page.
      if phase != .ready { phase = .failed(explainer?(error) ?? Words(lang).error(error)) }
    }
  }

  public func retry() async {
    phase = .loading
    await load()
  }
}

public struct ClientsView: View {
  @Bindable var model: ClientsModel
  let onBack: () -> Void
  let onOpenWeb: (String) -> Void
  let onCreate: () -> Void
  var frozenAt: Double?
  @State private var shown = false

  /// - Parameters:
  ///   - onOpenWeb: a client was tapped: the web path of their page, "/clients/<id>".
  ///   - onCreate: "make an invoice" from the empty page.
  public init(model: ClientsModel, onBack: @escaping () -> Void, onOpenWeb: @escaping (String) -> Void, onCreate: @escaping () -> Void = {}, frozenAt: Double? = nil) {
    self.model = model; self.onBack = onBack; self.onOpenWeb = onOpenWeb; self.onCreate = onCreate; self.frozenAt = frozenAt
  }

  private var w: Words { Words(model.lang) }
  private var visible: Bool { shown || frozenAt != nil }

  public var body: some View {
    Screen {
      VStack(spacing: 0) {
        PushedBar(w("Clientes", "Clients"), lang: model.lang, onBack: onBack)
        switch model.phase {
        case .loading:
          LoadingNote(text: w("Buscando tus clientes…", "Getting your clients…"))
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
  }

  private var list: some View {
    ScrollView {
      LazyVStack(spacing: Space.sm) {
        if model.clients.isEmpty {
          LoroNote(
            mood: .hello,
            text: w("Todavía no hay clientes.", "No clients yet."),
            detail: w("Aparecen aquí en cuanto haces una factura, un estimado o un proyecto para alguien.", "They appear here as soon as you make an invoice, an estimate or a project for someone."),
            actionTitle: w("Hacer una factura", "Make an invoice"), actionKind: .primary, frozenAt: frozenAt, action: onCreate)
        } else {
          SearchField(text: $model.query, placeholder: w("Buscar cliente", "Search clients"), clearLabel: w("Borrar", "Clear"))
            .arrives(0, shown: visible)
          let found = model.shown
          if found.isEmpty {
            LoroNote(mood: .curious, text: w("Ningún cliente coincide con «\(model.query.trimmingCharacters(in: .whitespaces))».", "No client matches “\(model.query.trimmingCharacters(in: .whitespaces))”."), small: true, frozenAt: frozenAt)
          } else {
            ForEach(Array(found.enumerated()), id: \.element.id) { index, client in
              Button {
                Haptic.tap()
                onOpenWeb("/clients/\(client.id)")
              } label: {
                ClientRow(client: client, w: w)
              }
              .buttonStyle(PressScale(0.98))
              .arrives(min(index, 8) + 1, shown: visible)
            }
          }
        }
      }
      .padding(.horizontal, Space.screen)
      .padding(.top, Space.xs)
      .padding(.bottom, Space.xl)
    }
    .scrollBounceBehavior(.basedOnSize)
    .dismissesKeyboardOnScroll()
    .refreshable { await model.load() }
  }
}

struct ClientRow: View {
  let client: ClientCard
  let w: Words

  var body: some View {
    let owes = client.owedCents > 0
    let money = owes ? client.owedCents : client.paidCents
    let phone = Phone.pretty(client.phone)
    let counts = DocsLogic.clientCounts(projects: client.projects, documents: client.documents, w)
    HStack(alignment: .top, spacing: Space.sm) {
      InitialsBadge(name: client.name, diameter: 40)
      VStack(alignment: .leading, spacing: Space.xxs) {
        // The name shares its line only with the amount, which is never cut.
        HStack(alignment: .firstTextBaseline, spacing: Space.sm) {
          Text(client.company.isEmpty ? client.name : "\(client.name) · \(client.company)")
            .loroText(.bodyStrong).lineLimit(2).multilineTextAlignment(.leading)
          Spacer(minLength: 0)
          if money > 0 {
            Text(Money.format(money, lang: w.lang, whole: true))
              .loroText(.bodyStrong).lineLimit(1).fixedSize().layoutPriority(1)
          }
        }
        // Under the name: the phone (or, without one, the counts) beside the pill; then the counts.
        let second = phone.isEmpty ? counts : phone
        if !second.isEmpty || money > 0 {
          HStack(alignment: .center, spacing: Space.xs) {
            Text(second).loroText(.caption, color: Palette.muted).lineLimit(phone.isEmpty ? 2 : 1).multilineTextAlignment(.leading)
              .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
            if money > 0 { StatusPill(owes ? w("Debe", "Owes") : w("Pagado", "Paid"), tone: owes ? .wait : .good) }
          }
        }
        if !phone.isEmpty, !counts.isEmpty {
          Text(counts).loroText(.caption, color: Palette.muted).lineLimit(2).multilineTextAlignment(.leading)
            .fixedSize(horizontal: false, vertical: true)
        }
      }
    }
    .padding(.horizontal, Space.card)
    .padding(.vertical, Space.sm)
    .frame(maxWidth: .infinity, minHeight: 56, alignment: .leading)
    .background(shape.fill(Palette.surface))
    .overlay(shape.strokeBorder(Palette.line.opacity(0.7), lineWidth: 1))
    .contentShape(Rectangle())
    .accessibilityElement(children: .combine)
  }
  private var shape: RoundedRectangle { RoundedRectangle(cornerRadius: Radius.lg, style: .continuous) }
}
