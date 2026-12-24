package com.loroai.app.onboarding

import com.loroai.app.data.ApiError
import com.loroai.app.data.Business
import com.loroai.app.data.Lang
import com.loroai.app.data.PaymentMethods
import com.loroai.app.data.SampleService
import com.loroai.app.data.Settings
import com.loroai.app.kit.LoroMood
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

// The business questions: the starting answers, what each step needs, what is sent, where a
// refusal sends the person, the help offer, the model, and the logo file
// (native/Sources/LoroChecks/OnboardingChecks.swift).

class SetupTest {
  private val es = Lang.ES

  /** What sign-up leaves behind: a business name, a phone and an email, and odd values to fall back from. */
  private val fresh = Settings(
    name = "Pintura Hernández LLC", ownerName = "", phone = "+13015550199", email = "jose@pinturahernandez.com",
    lang = Lang.EN, dueDays = 45, paymentMethods = PaymentMethods(), onboarded = false, trade = "baking",
  )

  /** Every question answered well, the way the checks build it up. */
  private fun answeredAll(): SetupAnswers =
    SetupAnswers.from(fresh, "José Hernández")
      .copy(legalEntity = "none", hasEin = false, hasSite = true, website = "www.pinturahernandez.com", state = "MD", chargesTax = true, taxRate = "6.25")
      .withOn(PayKind.CHECK, true)
      .withOn(PayKind.ZELLE, true)

  @Test
  fun theStartingAnswers() {
    val s = SetupAnswers.from(fresh, "José Hernández")
    assertEquals("Pintura Hernández LLC", s.name)
    assertEquals("setup starts from what sign-up saved, with the user's name as owner", "José Hernández", s.owner)
    assertEquals("José", s.firstName)
    assertEquals("the phone is shown the readable way", "(301) 555-0199", s.phone)
    assertEquals("the language is the account's", Lang.EN, s.lang)
    assertEquals("unknown values fall back the way the web's do", "", s.trade)
    assertEquals(15, s.dueDays)
    assertNull(s.hasSite)
    assertNull(s.legalEntity)
    assertNull(s.hasEin)
    assertEquals("with no way to get paid saved, cash starts on", PaymentMethods(cash = PaymentMethods.Cash(enabled = true)), s.payment)

    val kept = SetupAnswers.from(
      Settings(website = "pintura.com", paymentMethods = PaymentMethods(zelle = PaymentMethods.Handle(true, "z"), cash = PaymentMethods.Cash(false)), trade = "painting,drywall,baking"),
      "",
    )
    assertEquals("a saved website means yes", true, kept.hasSite)
    assertEquals("z", kept.payment.zelle?.handle)
    assertNull("a switched-off way to pay isn't carried", kept.payment.cash)
    assertEquals("several trades are kept, in order, without the unknown ones", "painting,drywall", kept.trade)
    assertEquals("", SetupAnswers(owner = "").firstName)
    assertEquals("the language asked for wins over the account's", es, SetupAnswers.from(fresh, "", es).lang)
  }

