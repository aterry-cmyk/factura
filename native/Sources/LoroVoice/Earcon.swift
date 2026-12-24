import Foundation

/// Two soft notes that say "I'm listening" (rising) and "got it" (falling), so opening the
/// microphone is something you hear as well as see. Made here as a tiny WAV; no sound file ships.
public enum Earcon {
  public static func tone(rising: Bool) -> Data {
    let rate = 44_100.0
    let notes: [Double] = rising ? [660, 880] : [880, 660]
    let each = 0.085
    var samples: [Int16] = []
    for hz in notes {
      let n = Int(rate * each)
      for i in 0..<n {
        let t = Double(i) / rate
        // A quick fade in and out, so each note is a soft tap and never a click.
        let edge = min(1, Double(i) / (rate * 0.012), Double(n - i) / (rate * 0.03))
        samples.append(Int16(sin(2 * .pi * hz * t) * edge * 0.32 * Double(Int16.max)))
      }
    }
    var data = Data()
    func put<T: FixedWidthInteger>(_ v: T) { withUnsafeBytes(of: v.littleEndian) { data.append(contentsOf: $0) } }
    let bytes = samples.count * 2
    data.append("RIFF".data(using: .ascii)!); put(UInt32(36 + bytes)); data.append("WAVE".data(using: .ascii)!)
    data.append("fmt ".data(using: .ascii)!); put(UInt32(16)); put(UInt16(1)); put(UInt16(1))
    put(UInt32(rate)); put(UInt32(rate) * 2); put(UInt16(2)); put(UInt16(16))
    data.append("data".data(using: .ascii)!); put(UInt32(bytes))
    for s in samples { put(s) }
    return data
  }
}
