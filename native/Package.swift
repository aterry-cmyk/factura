// swift-tools-version: 6.0
import PackageDescription

// Loro AI for iPhone, in SwiftUI. Everything compiles on a Mac without Xcode (`swift build`).
//   LoroKit          the core: design system, components, models, the server client, Home, Voice
//   LoroOnboarding   sign in, sign up, the business questions
//   LoroCreate       from the words to a saved document: questions, review, the last details
//   LoroDocs         Facturas, Estimados, a document's page, clients, More, chat
//   LoroVoice        the microphone, speech to words on the phone, and Loro's voice
//   LoroRoot         the app itself: which screen shows when, tabs, voice + create wired together, push
//   ShotKit + Shots* draw screens to PNG at iPhone sizes for review (Mac only)
//   LoroChecks       unit checks (`swift run LoroChecks`); XCTest needs Xcode, so they're plain
// The iPhone app itself (App/) is a thin wrapper that Xcode builds on GitHub.
let v5: [SwiftSetting] = [.swiftLanguageMode(.v5)]
let package = Package(
  name: "Loro",
  defaultLocalization: "es",
  platforms: [.iOS(.v17), .macOS(.v14)],
  products: [
    .library(name: "LoroKit", targets: ["LoroKit"]),
    .library(name: "LoroOnboarding", targets: ["LoroOnboarding"]),
    .library(name: "LoroCreate", targets: ["LoroCreate"]),
    .library(name: "LoroDocs", targets: ["LoroDocs"]),
    .library(name: "LoroVoice", targets: ["LoroVoice"]),
    .library(name: "LoroRoot", targets: ["LoroRoot"]),
  ],
  targets: [
    .target(name: "LoroKit", resources: [.process("Resources")], swiftSettings: v5),
    .target(name: "LoroOnboarding", dependencies: ["LoroKit"], swiftSettings: v5),
    .target(name: "LoroCreate", dependencies: ["LoroKit"], swiftSettings: v5),
    .target(name: "LoroDocs", dependencies: ["LoroKit"], swiftSettings: v5),
    .target(name: "LoroVoice", dependencies: ["LoroKit"], swiftSettings: v5),
    .target(name: "LoroRoot", dependencies: ["LoroKit", "LoroOnboarding", "LoroCreate", "LoroDocs", "LoroVoice"], swiftSettings: v5),
    .target(name: "ShotKit", dependencies: ["LoroKit"], swiftSettings: v5),
    .executableTarget(name: "LoroShots", dependencies: ["LoroKit", "ShotKit"], swiftSettings: v5),
    .executableTarget(name: "ShotsOnboarding", dependencies: ["LoroOnboarding", "ShotKit"], swiftSettings: v5),
    .executableTarget(name: "ShotsCreate", dependencies: ["LoroCreate", "ShotKit"], swiftSettings: v5),
    .executableTarget(name: "ShotsDocs", dependencies: ["LoroDocs", "ShotKit"], swiftSettings: v5),
    .executableTarget(name: "ShotsRoot", dependencies: ["LoroRoot", "ShotKit"], swiftSettings: v5),
    .executableTarget(name: "LoroChecks", dependencies: ["LoroKit", "LoroOnboarding", "LoroCreate", "LoroDocs", "LoroVoice", "LoroRoot"], swiftSettings: v5),
  ]
)