  @Test
  fun whatEachStepNeeds() {
    var s = SetupAnswers.from(fresh, "José Hernández")
    assertTrue("a named business moves on", Setup.issues(SetupStep.BUSINESS, s).isEmpty() && Setup.hasAnswer(SetupStep.BUSINESS, s))
    val blank = s.copy(name = "  ")
    assertEquals("an unnamed one doesn't", listOf<SetupIssue>(SetupIssue.Name), Setup.issues(SetupStep.BUSINESS, blank))
    assertFalse(Setup.hasAnswer(SetupStep.BUSINESS, blank))

    assertEquals("step 2 wants all three answers, in order", listOf(SetupIssue.Registration, SetupIssue.Ein, SetupIssue.Site), Setup.issues(SetupStep.REGISTERED, s))
    s = s.copy(legalEntity = "none", hasEin = false, hasSite = true)
    assertEquals("saying yes to a website asks for it", listOf<SetupIssue>(SetupIssue.Website), Setup.issues(SetupStep.REGISTERED, s))
    s = s.copy(website = "www.pinturahernandez.com")
    assertTrue("then step 2 is done", Setup.issues(SetupStep.REGISTERED, s).isEmpty())

    assertTrue("a good phone and email pass", Setup.issues(SetupStep.CONTACT, s).isEmpty())
    assertEquals(
      "a short phone and a broken email are both named",
      listOf(SetupIssue.PhoneNumber, SetupIssue.EmailAddress), Setup.issues(SetupStep.CONTACT, s.copy(phone = "(301) 555-01", email = "jose@pintura")),
    )
    assertTrue("both may be left empty", Setup.issues(SetupStep.CONTACT, s.copy(phone = "", email = "  ")).isEmpty())

    assertEquals("the state is needed", listOf<SetupIssue>(SetupIssue.State), Setup.issues(SetupStep.PLACE, s))
    s = s.copy(state = "MD", chargesTax = true)
    assertEquals("charging tax needs a rate", listOf<SetupIssue>(SetupIssue.TaxRate), Setup.issues(SetupStep.PLACE, s))
    for ((rate, ok) in listOf("0" to false, "6" to true, "6.25" to true, "30" to true, "30.5" to false, "" to false)) {
      assertEquals("tax rate '$rate'", ok, Setup.issues(SetupStep.PLACE, s.copy(taxRate = rate)).isEmpty())
    }
    assertEquals("the rate field keeps digits and one dot; a comma is the dot", "6.5", Setup.cleanRate("6,5%"))
    assertEquals("6.25", Setup.cleanRate("6.2.5"))
    assertEquals("", Setup.cleanRate("abc"))
    assertEquals("a saved rate reads back the short way", "6", Setup.rateText(6.0))
    assertEquals("6.25", Setup.rateText(6.25))
    assertTrue("the hello and the voice step never stop anyone", Setup.issues(SetupStep.VOICE, s).isEmpty() && Setup.issues(SetupStep.HELLO, s).isEmpty())
  }

  @Test
  fun waysToGetPaid() {
    var s = SetupAnswers.from(fresh, "José Hernández")
    assertTrue("cash alone is enough", Setup.issues(SetupStep.PAYMENT, s).isEmpty() && s.isOn(PayKind.CASH))
    s = s.withOn(PayKind.CHECK, true).withOn(PayKind.ZELLE, true)
    assertEquals("a check starts payable to the business", "Pintura Hernández LLC", s.detail(PayKind.CHECK))
    assertEquals("Zelle starts with the phone", "3015550199", s.detail(PayKind.ZELLE))
    s = s.withOn(PayKind.VENMO, true).withOn(PayKind.CARD, true)
    assertEquals(
      "each chosen way needs its detail",
      listOf<SetupIssue>(SetupIssue.PayDetail(PayKind.VENMO), SetupIssue.PayDetail(PayKind.CARD)), Setup.issues(SetupStep.PAYMENT, s),
    )
    s = s.withDetail(PayKind.VENMO, "@pinturahernandez").withDetail(PayKind.CARD, "square.link/u/pintura")
    assertEquals("the card link has to start with https://", listOf<SetupIssue>(SetupIssue.PayLink), Setup.issues(SetupStep.PAYMENT, s))
    s = s.withDetail(PayKind.CARD, "https://square.link/u/pintura")
    assertTrue("then they pass", Setup.issues(SetupStep.PAYMENT, s).isEmpty())
    s = s.withOn(PayKind.VENMO, false).withOn(PayKind.VENMO, true)
    assertEquals("switching one off forgets its detail", "", s.detail(PayKind.VENMO))
    s = s.withOn(PayKind.VENMO, false).withOn(PayKind.CARD, false).withDetail(PayKind.BANK, "Chase 021000021")
    assertNull("a detail can't be set on a way that's off", s.payment.bank)
    var none = s
    for (k in PayKind.entries) none = none.withOn(k, false)
    assertEquals("no way to get paid is refused", listOf<SetupIssue>(SetupIssue.PayNone), Setup.issues(SetupStep.PAYMENT, none))
    assertEquals("in the web's words", "Escoge al menos una forma de pago y llena sus datos.", SetupIssue.PayNone.message(es))
  }

