import CoreGraphics
import Foundation
import ImageIO
import LoroKit
import SwiftUI
import UniformTypeIdentifiers

// Photos on an iPhone are usually HEIC and several megabytes, and the server takes only a PNG or
// JPEG up to 1 MB. Rather than refuse them, the picture is made smaller and saved again as PNG
// (when it has see-through parts) or JPEG. ImageIO does this the same way on iPhone and Mac.

public extension LogoFile {
  /// A file the server will take: the picture as it is when it already fits the rules, otherwise a
  /// smaller copy. Fails when it isn't a picture at all, or can't be made small enough.
  static func prepare(_ data: Data) -> Result<(data: Data, mime: String), Problem> {
    if case .success(let m) = check(data) { return .success((data, m)) }
    guard let source = CGImageSourceCreateWithData(data as CFData, nil), CGImageSourceGetCount(source) > 0 else { return .failure(.badType) }
    for side in [1024, 640, 320] {
      let options: [CFString: Any] = [
        kCGImageSourceCreateThumbnailFromImageAlways: true,
        kCGImageSourceCreateThumbnailWithTransform: true,
        kCGImageSourceThumbnailMaxPixelSize: side,
      ]
      guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else { return .failure(.badType) }
      let clear = hasAlpha(image)
      guard let out = encode(image, as: clear ? .png : .jpeg) else { return .failure(.badType) }
      if out.count <= maxBytes { return .success((out, clear ? "image/png" : "image/jpeg")) }
    }
    return .failure(.tooBig)
  }

  static func hasAlpha(_ image: CGImage) -> Bool {
    switch image.alphaInfo {
    case .none, .noneSkipFirst, .noneSkipLast: false
    default: true
    }
  }

  static func encode(_ image: CGImage, as type: UTType) -> Data? {
    let out = NSMutableData()
    guard let dest = CGImageDestinationCreateWithData(out, type.identifier as CFString, 1, nil) else { return nil }
    let props: [CFString: Any] = type == .jpeg ? [kCGImageDestinationLossyCompressionQuality: 0.86] : [:]
    CGImageDestinationAddImage(dest, image, props as CFDictionary)
    return CGImageDestinationFinalize(dest) ? out as Data : nil
  }

  /// The picture to show on screen, from a file's bytes.
  static func image(_ data: Data) -> Image? {
    guard let source = CGImageSourceCreateWithData(data as CFData, nil),
          let cg = CGImageSourceCreateThumbnailAtIndex(source, 0, [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: 600,
          ] as CFDictionary)
    else { return nil }
    return Image(decorative: cg, scale: 1)
  }
}
