package com.loroai.app.onboarding

import com.loroai.app.data.ApiError
import com.loroai.app.data.Lang
import com.loroai.app.data.LoroJson
import com.loroai.app.data.LoroService
import com.loroai.app.data.PhoneStart
import com.loroai.app.data.PhoneVerify
import com.loroai.app.data.SampleService
import com.loroai.app.data.SignupBody
import com.loroai.app.data.Words
import com.loroai.app.data.generic
import com.loroai.app.data.message
import com.loroai.app.kit.LoroMood
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate

// The first screen's ways in (native/Sources/LoroChecks/DoorChecks.swift, without Apple): how a
// phone number is shaped as it's typed, what the six code boxes do with every key and every answer
// from the server, the words for each of the server's refusals, the server's answers read exactly
// as it sends them, where each answer leads, which sign-up questions are left after a phone code,
// and the phone door end to end against a stand-in server.

/** A stand-in server that remembers what the phone door asked of it. Only "042917" is the right code. */
private class DoorServer(private val base: SampleService = SampleService()) : LoroService by base {
  var codesAsked = 0
  var lastCode: List<String> = emptyList()
  var lastSignup: SignupBody? = null
  var lastLoginProof: String? = null
  var answer = PhoneVerify(status = "new", proof = "sample-phone-proof", phone = "+17035550123")

  override suspend fun phoneStart(phone: String, lang: Lang): PhoneStart {
    codesAsked += 1
    return base.phoneStart(phone, lang)
  }

  override suspend fun phoneVerify(phone: String, code: String): PhoneVerify {
    lastCode = listOf(phone, code)
    if (code != "042917") throw ApiError("code_wrong", 400)
    return answer
  }

  override suspend fun signup(body: SignupBody) {
    lastSignup = body
  }

  override suspend fun login(email: String, password: String, phoneProof: String?) {
    lastLoginProof = phoneProof
  }
}

class PhoneSignInTest {
  private val es = Words(Lang.ES)
  private val en = Words(Lang.EN)
  private val t0 = 1_798_000_000_000L

  // MARK: The number, as it's typed

  @Test
  fun theNumberAsItIsTyped() {
    val shapes = listOf("" to "", "7" to "7", "703" to "703", "7035" to "(703) 5", "703555" to "(703) 555", "7035550" to "(703) 555-0", "7035550123" to "(703) 555-0123")
    for ((typed, shown) in shapes) assertEquals("${typed.length} digits", shown, PhoneEntry.format(typed))
    assertEquals("the digits come back out of a shaped number", "7035550123", PhoneEntry.digits("(703) 555-0123"))
    assertEquals("a pasted +1 is the country, not part of the number", "7035550123", PhoneEntry.digits("+1 (703) 555-0123"))
    assertEquals("eleven digits starting with 1 lose the 1", "7035550123", PhoneEntry.digits("17035550123"))
    assertEquals("a 1 typed first is the country code already in front of the field", "", PhoneEntry.digits("1"))
    assertEquals("digits past the tenth are dropped", "7035550123", PhoneEntry.digits("703555012345"))
    assertEquals("letters are dropped", "703555", PhoneEntry.digits("703-555 abc"))
    assertEquals("only plain digits count", "", PhoneEntry.digits("٧٠٣"))

    // One key at a time, the way a number pad sends them.
    var field = ""
    for (key in "7035550123") field = PhoneEntry.edited(field, field + key)
    assertEquals("ten keys end as (703) 555-0123", "(703) 555-0123", field)
    assertEquals("an eleventh key changes nothing", "(703) 555-0123", PhoneEntry.edited(field, field + "9"))
    // Deleting, one key at a time, back to nothing.
    val steps = mutableListOf<String>()
    var shrinking = field
    while (shrinking.isNotEmpty()) {
      shrinking = PhoneEntry.edited(shrinking, shrinking.dropLast(1))
      steps.add(shrinking)
    }
    assertEquals(
      "each delete takes one digit, through the dash, the space and the brackets",
      listOf("(703) 555-012", "(703) 555-01", "(703) 555-0", "(703) 555", "(703) 55", "(703) 5", "703", "70", "7", ""), steps,
    )
    assertEquals("deleting only the dash takes the digit before the end, rather than putting the dash back", "(703) 555-012", PhoneEntry.edited("(703) 555-0123", "(703) 5550123"))
    assertEquals("the phone's own number, filled in whole, is shaped", "(703) 555-0123", PhoneEntry.edited("", "+1 703 555 0123"))

    assertFalse(PhoneEntry.ready(""))
    assertFalse(PhoneEntry.ready("(703) 555-012"))
    assertTrue("the code can be sent at ten digits, not before", PhoneEntry.ready("(703) 555-0123"))
    assertEquals("the server gets +1 and the ten digits", "+17035550123", PhoneEntry.e164("(703) 555-0123"))
    assertNull("and nothing until the number is whole", PhoneEntry.e164("(703) 555-012"))
  }

