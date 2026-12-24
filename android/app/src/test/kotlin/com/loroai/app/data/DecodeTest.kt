package com.loroai.app.data

import kotlinx.serialization.KSerializer
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.double
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The server's real answers (saved by the web app's own test run into native/Fixtures, copied to
 * src/test/resources/fixtures) must decode into the app's models: this is what catches a renamed
 * or mistyped field before a phone does.
 */
class DecodeTest {
  private fun <T> load(name: String, serializer: KSerializer<T>): T {
    val stream = javaClass.classLoader!!.getResourceAsStream("fixtures/$name.json")
    assertNotNull("fixture $name.json is missing", stream)
    return LoroJson.decodeFromString(serializer, stream!!.readBytes().toString(Charsets.UTF_8))
  }

  @Serializable
  private data class Clients(val clients: List<ClientCard> = emptyList())

  @Test
  fun me() {
    val me = load("me", Me.serializer())
    assertTrue("the person's name", me.user.name.isNotEmpty())
    assertTrue("role", me.user.role == "owner" || me.user.role == "member")
    assertTrue("plan name", me.account.planName.isNotEmpty())
    assertTrue("a way to get paid", me.settings.paymentMethods.anyEnabled)
    assertTrue("due days", me.settings.dueDays >= 0)
    assertEquals(Lang.ES, me.lang)
    assertTrue(me.settings.onboarded)
    assertNull(me.account.trialDaysLeft)
    assertEquals(LateFee.None, me.settings.lateFee)
  }

  @Test
  fun documents() {
    val list = load("documents", DocList.serializer())
    assertTrue("rows", list.docs.isNotEmpty())
    assertEquals("page size", 50, list.pageSize)
    assertTrue("every row has a number and a total", list.docs.all { it.number.isNotEmpty() && it.totalCents >= 0 })
  }

  @Test
  fun document() {
    val detail = load("document", DocDetail.serializer())
    assertTrue("lines", detail.doc.items.isNotEmpty())
    assertTrue("the client's link", detail.publicUrl.contains("/i/"))
    assertTrue("history in words", detail.events.isNotEmpty() && detail.events[0].text.isNotEmpty())
    assertEquals("totals add up", detail.doc.subtotalCents + detail.doc.taxCents, detail.doc.totalCents)
  }

  @Test
  fun clients() {
    val c = load("clients", Clients.serializer())
    assertTrue("rows with ids", c.clients.isNotEmpty() && c.clients.all { it.id.isNotEmpty() })
  }

  // What the app sends must be what the server reads.

  @Test
  fun lateFeeEncodesTheServersWay() {
    val o = LoroJson.encodeToJsonElement(LateFee.serializer(), LateFee.Percent(1.5, 5)).jsonObject
    assertEquals("percent", o["type"]!!.jsonPrimitive.content)
    assertEquals(1.5, o["percent"]!!.jsonPrimitive.double, 0.0)
    assertEquals(5, o["graceDays"]!!.jsonPrimitive.int)
    val flat = LoroJson.decodeFromString(LateFee.serializer(), """{"type":"flat","amountCents":2500,"graceDays":5}""")
    assertEquals(LateFee.Flat(2500, 5), flat)
    assertEquals(LateFee.None, LoroJson.decodeFromString(LateFee.serializer(), """{"type":"something new"}"""))
    assertEquals("""{"type":"none"}""", LoroJson.encodeToString(LateFee.serializer(), LateFee.None))
  }

  @Test
  fun aChatTurnSendsOnlyRoleAndText() {
    val o = LoroJson.encodeToJsonElement(ChatTurn.serializer(), ChatTurn("user", "hola")).jsonObject
    assertEquals(setOf("role", "text"), o.keys)
  }

