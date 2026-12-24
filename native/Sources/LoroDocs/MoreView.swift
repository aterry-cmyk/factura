import LoroKit
import SwiftUI

// The "Más" tab: who you are and your plan, then everything that isn't one of the other tabs.
// Most rows open one of Loro's web pages inside the app; the paths are the web app's own.

public struct MoreView: View {
  let app: AppModel
  let onClients: () -> Void
  let onOpenWeb: (String) -> Void
  let onSignOut: () -> Void
  var frozenAt: Double?
  var startAt: UnitPoint?
  @State private var confirmSignOut = false
  @State private var savingLang: Lang?
  @State private var langError: String?
  @State private var shown = false

  /// - Parameters:
  ///   - onClients: show the clients list.
  ///   - onOpenWeb: open one of Loro's web pages; the web path, e.g. "/settings#pagos".
  ///   - onSignOut: he confirmed "Cerrar sesión".
  ///   - startAt: where the page starts scrolled to, for pictures of its lower half.
  /// What `onOpenWeb` receives for "Loro's story": play the opening story instead of opening a page.
  public static let storyPath = "app:story"
  /// What `onOpenWeb` receives for "Mis precios": show `MyPricesView` instead of opening a page.
  public static let pricesPath = "app:prices"
  /// What `onOpenWeb` receives for "Soporte": show `SupportView` instead of opening a page.
  public static let supportPath = "app:support"

  public init(app: AppModel, onClients: @escaping () -> Void, onOpenWeb: @escaping (String) -> Void, onSignOut: @escaping () -> Void, frozenAt: Double? = nil, startAt: UnitPoint? = nil) {
    self.app = app; self.onClients = onClients; self.onOpenWeb = onOpenWeb; self.onSignOut = onSignOut; self.frozenAt = frozenAt; self.startAt = startAt
  }

  private var w: Words { app.words }
  private var visible: Bool { shown || frozenAt != nil }

  public var body: some View {
    Screen {
      VStack(spacing: 0) {
        TopBar(w("Más", "More"))
        ScrollView {
          VStack(spacing: Space.md) {
            if let me = app.me {
              MeCard(me: me, w: w).arrives(0, shown: visible)
              ForEach(Array(MoreRows.groups(me: me, w).enumerated()), id: \.element.id) { index, group in
                VStack(spacing: Space.xs) {
                  if !group.title.isEmpty { SectionLabel(group.title) }
                  RowGroup(items: group.rows) { row in
                    if row.key == .language {
                      languageRow(me)
                    } else {
                      NavRow(icon: row.icon, tint: row.tint, title: row.title, detail: row.detail, detailColor: row.on ? Palette.green : Palette.muted) {
                        if row.key == .clients { onClients() } else if let path = row.path { onOpenWeb(path) }
                      } end: {
                        if let count = row.count { Text("\(count)").loroText(.support, color: Palette.muted) }
                      }
                    }
                  }
                  if group.rows.contains(where: { $0.key == .language }), let langError {
                    NoticeLine(kind: .bad, text: langError).transition(.rise)
                  }
                }
                .arrives(index + 1, shown: visible)
              }
              LoroButton(w("Cerrar sesión", "Sign out"), kind: .danger, size: .regular) { confirmSignOut = true }
                .padding(.top, Space.xs)
            } else {
              LoadingNote(text: w("Un momento…", "One moment…"))
            }
          }
          .padding(.horizontal, Space.screen)
          .padding(.top, Space.xs)
          .padding(.bottom, Space.xl)
        }
        .scrollBounceBehavior(.basedOnSize)
        .defaultScrollAnchor(startAt)
      }
    }
    .onAppear { shown = true }
    .motion(Motion.quick, value: langError)
    .confirmationDialog(w("¿Cerrar sesión?", "Sign out?"), isPresented: $confirmSignOut, titleVisibility: .visible) {
      Button(w("Cerrar sesión", "Sign out"), role: .destructive) { onSignOut() }
      Button(w("Cancelar", "Cancel"), role: .cancel) {}
    } message: {
      Text(w("Sales de Loro en este teléfono. Tus facturas quedan guardadas.", "You leave Loro on this phone. Your invoices stay saved."))
    }
  }

  // MARK: Language

