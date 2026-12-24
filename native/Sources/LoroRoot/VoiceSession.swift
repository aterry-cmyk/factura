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

  /// The last things said by both, so Loro's next answer follows from the conversation.
  private var log: [SpokenTurn] = []
  private let service: LoroService
  private var questions: [FollowUp] = []
  private var answers: [Answer] = []
  private var asking: Int?
  private var busy: Task<Void, Never>?

  init(service: LoroService, settings: LoroKit.Settings, lang: Lang) {
    self.lang = lang
    self.service = service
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
    log = []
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
    guard !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
      await speakThenListen(CreateRules.tooLittleSpoken("", lang: lang))
      return
    }
    let all = [transcript, text].filter { !$0.isEmpty }.joined(separator: " ")
    // When his words sound like a job, Loro says "on it" at once and the invoice is worked out
    // while he is saying it. For anything else he just answers: nobody says "on it" to a thank-you.
    var saying: Task<Void, Never>?
    if CreateRules.likelyJob(text) {
      let ack = nextAck
      reply = ack
      phase = .speaking
      saying = Task { await engine.say(ack) }
      // A different line is ready for the next time, so he doesn't repeat himself.
      nextAck = persona.acks.filter { $0 != ack }.randomElement() ?? ack
      engine.prepare([nextAck])
    } else {
      phase = .thinking
    }
    let heard = SpokenTurn(who: "owner", text: text)
    let turn: VoiceReply
    do {
      turn = try await service.voiceTurn(said: text, transcript: all, log: log)
    } catch let e as APIError where e.notSetUp || e.status == 404 {
      // A server from before the conversation: his words are read as a job, the way it always was.
      await saying?.value
      guard !Task.isCancelled else { return }
      await understandAsJob(all)
      return
    } catch {
      await saying?.value
      guard !Task.isCancelled else { return }
      let e = (error as? APIError) ?? APIError(code: "failed")
      phase = .error(Words(lang).message(for: e.code))
      reply = ""
      await engine.say(persona.flavor(CreateRules.voiceFailure(lang: lang)))
      return
    }
    await saying?.value
    guard !Task.isCancelled else { return }
    remember(heard)
    switch turn {
    case .talk(let say):
      // Talk doesn't become part of the job he may be describing.
      remember(SpokenTurn(who: "loro", text: say))
      await speakThenListen(say.isEmpty ? CreateRules.voiceFailure(lang: lang) : say)
    case .job(let parsed):
      transcript = all
      if phase == .speaking { phase = .thinking }
      await handle(create.take(parsed, transcript: all, chosenKind: kind))
    }
  }

  /// The way it worked before the server could tell talk from work: everything is a job.
  private func understandAsJob(_ all: String) async {
    transcript = all
    guard !CreateRules.tooLittle(all, spoken: true) else {
      await speakThenListen(CreateRules.tooLittleSpoken(all, lang: lang))
      return
    }
    phase = .thinking
    let outcome = await create.understand(all, chosenKind: kind, spoken: true)
    guard !Task.isCancelled else { return }
    await handle(outcome)
  }

  private func remember(_ turn: SpokenTurn) {
    log.append(turn)
    if log.count > 8 { log.removeFirst(log.count - 8) }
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
      remember(SpokenTurn(who: "loro", text: said))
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
    // The first question in Loro's own words when the server wrote them; the plain question otherwise.
    let lead = i == 0 ? (create.spokenLead ?? "").trimmingCharacters(in: .whitespacesAndNewlines) : ""
    await speakThenListen(lead.isEmpty ? CreateRules.spokenQuestion(questions[i].question, index: i, conversation: true, lang: lang) : lead)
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
