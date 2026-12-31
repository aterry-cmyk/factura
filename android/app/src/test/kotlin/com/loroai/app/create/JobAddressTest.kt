package com.loroai.app.create

import com.loroai.app.data.Customer
import com.loroai.app.data.Doc
import com.loroai.app.data.DocKind
import com.loroai.app.data.DocStatus
import com.loroai.app.data.Lang
import com.loroai.app.data.LoroJson
import com.loroai.app.data.NewDocument
import com.loroai.app.data.ParsedRequest
import com.loroai.app.data.Sample
import com.loroai.app.data.Words
import com.loroai.app.docs.PaperLogic
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.builtins.ListSerializer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Where the work is done: read from the server, typed on the review, offered from the client, sent, shown. */
class JobAddressTest {
  private val es = Lang.ES

  @Test
  fun anAddressIsKeptAsOneCleanLine() {
    assertEquals("812 Maple Ave, Rockville, MD", CreateRules.address("  812 Maple Ave,\n Rockville,\tMD  "))
    assertEquals("", CreateRules.address("   \n "))
    assertEquals(300, CreateRules.address("a".repeat(400)).length)
    // Cut at the limit, then tidied again: never a space at the end.
    assertEquals("a".repeat(299), CreateRules.address("a".repeat(299) + " bbbb"))
  }

  @Test
  fun olderServersSendNoAddressAndThatReadsAsNone() {
    val doc = LoroJson.decodeFromString(Doc.serializer(), "{\"id\":\"d1\",\"number\":\"F-0001\"}")
    assertEquals("", doc.jobAddress)
    val withOne = LoroJson.decodeFromString(Doc.serializer(), "{\"id\":\"d1\",\"jobAddress\":\"812 Maple Ave\"}")
    assertEquals("812 Maple Ave", withOne.jobAddress)
    val heard = LoroJson.decodeFromString(ParsedRequest.serializer(), "{\"kind\":\"invoice\",\"customerName\":\"Juan\",\"items\":[]}")
    assertEquals("", heard.jobAddress)
  }

  @Test
  fun aClientsOwnAddressComesWithTheSearchAndNeverGoesWithADocument() {
    val found = LoroJson.decodeFromString(
      ListSerializer(Customer.serializer()),
      "[{\"id\":\"c1\",\"name\":\"María\",\"company\":\"\",\"email\":\"\",\"phone\":\"\",\"address\":\"812 Maple Ave\"},{\"name\":\"Juan\"}]",
    )
    assertEquals("812 Maple Ave", found[0].address)
    assertEquals("", found[1].address)
    val sent = LoroJson.encodeToString(Customer.serializer(), Customer(name = "María"))
    assertFalse("the document's client carries no address key", sent.contains("address"))
  }

  @Test
  fun theDraftTakesTheAddressHeSaidAndKeepsATypedOne() {
    val empty = CreateDraft(Sample.settings, es)
    val said = parsed(customer = "Juan", prices = listOf(100)).copy(jobAddress = " 812 Maple Avenue,  Rockville ")
    assertEquals("812 Maple Avenue, Rockville", empty.applied(said, null).jobAddress)
    val typed = empty.copy(jobAddress = "40 Oak St")
    assertEquals("a typed address stays when he said none", "40 Oak St", typed.applied(parsed(customer = "Juan", prices = listOf(100)), null).jobAddress)
    assertEquals("the one he said wins", "812 Maple Avenue, Rockville", typed.applied(said, null).jobAddress)
  }

  @Test
  fun theAddressIsSentOnCreateAndOnEditAndEmptyTakesItOff() = runTest {
    val server = Scripted()
    val line = CreateDraft.Line(description = "Pintar la cocina", price = "2200")
    val draft = CreateDraft(Sample.settings, es).copy(customer = Customer(name = "Juan"), lines = listOf(line), jobAddress = " 812 Maple Ave,\nRockville ")
    val m = CreateModel(server, Sample.settings, es, draft = draft)
    assertTrue(m.save() is SaveResult.Saved)
    assertEquals("812 Maple Ave, Rockville", server.saved.single().jobAddress)
    val body = LoroJson.encodeToString(NewDocument.serializer(), server.saved.single())
    assertTrue(body.contains("\"jobAddress\":\"812 Maple Ave, Rockville\""))

    // Editing a saved document: its address is on the draft, and clearing it is sent as "".
    val saved = Sample.detail.doc
    assertEquals(Sample.clientAddress, CreateDraft.of(saved).jobAddress)
    val base = com.loroai.app.data.SampleService()
    val edit = CreateModel(base, Sample.settings, es, draft = CreateDraft.of(saved), editing = saved.id)
    assertFalse("opened and untouched: nothing to lose", edit.hasWork)
    edit.draft = edit.draft.copy(jobAddress = "")
    assertTrue("taking the address off is a change", edit.hasWork)
    assertTrue(edit.save() is SaveResult.Saved)
    val change = base.updated!!
    assertEquals(saved.id, change.first)
    assertEquals("", change.second.jobAddress)
    assertTrue(LoroJson.encodeToString(NewDocument.serializer(), change.second).contains("\"jobAddress\":\"\""))
  }