  // MARK: The six boxes

  /** Types into the boxes and gives back the boxes and the code to send, like the model does. */
  private fun CodeEntry.typing(text: String): Pair<CodeEntry, String?> {
    val typed = type(text)
    return typed.entry to typed.send
  }

  @Test
  fun theSixBoxes() {
    var code = CodeEntry.sent(t0, 30)
    assertTrue("the boxes start empty, on the first one", code.phase == CodeEntry.Phase.Typing && code.digits.isEmpty() && code.activeBox == 0)
    var sent: String? = null
    code.typing("0").let { code = it.first; sent = it.second }
    assertTrue("one digit: nothing sent, the next box waits", sent == null && code.digits == "0" && code.activeBox == 1)
    code.typing("04a2").let { code = it.first; sent = it.second }
    assertTrue("what isn't a digit is dropped", sent == null && code.digits == "042")
    assertNull("the same text again changes nothing", code.type("042").send)
    code.typing("04291").let { code = it.first; sent = it.second }
    assertTrue("five digits: still typing", sent == null && code.phase == CodeEntry.Phase.Typing)
    code.typing("042917").let { code = it.first; sent = it.second }
    assertEquals("the sixth digit hands back the code to send", "042917", sent)
    assertTrue("and the boxes wait for the server", code.isChecking && code.activeBox == null)
    assertNull(code.type("0429170").send)
    assertNull(code.type("").send)
    assertEquals("nothing can be typed while it's being checked", "042917", code.type("").entry.digits)
    assertFalse("nor another code asked for", code.canResend(t0 + 60_000))

    code = code.refuse("code_wrong")
    assertTrue(
      "a wrong code empties the boxes, shakes them once, and keeps the reason",
      code.digits.isEmpty() && code.errorCode == "code_wrong" && code.shakes == 1 && code.activeBox == 0,
    )
    code.typing("").let { code = it.first; sent = it.second }
    assertTrue("the reason stays while the boxes are empty", sent == null && code.errorCode == "code_wrong")
    code.typing("1").let { code = it.first; sent = it.second }
    assertTrue("and goes with the first new digit", sent == null && code.errorCode == null && code.phase == CodeEntry.Phase.Typing)
    assertFalse("a wrong code can be tried again", code.needsNewCode)
    code.typing("123456").let { code = it.first; sent = it.second }
    assertEquals("a second try is sent too", "123456", sent)
    code = code.refuse("code_expired")
    assertTrue("an expired code (or five wrong tries) needs a new one", code.shakes == 2 && code.needsNewCode)

    // A code from the text message arrives whole, with whatever is around it.
    val pasted = CodeEntry.sent(t0).type("042 917")
    assertEquals("a pasted \"042 917\" is the code", "042917", pasted.send)
    assertEquals("more than six digits: the first six", "042917", CodeEntry.sent(t0).type("0429175555").send)
    val accepted = pasted.entry.accept(PhoneVerify(status = "signed_in"))
    assertTrue("once accepted, the boxes are done", accepted.isAccepted && accepted.type("111111").send == null && !accepted.canResend(t0 + 99_000))
    assertNull(accepted.activeBox)

    // The countdown to another code
    assertEquals("30 seconds when the text goes out", 30, code.secondsLeft(t0))
    assertEquals("part of a second counts as a whole one still to wait", 24, code.secondsLeft(t0 + 6_200))
    assertEquals(0, code.secondsLeft(t0 + 30_000))
    assertEquals("and never below zero", 0, code.secondsLeft(t0 + 300_000))
    assertFalse(code.canResend(t0 + 29_000))
    assertTrue("another code can be asked for when it reaches zero", code.canResend(t0 + 30_000))
    val t1 = t0 + 40_000
    code = code.resent(t1, 30)
    assertTrue(
      "a new code: empty boxes, no error, the countdown again",
      code.digits.isEmpty() && code.errorCode == null && code.phase == CodeEntry.Phase.Typing && code.secondsLeft(t1) == 30,
    )
    assertEquals("and no shake for it", 2, code.shakes)
    code = code.mustWait(12, t1)
    assertEquals("the server's own wait replaces the countdown", 12, code.secondsLeft(t1))
    assertTrue("a nonsense wait is no wait", CodeEntry.sent(t0, -5).canResend(t0))
  }

