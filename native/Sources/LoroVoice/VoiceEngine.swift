import AVFoundation
import Foundation
import LoroKit
import Observation
import Speech

// The microphone, the phone's own speech recognition, and Loro's voice.
//
// Listening uses Apple's recognizer on the phone: the words appear while the person is still
// talking and nothing is uploaded first, so there is no wait before recording and none after.
// Speaking asks the server for Loro's voice one sentence at a time, all at once, and plays them in
// order: he starts on the first sentence while the rest is still coming. If the server's voice
// isn't available the phone's own voice speaks instead.

@MainActor
@Observable
public final class VoiceEngine: NSObject {
  public enum Permission: Equatable { case unknown, granted, denied }

  /// The microphone is open.
  public private(set) var listening = false
  /// Loro's voice is playing.
  public private(set) var speaking = false
  /// How loud the voice in the air is, 0 to 1: the person's while listening, Loro's while speaking.
  public private(set) var level: Double = 0
  /// The words so far, as they arrive.
  public private(set) var heard = ""
  public private(set) var permission: Permission = .unknown
  /// Called once per turn when the person stops talking (or taps Done) with everything heard; "" = nothing.
  public var onTurnEnd: ((String) -> Void)?

  public var lang: Lang
  private let service: LoroService
  private let audio = AVAudioEngine()
  private var request: SFSpeechAudioBufferRecognitionRequest?
  private var recognition: SFSpeechRecognitionTask?
  private var quiet: Task<Void, Never>?
  private var player: AVAudioPlayer?
  private var playing: CheckedContinuation<Void, Never>?
  private var speakJob: Task<Void, Never>?
  private var meter: Task<Void, Never>?
  private let synth = AVSpeechSynthesizer()
  private var uttering: CheckedContinuation<Void, Never>?
  private var clips: [String: Data] = [:]
  private var cuePlayer: AVAudioPlayer?
  /// The two-note sound when the microphone opens and closes.
  public var cues = true

  /// How long to wait for a first word. After the last word, the wait follows what was heard so
  /// far (`VoicePause.after`): longer while the thought looks unfinished.
  public var waitForFirstWord: Double = 9

  public init(service: LoroService, lang: Lang) {
    self.service = service
    self.lang = lang
    super.init()
    synth.delegate = self
  }

  // MARK: Listening

  /// Opens the microphone. Returns false when it can't (no permission, no recognizer); `permission` says why.
  @discardableResult
  public func listen() async -> Bool {
    interrupt()
    guard await allowed() else {
      permission = .denied
      return false
    }
    permission = .granted
    heard = ""
    do {
      try open()
      cue(rising: true)
      listening = true
      arm(waitForFirstWord)
      return true
    } catch {
      close()
      return false
    }
  }

  /// The person tapped Done: the turn ends now with what was heard.
  public func done() { finish() }

  /// Stops listening and throws the turn away.
  public func cancel() {
    quiet?.cancel()
    close()
    listening = false
    level = 0
  }

  private func allowed() async -> Bool {
    let speech = await withCheckedContinuation { (c: CheckedContinuation<Bool, Never>) in
      SFSpeechRecognizer.requestAuthorization { c.resume(returning: $0 == .authorized) }
    }
    guard speech else { return false }
    return await AVAudioApplication.requestRecordPermission()
  }