  @Test
  fun whatIsSent() {
    val s = answeredAll()
    val sb = Setup.body(s)
    assertEquals(
      "the business as answered",
      Business(name = "Pintura Hernández LLC", ownerName = "José Hernández", address = "", phone = "(301) 555-0199", email = "jose@pinturahernandez.com", website = "www.pinturahernandez.com"),
      sb.business,
    )
    assertEquals("none", sb.legalEntity)
    assertEquals(false, sb.hasEin)
    assertEquals("MD", sb.state)
    assertEquals(6.25, sb.taxRate, 0.0)
    assertEquals(15, sb.dueDays)
    assertEquals("registration, state, tax, due and reminders", 7, sb.reminderDays)
    assertEquals("Pintura Hernández LLC", sb.paymentMethods.check?.payableTo)
    assertEquals("3015550199", sb.paymentMethods.zelle?.handle)
    assertEquals(true, sb.paymentMethods.cash?.enabled)
    assertNull("only the ways that are on", sb.paymentMethods.venmo)
    assertEquals("US", sb.country)
    assertEquals("male", sb.voiceGender)
    assertEquals("country, voice and language", Lang.EN, sb.lang)

    val noTax = Setup.body(s.copy(chargesTax = false, hasSite = false))
    assertEquals("no tax sends 0", 0.0, noTax.taxRate, 0.0)
    assertEquals("no website sends none, whatever was typed", "", noTax.business.website)

    val json = Setup.body(SetupAnswers()).toJson()
    assertTrue("unanswered questions go as null", json["legalEntity"] is JsonNull && json["hasEin"] is JsonNull)
    val rate = json["taxRate"] as JsonPrimitive
    val due = json["dueDays"] as JsonPrimitive
    assertTrue("numbers as numbers", !rate.isString && !due.isString)
  }

  @Test
  fun whereARefusalSendsThePerson() {
    val fields = listOf(
      "business.name: Your business needs a name." to SetupStep.BUSINESS, "trade: Pick your trade from the list." to SetupStep.BUSINESS,
      "business.website: x" to SetupStep.REGISTERED, "legalEntity: Pick how your business is registered." to SetupStep.REGISTERED, "hasEin: Say whether you have an EIN." to SetupStep.REGISTERED,
      "business.phone: Use a 10-digit US phone number." to SetupStep.CONTACT, "business.email: That email doesn't look right." to SetupStep.CONTACT,
      "state: Pick the state where you work." to SetupStep.PLACE, "taxRate: The tax rate must be between 0 and 30%." to SetupStep.PLACE,
      "payment.zelle: Fill in your Zelle email or phone." to SetupStep.PAYMENT, "payment: Choose at least one way to get paid." to SetupStep.PAYMENT,
      "dueDays: Pick when invoices are due." to SetupStep.PAYMENT, "reminderDays: Pick how often to remind." to SetupStep.PAYMENT,
      "country: Pick your country." to SetupStep.VOICE, "voiceGender: Pick a voice." to SetupStep.VOICE, "lang: Pick a language." to SetupStep.VOICE,
    )
    for ((error, step) in fields) assertEquals(error, step, Setup.stepOfError(error))
    assertEquals("several errors go to the earliest step", SetupStep.CONTACT, Setup.firstStepOfErrors(listOf("country: Pick your country.", "state: x", "business.phone: x")))
    assertNull(Setup.firstStepOfErrors(emptyList()))
    assertEquals("a refusal is put in Spanish", "El enlace de pago tiene que empezar con https://", Setup.errorText("payment.card: The payment link must start with https://", es))
    assertEquals("or in English without the field name", "Use a 10-digit US phone number.", Setup.errorText("business.phone: Use a 10-digit US phone number.", Lang.EN))
    assertEquals("an unknown one comes back as sent, without the field", "Never seen before.", Setup.errorText("something: Never seen before.", es))
    assertTrue(
      "every refusal the setup can get has Spanish words",
      fields.filter { !it.first.endsWith(": x") }.all { Setup.errorText(it.first, es) != Setup.errorText(it.first, Lang.EN) },
    )
  }