  // MARK: The words

  @Test
  fun theWords() {
    val known = listOf("phone_invalid", "wait", "too_many", "sms_setup", "sms_failed", "demo", "code_wrong", "code_expired", "phone_taken", "proof_expired", "offline", "setup")
    for (code in known) {
      val a = PhoneWords.message(code, null, es)
      val b = PhoneWords.message(code, null, en)
      assertTrue("\"$code\" has its own sentence in both languages", a != es.generic && b != en.generic && a != b)
    }
    assertEquals("a failure on the server's side reads as one", es.generic, PhoneWords.message("code_failed", null, es))
    assertEquals(en.generic, PhoneWords.message("failed", null, en))
    assertEquals("wrong code, Spanish", "Ese código no es. Revísalo e intenta otra vez.", PhoneWords.message("code_wrong", null, es))
    assertEquals("wrong code, English", "That code isn't right. Check it and try again.", PhoneWords.message("code_wrong", null, en))
    assertEquals("expired code, Spanish", "Ese código ya no sirve. Pide uno nuevo.", PhoneWords.message("code_expired", null, es))
    assertEquals("the wait says how long", "Espera 23 segundos para pedir otro código.", PhoneWords.message("wait", 23, es))
    assertEquals("one second is singular", "Wait 1 second to ask for another code.", PhoneWords.message("wait", 1, en))
    assertEquals("with no number, the plain sentence", "Acabamos de mandarte un código. Espera un momento antes de pedir otro.", PhoneWords.message("wait", null, es))
    assertNotEquals("too many codes isn't the 15-minute password sentence", es.message("too_many"), PhoneWords.message("too_many", null, es))
    assertTrue("it's an hour", PhoneWords.message("too_many", null, es).contains("una hora"))
    assertEquals("a server that doesn't text reads as texting not connected", en.message("sms_setup"), PhoneWords.message("setup", null, en))
    assertEquals("Reenviar código en 0:23", PhoneWords.resend(23, es))
    assertEquals("the resend button counts down, then just asks", "Reenviar código", PhoneWords.resend(0, es))
    assertEquals("Resend code in 0:07", PhoneWords.resend(7, en))
    assertEquals("minutes and two-digit seconds", "Resend code in 1:15", PhoneWords.resend(75, en))
    assertEquals("the code screen says where it went", "Lo enviamos al (703) 555-0123", PhoneWords.sentTo("+17035550123", es))
    assertTrue(PhoneNumberPageRules.offersEmail("sms_setup") && PhoneNumberPageRules.offersEmail("too_many"))
    assertFalse("the email door is offered when texting can't help, not for a typo", PhoneNumberPageRules.offersEmail("phone_invalid") || PhoneNumberPageRules.offersEmail(null))

    val link = PhoneLink(proof = "p", hint = "j•••@gmail.com")
    assertEquals(
      "the sentence over the email sign-in, as the contract words it",
      "Ya tienes una cuenta con este número. Entra una vez con tu correo (j•••@gmail.com) y conectamos tu teléfono.", link.sentence(es),
    )
    assertTrue(link.sentence(en).contains("(j•••@gmail.com)"))
    assertEquals(
      "English too, and no empty brackets without a hint",
      "Ya tienes una cuenta con este número. Entra una vez con tu correo y conectamos tu teléfono.", PhoneLink(proof = "p", hint = "").sentence(es),
    )
    assertEquals("/privacy", DoorLinks.privacy(Lang.ES))
    assertEquals("the privacy page, in the person's language", "/privacy?lang=en", DoorLinks.privacy(Lang.EN))
    assertEquals("/terms", DoorLinks.terms(Lang.ES))
    assertEquals("the terms, in the person's language", "/terms?lang=en", DoorLinks.terms(Lang.EN))
    assertEquals("Al continuar aceptas los Términos y la Política de privacidad", LegalWords.line(es))
    assertEquals("By continuing you accept the Terms and the Privacy Policy", LegalWords.line(en))
    assertEquals("each page has its own title", listOf("Términos", "Privacidad"), LegalPage.entries.map { it.title(es) })
    assertEquals("the words that are the links", listOf("Términos", "Política de privacidad"), LegalPage.entries.map { it.linkWords(es) })
    assertEquals("Privacy Policy", LegalPage.PRIVACY.linkWords(en))
  }

