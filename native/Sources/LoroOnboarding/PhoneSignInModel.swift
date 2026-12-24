import Foundation
import LoroKit
import Observation

/// "Continue with phone": the number, the text with the code, the six boxes. It ends in one of three
/// places, which the caller decides what to do with: signed in, a new number, or an account to connect.
@MainActor
@Observable
public final class PhoneSignInModel {
  public enum Stage: Int, Hashable, Sendable { case phone, code }

  public let service: LoroService
  public let lang: Lang
  /// The number as shown in the field: "(703) 555-0123".
  public var number: String {
    didSet { if number != oldValue { errorCode = nil } }
  }
  public private(set) var stage: Stage
  public private(set) var code: CodeEntry
  /// The number the code went to, as the server keeps it: "+17035550123".
  public private(set) var sentTo: String
  /// A text is being sent (the first, or another).
  public private(set) var busy: Bool
  /// What stopped the text from going out, as the server's code.
  public private(set) var errorCode: String?
  /// The seconds that came with the server's "wait".
  public private(set) var waitSeconds: Int?
  /// Called once with the server's answer to a correct code.
  public var onResult: (PhoneCheck) -> Void = { _ in }
  /// The clock, so pictures and checks can hold it still.
  private let now: () -> Date
  /// The field's text as this model last shaped it.
  private var shaped: String

  /// Starts at either screen in any state, so each can be drawn and checked on its own.
  public init(service: LoroService, lang: Lang, number: String = "", stage: Stage = .phone, sentTo: String = "", code: CodeEntry? = nil, busy: Bool = false, errorCode: String? = nil, waitSeconds: Int? = nil, now: @escaping () -> Date = { Date() }) {
    self.service = service; self.lang = lang; self.number = number; self.shaped = number; self.stage = stage; self.sentTo = sentTo
    self.code = code ?? CodeEntry(sentAt: now()); self.busy = busy; self.errorCode = errorCode; self.waitSeconds = waitSeconds; self.now = now
  }

  public var words: Words { Words(lang) }
  public var ready: Bool { PhoneEntry.ready(number) }
  /// The sentence under the number field, when sending the text failed.
  public var note: String? { errorCode.map { PhoneWords.message($0, wait: waitSeconds, words) } }
  /// The sentence under the boxes, when a code was refused.
  public var codeNote: String? { code.errorCode.map { PhoneWords.message($0, wait: waitSeconds, words) } }
  public func secondsLeft() -> Int { code.secondsLeft(now: now()) }

  /// How Loro looks on each screen: it follows what is being asked and what just happened.
  public func mood(for stage: Stage) -> LoroMood {
    switch stage {
    case .phone: return busy ? .thinking : errorCode != nil ? .sorry : .attentive
    case .code: return code.isChecking || busy ? .thinking : code.isAccepted ? .celebrating : code.errorCode != nil ? .sorry : .curious
    }
  }

  /// The field changed (call it from the field's `onChange`): keep it shaped as "(703) 555-0123".
  /// Reshaping changes the field again, which calls this again with our own text: that echo is
  /// recognised and left alone, so a reshaped number is never mistaken for a deletion.
  public func numberEdited(_ new: String) {
    guard new != shaped else { return }
    shaped = PhoneEntry.edited(from: shaped, to: new)
    if number != shaped { number = shaped }
  }

  /// Asks for the text with the code, and moves to the boxes when it's on its way.
  public func send() async {
    guard !busy else { return }
    guard let phone = PhoneEntry.e164(number) else {
      errorCode = "phone_invalid"
      Haptic.warning()
      return
    }
    busy = true
    errorCode = nil
    defer { busy = false }
    do {
      let sent = try await service.startPhoneCode(phone: phone, lang: lang)
      sentTo = sent.phone.isEmpty ? phone : sent.phone
      code = CodeEntry(sentAt: now(), resendIn: sent.resendIn)
      stage = .code
      Haptic.success()
    } catch let e as APIError where e.code == "wait" && sentTo == phone {
      // A code for this very number went out moments ago and is still good: back to the boxes.
      code.mustWait(e.wait ?? 30, from: now())
      stage = .code
    } catch {
      let e = error as? APIError
      errorCode = e?.code ?? "failed"
      waitSeconds = e?.wait
      Haptic.error()
    }
  }

  /// The hidden field under the boxes changed. The sixth digit sends the code by itself.
  public func typed(_ text: String) {
    guard let full = code.type(text) else { return }
    Task { await check(full) }
  }

  /// Sends a whole code to the server and takes its answer.
  public func check(_ full: String) async {
    do {
      let result = try await service.checkPhoneCode(phone: sentTo, code: full)
      code.accept(result)
      Haptic.success()
      onResult(result)
    } catch {
      let e = error as? APIError
      waitSeconds = e?.wait
      code.refuse(e?.code ?? "failed")
      Haptic.error()
    }
  }

  /// Another text with a new code, once the countdown is over.
  public func resend() async {
    guard !busy, code.canResend(now: now()) else { return }
    busy = true
    defer { busy = false }
    do {
      let sent = try await service.startPhoneCode(phone: sentTo, lang: lang)
      code.resent(at: now(), resendIn: sent.resendIn)
      Haptic.success()
    } catch {
      let e = error as? APIError
      waitSeconds = e?.wait
      // The server's own clock says it's too soon: follow it, and say so.
      if e?.code == "wait" { code.mustWait(e?.wait ?? 30, from: now()) }
      code.refuse(e?.code ?? "failed")
      Haptic.error()
    }
  }

  /// "Cambiar número": back to the field, with the number still there to fix.
  public func changeNumber() {
    guard !code.isChecking else { return }
    errorCode = nil
    stage = .phone
  }
}