  @Test
  fun theHelpOfferAndTheWayThroughTheLastSteps() {
    val s = answeredAll()
    assertEquals("no EIN and not registered: help with the EIN", Setup.Offers(website = false, ein = true), Setup.offers(s))
    assertEquals(SetupStep.HELP, Setup.afterLogo(s))
    var set = s.copy(legalEntity = "llc", hasEin = true)
    assertFalse("registered, with an EIN and a website: no offer", Setup.offers(set).any)
    assertEquals(SetupStep.DONE, Setup.afterLogo(set))
    set = set.copy(hasSite = false)
    assertEquals("no website: help with a website", Setup.Offers(website = true, ein = false), Setup.offers(set))
    set = set.copy(hasSite = true, hasEin = null, legalEntity = "none")
    assertTrue("not registered yet is enough for the EIN offer", Setup.offers(set).ein)

    assertNull(Setup.previous(SetupStep.HELLO))
    assertEquals(SetupStep.HELLO, Setup.previous(SetupStep.BUSINESS))
    assertEquals(SetupStep.LOGO, Setup.previous(SetupStep.HELP))
    assertNull("the way back", Setup.previous(SetupStep.DONE))
    assertEquals(SetupStep.PRICES, Setup.previous(SetupStep.LOGO))
    assertEquals("the prices step sits between the saved answers and the logo", SetupStep.VOICE, Setup.previous(SetupStep.PRICES))
    assertEquals(
      "the steps, in order",
      listOf(SetupStep.HELLO, SetupStep.BUSINESS, SetupStep.REGISTERED, SetupStep.CONTACT, SetupStep.PLACE, SetupStep.PAYMENT, SetupStep.VOICE, SetupStep.PRICES, SetupStep.LOGO, SetupStep.HELP, SetupStep.DONE),
      SetupStep.entries.toList(),
    )
    assertEquals("the prices step doesn't count toward «Paso n de 7»", listOf(1, 1, 2, 3, 4, 5, 6, 6, 7, 7, 7), SetupStep.entries.map { it.progress })
    assertEquals(7, SetupStep.COUNTED)
    assertTrue("the prices step asks for nothing", Setup.issues(SetupStep.PRICES, SetupAnswers()).isEmpty())
    assertEquals("and isn't one of the saved answers", SetupStep.VOICE, SetupStep.lastQuestion)
  }

  // MARK: The model

  @Test
  fun movingThroughTheQuestions() = runTest {
    val setup = SetupModel(SampleService(), SetupAnswers(name = ""), step = SetupStep.BUSINESS)
    setup.next()
    assertEquals("Next with something missing stays", SetupStep.BUSINESS, setup.step)
    assertEquals("and says what", "Tu negocio necesita un nombre.", setup.message(SetupIssue.Name, SetupStep.BUSINESS))
    assertTrue("a step that hasn't been tried shows no complaints yet", setup.issues(SetupStep.REGISTERED).isEmpty())
    setup.answers = setup.answers.copy(name = "Pintura Hernández")
    assertNull("fixing it clears the complaint", setup.message(SetupIssue.Name, SetupStep.BUSINESS))
    setup.next()
    assertEquals("and Next moves on", SetupStep.REGISTERED, setup.step)
    setup.back()
    assertEquals("Back goes back", SetupStep.BUSINESS, setup.step)

    val moods = SetupStep.entries.map { setup.mood(it) }
    assertTrue("no two setup steps in a row share a mood", moods.zipWithNext().all { it.first != it.second })
  }