  @Test
  fun setupSendsNullsForUnansweredQuestions() {
    val body = SetupBody(
      business = Business(name = "Pintura Hernández"), legalEntity = null, hasEin = null, trade = "painting,drywall", state = "MD",
      taxRate = 0.0, dueDays = 15, reminderDays = 7, paymentMethods = PaymentMethods(cash = PaymentMethods.Cash(true)),
      country = "MX", voiceGender = "female", lang = Lang.ES,
    ).toJson()
    assertEquals(JsonNull, body["legalEntity"])
    assertEquals(JsonNull, body["hasEin"])
    assertEquals("es", body["lang"]!!.jsonPrimitive.content)
    assertEquals(15, body["dueDays"]!!.jsonPrimitive.int)
    // Only the chosen ways to pay are sent.
    assertEquals(setOf("cash"), (body["paymentMethods"] as JsonObject).keys)
    val answered = SetupBody(Business(name = "X"), "llc", true, "", "VA", 6.0, 0, 0, PaymentMethods(), "US", "male", Lang.EN).toJson()
    assertEquals(JsonPrimitive("llc"), answered["legalEntity"])
    assertEquals(JsonPrimitive(true), answered["hasEin"])
  }

  @Test
  fun aPhoneSignUpSendsTheProofAndNoPassword() {
    val body = SignupBody(
      name = "José", lang = Lang.ES, phoneProof = "proof123",
      profile = SignupBody.Profile(birthday = null, company = "Pintura Hernández", plan = "invoicing", whatsapp = true),
    )
    val o = LoroJson.encodeToJsonElement(SignupBody.serializer(), body).jsonObject
    assertEquals("proof123", o["phoneProof"]!!.jsonPrimitive.content)
    assertFalse("no password key at all", o.containsKey("password"))
    assertEquals("", o["email"]!!.jsonPrimitive.content)
    assertFalse("a skipped birthday is left out", o["profile"]!!.jsonObject.containsKey("birthday"))
  }

  @Test
  fun aNewDocumentIsWhatTheServerChecks() {
    val doc = NewDocument(
      kind = DocKind.ESTIMATE, lang = Lang.EN, customer = Customer(name = "Ana"), business = Business(name = "X"),
      items = listOf(NewDocument.Item("Baño", 1.0, 850_000, PriceSource.SUGGESTED, basis = "Precio estimado.", confirmed = true)),
      state = "", taxEnabled = false, taxRate = 0.0, dueDays = 15, reminderDays = 0, lateFee = LateFee.None,
      paymentMethods = PaymentMethods(cash = PaymentMethods.Cash(true)), notes = "", transcript = "", ai = null,
    )
    val o = LoroJson.encodeToJsonElement(NewDocument.serializer(), doc).jsonObject
    assertEquals("estimate", o["kind"]!!.jsonPrimitive.content)
    assertEquals("en", o["lang"]!!.jsonPrimitive.content)
    assertFalse("hand-typed documents send no ai", o.containsKey("ai"))
    val item = (o["items"] as kotlinx.serialization.json.JsonArray)[0].jsonObject
    assertEquals("suggested", item["source"]!!.jsonPrimitive.content)
    assertEquals(850_000, item["unitPriceCents"]!!.jsonPrimitive.int)
    assertTrue(item["confirmed"]!!.jsonPrimitive.content == "true")
  }

  @Test
  fun aUnitTheAppDoesNotKnowReadsAsTheWholeJob() {
    val p = LoroJson.decodeFromString(PriceItem.serializer(), """{"id":"1","description":"X","unit":"mile","unitPriceCents":100}""")
    assertEquals(PriceUnit.JOB, p.unit)
    assertEquals("$3.00 por pie²", PriceItem("1", "Pintura", PriceUnit.SQFT, 300).priceLine(Lang.ES))
  }

  @Test
  fun phoneVerifyAnswers() {
    val v = LoroJson.decodeFromString(PhoneVerify.serializer(), """{"status":"link","proof":"p","phone":"+17035550123","hint":"j•••@gmail.com"}""")
    assertEquals("link", v.status)
    assertEquals("j•••@gmail.com", v.hint)
    assertEquals("signed_in", LoroJson.decodeFromString(PhoneVerify.serializer(), """{"status":"signed_in"}""").status)
    assertEquals(30, LoroJson.decodeFromString(PhoneStart.serializer(), """{"ok":true,"phone":"+17035550123","resendIn":30}""").resendIn)
  }
}