  // MARK: The server's answers, and where each leads

  private fun verify(json: String): PhoneVerify = LoroJson.decodeFromString(PhoneVerify.serializer(), json)

  @Test
  fun whereEachAnswerLeads() {
    assertEquals(
      "start: the number and the wait",
      PhoneStart(ok = true, phone = "+17035550123", resendIn = 30),
      LoroJson.decodeFromString(PhoneStart.serializer(), """{ "ok": true, "phone": "+17035550123", "resendIn": 30 }"""),
    )
    assertEquals("verify: signed in", DoorNext.SignedIn, DoorNext.of(verify("""{ "status": "signed_in" }""")))
    assertEquals(
      "verify: a new number, with its proof",
      DoorNext.SignUp(SignupMethod.ByPhone(proof = "abc.def", phone = "+17035550123")),
      DoorNext.of(verify("""{ "status": "new", "proof": "abc.def", "phone": "+17035550123" }""")),
    )
    assertEquals(
      "verify: an account to connect, with the hint",
      DoorNext.Connect(PhoneLink(proof = "abc.def", hint = "j•••@gmail.com")),
      DoorNext.of(verify("""{ "status": "link", "proof": "abc.def", "phone": "+17035550123", "hint": "j•••@gmail.com" }""")),
    )
    assertNull("verify: a new number with no proof isn't an answer", DoorNext.of(verify("""{ "status": "new", "phone": "+17035550123" }""")))
    assertNull(DoorNext.of(verify("""{ "status": "banana" }""")))
    assertNull("verify: an unknown answer is refused, not guessed", DoorNext.of(verify("""{ "ok": true }""")))
    assertEquals("a refusal can carry the seconds to wait", 23, ApiError("wait", 429, wait = 23).wait)
    assertNull(ApiError("wait", 429).wait)

    // The same answers as places on the signed-out side of the app.
    assertNull("a number that already signs in: in", SignedOutPlace.after(PhoneVerify(status = "signed_in")))
    assertEquals(
      "a new number: the questions, with its proof",
      SignedOutPlace.SignUp(SignupMethod.ByPhone(proof = "pp", phone = "+17035550123")),
      SignedOutPlace.after(PhoneVerify(status = "new", proof = "pp", phone = "+17035550123")),
    )
    assertEquals(
      "a number on file but never proved: the email sign-in, with the proof and the hint",
      SignedOutPlace.SignIn(PhoneLink(proof = "lp", hint = "j•••@gmail.com")),
      SignedOutPlace.after(PhoneVerify(status = "link", proof = "lp", phone = "+17035550123", hint = "j•••@gmail.com")),
    )
    assertTrue(SignedOutPlace.Door.depth < SignedOutPlace.Phone.depth && SignedOutPlace.Phone.depth < SignedOutPlace.SignIn(null).depth)
  }