  @Test
  fun anAddressNeverBlocksSaving() {
    val line = CreateDraft.Line(description = "Pintar la cocina", price = "2200")
    val draft = CreateDraft(Sample.settings, es).copy(customer = Customer(name = "Juan"), lines = listOf(line))
    val m = CreateModel(Scripted(), Sample.settings, es, draft = draft)
    assertTrue(m.problems.isEmpty)
    m.draft = m.draft.copy(jobAddress = "x")
    assertTrue(m.problems.isEmpty)
  }

  @Test
  fun theClientsOwnAddressIsOfferedInOneTapWhileTheJobHasNone() = runTest {
    val server = Scripted()
    server.found = listOf(
      Customer(name = "María López", address = ""),
      Customer(name = "maría fernanda rodríguez", email = "maria@example.com", address = " 812 Maple Ave,  Rockville, MD 20850 "),
    )
    val draft = CreateDraft(Sample.settings, es).copy(customer = Customer(name = "María Fernanda Rodríguez"))
    val m = CreateModel(server, Sample.settings, es, draft = draft)
    assertNull("nothing before the search", m.addressOffer)
    m.findCustomers(m.draft.customer.name)
    val offer = m.addressOffer!!
    assertEquals(ClientAddress("maría fernanda rodríguez", "812 Maple Ave, Rockville, MD 20850"), offer)
    assertEquals("Usar la dirección de maría fernanda rodríguez: 812 Maple Ave, Rockville, MD 20850", CreateText(es).jobAddressUse(offer.name, offer.address))
    assertEquals("Use Ana's address: 1 Main St", CreateText(Lang.EN).jobAddressUse("Ana", "1 Main St"))
    assertTrue("the chips to pick a client carry no address", m.suggestions.all { it.address.isEmpty() })

    m.useClientAddress()
    assertEquals("812 Maple Ave, Rockville, MD 20850", m.draft.jobAddress)
    assertNull("once the job has an address the offer is gone", m.addressOffer)
    m.draft = m.draft.copy(jobAddress = "  ")
    assertEquals("and back when he clears it", offer, m.addressOffer)

    // Picking the client keeps their address out of the document's client.
    m.pick(server.found[1])
    assertEquals("", m.draft.customer.address)

    // A name that only starts the same, or a client with no address: no offer.
    m.draft = m.draft.copy(customer = Customer(name = "María"))
    m.findCustomers("María")
    assertNull(m.addressOffer)
    m.draft = m.draft.copy(customer = Customer(name = "María López"))
    m.findCustomers("María López")
    assertNull(m.addressOffer)
    m.draft = m.draft.copy(customer = Customer(name = "M"))
    m.findCustomers("M")
    assertNull(m.clientAddress)
  }

  @Test
  fun theWordsOfTheField() {
    assertEquals("Dirección del trabajo", CreateText(es).jobAddress)
    assertEquals("Job address", CreateText(Lang.EN).jobAddress)
    assertEquals("Dónde se hace el trabajo. Sale en la factura.", CreateText(es).jobAddressHint(DocKind.INVOICE))
    assertEquals("Dónde se hace el trabajo. Sale en el estimado.", CreateText(es).jobAddressHint(DocKind.ESTIMATE))
    assertEquals("Where the work is done. It shows on the invoice.", CreateText(Lang.EN).jobAddressHint(DocKind.INVOICE))
    assertEquals("Where the work is done. It shows on the estimate.", CreateText(Lang.EN).jobAddressHint(DocKind.ESTIMATE))
  }

  @Test
  fun onTheDocumentTheAddressIsShownOpensInMapsAndCanBeAddedWhileItCanStillChange() {
    val w = Words(es)
    val doc = Sample.detail.doc
    assertEquals(Sample.clientAddress, PaperLogic.jobAddress(doc))
    assertEquals("Dirección del trabajo", PaperLogic.jobAddressLabel(w))
    assertEquals("Job address", PaperLogic.jobAddressLabel(Words(Lang.EN)))
    assertEquals("geo:0,0?q=812%20Maple%20Ave%2C%20Rockville%2C%20MD%2020850", PaperLogic.mapGeo(doc.jobAddress))
    assertEquals("https://www.google.com/maps/search/?api=1&query=Calle%20Ni%C3%B1o%20%234", PaperLogic.mapWeb(" Calle Niño #4 "))

    assertFalse("it has one already", PaperLogic.offersAddress(doc))
    val none = doc.copy(jobAddress = "  ")
    assertEquals("", PaperLogic.jobAddress(none))
    assertTrue(PaperLogic.offersAddress(none.copy(status = DocStatus.DRAFT)))
    assertTrue(PaperLogic.offersAddress(none.copy(status = DocStatus.SENT)))
    assertFalse("a paid one can't be changed", PaperLogic.offersAddress(none.copy(status = DocStatus.PAID)))
    assertFalse(PaperLogic.offersAddress(none.copy(status = DocStatus.VOID)))
    assertFalse(PaperLogic.offersAddress(none.copy(kind = DocKind.ESTIMATE, status = DocStatus.ACCEPTED)))
    assertEquals("Agregar la dirección del trabajo", PaperLogic.addAddress(w))
    assertEquals("Add the job address", PaperLogic.addAddress(Words(Lang.EN)))
  }
}
