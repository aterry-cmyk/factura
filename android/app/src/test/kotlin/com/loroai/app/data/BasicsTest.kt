package com.loroai.app.data

import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant

class BasicsTest {
  @Test
  fun money() {
    assertEquals(220_000, Money.parse("$2,200"))
    assertEquals(4950, Money.parse("49.5"))
    assertEquals(135_000, Money.parse("1 350.00"))
    assertNull(Money.parse("abc"))
    assertNull(Money.parse(""))
    assertNull(Money.parse("1.234"))
    assertNull(Money.parse("."))
    assertEquals("$1,350.00", Money.format(135_000, Lang.ES))
    assertEquals("$1,350", Money.format(135_000, Lang.ES, whole = true))
    assertEquals("$1,350.50", Money.format(135_050, Lang.EN, whole = true))
    assertEquals("$1,250,000.00", Money.format(125_000_000))
    assertEquals("$0.05", Money.format(5))
    assertEquals("-$5.00", Money.format(-500))
    assertEquals("49.50", Money.fieldText(4950))
    assertEquals("2200", Money.fieldText(220_000))
  }

  @Test
  fun totalsTheServersWay() {
    assertEquals(602, Money.lineTotal(200.5, 3))
    assertEquals(60_000, Money.lineTotal(200.0, 300))
    val t = Money.totals(listOf(1.0 to 45_000, 2.0 to 6_000), taxRate = 6.0)
    assertEquals(57_000, t.subtotalCents)
    assertEquals(3_420, t.taxCents)
    assertEquals(60_420, t.totalCents)
    assertEquals(0, Money.totals(emptyList(), 6.0).totalCents)
  }

  @Test
  fun dates() {
    assertEquals("4 de enero de 2027", Dates.long("2027-01-04", Lang.ES))
    assertEquals("January 4, 2027", Dates.long("2027-01-04", Lang.EN))
    assertEquals("20 dic", Dates.short("2026-12-20", Lang.ES))
    assertEquals("Dec 20", Dates.short("2026-12-20T10:00:00Z", Lang.EN))
    assertEquals("not a date", Dates.long("not a date", Lang.ES))
    val now = Instant.parse("2026-12-21T12:00:00Z")
    assertEquals("hace 2 h", Dates.ago("2026-12-21T09:30:00Z", Lang.ES, now))
    assertEquals("ayer", Dates.ago("2026-12-20T09:30:00.000Z", Lang.ES, now))
    assertEquals("3 days ago", Dates.ago("2026-12-18T09:30:00Z", Lang.EN, now))
    assertEquals("", Dates.ago("junk", Lang.ES, now))
  }

  @Test
  fun phonesAndEmails() {
    assertEquals("(301) 555-0199", Phone.pretty("+13015550199"))
    assertTrue(Phone.valid("703 555 0123"))
    assertFalse(Phone.valid("555-0123"))
    assertEquals("7035550123", Phone.digits("+1 (703) 555-0123"))
    assertEquals("", Phone.typing(""))
    assertEquals("703", Phone.typing("703"))
    assertEquals("(703) 55", Phone.typing("70355"))
    assertEquals("(703) 555-01", Phone.typing("70355501"))
    assertEquals("(703) 555-0123", Phone.typing("7035550123999"))
    assertTrue(Email.valid("a@b.co"))
    assertFalse(Email.valid("a@b"))
  }

  @Test
  fun greetings() {
    val w = Words(Lang.ES)
    assertEquals("Buenos días, José", Greeting.now(w, "José Hernández", hour = 9))
    assertEquals("Buenas tardes", Greeting.now(w, "", hour = 15))
    assertEquals("Good evening, John", Greeting.now(Words(Lang.EN), "John Smith", hour = 22))
  }

  @Test
  fun errorsInWords() {
    val es = Words(Lang.ES)
    val en = Words(Lang.EN)
    assertEquals("El email o la contraseña no coinciden.", es.error(ApiError("wrong_login", 401)))
    assertEquals("No connection. Check your internet and try again.", en.error(ApiError.offline()))
    assertEquals(es.generic, es.error(ApiError("something_new", 500)))
    assertEquals(es.generic, es.error(IllegalStateException("boom")))
    assertEquals("Falta el nombre del cliente.", es.error(ApiError("invalid", 400, listOf("customer.name: The customer needs a name."))))
    assertEquals("The customer needs a name.", en.error(ApiError("invalid", 400, listOf("customer.name: The customer needs a name."))))
    assertEquals("Confirma el precio sugerido de «Materiales».", es.fieldError("items.1: Confirm the suggested price for \"Materiales\"."))
    assertEquals("Ese código no es. Revísalo e intenta otra vez.", es.message("code_wrong"))
    assertTrue(ApiError("limit_ai", 402).planBlock)
    assertTrue(ApiError("voice_setup", 501).notSetUp)
    assertTrue(ApiError("signed_out", 401).signedOut)
  }

  @Test
  fun theAppGoesWhereTheServerSays() = runTest {
    val service = SampleService()
    val prefs = MemoryPrefs()
    val app = AppModel(service, prefs = prefs, deviceLang = Lang.EN)
    assertEquals(Phase.Loading, app.phase)
    assertEquals(Lang.EN, app.lang)
    app.refresh()
    assertEquals(Phase.Ready, app.phase)
    assertEquals(Lang.ES, app.lang)
    assertEquals("es", prefs.get(AppModel.LANG_KEY))
    // A session the server no longer knows sends the app back to the door.
    val said = app.handle(ApiError("signed_out", 401))
    assertEquals(Phase.SignedOut, app.phase)
    assertNull(app.me)
    assertTrue(said.isNotEmpty())
    // No connection at launch.
    val off = AppModel(SampleService(failWith = ApiError.offline()))
    off.refresh()
    assertEquals(Phase.Offline, off.phase)
    val out = AppModel(SampleService(failWith = ApiError("signed_out", 401)))
    out.refresh()
    assertEquals(Phase.SignedOut, out.phase)
    // Not onboarded yet → the business questions; finishing them → in.
    val fresh = AppModel(service, me = Sample.me.copy(settings = Sample.settings.copy(onboarded = false)))
    assertEquals(Phase.Setup, fresh.phase)
    fresh.update { it.copy(settings = it.settings.copy(onboarded = true)) }
    assertEquals(Phase.Ready, fresh.phase)
  }

  @Test
  fun theSessionCookieIsKeptAndSentOnlyToLoro() {
    val store = MemorySessionStore()
    val api = LoroApi(store = store)
    assertFalse(api.hasSession)
    store.token = "abc"
    assertTrue(api.hasSession)
    assertEquals("https://factura-eight.vercel.app", api.web.base)
    assertEquals("abc", api.web.sessionCookie)
    assertEquals("https://factura-eight.vercel.app/api/app/documents?kind=invoice&q=juan", api.url("api/app/documents", mapOf("q" to "juan", "kind" to "invoice", "status" to "")).toString())
  }
}
