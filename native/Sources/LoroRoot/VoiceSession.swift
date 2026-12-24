import Foundation
import LoroCreate
import LoroKit
import LoroVoice
import Observation

// One conversation with Loro by voice: listen, answer out loud at once, work out the invoice, ask
// what's missing, and hand the finished draft to the review screen. It joins the voice engine to
// the create flow; the voice screen just draws what this says.

@MainActor
@Observable
final class VoiceSession {
  let engine: VoiceEngine
  let create: CreateModel
  let lang: Lang
  /// How Loro words things for this person: his country's way, or neutral.
  let persona: Persona
  /// The line he'll answer with this time, made ready before it's needed.
  private var nextAck: String
  /// The draft is ready: open the review (Loro keeps talking over it).
  var onReady: ((CreateModel, CreateModel.Outcome) -> Void)?

  private(set) var phase: VoicePhase = .idle
  private(set) var reply = ""
  /// Everything said about the job so far, across turns.
  private(set) var transcript = ""
  var kind: DocKind?

  private var questions: [FollowUp] = []
  private var answers: [Answer] = []
  private var asking: Int?
  private var busy: Task<Void, Never>?

  init(service: LoroService, settings: LoroKit.Settings, lang: Lang) {
    self.lang = lang
    persona = Persona(settings: settings)
    nextAck = persona.ack()
    engine = VoiceEngine(service: service, lang: lang)
    create = CreateModel(service: service, settings: settings, lang: lang)
    engine.onTurnEnd = { [weak self] text in
      guard let self else { return }
      self.busy = Task { await self.turnEnded(text) }
    }
    // The first thing he'll say is ready before it's needed.
    engine.prepare([nextAck])
  }

  /// What the voice screen shows right now.
  var state: VoiceState {
    var p = phase
    if engine.listening { p = engine.heard.isEmpty ? .listening : .hearing }
    let live = engine.listening ? engine.heard : ""
    let shown = asking == nil ? [transcript, live].filter { !$0.isEmpty }.joined(separator: " ") : live
    return VoiceState(phase: p, lang: lang, heard: shown, reply: engine.listening ? "" : reply, level: engine.level, kind: kind)
  }

  // MARK: What the person does

  /// Tap Loro or the microphone: cut him off if he's talking, and listen.
  func talk() {
    let cutting = engine.speaking
    engine.interrupt()
    busy?.cancel()
    phase = cutting ? .interrupted : .starting
    Task {
      let ok = await engine.listen()
      if !ok {
        phase = .error(engine.permission == .denied
          ? Words(lang)("Loro necesita permiso para usar el micrófono. Dáselo en Ajustes del iPhone.", "Loro needs permission to use the microphone. Allow it in the iPhone's Settings.")
          : Words(lang)("No pude abrir el micrófono. Intenta otra vez.", "I couldn't open the microphone. Try again."))
      }
    }
  }

  func done() { engine.done() }

  /// Leaves the conversation: nothing keeps listening or talking.
  func close() {
    busy?.cancel()
    engine.cancel()
    engine.interrupt()
    phase = .idle
  }

  /// Throws away what was said and starts over.
  func startOver() {
    close()
    transcript = ""
    reply = ""
    questions = []
    answers = []
    asking = nil
  }

  // MARK: Turns

  private func turnEnded(_ text: String) async {
    if let i = asking {
      await answered(i, text)
      return
    }
    let all = [transcript, text].filter { !$0.isEmpty }.joined(separator: " ")
    transcript = all
    guard !CreateRules.tooLittle(all, spoken: true) else {
      await speakThenListen(CreateRules.tooLittleSpoken(all, lang: lang))
      return
    }
    // He answers at once; the invoice is worked out while he's saying it.
    let ack = nextAck
    reply = ack
    phase = .speaking
    let saying = Task { await engine.say(ack) }
    // A different line is ready for the next time, so he doesn't repeat himself.
    nextAck = persona.acks.first { $0 != ack } ?? ack
    if let other = persona.acks.filter({ $0 != ack }).randomElement() { nextAck = other }
    engine.prepare([nextAck])
    let work = Task { await create.understand(all, chosenKind: kind, spoken: true) }
    await saying.value
    if !Task.isCancelled, phase == .speaking { phase = .thinking }
    let outcome = await work.value
    guard !Task.isCancelled else { return }
    await handle(outcome)
  }

  private func handle(_ outcome: CreateModel.Outcome) async {
    switch outcome {
    case .tooLittle(let say):
      transcript = ""
      await speakThenListen(say)
    case .failed(let message):
      phase = .error(message)
      reply = ""
      await engine.say(persona.flavor(CreateRules.voiceFailure(lang: lang)))
    case .notSetUp(let message):
      phase = .error(message)
      reply = ""
    case .questions(let qs):
      questions = qs
      answers = []
      await ask(0)
    case .ready(let summary):
      let said = persona.flavor(summary)
      reply = said
      phase = .done
      onReady?(create, outcome)
      await engine.say(said)
    }
  }

  private func ask(_ i: Int) async {
    guard i < questions.count else {
      asking = nil
      phase = .thinking
      let outcome = await create.answer(answers)
      guard !Task.isCancelled else { return }
      await handle(outcome)
      return
    }
    asking = i
    await speakThenListen(CreateRules.spokenQuestion(questions[i].question, index: i, conversation: true, lang: lang))
  }

  private func answered(_ i: Int, _ text: String) async {
    // Silence skips the question.
    if !text.isEmpty { answers.append(Answer(question: questions[i].question, answer: text)) }
    await ask(i + 1)
  }

  private func speakThenListen(_ plain: String) async {
    let line = persona.flavor(plain)
    reply = line
    phase = .speaking
    await engine.say(line)
    guard !Task.isCancelled else { return }
    phase = .starting
    _ = await engine.listen()
  }
}
