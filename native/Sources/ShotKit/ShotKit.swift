import AppKit
import LoroKit
import SwiftUI

// Draws SwiftUI screens to PNG files at iPhone sizes, on a Mac without Xcode. A design check, not
// the iPhone itself: it is the Mac's drawing of the same code. The keyboard, the real safe areas
// and frame rate are only seen on a phone.

public struct Device: Sendable {
  public let tag: String
  public let size: CGSize
  public let top: CGFloat
  public let bottom: CGFloat
  /// The four sizes every screen is checked at.
  public static let all = [
    Device(tag: "se", size: CGSize(width: 320, height: 568), top: 20, bottom: 0),
    Device(tag: "mini", size: CGSize(width: 375, height: 812), top: 50, bottom: 34),
    Device(tag: "16", size: CGSize(width: 393, height: 852), top: 59, bottom: 34),
    Device(tag: "max", size: CGSize(width: 430, height: 932), top: 59, bottom: 34),
  ]
}

/// One screen in a known state. `dark` also draws it in dark mode (at the "16" size).
public struct Shot {
  public let name: String
  public let dark: Bool
  public let make: @MainActor () -> AnyView
  public init<V: View>(_ name: String, dark: Bool = false, _ make: @escaping @MainActor () -> V) {
    self.name = name; self.dark = dark; self.make = { AnyView(make()) }
  }
}

/// A screen placed inside an iPhone's safe areas, with the clock and home bar drawn in.
struct Phone<Content: View>: View {
  let device: Device
  let dark: Bool
  let content: Content
  var body: some View {
    content
      .safeAreaInset(edge: .top, spacing: 0) { Color.clear.frame(height: device.top) }
      .safeAreaInset(edge: .bottom, spacing: 0) { Color.clear.frame(height: device.bottom) }
      .overlay(alignment: .top) {
        HStack {
          Text("9:41").font(.system(size: 15, weight: .semibold))
          Spacer()
          Image(systemName: "wifi").font(.system(size: 13, weight: .semibold))
          Image(systemName: "battery.100").font(.system(size: 15))
        }
        .foregroundStyle(dark ? Color.white : Color.black)
        .padding(.horizontal, 28)
        .frame(height: max(device.top, 20))
      }
      .overlay(alignment: .bottom) {
        if device.bottom > 0 {
          Capsule().fill((dark ? Color.white : Color.black).opacity(0.85)).frame(width: 134, height: 5).padding(.bottom, 8)
        }
      }
      .frame(width: device.size.width, height: device.size.height)
      .background(Palette.page)
      .environment(\.colorScheme, dark ? .dark : .light)
      .environment(\.locale, Locale(identifier: "es_US"))
  }
}

@MainActor
public enum Shots {
  /// A fixed moment in Loro's movement, so pictures come out the same every run. Pass it as `frozenAt`.
  public static let t = 1.3

  /// Draws every shot at every size. Usage from an executable's main.swift:
  ///   MainActor.assumeIsolated { Shots.run(gallery) }
  /// Arguments: [output folder] [name filter].
  public static func run(_ gallery: [Shot]) {
    let args = Array(CommandLine.arguments.dropFirst())
    let folder = URL(fileURLWithPath: args.first ?? "shots")
    let filter = args.count > 1 ? args[1] : nil
    try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    LoroFonts.register()
    _ = NSApplication.shared
    for shot in gallery {
      if let filter, !shot.name.contains(filter) { continue }
      for device in Device.all {
        write(shot.make(), name: shot.name, device: device, dark: false, to: folder)
        if shot.dark && device.tag == "16" { write(shot.make(), name: shot.name, device: device, dark: true, to: folder) }
      }
    }
  }

  static func write(_ view: AnyView, name: String, device: Device, dark: Bool, to folder: URL) {
    let host = NSHostingView(rootView: Phone(device: device, dark: dark, content: view))
    host.frame = NSRect(origin: .zero, size: device.size)
    host.appearance = NSAppearance(named: dark ? .darkAqua : .aqua)
    let window = NSWindow(contentRect: host.frame, styleMask: [.borderless], backing: .buffered, defer: false)
    window.appearance = host.appearance
    window.contentView = host
    host.layoutSubtreeIfNeeded()
    // Long enough for onAppear and one pass of async loading from the sample server.
    RunLoop.main.run(until: Date().addingTimeInterval(0.6))
    guard let rep = host.bitmapImageRepForCachingDisplay(in: host.bounds) else { return }
    host.cacheDisplay(in: host.bounds, to: rep)
    let srgb = rep.converting(to: .sRGB, renderingIntent: .default) ?? rep
    guard let png = srgb.representation(using: .png, properties: [:]) else { return }
    let file = folder.appendingPathComponent("\(name)--\(device.tag)\(dark ? "-dark" : "").png")
    try? png.write(to: file)
    print("wrote", file.lastPathComponent)
  }
}
