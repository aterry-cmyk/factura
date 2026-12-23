import SwiftUI
import WebKit

// One of Loro's existing web pages, shown inside the app and signed in as the same person. Used for
// the parts of Loro that aren't rebuilt in SwiftUI yet (projects, the estimator, prices, settings).
// The site hides its own top bar and tabs when it sees the app's name in the browser signature.

public struct WebPage: View {
  let path: String
  let web: WebSession?
  let lang: Lang
  @State private var loading = true
  @State private var failed = false
  @State private var reloadToken = 0

  public init(path: String, web: WebSession?, lang: Lang = .es) {
    self.path = path; self.web = web; self.lang = lang
  }

  /// The full address of a web path, keeping any "?query" and "#part" as they are.
  public static func address(_ path: String, on base: URL) -> URL {
    URL(string: path.hasPrefix("/") ? path : "/" + path, relativeTo: base)?.absoluteURL ?? base
  }

  public var body: some View {
    let w = Words(lang)
    ZStack {
      Palette.page.ignoresSafeArea()
      if let web {
        WebSurface(url: WebPage.address(path, on: web.base), cookies: web.cookies, loading: $loading, failed: $failed)
          .id(reloadToken)
          .opacity(loading || failed ? 0 : 1)
        if failed {
          VStack(spacing: Space.md) {
            Mascot(.sorry, size: 120)
            Text(w("No se pudo abrir esta página.", "This page couldn't be opened.")).loroText(.body, color: Palette.muted).multilineTextAlignment(.center)
            LoroButton(w("Intentar otra vez", "Try again"), kind: .quiet, size: .regular, fill: false) {
              failed = false; loading = true; reloadToken += 1
            }
          }
          .padding(Space.xl)
        } else if loading {
          ProgressView().tint(Palette.sunDeep)
        }
      } else {
        // Previews have no server.
        VStack(spacing: Space.sm) {
          Image(systemName: "globe").font(.system(size: 28, weight: .medium)).foregroundStyle(Palette.muted)
          Text(path).loroText(.support, color: Palette.muted)
        }
      }
    }
    .motion(Motion.quick, value: loading)
  }
}

@MainActor
final class WebCoordinator: NSObject, WKNavigationDelegate {
  let loading: Binding<Bool>
  let failed: Binding<Bool>
  init(loading: Binding<Bool>, failed: Binding<Bool>) { self.loading = loading; self.failed = failed }
  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { loading.wrappedValue = false }
  func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { loading.wrappedValue = false; failed.wrappedValue = true }
  func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { loading.wrappedValue = false; failed.wrappedValue = true }
}

@MainActor
func makeLoroWebView(url: URL, cookies: [HTTPCookie], coordinator: WebCoordinator) -> WKWebView {
  let view = WKWebView(frame: .zero, configuration: WKWebViewConfiguration())
  view.customUserAgent = LoroAPI.userAgent + " " + "Mobile Safari"
  view.navigationDelegate = coordinator
  view.allowsBackForwardNavigationGestures = true
  // The page loads once the sign-in cookie is in place.
  let store = view.configuration.websiteDataStore.httpCookieStore
  let group = DispatchGroup()
  for c in cookies {
    group.enter()
    store.setCookie(c) { group.leave() }
  }
  group.notify(queue: .main) { view.load(URLRequest(url: url)) }
  return view
}

#if os(iOS)
struct WebSurface: UIViewRepresentable {
  let url: URL
  let cookies: [HTTPCookie]
  @Binding var loading: Bool
  @Binding var failed: Bool
  func makeCoordinator() -> WebCoordinator { WebCoordinator(loading: $loading, failed: $failed) }
  func makeUIView(context: Context) -> WKWebView {
    let view = makeLoroWebView(url: url, cookies: cookies, coordinator: context.coordinator)
    view.isOpaque = false
    view.backgroundColor = .clear
    view.scrollView.contentInsetAdjustmentBehavior = .automatic
    return view
  }
  func updateUIView(_ view: WKWebView, context: Context) {}
}
#else
struct WebSurface: NSViewRepresentable {
  let url: URL
  let cookies: [HTTPCookie]
  @Binding var loading: Bool
  @Binding var failed: Bool
  func makeCoordinator() -> WebCoordinator { WebCoordinator(loading: $loading, failed: $failed) }
  func makeNSView(context: Context) -> WKWebView { makeLoroWebView(url: url, cookies: cookies, coordinator: context.coordinator) }
  func updateNSView(_ view: WKWebView, context: Context) {}
}
#endif