  // MARK: The sign-up questions that are left

  @Test
  fun theQuestionsLeftAfterAPhoneCode() = runTest {
    val today = LocalDate.parse("2026-12-23")
    val viaPhone = SignupMethod.ByPhone(proof = "phone-proof", phone = "+17035550123")
    val answers = SignupAnswers(name = " José Hernández ", birthday = "1988-03-09", company = "Pintura Hernández LLC", phone = "(301) 555-0199", email = "typed@example.com", password = "pintura2026", plan = "invoicing")

    // Walking the questions after a phone code
    val phoneService = DoorServer()
    val walk = SignupModel(phoneService, Lang.ES, viaPhone, today = today)
    assertTrue("after a phone code: question 1 of 5", walk.number == 1 && walk.total == 5)
    walk.answers = walk.answers.copy(name = "José Hernández")
    walk.next()
    walk.next()
    walk.answers = walk.answers.copy(company = "Pintura Hernández LLC")
    assertTrue("name, birthday, business", walk.step == SignupStep.COMPANY && walk.number == 3)
    walk.next()
    assertTrue("then straight to the plan: the cell and the email are skipped", walk.step == SignupStep.PLAN && walk.number == 4)
    walk.next()
    assertTrue("WhatsApp is the last one", walk.step == SignupStep.WHATSAPP && walk.number == 5 && !walk.next())
    walk.back()
    walk.back()
    assertEquals("going back skips them too", SignupStep.COMPANY, walk.step)
    walk.back()
    walk.back()
    assertTrue("and leaves from the first question", walk.step == SignupStep.NAME && !walk.back())
    assertTrue("a phone sign-up with no cell, email or password typed still finishes", walk.finish(whatsapp = true))
    assertEquals("phone-proof", phoneService.lastSignup?.phoneProof)
    assertNull(phoneService.lastSignup?.password)
    assertEquals("and sends the proof with the proved number", "+17035550123", phoneService.lastSignup?.profile?.phone)

    val refused = SignupModel(SampleService(failWith = ApiError("phone_invalid", 400)), Lang.ES, viaPhone, step = SignupStep.WHATSAPP, answers = answers, today = today)
    refused.finish(whatsapp = false)
    assertTrue("an error about a question that wasn't asked stays where the person is", refused.step == SignupStep.WHATSAPP && refused.errorCode == "phone_invalid")
    val plain = SignupModel(SampleService(failWith = ApiError("email_taken", 409)), Lang.ES, step = SignupStep.WHATSAPP, answers = answers, today = today)
    plain.finish(whatsapp = true)
    assertTrue("by email nothing changed: seven questions, and a taken email goes back to its step", plain.step == SignupStep.ACCOUNT && plain.total == 7)
  }

  // MARK: The phone door, end to end against the stand-in server

