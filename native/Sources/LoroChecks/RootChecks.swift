import Foundation
import LoroOnboarding
import LoroRoot

/// A notification's web path lands in the right place in the app.
func rootChecks() {
  check(AppLink(path: "/documents/0cfc9f23-aaaa-bbbb-cccc-000000000001") == .document("0cfc9f23-aaaa-bbbb-cccc-000000000001"), "link: a document")
  check(AppLink(path: "/documents") == .documents, "link: the list")
  check(AppLink(path: "/documents?kind=estimate") == .documents, "link: the list with a filter")
  check(AppLink(path: "/admin/help") == .web("/admin/help"), "link: anything else is a web page")
  // A business can pick several kinds of work.
  check(Trade.list("painting,drywall") == ["painting", "drywall"], "trades: read")
  check(Trade.list("painting, nonsense ,painting") == ["painting"], "trades: unknown and repeated ones are dropped")
  check(Trade.toggled("roofing", in: "painting") == "painting,roofing", "trades: one more")
  check(Trade.toggled("painting", in: "painting,roofing") == "roofing", "trades: one less")
  check(Trade.toggled("nonsense", in: "painting") == "painting", "trades: only real ones")
  check(AppLink(path: "projects/abc") == .web("/projects/abc"), "link: a missing slash is added")
}
