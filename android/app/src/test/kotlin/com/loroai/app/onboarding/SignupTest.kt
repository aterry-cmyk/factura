package com.loroai.app.onboarding

import com.loroai.app.data.ApiError
import com.loroai.app.data.Lang
import com.loroai.app.data.LoroJson
import com.loroai.app.data.Phone
import com.loroai.app.data.SampleService
import com.loroai.app.data.SignupBody
import com.loroai.app.kit.LoroMood
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate

// Sign-up: each step's rule, what gets sent, where the server's errors send the person, and the
// model that moves through the questions (native/Sources/LoroChecks/OnboardingChecks.swift).

class SignupTest {
  private val es = Lang.ES
  private val today: LocalDate = LocalDate.parse("2026-12-23")
  private fun day(s: String): LocalDate = LocalDate.parse(s)

  /** Every question answered well. */
  private val answered = SignupAnswers(
    name = "  Jo ", birthday = "1988-03-09", company = "Pintura Hernández LLC", phone = "(703) 555-0123",
    email = "jose@pinturahernandez.com", password = "pintura2026", plan = "crm",
  )

  @Test
  fun theNameStep() {
    var a = SignupAnswers()
    assertEquals("an empty name stops the first step", "name_missing", Signup.problem(SignupStep.NAME, a))
    a = a.copy(name = "J")
    assertEquals("one letter isn't a name (web: more than 1 character)", "name_missing", Signup.problem(SignupStep.NAME, a))
    a = a.copy(name = "  Jo ")
    assertNull("two letters are", Signup.problem(SignupStep.NAME, a))
    assertFalse(Signup.hasAnswer(SignupStep.NAME, SignupAnswers()))
    assertTrue("Next wakes up once something is typed", Signup.hasAnswer(SignupStep.NAME, a))
  }

  @Test
  fun theBirthdayStep() {
    var a = SignupAnswers(name = "Jo")
    assertNull("the birthday can be skipped", Signup.problem(SignupStep.BIRTHDAY, a, today))
    a = a.copy(birthday = "1988-03-09")
    assertNull("a real birthday passes", Signup.problem(SignupStep.BIRTHDAY, a, today))
    a = a.copy(birthday = "1899-12-31")
    assertEquals("before 1900 is refused", "birthday_invalid", Signup.problem(SignupStep.BIRTHDAY, a, today))
    a = a.copy(birthday = "2010-12-28")
    assertEquals("under 16 today is refused, though the web's field would allow it", "birthday_invalid", Signup.problem(SignupStep.BIRTHDAY, a, today))
    a = a.copy(birthday = "1988-02-30")
    assertEquals("a day that doesn't exist is refused", "birthday_invalid", Signup.problem(SignupStep.BIRTHDAY, a, today))
    a = a.copy(birthday = "0000-00-07")
    assertEquals("a day typed halfway is refused", "birthday_invalid", Signup.problem(SignupStep.BIRTHDAY, a, today))

    val range = Signup.birthdayRange(today)
    assertEquals("the range starts at 1900", "1900-01-01", Signup.iso(range.first))
    assertEquals("the range ends 16 years ago today", "2010-12-23", Signup.iso(range.last))
    assertEquals("and never past the web's last day", "2010-12-31", Signup.iso(Signup.birthdayRange(day("2030-06-01")).last))
    assertTrue("the starting day is inside its range", range.contains(day(Signup.BIRTHDAY_START)))
    assertEquals("a day survives the round trip", "1990-06-15", Signup.iso(day("1990-06-15")))
  }

  @Test
  fun theCompanyAndCellSteps() {
    var a = SignupAnswers(name = "Jo")
    assertEquals("the business needs a name", "company_missing", Signup.problem(SignupStep.COMPANY, a))
    a = a.copy(company = "Pintura Hernández LLC")
    assertNull("a business name passes", Signup.problem(SignupStep.COMPANY, a))

    val phones = listOf("" to false, "555-0123" to false, "(703) 555-0123" to true, "+1 703 555 0123" to true, "27035550123" to false, "7035550123" to true)
    for ((phone, ok) in phones) {
      assertEquals("cell '$phone'", ok, Signup.problem(SignupStep.PHONE, a.copy(phone = phone)) == null)
    }
  }

  @Test
  fun theAccountAndPlanSteps() {
    var a = answered.copy(email = "jose@pintura", plan = PlanOption.DEFAULT_ID)
    assertEquals("an email without an ending is caught", "invalid_email", Signup.problem(SignupStep.ACCOUNT, a))
    a = a.copy(email = "jose@pinturahernandez.com")
    assertNull("a good email and password pass", Signup.problem(SignupStep.ACCOUNT, a))
    val passwords = listOf("corta1" to "password_short", "solamenteletras" to "password_weak", "1234567890" to "password_weak", "a1".repeat(101) to "password_long", "contraseña9" to null)
    for ((password, code) in passwords) {
      assertEquals("password rule: ${code ?: "fine"}", code, Signup.passwordProblem(password))
    }
    assertFalse("the account step waits for both fields", Signup.hasAnswer(SignupStep.ACCOUNT, SignupAnswers(email = "a@b.co")))

    assertNull(Signup.problem(SignupStep.PLAN, a))
    assertEquals("Invoicing is picked to begin with", "invoicing", SignupAnswers().plan)
    assertEquals("a plan that doesn't exist is refused", "plan_invalid", Signup.problem(SignupStep.PLAN, a.copy(plan = "enterprise")))
    assertNull(Signup.problem(SignupStep.WHATSAPP, a))
  }