  private func open() throws {
    #if os(iOS)
    let session = AVAudioSession.sharedInstance()
    try session.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker, .allowBluetooth])
    try session.setActive(true, options: .notifyOthersOnDeactivation)
    #endif
    guard let recognizer = SFSpeechRecognizer(locale: Locale(identifier: lang == .es ? "es-US" : "en-US")), recognizer.isAvailable else {
      throw APIError(code: "listen_setup", status: 501)
    }
    let request = SFSpeechAudioBufferRecognitionRequest()
    request.shouldReportPartialResults = true
    request.taskHint = .dictation
    request.addsPunctuation = true
    self.request = request

    let input = audio.inputNode
    let format = input.outputFormat(forBus: 0)
    input.removeTap(onBus: 0)
    input.installTap(onBus: 0, bufferSize: 1024, format: format) { [weak self] buffer, _ in
      request.append(buffer)
      let loud = VoiceEngine.loudness(buffer)
      Task { @MainActor [weak self] in self?.heardLevel(loud) }
    }
    audio.prepare()
    try audio.start()

    recognition = recognizer.recognitionTask(with: request) { [weak self] result, error in
      let text = result?.bestTranscription.formattedString
      let final = result?.isFinal ?? false
      let failed = error != nil
      Task { @MainActor [weak self] in self?.recognized(text, final: final, failed: failed) }
    }
  }

  private func recognized(_ text: String?, final: Bool, failed: Bool) {
    guard listening else { return }
    if let text, text != heard {
      heard = text
      arm(VoicePause.after(text, lang: lang))
    }
    if final || failed { finish() }
  }

  /// Ends the turn after `seconds` with no new words.
  private func arm(_ seconds: Double) {
    quiet?.cancel()
    quiet = Task { [weak self] in
      try? await Task.sleep(nanoseconds: UInt64(seconds * 1_000_000_000))
      guard !Task.isCancelled else { return }
      self?.finish()
    }
  }

  private func finish() {
    guard listening else { return }
    quiet?.cancel()
    listening = false
    level = 0
    close()
    cue(rising: false)
    onTurnEnd?(heard.trimmingCharacters(in: .whitespacesAndNewlines))
  }

  private func close() {
    if audio.isRunning { audio.stop() }
    audio.inputNode.removeTap(onBus: 0)
    request?.endAudio()
    recognition?.cancel()
    request = nil
    recognition = nil
  }

  private func cue(rising: Bool) {
    guard cues, let p = try? AVAudioPlayer(data: Earcon.tone(rising: rising)) else { return }
    p.volume = 0.6
    cuePlayer = p
    p.play()
  }

  private func heardLevel(_ loud: Double) {
    guard listening else { return }
    // Rise fast, fall slowly, so the picture follows speech instead of flickering.
    level = loud > level ? level + (loud - level) * 0.6 : level + (loud - level) * 0.18
  }

  /// 0 to 1 from a buffer of microphone samples.
  nonisolated static func loudness(_ buffer: AVAudioPCMBuffer) -> Double {
    guard let data = buffer.floatChannelData?[0], buffer.frameLength > 0 else { return 0 }
    var sum: Float = 0
    let n = Int(buffer.frameLength)
    for i in 0..<n { sum += data[i] * data[i] }
    let rms = sqrt(sum / Float(n))
    let db = 20 * log10(max(rms, 0.000_01))
    return Double(min(max((db + 50) / 40, 0), 1))
  }

  // MARK: Speaking

  /// Says the text in Loro's voice and returns when he has finished (or was cut off).
  public func say(_ text: String) async {
    interrupt()
    let pieces = clips[text] != nil ? [text] : VoicePieces.split(text)
    guard !pieces.isEmpty else { return }
    speaking = true
    #if os(iOS)
    let session = AVAudioSession.sharedInstance()
    try? session.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker, .allowBluetooth])
    try? session.setActive(true, options: .notifyOthersOnDeactivation)
    #endif
    let service = self.service
    let cached = clips
    // Every sentence is asked for at once; they are played in order.
    let fetches: [Task<Data?, Never>] = pieces.map { piece in
      Task { if let hit = cached[piece] { return hit }; return try? await service.speak(piece) }
    }
    let job = Task { [weak self] in
      for (i, fetch) in fetches.enumerated() {
        if Task.isCancelled { break }
        if let data = await fetch.value, !data.isEmpty {
          await MainActor.run { self?.clips[pieces[i]] = data }
          if Task.isCancelled { break }
          await self?.play(data)
        } else {
          // The server's voice isn't there: the phone says the rest.
          await self?.utter(pieces[i...].joined(separator: " "))
          break
        }
      }
      for fetch in fetches { fetch.cancel() }
    }
    speakJob = job
    await job.value
    if speakJob == job {
      speaking = false
      level = 0
      speakJob = nil
    }
  }

  /// Gets lines Loro is about to need ready ahead of time, so they play the instant they're wanted.
  public func prepare(_ lines: [String]) {
    let service = self.service
    for line in lines where clips[line] == nil {
      Task { [weak self] in
        guard let data = try? await service.speak(line), !data.isEmpty else { return }
        await MainActor.run { self?.clips[line] = data }
      }
    }
  }

  /// Cuts Loro off (the person tapped him to talk).
  public func interrupt() {
    speakJob?.cancel()
    speakJob = nil
    meter?.cancel()
    player?.stop()
    player = nil
    playing?.resume()
    playing = nil
    if synth.isSpeaking { synth.stopSpeaking(at: .immediate) }
    uttering?.resume()
    uttering = nil
    if speaking {
      speaking = false
      level = 0
    }
  }

  private func play(_ data: Data) async {
    guard let p = try? AVAudioPlayer(data: data) else { return }
    p.delegate = self
    p.isMeteringEnabled = true
    player = p
    await withCheckedContinuation { (c: CheckedContinuation<Void, Never>) in
      playing = c
      guard p.play() else {
        playing = nil
        c.resume()
        return
      }
      meter?.cancel()
      meter = Task { [weak self] in
        while !Task.isCancelled, let self, let now = self.player, now === p, now.isPlaying {
          now.updateMeters()
          let db = Double(now.averagePower(forChannel: 0))
          let loud = min(max((db + 45) / 40, 0), 1)
          self.level += (loud - self.level) * 0.5
          try? await Task.sleep(nanoseconds: 45_000_000)
        }
      }
    }
    meter?.cancel()
  }

  private func utter(_ text: String) async {
    let u = AVSpeechUtterance(string: text)
    u.voice = AVSpeechSynthesisVoice(language: lang == .es ? "es-MX" : "en-US")
    u.rate = AVSpeechUtteranceDefaultSpeechRate * 1.04
    level = 0.5
    await withCheckedContinuation { (c: CheckedContinuation<Void, Never>) in
      uttering = c
      synth.speak(u)
    }
  }

  private func clipEnded() {
    playing?.resume()
    playing = nil
  }
  private func utteranceEnded() {
    uttering?.resume()
    uttering = nil
  }
}

extension VoiceEngine: AVAudioPlayerDelegate {
  nonisolated public func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
    Task { @MainActor in self.clipEnded() }
  }
  nonisolated public func audioPlayerDecodeErrorDidOccur(_ player: AVAudioPlayer, error: Error?) {
    Task { @MainActor in self.clipEnded() }
  }
}

extension VoiceEngine: AVSpeechSynthesizerDelegate {
  nonisolated public func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
    Task { @MainActor in self.utteranceEnded() }
  }
  nonisolated public func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) {
    Task { @MainActor in self.utteranceEnded() }
  }
}