  @Test
  fun thePhoneDoorEndToEnd() = runTest {
    var clock = t0
    val service = DoorServer()
    val results = mutableListOf<PhoneVerify>()
    val door = PhoneSignInModel(service, Lang.ES, now = { clock })
    door.onResult = { results.add(it) }
    assertTrue("the phone door opens on an empty number", door.stage == PhoneSignInModel.Stage.NUMBER && !door.ready)
    // The field hands over each raw edit; the model's reshaping comes back as an echo.
    for (key in "7035550123") {
      door.number = door.number + key
      door.numberEdited(door.number)
      door.numberEdited(door.number)
    }
    assertTrue("typed key by key, the field reads (703) 555-0123", door.number == "(703) 555-0123" && door.ready)
    door.number = door.number.dropLast(1)
    door.numberEdited(door.number)
    door.numberEdited(door.number)
    assertTrue("a delete takes one digit, and the echo of the reshaped text takes none", door.number == "(703) 555-012" && !door.ready)
    assertFalse(door.send())
    assertTrue("nine digits: nothing is sent", door.stage == PhoneSignInModel.Stage.NUMBER && door.errorCode == "phone_invalid" && service.codesAsked == 0)
    assertEquals("Escribe tu celular de 10 dígitos.", door.note)
    assertEquals(LoroMood.Sorry, door.mood(PhoneSignInModel.Stage.NUMBER))
    door.number = door.number + "3"
    door.numberEdited(door.number)
    assertNull("typing clears the error", door.errorCode)
    assertEquals(LoroMood.Attentive, door.mood(PhoneSignInModel.Stage.NUMBER))
    assertTrue(door.send())
    assertTrue("ten digits: the text goes out and the boxes show", door.stage == PhoneSignInModel.Stage.CODE && door.sentTo == "+17035550123" && service.codesAsked == 1)
    assertTrue("with 30 seconds until another", door.secondsLeft() == 30 && door.mood(PhoneSignInModel.Stage.CODE) == LoroMood.Curious)
    assertFalse(door.busy)

    val wrong = door.typed("000000")
    assertEquals("the sixth digit gives the code to check", "000000", wrong)
    assertEquals(LoroMood.Thinking, door.mood(PhoneSignInModel.Stage.CODE))
    assertFalse(door.check("000000"))
    assertTrue(
      "a wrong code: shake, clear, nobody let in",
      door.code.errorCode == "code_wrong" && door.code.shakes == 1 && door.code.digits.isEmpty() && results.isEmpty(),
    )
    assertTrue("with the reason, and Loro sorry", door.codeNote == "Ese código no es. Revísalo e intenta otra vez." && door.mood(PhoneSignInModel.Stage.CODE) == LoroMood.Sorry)
    assertFalse(door.resend())
    assertEquals("another code can't be asked for before the countdown ends", 1, service.codesAsked)
    clock = t0 + 31_000
    assertTrue(door.resend())
    assertTrue(
      "after it ends, a new one goes out and the countdown starts again",
      service.codesAsked == 2 && door.code.errorCode == null && door.secondsLeft() == 30,
    )
    assertNull(door.typed("04291"))
    val right = door.typed("042917")
    assertEquals("042917", right)
    assertTrue(door.check("042917"))
    assertEquals(
      "the right code is sent with the number, and the answer is handed on once",
      listOf(PhoneVerify(status = "new", proof = "sample-phone-proof", phone = "+17035550123")), results.toList(),
    )
    assertEquals(listOf("+17035550123", "042917"), service.lastCode)
    assertEquals(LoroMood.Celebrating, door.mood(PhoneSignInModel.Stage.CODE))
    door.changeNumber()
    assertTrue("\"change number\" goes back with the number still there", door.stage == PhoneSignInModel.Stage.NUMBER && door.number == "(703) 555-0123")

    val linked = DoorServer()
    linked.answer = PhoneVerify(status = "link", proof = "lp", phone = "+17035550123", hint = "j•••@gmail.com")
    var linkResult: PhoneVerify? = null
    val linking = PhoneSignInModel(linked, Lang.ES, number = "(703) 555-0123", stage = PhoneSignInModel.Stage.CODE, sentTo = "+17035550123", now = { clock })
    linking.onResult = { linkResult = it }
    linking.check("042917")
    assertEquals(
      "a number an account never proved comes back as an account to connect",
      DoorNext.Connect(PhoneLink(proof = "lp", hint = "j•••@gmail.com")), linkResult?.let { DoorNext.of(it) },
    )
    linked.login("jose@gmail.com", "pintura2026", "lp")
    assertEquals("and the email sign-in carries the proof", "lp", linked.lastLoginProof)

    val odd = DoorServer()
    odd.answer = PhoneVerify(status = "something_new")
    val guessing = PhoneSignInModel(odd, Lang.ES, stage = PhoneSignInModel.Stage.CODE, sentTo = "+17035550123", now = { clock })
    assertFalse("an answer this app doesn't know isn't guessed at", guessing.check("042917"))
    assertEquals(es.generic, guessing.codeNote)

    val noTexts = PhoneSignInModel(SampleService(failWith = ApiError("wait", 429, wait = 12)), Lang.EN, number = "(703) 555-0123", now = { clock })
    assertFalse(noTexts.send())
    assertTrue("the server's wait is said with its seconds", noTexts.stage == PhoneSignInModel.Stage.NUMBER && noTexts.note == "Wait 12 seconds to ask for another code.")
    val offline = PhoneSignInModel(SampleService(failWith = ApiError.offline()), Lang.ES, number = "(703) 555-0123", stage = PhoneSignInModel.Stage.CODE, sentTo = "+17035550123", now = { clock })
    assertFalse(offline.check("042917"))
    assertTrue("no connection while checking reads as no connection", offline.code.errorCode == "offline" && offline.codeNote == es.message("offline"))

    val notConnected = PhoneSignInModel(SampleService(failWith = ApiError("sms_setup", 501)), Lang.ES, number = "(703) 555-0123")
    assertFalse(notConnected.send())
    assertEquals("Los mensajes de texto todavía no están conectados. Entra con tu correo.", notConnected.note)
    assertTrue("and the email door is offered", PhoneNumberPageRules.offersEmail(notConnected.errorCode))
  }

