import Foundation
import LoroKit
import LoroOnboarding

// Checks for the first screen's three ways in: how a phone number is shaped as it's typed, what the
// six code boxes do with every key and every answer from the server, the words for each of the
// server's refusals, the server's answers read exactly as it sends them, and which sign-up
// questions are left after a phone code or Apple. Called from main.swift.

func doorChecks() {
  final class Flag: @unchecked Sendable { var done = false }
  let flag = Flag()
  Task { @MainActor in
    await runDoorChecks()
    flag.done = true
  }
  while !flag.done { RunLoop.main.run(mode: .default, before: Date(timeIntervalSinceNow: 0.01)) }
}

private func decode<T: Decodable>(_ json: String, as: T.Type = T.self) -> T? {
  try? JSONDecoder().decode(T.self, from: Data(json.utf8))
}

private func json<T: Encodable>(_ value: T) -> [String: Any] {
  ((try? JSONSerialization.jsonObject(with: JSONEncoder().encode(value))) as? [String: Any]) ?? [:]
}

@MainActor
private func runDoorChecks() async {
  let es = Words(.es), en = Words(.en)

  // MARK: The number, as it's typed

  for (typed, shown) in [("", ""), ("7", "7"), ("703", "703"), ("7035", "(703) 5"), ("703555", "(703) 555"), ("7035550", "(703) 555-0"), ("7035550123", "(703) 555-0123")] {
    check(PhoneEntry.format(typed) == shown, "\(typed.count) digits are shown as \"\(shown)\"")
  }
  check(PhoneEntry.digits("(703) 555-0123") == "7035550123", "the digits come back out of a shaped number")
  check(PhoneEntry.digits("+1 (703) 555-0123") == "7035550123", "a pasted +1 is the country, not part of the number")
  check(PhoneEntry.digits("17035550123") == "7035550123", "eleven digits starting with 1 lose the 1")
  check(PhoneEntry.digits("1") == "", "a 1 typed first is the country code already in front of the field")
  check(PhoneEntry.digits("703555012345") == "7035550123", "digits past the tenth are dropped")
  check(PhoneEntry.digits("703-555 abc") == "703555", "letters are dropped")
  check(PhoneEntry.digits("٧٠٣") == "", "only plain digits count")

  // One key at a time, the way a number pad sends them.
  var field = ""
  for key in "7035550123" { field = PhoneEntry.edited(from: field, to: field + String(key)) }
  check(field == "(703) 555-0123", "ten keys end as (703) 555-0123")
  check(PhoneEntry.edited(from: field, to: field + "9") == "(703) 555-0123", "an eleventh key changes nothing")
  // Deleting, one key at a time, back to nothing.
  var steps: [String] = []
  var shrinking = field
  while !shrinking.isEmpty {
    shrinking = PhoneEntry.edited(from: shrinking, to: String(shrinking.dropLast()))
    steps.append(shrinking)
  }
  check(steps == ["(703) 555-012", "(703) 555-01", "(703) 555-0", "(703) 555", "(703) 55", "(703) 5", "703", "70", "7", ""], "each delete takes one digit, through the dash, the space and the brackets")
  check(PhoneEntry.edited(from: "(703) 555-0123", to: "(703) 5550123") == "(703) 555-012", "deleting only the dash takes the digit before the cursor's end, rather than putting the dash back")
  check(PhoneEntry.edited(from: "", to: "+1 703 555 0123") == "(703) 555-0123", "the phone's own number, filled in whole, is shaped")

  check(!PhoneEntry.ready("") && !PhoneEntry.ready("(703) 555-012") && PhoneEntry.ready("(703) 555-0123"), "the code can be sent at ten digits, not before")
  check(PhoneEntry.e164("(703) 555-0123") == "+17035550123", "the server gets +1 and the ten digits")
  check(PhoneEntry.e164("(703) 555-012") == nil, "and nothing until the number is whole")

  // MARK: The six boxes

  let t0 = Date(timeIntervalSince1970: 1_798_000_000)
  var code = CodeEntry(sentAt: t0, resendIn: 30)
  check(code.phase == .typing && code.digits.isEmpty && code.activeBox == 0, "the boxes start empty, on the first one")
  check(code.type("0") == nil && code.digits == "0" && code.activeBox == 1, "one digit: nothing sent, the next box waits")
  check(code.type("04a2") == nil && code.digits == "042", "what isn't a digit is dropped")
  check(code.type("042") == nil, "the same text again changes nothing")
  check(code.type("04291") == nil && code.phase == .typing, "five digits: still typing")
  check(code.type("042917") == "042917", "the sixth digit hands back the code to send")
  check(code.isChecking && code.activeBox == nil, "and the boxes wait for the server")
  check(code.type("0429170") == nil && code.type("") == nil && code.digits == "042917", "nothing can be typed while it's being checked")
  check(!code.canResend(now: t0.addingTimeInterval(60)), "nor another code asked for")

  code.refuse("code_wrong")
  check(code.digits.isEmpty && code.errorCode == "code_wrong" && code.shakes == 1 && code.activeBox == 0, "a wrong code empties the boxes, shakes them once, and keeps the reason")
  check(code.type("") == nil && code.errorCode == "code_wrong", "the reason stays while the boxes are empty")
  check(code.type("1") == nil && code.errorCode == nil && code.phase == .typing, "and goes with the first new digit")
  check(!code.needsNewCode, "a wrong code can be tried again")
  check(code.type("123456") == "123456", "a second try is sent too")
  code.refuse("code_expired")
  check(code.shakes == 2 && code.needsNewCode, "an expired code (or five wrong tries) needs a new one")

  // A code from the text message arrives whole, with whatever is around it.
  var pasted = CodeEntry(sentAt: t0)
  check(pasted.type("042 917") == "042917", "a pasted \"042 917\" is the code")
  var long = CodeEntry(sentAt: t0)
  check(long.type("0429175555") == "042917", "more than six digits: the first six")
  pasted.accept(.signedIn)
  check(pasted.isAccepted && pasted.type("111111") == nil && !pasted.canResend(now: t0.addingTimeInterval(99)), "once accepted, the boxes are done")

  // The countdown to another code
  check(code.secondsLeft(now: t0) == 30, "30 seconds when the text goes out")
  check(code.secondsLeft(now: t0.addingTimeInterval(6.2)) == 24, "part of a second counts as a whole one still to wait")
  check(code.secondsLeft(now: t0.addingTimeInterval(30)) == 0 && code.secondsLeft(now: t0.addingTimeInterval(300)) == 0, "and never below zero")
  check(!code.canResend(now: t0.addingTimeInterval(29)) && code.canResend(now: t0.addingTimeInterval(30)), "another code can be asked for when it reaches zero")
  let t1 = t0.addingTimeInterval(40)
  code.resent(at: t1, resendIn: 30)
  check(code.digits.isEmpty && code.errorCode == nil && code.phase == .typing && code.secondsLeft(now: t1) == 30, "a new code: empty boxes, no error, the countdown again")
  check(code.shakes == 2, "and no shake for it")
  code.mustWait(12, from: t1)
  check(code.secondsLeft(now: t1) == 12, "the server's own wait replaces the countdown")
  check(CodeEntry(sentAt: t0, resendIn: -5).canResend(now: t0), "a nonsense wait is no wait")

  // MARK: The words

  let generic = (es.generic, en.generic)
  for known in ["phone_invalid", "wait", "too_many", "sms_setup", "sms_failed", "demo", "code_wrong", "code_expired", "apple_invalid", "apple_expired", "apple_unavailable", "phone_taken", "apple_taken", "proof_expired", "offline", "setup"] {
    let a = PhoneWords.message(known, es), b = PhoneWords.message(known, en)
    check(a != generic.0 && b != generic.1 && a != b, "\"\(known)\" has its own sentence in both languages")
  }
  check(PhoneWords.message("code_failed", es) == es.generic && PhoneWords.message("apple_failed", en) == en.generic, "a failure on the server's side reads as one")
  check(PhoneWords.message("code_wrong", es) == "Ese código no es. Revísalo e intenta otra vez.", "wrong code, Spanish")
  check(PhoneWords.message("code_wrong", en) == "That code isn't right. Check it and try again.", "wrong code, English")
  check(PhoneWords.message("code_expired", es) == "Ese código ya no sirve. Pide uno nuevo.", "expired code, Spanish")
  check(PhoneWords.message("wait", wait: 23, es) == "Espera 23 segundos para pedir otro código.", "the wait says how long")
  check(PhoneWords.message("wait", wait: 1, en) == "Wait 1 second to ask for another code.", "one second is singular")
  check(PhoneWords.message("wait", es) == es.message(for: "wait"), "with no number, the plain sentence")
  check(PhoneWords.message("too_many", es) != es.message(for: "too_many"), "too many codes isn't the 15-minute password sentence")
  check(PhoneWords.message("too_many", es).contains("una hora"), "it's an hour")
  check(PhoneWords.message("setup", en) == en.message(for: "sms_setup"), "a server that doesn't text reads as texting not connected")
  check(PhoneWords.resend(secondsLeft: 23, es) == "Reenviar código en 0:23" && PhoneWords.resend(secondsLeft: 0, es) == "Reenviar código", "the resend button counts down, then just asks")
  check(PhoneWords.resend(secondsLeft: 7, en) == "Resend code in 0:07" && PhoneWords.resend(secondsLeft: 75, en) == "Resend code in 1:15", "minutes and two-digit seconds")
  check(PhoneWords.sentTo("+17035550123", es) == "Lo enviamos al (703) 555-0123", "the code screen says where it went")
  check(PhoneNumberPageRules.offersEmail("sms_setup") && PhoneNumberPageRules.offersEmail("too_many") && !PhoneNumberPageRules.offersEmail("phone_invalid") && !PhoneNumberPageRules.offersEmail(nil), "the email door is offered when texting can't help, not for a typo")

  let link = PhoneLink(proof: "p", hint: "j•••@gmail.com")
  check(link.sentence(es) == "Ya tienes una cuenta con este número. Entra una vez con tu correo (j•••@gmail.com) y conectamos tu teléfono.", "the sentence over the email sign-in, as the contract words it")
  check(link.sentence(en).contains("(j•••@gmail.com)") && PhoneLink(proof: "p", hint: "").sentence(es) == "Ya tienes una cuenta con este número. Entra una vez con tu correo y conectamos tu teléfono.", "English too, and no empty brackets without a hint")
  check(DoorLinks.privacy(.es) == "/privacy" && DoorLinks.privacy(.en) == "/privacy?lang=en", "the privacy page, in the person's language")

  // MARK: The server's answers, exactly as it sends them

  check(decode(#"{ "ok": true, "phone": "+17035550123", "resendIn": 30 }"#) == PhoneCodeSent(phone: "+17035550123", resendIn: 30), "start: the number and the wait")
  check(decode(#"{ "status": "signed_in" }"#) == PhoneCheck.signedIn, "verify: signed in")
  check(decode(#"{ "status": "new", "proof": "abc.def", "phone": "+17035550123" }"#) == PhoneCheck.new(proof: "abc.def", phone: "+17035550123"), "verify: a new number, with its proof")
  check(decode(#"{ "status": "link", "proof": "abc.def", "phone": "+17035550123", "hint": "j•••@gmail.com" }"#) == PhoneCheck.link(proof: "abc.def", phone: "+17035550123", hint: "j•••@gmail.com"), "verify: an account to connect, with the hint")
  check(decode(#"{ "status": "new", "phone": "+17035550123" }"#, as: PhoneCheck.self) == nil, "verify: a new number with no proof isn't an answer")
  check(decode(#"{ "status": "banana" }"#, as: PhoneCheck.self) == nil && decode(#"{ "ok": true }"#, as: PhoneCheck.self) == nil, "verify: an unknown answer is refused, not guessed")
  check(decode(#"{ "status": "signed_in" }"#) == AppleCheck.signedIn, "Apple: signed in")
  check(decode(#"{ "status": "new", "proof": "xyz", "email": "jose@privaterelay.appleid.com", "name": "José Hernández" }"#) == AppleCheck.new(proof: "xyz", email: "jose@privaterelay.appleid.com", name: "José Hernández"), "Apple: new, with the email and the name")
  check(decode(#"{ "status": "new", "proof": "xyz", "email": "", "name": "" }"#) == AppleCheck.new(proof: "xyz", email: "", name: ""), "Apple: new, when Apple gave neither")
  check(decode(#"{ "status": "link" }"#, as: AppleCheck.self) == nil, "Apple: nothing else is an answer")
  check(APIError(code: "wait", status: 429, wait: 23).wait == 23 && APIError(code: "wait", status: 429).wait == nil, "a refusal can carry the seconds to wait")

  // MARK: Where each answer leads

  check(DoorNext(phone: .signedIn) == .signedIn, "a number that already signs in: in")
  check(DoorNext(phone: .new(proof: "pp", phone: "+17035550123")) == .signUp(.phone(proof: "pp", phone: "+17035550123")), "a new number: the questions, with its proof")
  check(DoorNext(phone: .link(proof: "lp", phone: "+17035550123", hint: "j•••@gmail.com")) == .connect(PhoneLink(proof: "lp", hint: "j•••@gmail.com")), "a number on file but never proved: the email sign-in, with the proof and the hint")
  check(DoorNext(apple: .signedIn) == .signedIn, "a known Apple person: in")
  check(DoorNext(apple: .new(proof: "ap", email: "a@b.co", name: "Ana")) == .signUp(.apple(proof: "ap", email: "a@b.co", name: "Ana")), "a new Apple person: the questions, with the proof and the name")

  // MARK: Apple's nonce

  check(AppleNonce.sha256Hex("abc") == "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", "SHA-256 of \"abc\", the textbook value")
  check(AppleNonce.sha256Hex("") == "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855", "and of nothing")
  let n1 = AppleNonce.make(), n2 = AppleNonce.make()
  check(n1.count == 32 && n1 != n2 && n1.allSatisfy { $0.isASCII && ($0.isLetter || $0.isNumber) }, "a nonce is 32 plain letters and digits, new every time")
  check(AppleNonce.fullName(given: "José", family: "Hernández") == "José Hernández" && AppleNonce.fullName(given: " Ana ", family: nil) == "Ana", "Apple's name parts become one name")
  check(AppleNonce.fullName(given: nil, family: nil) == nil && AppleNonce.fullName(given: "", family: " ") == nil, "and no name when Apple gives none (every time but the first)")

  // MARK: The sign-up questions that are left

  let viaPhone = SignupMethod.phone(proof: "phone-proof", phone: "+17035550123")
  let viaApple = SignupMethod.apple(proof: "apple-proof", email: "jose@privaterelay.appleid.com", name: "José Hernández")
  check(SignupMethod.email.steps == [.name, .birthday, .company, .phone, .account, .plan, .whatsapp], "by email: every question")
  check(viaPhone.steps == [.name, .birthday, .company, .plan, .whatsapp], "after a phone code: no cell, no email and password")
  check(viaApple.steps == [.name, .birthday, .company, .phone, .plan, .whatsapp], "after Apple: the cell is still asked, the email and password aren't")

  let answers = SignupAnswers(name: " José Hernández ", birthday: "1988-03-09", company: "Pintura Hernández LLC", phone: "(301) 555-0199", email: "typed@example.com", password: "pintura2026", plan: "invoicing")
  let byEmail = Signup.body(answers, lang: .es, whatsapp: true)
  check(byEmail.password == "pintura2026" && byEmail.email == "typed@example.com" && byEmail.phoneProof == nil && byEmail.appleProof == nil, "by email: the password, and no proof")
  let emailJSON = json(byEmail)
  check(emailJSON["password"] as? String == "pintura2026" && emailJSON["phoneProof"] == nil && emailJSON["appleProof"] == nil, "by email: the JSON has a password and no proof keys")

  let byPhone = Signup.body(answers, lang: .es, whatsapp: false, method: viaPhone)
  check(byPhone.password == nil && byPhone.email == "" && byPhone.phoneProof == "phone-proof" && byPhone.appleProof == nil, "after a phone code: the proof, no password, no email")
  check(byPhone.profile.phone == "+17035550123", "and the proved number is the cell")
  let phoneJSON = json(byPhone)
  check(phoneJSON["password"] == nil && phoneJSON["phoneProof"] as? String == "phone-proof" && phoneJSON["email"] as? String == "", "after a phone code: the JSON has no password key at all")
  check(phoneJSON["name"] as? String == "José Hernández" && (phoneJSON["profile"] as? [String: Any])?["company"] as? String == "Pintura Hernández LLC", "and the answers as before")

  let byApple = Signup.body(answers, lang: .en, whatsapp: true, method: viaApple)
  let appleJSON = json(byApple)
  check(appleJSON["password"] == nil && appleJSON["appleProof"] as? String == "apple-proof" && appleJSON["phoneProof"] == nil && appleJSON["email"] as? String == "", "after Apple: its proof, no password, the email left to the proof")
  check(byApple.profile.phone == "(301) 555-0199", "after Apple: the cell he typed")
  check(decode(#"{"name":"A","email":"","lang":"es","profile":{"phone":"","company":"B","plan":"free","whatsapp":false},"phoneProof":"p"}"#, as: SignupBody.self)?.password == nil, "a body with no password reads back")

  // Walking the questions after a phone code
  let today = Dates.day("2026-12-23")!
  let phoneService = SampleService()
  let walk = SignupModel(service: phoneService, lang: .es, method: viaPhone, today: today)
  check(walk.number == 1 && walk.total == 5, "after a phone code: question 1 of 5")
  walk.answers.name = "José Hernández"
  walk.next(); walk.next()
  walk.answers.company = "Pintura Hernández LLC"
  check(walk.step == .company && walk.number == 3, "name, birthday, business")
  walk.next()
  check(walk.step == .plan && walk.number == 4, "then straight to the plan: the cell and the email are skipped")
  walk.next()
  check(walk.step == .whatsapp && walk.number == 5 && !walk.next(), "WhatsApp is the last one")
  walk.back()
  walk.back()
  check(walk.step == .company, "going back skips them too")
  walk.back(); walk.back()
  check(walk.step == .name && !walk.back(), "and leaves from the first question")
  let made = await walk.finish(whatsapp: true)
  check(made, "a phone sign-up with no cell, email or password typed still finishes")
  check(phoneService.lastSignup?.phoneProof == "phone-proof" && phoneService.lastSignup?.password == nil && phoneService.lastSignup?.profile.phone == "+17035550123", "and sends the proof with the proved number")

  check(SignupModel(service: SampleService(), lang: .es, method: viaPhone, step: .account).step == .name, "a question this sign-up doesn't ask can't be opened")
  let appleModel = SignupModel(service: SampleService(), lang: .es, method: viaApple, today: today)
  check(appleModel.answers.name == "José Hernández" && appleModel.total == 6 && appleModel.hasAnswer, "after Apple: the name is filled in, six questions")
  check(SignupModel(service: SampleService(), lang: .es, method: viaApple, answers: SignupAnswers(name: "Pepe")).answers.name == "Pepe", "a name already typed isn't replaced by Apple's")
  appleModel.next(); appleModel.next()
  appleModel.answers.company = "Pintura Hernández LLC"
  appleModel.next()
  check(appleModel.step == .phone, "after Apple: the cell is asked")
  appleModel.answers.phone = "555"
  check(!appleModel.next() && appleModel.errorCode == "phone_invalid", "and checked")
  appleModel.answers.phone = "(301) 555-0199"
  appleModel.next()
  check(appleModel.step == .plan, "then the plan: no email and password")

  let expired = SignupModel(service: SampleService(failWith: APIError(code: "proof_expired", status: 410)), lang: .es, method: viaPhone, step: .whatsapp, answers: answers, today: today)
  let late = await expired.finish(whatsapp: false)
  check(!late && expired.mustStartOver && expired.step == .whatsapp && expired.note == es.message(for: "proof_expired"), "a proof that ran out says so and offers the way back to the start")
  let refused = SignupModel(service: SampleService(failWith: APIError(code: "phone_invalid", status: 400)), lang: .es, method: viaPhone, step: .whatsapp, answers: answers, today: today)
  _ = await refused.finish(whatsapp: false)
  check(refused.step == .whatsapp && refused.errorCode == "phone_invalid", "an error about a question that wasn't asked stays where the person is")
  check(Signup.mustStartOver("phone_taken") && Signup.mustStartOver("apple_taken") && !Signup.mustStartOver("offline") && !Signup.mustStartOver(nil), "taken or expired: start over; anything else: try again")
  let plain = SignupModel(service: SampleService(failWith: APIError(code: "email_taken", status: 409)), lang: .es, step: .whatsapp, answers: answers, today: today)
  _ = await plain.finish(whatsapp: true)
  check(plain.step == .account && plain.total == 7, "by email nothing changed: seven questions, and a taken email goes back to its step")

  // MARK: The phone door, end to end against the stand-in server

  var clock = t0
  let service = SampleService()
  var results: [PhoneCheck] = []
  let door = PhoneSignInModel(service: service, lang: .es, now: { clock })
  door.onResult = { results.append($0) }
  check(door.stage == .phone && !door.ready, "the phone door opens on an empty number")
  // The field hands over each raw edit; the model's reshaping comes back as an echo.
  for key in "7035550123" {
    door.number += String(key)
    door.numberEdited(door.number)
    door.numberEdited(door.number)
  }
  check(door.number == "(703) 555-0123" && door.ready, "typed key by key, the field reads (703) 555-0123")
  door.number = String(door.number.dropLast())
  door.numberEdited(door.number)
  door.numberEdited(door.number)
  check(door.number == "(703) 555-012" && !door.ready, "a delete takes one digit, and the echo of the reshaped text takes none")
  await door.send()
  check(door.stage == .phone && door.errorCode == "phone_invalid" && service.codesAsked == 0, "nine digits: nothing is sent")
  door.number += "3"
  door.numberEdited(door.number)
  check(door.errorCode == nil, "typing clears the error")
  await door.send()
  check(door.stage == .code && door.sentTo == "+17035550123" && service.codesAsked == 1, "ten digits: the text goes out and the boxes show")
  check(door.secondsLeft() == 30 && door.mood(for: .code) == .curious, "with 30 seconds until another")

  door.typed("000000")
  await settle { door.code.errorCode != nil }
  check(door.code.errorCode == "code_wrong" && door.code.shakes == 1 && door.code.digits.isEmpty && results.isEmpty, "a wrong code: shake, clear, nobody let in")
  check(door.codeNote == es.message(for: "code_wrong") && door.mood(for: .code) == .sorry, "with the reason, and Loro sorry")
  await door.resend()
  check(service.codesAsked == 1, "another code can't be asked for before the countdown ends")
  clock = t0.addingTimeInterval(31)
  await door.resend()
  check(service.codesAsked == 2 && door.code.errorCode == nil && door.secondsLeft() == 30, "after it ends, a new one goes out and the countdown starts again")
  door.typed("042917")
  await settle { !results.isEmpty }
  check(results == [.new(proof: "sample-phone-proof", phone: "+17035550123")] && service.lastCode == ["+17035550123", "042917"], "the right code is sent with the number, and the answer is handed on once")
  door.changeNumber()
  check(door.stage == .phone && door.number == "(703) 555-0123", "\"change number\" goes back with the number still there")

  let linked = SampleService(phoneCheck: .link(proof: "lp", phone: "+17035550123", hint: "j•••@gmail.com"))
  var linkResult: PhoneCheck?
  let linking = PhoneSignInModel(service: linked, lang: .es, number: "(703) 555-0123", stage: .code, sentTo: "+17035550123", now: { clock })
  linking.onResult = { linkResult = $0 }
  await linking.check("042917")
  check(linkResult == .link(proof: "lp", phone: "+17035550123", hint: "j•••@gmail.com"), "a number an account never proved comes back as an account to connect")
  let connected = try? await linked.login(email: "jose@gmail.com", password: "pintura2026", phoneProof: "lp")
  check(connected == true && linked.lastLoginProof == "lp", "and the email sign-in carries the proof")

  let noTexts = PhoneSignInModel(service: SampleService(failWith: APIError(code: "wait", status: 429, wait: 12)), lang: .en, number: "(703) 555-0123", now: { clock })
  await noTexts.send()
  check(noTexts.stage == .phone && noTexts.note == "Wait 12 seconds to ask for another code.", "the server's wait is said with its seconds")
  let offline = PhoneSignInModel(service: SampleService(failWith: .offline), lang: .es, number: "(703) 555-0123", stage: .code, sentTo: "+17035550123", now: { clock })
  await offline.check("042917")
  check(offline.code.errorCode == "offline" && offline.codeNote == es.message(for: "offline"), "no connection while checking reads as no connection")

  // A stand-in that doesn't know the new doors says so instead of pretending.
  let bare = Bare()
  var codes: [String] = []
  do { _ = try await bare.startPhoneCode(phone: "+17035550123", lang: .es) } catch { codes.append((error as? APIError).map { "\($0.status)" } ?? "?") }
  do { _ = try await bare.checkPhoneCode(phone: "+17035550123", code: "042917") } catch { codes.append((error as? APIError).map { "\($0.status)" } ?? "?") }
  do { _ = try await bare.appleSignIn(identityToken: "t", nonce: "n", name: nil) } catch { codes.append((error as? APIError).map { "\($0.status)" } ?? "?") }
  do { _ = try await bare.login(email: "a@b.co", password: "x", phoneProof: "p") } catch { codes.append((error as? APIError).map { "\($0.status)" } ?? "?") }
  check(codes == ["501", "501", "501", "501"], "a service without the phone and Apple doors answers 501 to each")
}

/// Lets the model's own task (the one the sixth digit starts) run to its answer.
@MainActor
private func settle(_ done: () -> Bool) async {
  for _ in 0..<200 where !done() { try? await Task.sleep(nanoseconds: 5_000_000) }
}

/// The smallest possible service: only what the protocol insists on, so the new calls fall to their defaults.
private final class Bare: LoroService, @unchecked Sendable {
  private let base = SampleService()
  func login(email: String, password: String) async throws { try await base.login(email: email, password: password) }
  func logout() async throws {}
  func signup(_ body: SignupBody) async throws {}
  func forgot(email: String, lang: Lang) async throws {}
  func me() async throws -> Me { try await base.me() }
  func setup(_ body: SetupBody) async throws {}
  func uploadLogo(_ data: Data, mime: String) async throws {}
  func businessHelp(wants: String) async throws {}
  func saveSettings(_ changes: [String: JSONValue]) async throws {}
  func parse(transcript: String, answers: [Answer]?) async throws -> ParsedRequest { try await base.parse(transcript: transcript, answers: answers) }
  func transcribe(audio: Data, mime: String, filename: String) async throws -> String { "" }
  func readPhotos(_ photos: [Data]) async throws -> String { "" }
  func searchCustomers(_ q: String) async throws -> [Customer] { [] }
  func createDocument(_ body: NewDocument) async throws -> String { "" }
  func wip() async throws -> Wip? { nil }
  func clearWip() async throws {}
  func documents(kind: DocKind?, status: String, q: String, page: Int) async throws -> DocList { try await base.documents(kind: kind, status: status, q: q, page: page) }
  func document(_ id: String) async throws -> DocDetail { try await base.document(id) }
  func setStatus(_ id: String, status: DocStatus, via: String?) async throws {}
  func send(_ id: String, channel: String) async throws {}
  func convert(_ id: String) async throws -> String { "" }
  func pdf(_ id: String) async throws -> Data { Data() }
  func clients() async throws -> [ClientCard] { [] }
  func chat(path: String, messages: [ChatTurn]) async throws -> String { "" }
  func chatSuggestions(path: String) async throws -> [String] { [] }
  func speak(_ text: String) async throws -> Data { Data() }
  func registerPush(token: String) async throws {}
  func unregisterPush(token: String) async throws {}
  var web: WebSession? { nil }
}
