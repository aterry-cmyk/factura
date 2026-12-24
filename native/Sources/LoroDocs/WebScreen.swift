import LoroKit
import SwiftUI

// One of Loro's web pages as a screen of the app: a small bar to get back, and the page under it,
// signed in as the same person. For the parts not rebuilt in SwiftUI yet (a client's page, the
// estimator, prices, settings, the team, the account).

public struct WebScreen: View {
  public enum Style { case pushed, modal }
  let path: String
  let title: String
  let web: WebSession?
  let lang: Lang
  let style: Style
  let onClose: () -> Void

  /// - Parameters:
  ///   - path: the web path, as the web app links to it: "/clients/<id>", "/settings#pagos", "/projects/new?from=<id>".
  ///   - web: `service.web` (nil in pictures, which show the path instead of a page).
  public init(path: String, title: String, web: WebSession?, lang: Lang = .es, style: Style = .pushed, onClose: @escaping () -> Void) {
    self.path = path; self.title = title; self.web = web; self.lang = lang; self.style = style; self.onClose = onClose
  }

  public var body: some View {
    Screen {
      VStack(spacing: 0) {
        PushedBar(title, leading: style == .pushed ? .back : .close, lang: lang, onBack: onClose)
        Rectangle().fill(Palette.line).frame(height: 1)
        page
      }
    }
  }

  @ViewBuilder private var page: some View {
    if let web {
      // `WebPage` can't carry a "?query" or "#section" in its path; see `DocsLogic.webTarget`.
      let target = DocsLogic.webTarget(path: path, base: web.base)
      WebPage(path: target.path, web: WebSession(base: target.base, cookies: web.cookies), lang: lang)
    } else {
      WebPage(path: path, web: nil, lang: lang)
    }
  }

  /// The bar's title for a web path the app links to, in words.
  public static func title(for path: String, _ w: Words) -> String {
    let plain = path.split(whereSeparator: { $0 == "?" || $0 == "#" }).first.map(String.init) ?? path
    if path.hasPrefix("/settings#pagos") { return w("Cobros en línea", "Online payments") }
    if path.hasPrefix("/settings#whatsapp") { return "WhatsApp" }
    if path.hasPrefix("/settings#voice") { return w("Voz de Loro", "Loro's voice") }
    switch plain {
    case "/settings": return w("Ajustes del negocio", "Business settings")
    case "/settings/team": return w("Equipo", "Team")
    case "/account": return w("Mi cuenta", "My account")
    case "/estimator": return w("Estimador", "Estimator")
    case "/prices": return w("Precios de materiales", "Material prices")
    case "/admin": return "Admin"
    case "/support": return w("Preguntas frecuentes", "Common questions")
    case "/terms": return w("Términos de servicio", "Terms of service")
    case "/privacy": return w("Política de privacidad", "Privacy policy")
    case "/projects/new": return w("Nuevo proyecto", "New project")
    default:
      if plain.hasPrefix("/clients/") { return w("Cliente", "Client") }
      if plain.hasPrefix("/projects/") { return w("Proyecto", "Project") }
      return "Loro"
    }
  }
}