  @Test
  fun savingAndTheLastSteps() = runTest {
    val saving = SetupModel(SampleService(), answeredAll(), step = SetupStep.VOICE)
    saving.next()
    assertEquals("step 6 saves and goes to the prices", SetupStep.PRICES, saving.step)
    assertEquals("with the bar still at 6", 6, saving.number)
    assertFalse(saving.busy)
    assertTrue(saving.serverErrors.isEmpty())
    saving.next()
    assertEquals("with no price filled in, Next just moves on to the logo", SetupStep.LOGO, saving.step)
    assertEquals(7, saving.number)
    saving.back()
    assertEquals("back from the logo is the prices step", SetupStep.PRICES, saving.step)
    saving.skipPrices()
    assertEquals("Saltar goes on to the logo", SetupStep.LOGO, saving.step)
    saving.next()
    assertEquals("skipping the logo leads to the help offer when it applies", SetupStep.HELP, saving.step)
    saving.askHelp("ein")
    assertEquals("asking for help is recorded as sent", SetupModel.Asked.SENT, saving.asked["ein"])
    saving.next()
    assertEquals("then all set", SetupStep.DONE, saving.step)
    assertEquals("with Loro celebrating", LoroMood.Celebrating, saving.mood(SetupStep.DONE))

    val unasked = SetupModel(SampleService(failWith = ApiError.offline()), answeredAll(), step = SetupStep.HELP)
    unasked.askHelp("website")
    assertEquals("help that couldn't be asked for says so", SetupModel.Asked.FAILED, unasked.asked["website"])
  }

  @Test
  fun whatTheServerRefuses() = runTest {
    val refused = SetupModel(
      SampleService(failWith = ApiError("invalid", 400, listOf("country: Pick your country.", "business.phone: Use a 10-digit US phone number."))),
      answeredAll(), step = SetupStep.VOICE,
    )
    refused.save()
    assertEquals("a 400 jumps to the first step with a problem", SetupStep.CONTACT, refused.step)
    assertEquals(2, refused.serverErrors.size)
    assertTrue("and shows every sentence (English here: the account's language)", refused.serverErrors.contains("Use a 10-digit US phone number."))
    assertEquals("with Loro sorry", LoroMood.Sorry, refused.mood(SetupStep.CONTACT))
    refused.answers = refused.answers.copy(phone = "(301) 555-0100")
    assertTrue("changing an answer clears them", refused.serverErrors.isEmpty())

    val down = SetupModel(SampleService(failWith = ApiError.offline()), answeredAll(), step = SetupStep.VOICE)
    var reported = 0
    down.onError = { reported += 1 }
    down.save()
    assertEquals("no connection stays on step 6", SetupStep.VOICE, down.step)
    assertEquals("says so", listOf("No connection. Check your internet and try again."), down.serverErrors)
    assertEquals("and tells the app", 1, reported)

    val failed = SetupModel(
      SampleService(failWith = ApiError("save_failed", 500)),
      SetupAnswers(lang = es, name = "X", legalEntity = "llc", hasEin = true, hasSite = false, state = "TX"), step = SetupStep.VOICE,
    )
    failed.save()
    assertEquals("a failed save uses the web's sentence", listOf("No se pudo guardar. Revisa tus datos e intenta otra vez."), failed.serverErrors)

    val unfinished = SetupModel(SampleService(), SetupAnswers(name = "X"), step = SetupStep.VOICE)
    unfinished.save()
    assertEquals("saving with an earlier step unanswered goes there instead of to the server", SetupStep.REGISTERED, unfinished.step)
    assertTrue(unfinished.issues(SetupStep.REGISTERED).isNotEmpty())
  }