  private func languageRow(_ me: Me) -> some View {
    let title = Text(w("Idioma", "Language")).loroText(.bodyStrong).lineLimit(1).fixedSize()
    let choice = HStack(spacing: Space.xs) {
      if savingLang != nil { ProgressView().controlSize(.small).tint(Palette.sunDeep) }
      SegmentSwitch(
        options: [(Lang.es, "Español"), (Lang.en, "English")],
        selection: Binding(get: { savingLang ?? me.lang }, set: { setLang($0) }), fitted: true)
        .disabled(savingLang != nil)
    }
    return HStack(alignment: .center, spacing: Space.sm) {
      IconTile(systemName: "globe", tint: .neutral)
      // On one line when it fits; the choice goes under the word on a narrow phone.
      ViewThatFits(in: .horizontal) {
        HStack(spacing: Space.xs) {
          title
          Spacer(minLength: Space.xs)
          choice
        }
        VStack(alignment: .leading, spacing: 0) {
          title
          choice
        }
        .frame(maxWidth: .infinity, alignment: .leading)
      }
    }
    .padding(.horizontal, Space.md)
    .padding(.vertical, Space.xxs)
    .frame(minHeight: 56)
  }

  private func setLang(_ next: Lang) {
    guard let me = app.me, next != me.lang, savingLang == nil else { return }
    savingLang = next
    langError = nil
    Task {
      do {
        try await app.service.saveSettings(["lang": .string(next.rawValue)])
        app.update { $0.settings.lang = next }
        Haptic.success()
      } catch {
        langError = app.handle(error)
        Haptic.error()
      }
      savingLang = nil
    }
  }
}

// MARK: Who and which plan

struct MeCard: View {
  let me: Me
  let w: Words

  var body: some View {
    let business = me.settings.name.isEmpty ? (me.account.name.isEmpty ? w("Tu negocio", "Your business") : me.account.name) : me.settings.name
    let person = me.user.name.isEmpty ? me.user.email : me.user.name
    let trial = DocsLogic.trialLine(daysLeft: me.account.trialDaysLeft, w)
    let usage = DocsLogic.usageLine(used: me.usage.documents, limit: me.usage.documentsLimit, w)
    Card(.forest) {
      VStack(alignment: .leading, spacing: Space.md) {
        HStack(alignment: .center, spacing: Space.sm) {
          InitialsBadge(name: business, diameter: 52, look: .sun)
          VStack(alignment: .leading, spacing: 2) {
            Text(business).loroText(.heading, color: Palette.onForest).lineLimit(2).minimumScaleFactor(0.8)
              .fixedSize(horizontal: false, vertical: true)
            Text("\(person) · \(DocsLogic.roleName(owner: me.isOwner, w))")
              .loroText(.support, color: Palette.onForestMuted).lineLimit(1).truncationMode(.middle)
          }
          Spacer(minLength: 0)
        }
        if trial != nil || usage != nil || !me.account.planName.isEmpty {
          Rectangle().fill(Palette.onForest.opacity(0.14)).frame(height: 1)
          VStack(alignment: .leading, spacing: Space.xs) {
            // The plan, and how long the trial has left; the sentence drops to its own line when narrow.
            FlowLayout(spacing: Space.xs) {
              if !me.account.planName.isEmpty {
                Text(me.account.planName)
                  .loroText(.caption, color: Palette.forest).fontWeight(.bold)
                  .padding(.horizontal, Space.xs + 2).padding(.vertical, Space.xxs)
                  .background(Capsule().fill(Palette.sun))
                  .fixedSize()
              }
              if let trial {
                Text(trial).loroText(.caption, color: Palette.onForest).lineLimit(1)
                  .padding(.vertical, Space.xxs)
              }
            }
            if let usage {
              VStack(alignment: .leading, spacing: Space.xxs + 2) {
                Text(usage).loroText(.caption, color: Palette.onForestMuted)
                UsageBar(fraction: DocsLogic.usageFraction(used: me.usage.documents, limit: me.usage.documentsLimit))
              }
              .accessibilityElement(children: .combine)
            }
          }
        }
      }
    }
  }
}

/// How much of the month's allowance is used.
struct UsageBar: View {
  let fraction: Double
  var body: some View {
    Capsule().fill(Palette.onForest.opacity(0.16))
      .frame(height: 6)
      .overlay(alignment: .leading) {
        GeometryReader { geo in
          Capsule().fill(Palette.sun).frame(width: max(6, geo.size.width * fraction))
        }
      }
      .accessibilityHidden(true)
  }
}

// MARK: The rows, as data

/// What "Más" lists for this person: owners see the team and payments, admins see Admin.
enum MoreRows {
  enum Key: String { case clients, estimator, prices, materials, team, payments, whatsapp, settings, voice, account, language, admin, support, help, terms, privacy, story }

  struct Row: Identifiable {
    let key: Key
    let icon: String
    let tint: IconTile.Tint
    let title: String
    let detail: String
    /// The web page this row opens; nil for rows the app handles itself.
    var path: String?
    var count: Int?
    /// The line under the title says this is switched on: it shows in green.
    var on = false
    var id: String { key.rawValue }
  }

  struct Group: Identifiable {
    let id: String
    let title: String
    let rows: [Row]
  }

