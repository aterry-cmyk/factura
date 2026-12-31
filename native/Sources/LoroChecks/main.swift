import Foundation
import LoroKit
import LoroRoot

// Loro's unit checks: `swift run LoroChecks`. Exits 1 if any fails.

var failures = 0
var count = 0
func check(_ ok: @autoclosure () -> Bool, _ what: String, file: StaticString = #fileID, line: UInt = #line) {
  count += 1
  if !ok() {
    failures += 1
    print("FAIL \(file):\(line) — \(what)")
  }
}

// The greeting follows the clock.
do {
  let es = Words(.es)
  check(Greeting.forHour(8, es) == "Buenos días", "morning")
  check(Greeting.forHour(14, es) == "Buenas tardes", "afternoon")
  check(Greeting.forHour(22, es) == "Buenas noches", "night")
  check(Greeting.forHour(3, Words(.en)) == "Good evening", "small hours, English")
  var utc = Calendar(identifier: .gregorian)
  utc.timeZone = TimeZone(identifier: "UTC")!
  check(Greeting.now(es, name: "José Hernández", date: Date(timeIntervalSince1970: 0), calendar: utc) == "Buenas noches, José", "first name only")
  check(Greeting.now(es, name: "", date: Date(timeIntervalSince1970: 0), calendar: utc) == "Buenas noches", "no name")
}

decodeChecks()
voiceChecks()
onboardingChecks()
createChecks()
docsChecks()
rootChecks()
pricesChecks()
doorChecks()
supportChecks()
sendChecks()
guideChecks()

print(failures == 0 ? "\(count) checks passed" : "\(failures) of \(count) checks FAILED")
exit(failures == 0 ? 0 : 1)