  @Test
  fun theServerSaysWait() = runTest {
    val clock = t0
    val waiting = ApiError("wait", 429, wait = 20)
    // A code for this very number went out moments ago and is still good: back to the boxes.
    val same = PhoneSignInModel(SampleService(failWith = waiting), Lang.ES, number = "(703) 555-0123", sentTo = "+17035550123", now = { clock })
    assertTrue(same.send())
    assertEquals(PhoneSignInModel.Stage.CODE, same.stage)
    assertEquals(20, same.secondsLeft())
    assertNull(same.errorCode)

    val other = PhoneSignInModel(SampleService(failWith = waiting), Lang.ES, number = "(703) 555-0199", sentTo = "+17035550123", now = { clock })
    assertFalse(other.send())
    assertEquals(PhoneSignInModel.Stage.NUMBER, other.stage)
    assertEquals("for another number it is said, with the seconds", "Espera 20 segundos para pedir otro código.", other.note)

    // The server's own clock says it's too soon for another code: follow it, and say so.
    var later = t0
    val slow = PhoneSignInModel(SampleService(failWith = ApiError("wait", 429, wait = 12)), Lang.ES, stage = PhoneSignInModel.Stage.CODE, sentTo = "+17035550123", now = { later })
    later += 31_000
    assertFalse(slow.resend())
    assertEquals(12, slow.secondsLeft())
    assertEquals("Espera 12 segundos para pedir otro código.", slow.codeNote)
    assertFalse(slow.busy)
  }

  // MARK: The collage's numbers

  @Test
  fun theCollage() {
    assertEquals("nothing moves: every tile is there", 1.0, CollageMath.arrived(null, 9), 0.0)
    assertEquals("the first tile starts unseen", 0.0, CollageMath.arrived(0.0, 0), 0.0)
    assertEquals(1.0, CollageMath.arrived(5.0, 40), 0.0)
    val half = CollageMath.arrived(0.25, 0)
    assertTrue("and eases in", half > 0.5 && half < 1.0)
    assertTrue("each one a beat after the one before", CollageMath.arrived(0.3, 0) > CollageMath.arrived(0.3, 3))
    assertEquals(3, CollageMath.columns.size)
    assertTrue("every column has Loro and what he does", CollageMath.columns.all { c -> c.tiles.any { it is CollageTile.Loro } && c.tiles.any { it !is CollageTile.Loro } })
    assertEquals("no two columns drift alike", 3, CollageMath.columns.map { it.speed }.toSet().size)
    for (height in listOf(120f, 300f, 700f)) {
      val (full, sink, gone) = CollageMath.fade(height, 16f, 24f)
      assertTrue("the fade's stops are in order at $height", 0f <= full && full <= sink && sink <= gone && gone <= 1f)
    }
  }
}
