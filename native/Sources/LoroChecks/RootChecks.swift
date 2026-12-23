import Foundation
import LoroRoot

/// A notification's web path lands in the right place in the app.
func rootChecks() {
  check(AppLink(path: "/documents/0cfc9f23-aaaa-bbbb-cccc-000000000001") == .document("0cfc9f23-aaaa-bbbb-cccc-000000000001"), "link: a document")
  check(AppLink(path: "/documents") == .documents, "link: the list")
  check(AppLink(path: "/documents?kind=estimate") == .documents, "link: the list with a filter")
  check(AppLink(path: "/admin/help") == .web("/admin/help"), "link: anything else is a web page")
  check(AppLink(path: "projects/abc") == .web("/projects/abc"), "link: a missing slash is added")
}