  static func groups(me: Me, _ w: Words) -> [Group] {
    let s = me.settings
    var money: [Row] = []
    if me.isOwner {
      money.append(Row(key: .team, icon: "person.2", tint: .neutral, title: w("Equipo", "Team"), detail: w("Tu gente en Loro", "Your people in Loro"), path: "/settings/team"))
      money.append(Row(key: .payments, icon: "creditcard", tint: .green, title: w("Cobros en línea", "Online payments"),
                       detail: s.stripeReady ? w("Conectado", "Connected") : w("Sin conectar", "Not set up"), path: "/settings#pagos", on: s.stripeReady))
    }
    let whatsapp = Row(key: .whatsapp, icon: "phone.bubble", tint: .green, title: "WhatsApp",
                       detail: me.counts.whatsappLinked ? w("Conectado", "Connected") : w("Sin conectar", "Not set up"),
                       path: "/settings#whatsapp", on: me.counts.whatsappLinked)
    // A team member has no team or payments to manage: WhatsApp joins "Tu cuenta" instead.
    if me.isOwner { money.append(whatsapp) }

    var account: [Row] = [
      Row(key: .settings, icon: "gearshape", tint: .neutral, title: w("Ajustes del negocio", "Business settings"), detail: w("Logo, impuestos y pagos", "Logo, taxes and payments"), path: "/settings"),
      Row(key: .voice, icon: "waveform", tint: .sun, title: w("Voz de Loro", "Loro's voice"),
          detail: s.voiceOn ? (s.voiceGender == "male" ? w("Voz de hombre", "Man's voice") : w("Voz de mujer", "Woman's voice")) : w("Apagada", "Off"), path: "/settings#voice"),
      Row(key: .account, icon: "person.crop.circle", tint: .neutral, title: w("Mi cuenta", "My account"), detail: w("Contraseña, plan y uso", "Password, plan and use"), path: "/account"),
      Row(key: .language, icon: "globe", tint: .neutral, title: w("Idioma", "Language"), detail: ""),
    ]
    if !me.isOwner { account.insert(whatsapp, at: 0) }
    if me.user.isAdmin {
      account.append(Row(key: .admin, icon: "checkmark.shield", tint: .bad, title: "Admin", detail: w("Cuentas de Loro", "Loro accounts"), path: "/admin"))
    }

    let groups = [
      Group(id: "work", title: "", rows: [
        Row(key: .clients, icon: "person.2.fill", tint: .sun, title: w("Clientes", "Clients"), detail: w("Lo que te deben", "What they owe you"), count: me.counts.clients),
        Row(key: .estimator, icon: "sparkles", tint: .sun, title: w("Estimador", "Estimator"), detail: w("Con fotos", "With photos"), path: "/estimator"),
        // His own price list is a screen of the app (`MoreView.pricesPath` isn't a web page); what
        // materials cost is still the web page.
        Row(key: .prices, icon: "tag", tint: .green, title: w("Mis precios", "My prices"), detail: w("Lo que cobras", "What you charge"), path: MoreView.pricesPath, count: me.counts.prices),
        Row(key: .materials, icon: "shippingbox", tint: .neutral, title: w("Precios de materiales", "Material prices"), detail: w("Lo que cuestan", "What they cost"), path: "/prices"),
      ]),
      Group(id: "money", title: w("Equipo y cobros", "Team and payments"), rows: money),
      Group(id: "account", title: w("Tu cuenta", "Your account"), rows: account),
      Group(id: "help", title: w("Ayuda", "Help"), rows: [
        // Writing to the team is a screen of the app (`MoreView.supportPath` isn't a web page). The
        // page of common questions keeps its own row, under a name that doesn't also say "soporte".
        Row(key: .support, icon: "lifepreserver", tint: .sun, title: w("Soporte", "Support"), detail: w("Escríbele al equipo de Loro", "Write to the Loro team"), path: MoreView.supportPath),
        Row(key: .help, icon: "questionmark.circle", tint: .neutral, title: w("Preguntas frecuentes", "Common questions"), detail: w("Respuestas rápidas", "Quick answers"), path: w.es ? "/support" : "/support?lang=en"),
        Row(key: .terms, icon: "doc.text", tint: .neutral, title: w("Términos de servicio", "Terms of service"), detail: "", path: w.es ? "/terms" : "/terms?lang=en"),
        Row(key: .privacy, icon: "hand.raised", tint: .neutral, title: w("Política de privacidad", "Privacy policy"), detail: "", path: w.es ? "/privacy" : "/privacy?lang=en"),
        // The opening story, to watch again. `MoreView.storyPath` isn't a web page: the app plays it.
        Row(key: .story, icon: "play.circle", tint: .neutral, title: w("La historia de Loro", "Loro's story"), detail: w("Verla otra vez", "Watch it again"), path: MoreView.storyPath),
      ]),
    ]
    return groups.filter { !$0.rows.isEmpty }
  }
}