  @Test
  fun startingFromTheAccount() {
    val model = SetupModel(SampleService(), fresh.copy(hasLogo = true), "José Hernández", es, SetupStep.PAYMENT)
    assertEquals("a demo can open any step", SetupStep.PAYMENT, model.step)
    assertEquals("José Hernández", model.answers.owner)
    assertEquals(es, model.lang)
    assertTrue("a logo saved before counts as having one", model.hadLogo && model.hasLogo)
    model.toggle(PayKind.CASH)
    assertFalse("a way to get paid is switched off with one tap", model.answers.isOn(PayKind.CASH))
    model.toggle(PayKind.CASH)
    assertTrue(model.answers.isOn(PayKind.CASH))
  }

  // MARK: The logo file

  private val png = byteArrayOf(0x89.toByte(), 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0)
  private val jpg = byteArrayOf(0xFF.toByte(), 0xD8.toByte(), 0xFF.toByte(), 0xE0.toByte(), 0, 0)

  @Test
  fun theLogoFile() {
    assertEquals("image/png", LogoFile.mime(png))
    assertEquals("image/jpeg", LogoFile.mime(jpg))
    assertNull(LogoFile.mime("GIF89a".toByteArray()))
    assertNull("PNG and JPEG are known by their first bytes", LogoFile.mime(ByteArray(0)))
    assertEquals("image/png", (LogoFile.check(png) as? LogoResult.Ready)?.mime)
    assertEquals("the web's kind check", LogoResult.Refused(LogoFile.Problem.BAD_TYPE), LogoFile.check("hello".toByteArray()))
    assertEquals("and its size check: 1,000,000 bytes at most", LogoResult.Refused(LogoFile.Problem.TOO_BIG), LogoFile.check(png + ByteArray(1_000_000)))
    assertEquals("image/jpeg", (LogoFile.check(jpg + ByteArray(999_994)) as? LogoResult.Ready)?.mime)
    assertEquals("Ese archivo pesa más de 1 MB.", LogoFile.Problem.TOO_BIG.message(es))
    assertEquals("in the web's words", "Use a PNG or JPG.", LogoFile.Problem.BAD_TYPE.message(Lang.EN))
  }

  @Test
  fun uploadingALogo() = runTest {
    val uploader = SetupModel(SampleService(), answeredAll(), step = SetupStep.LOGO)
    uploader.uploadLogo("not a picture".toByteArray())
    assertNull(uploader.logo)
    assertEquals("a bad file is refused before any upload", "Use a PNG or JPG.", uploader.logoError)
    assertFalse(uploader.hasLogo)
    assertEquals(LoroMood.Sorry, uploader.mood(SetupStep.LOGO))
    uploader.uploadLogo(png)
    assertSame("a good one is uploaded and shown", png, uploader.logo)
    assertNull(uploader.logoError)
    assertTrue(uploader.hasLogo)
    assertEquals(LoroMood.Excited, uploader.mood(SetupStep.LOGO))
    assertFalse(uploader.logoBusy)

    val rejected = SetupModel(SampleService(failWith = ApiError("too_big", 400)), SetupAnswers(lang = es), step = SetupStep.LOGO)
    rejected.uploadLogo(png)
    assertNull(rejected.logo)
    assertEquals("the server's refusal is put in words", "Ese archivo pesa más de 1 MB.", rejected.logoError)

    val unreadable = SetupModel(SampleService(), SetupAnswers(lang = es), step = SetupStep.LOGO)
    unreadable.logoUnreadable()
    assertEquals("a picture that can't be read is refused in words", "Usa un PNG o JPG.", unreadable.logoError)

    val made = SetupModel(SampleService(), SetupAnswers(lang = es), step = SetupStep.LOGO)
    made.uploadLogo(LogoResult.Refused(LogoFile.Problem.TOO_BIG))
    assertEquals("a picture that couldn't be made small enough says so", "Ese archivo pesa más de 1 MB.", made.logoError)
  }
}