  @Test
  fun whatIsSent() {
    val body = Signup.body(answered, Lang.EN, whatsapp = true)
    assertEquals("the trimmed name", "Jo", body.name)
    assertEquals("jose@pinturahernandez.com", body.email)
    assertEquals("pintura2026", body.password)
    assertEquals(Lang.EN, body.lang)
    assertNull(body.phoneProof)
    assertEquals(
      "and the profile as answered",
      SignupBody.Profile(birthday = "1988-03-09", phone = "(703) 555-0123", company = "Pintura Hernández LLC", plan = "crm", whatsapp = true),
      body.profile,
    )
    assertNull("a skipped birthday is sent as nothing", Signup.body(answered.copy(birthday = null), es, whatsapp = false).profile.birthday)
    assertNull("and so is an empty one", Signup.body(answered.copy(birthday = ""), es, whatsapp = false).profile.birthday)

    val json = LoroJson.encodeToJsonElement(SignupBody.serializer(), body).jsonObject
    val profile = json["profile"]!!.jsonObject
    assertEquals("the JSON has the web's field names", "en", json["lang"]!!.jsonPrimitive.content)
    assertEquals("crm", profile["plan"]!!.jsonPrimitive.content)
    assertTrue(profile["whatsapp"]!!.jsonPrimitive.boolean)
    assertEquals("pintura2026", json["password"]!!.jsonPrimitive.content)
  }

  @Test
  fun whatIsSentWithAProvedPhone() {
    val method = SignupMethod.ByPhone(proof = "proof-1", phone = "+17035550123")
    assertEquals(
      "a proved phone skips the cell and the email and password",
      listOf(SignupStep.NAME, SignupStep.BIRTHDAY, SignupStep.COMPANY, SignupStep.PLAN, SignupStep.WHATSAPP), method.steps,
    )
    assertEquals("by email, every question", SignupStep.entries.toList(), SignupMethod.ByEmail.steps)
    val body = Signup.body(answered.copy(phone = "(999) 999-9999"), es, whatsapp = false, method = method)
    assertEquals("no typed email goes with a phone proof", "", body.email)
    assertNull("and no password", body.password)
    assertEquals("the proved number is the cell", "+17035550123", body.profile.phone)
    assertEquals("proof-1", body.phoneProof)
    val json = LoroJson.encodeToJsonElement(SignupBody.serializer(), body).jsonObject
    assertFalse("the password isn't in the JSON at all", json.containsKey("password"))
    assertEquals("proof-1", json["phoneProof"]!!.jsonPrimitive.content)
    assertTrue(Signup.mustStartOver("proof_expired") && Signup.mustStartOver("phone_taken"))
    assertFalse(Signup.mustStartOver("offline") || Signup.mustStartOver(null))
  }

  @Test
  fun whereTheServersCodesSendThePerson() {
    val owners = listOf(
      "name_missing" to SignupStep.NAME, "birthday_invalid" to SignupStep.BIRTHDAY, "company_missing" to SignupStep.COMPANY, "phone_invalid" to SignupStep.PHONE,
      "invalid_email" to SignupStep.ACCOUNT, "email_taken" to SignupStep.ACCOUNT, "password_short" to SignupStep.ACCOUNT, "password_weak" to SignupStep.ACCOUNT, "password_long" to SignupStep.ACCOUNT,
      "plan_invalid" to SignupStep.PLAN, "too_many" to null, "offline" to null, "signup_failed" to null,
    )
    for ((code, step) in owners) assertEquals(code, step, Signup.stepForError(code))
    assertEquals(SignupField.EMAIL, Signup.fieldForError("email_taken"))
    assertEquals(SignupField.PASSWORD, Signup.fieldForError("password_weak"))
    assertNull("errors go under the right field, or under none", Signup.fieldForError("too_many"))
  }

  @Test
  fun typingAPhone() {
    assertEquals("ten digits are shaped", "(703) 555-0123", Signup.phoneAsTyped("7035550123"))
    assertEquals("and so is a number on its way", "(703) 55", Signup.phoneAsTyped("70355"))
    assertEquals("a leading 1 is the country code", "+1 (703) 555-0123", Signup.phoneAsTyped("17035550123"))
    assertEquals("anything else is left as typed", "abc", Signup.phoneAsTyped("abc"))
    assertEquals("703555012345", Signup.phoneAsTyped("703555012345"))
    assertTrue("a shaped number is still a valid number", Phone.valid(Signup.phoneAsTyped("17035550123")) && Phone.valid(Signup.phoneAsTyped("7035550123")))
  }

  // MARK: The model

  @Test
  fun movingThroughTheQuestions() {
    val model = SignupModel(SampleService(), es, today = today)
    assertEquals(SignupStep.NAME, model.step)
    assertFalse("Next on an empty name stays", model.next())
    assertEquals("and says why", "name_missing", model.errorCode)
    assertEquals("in words, under the name", "Escribe tu nombre.", model.errorUnder(SignupField.NAME))
    assertNull(model.note)
    model.answers = answered
    assertNull("typing clears the error", model.errorCode)
    assertTrue(model.next())
    assertEquals(SignupStep.BIRTHDAY, model.step)
    assertTrue(model.back())
    assertEquals(SignupStep.NAME, model.step)
    assertFalse("out at the first step", model.back())
    assertEquals(1, model.number)
    assertEquals(7, model.total)

    assertEquals(LoroMood.Attentive, model.mood(SignupStep.NAME))
    assertEquals(LoroMood.Curious, model.mood(SignupStep.BIRTHDAY))
    assertEquals("Loro's mood follows the question", LoroMood.Excited, model.mood(SignupStep.PLAN))
    val moods = SignupStep.entries.map { model.mood(it) }
    assertTrue("no two sign-up steps in a row share a mood", moods.zipWithNext().all { it.first != it.second })
  }

  @Test
  fun theServersAnswers() = runTest {
    val taken = SignupModel(SampleService(failWith = ApiError("email_taken", 409)), es, step = SignupStep.WHATSAPP, answers = answered, today = today)
    assertFalse(taken.finish(whatsapp = true))
    assertEquals("email_taken goes back to the account step", SignupStep.ACCOUNT, taken.step)
    assertTrue(taken.emailTaken)
    assertTrue("under the email", taken.errorUnder(SignupField.EMAIL) != null)
    assertFalse(taken.busy)
    assertEquals("and Loro is sorry about it", LoroMood.Sorry, taken.mood(SignupStep.ACCOUNT))

    val closed = SignupModel(SampleService(failWith = ApiError("invite_needed", 403)), es, step = SignupStep.WHATSAPP, answers = answered, today = today)
    closed.finish(whatsapp = false)
    assertTrue("invite_needed shows the invite-only screen", closed.inviteOnly)
    assertNull("not an error line", closed.errorCode)

    val offline = SignupModel(SampleService(failWith = ApiError.offline()), es, step = SignupStep.WHATSAPP, answers = answered, today = today)
    offline.finish(whatsapp = false)
    assertEquals("no connection stays on the last step", SignupStep.WHATSAPP, offline.step)
    assertEquals("and says so", "No hay conexión. Revisa tu internet e intenta otra vez.", offline.note)

    val caught = SignupModel(SampleService(), es, step = SignupStep.WHATSAPP, answers = answered.copy(phone = "555"), today = today)
    assertFalse("a bad answer is caught before anything is sent", caught.finish(whatsapp = true))
    assertEquals(SignupStep.PHONE, caught.step)
    assertEquals("phone_invalid", caught.errorCode)

    val fine = SignupModel(SampleService(), es, step = SignupStep.WHATSAPP, answers = answered, today = today)
    assertTrue("a good set of answers creates the account", fine.finish(whatsapp = true))
    assertNull(fine.errorCode)
  }

  @Test
  fun signingUpWithAProvedPhone() = runTest {
    val method = SignupMethod.ByPhone(proof = "proof-1", phone = "+17035550123")
    val asked = SignupModel(SampleService(), es, method, step = SignupStep.ACCOUNT, today = today)
    assertEquals("a step this way in doesn't ask is never shown", SignupStep.NAME, asked.step)
    assertEquals(5, asked.total)

    // No cell, no email, no password: none of them is asked, so none of them can stop the account.
    val answers = SignupAnswers(name = "José Hernández", company = "Pintura Hernández LLC")
    val made = SignupModel(SampleService(), es, method, step = SignupStep.WHATSAPP, answers = answers, today = today)
    assertTrue("the questions that are left are enough", made.finish(whatsapp = true))

    val late = SignupModel(SampleService(failWith = ApiError("proof_expired", 410)), es, method, step = SignupStep.WHATSAPP, answers = answers, today = today)
    assertFalse(late.finish(whatsapp = true))
    assertTrue("a proof that ran out sends him back to the start", late.mustStartOver)
    assertEquals(SignupStep.WHATSAPP, late.step)
    assertEquals("Pasó mucho tiempo. Vuelve al inicio y confirma otra vez; tus respuestas no se mandaron.", late.note)

    val odd = SignupModel(SampleService(failWith = ApiError("invalid_email", 400)), es, method, step = SignupStep.WHATSAPP, answers = answers, today = today)
    odd.finish(whatsapp = true)
    assertEquals("an error about a step this sign-up doesn't have stays where it is", SignupStep.WHATSAPP, odd.step)
  }
}
