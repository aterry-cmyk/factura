package com.loroai.app.create

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.loroai.app.data.Answer
import com.loroai.app.data.ApiError
import com.loroai.app.data.Customer
import com.loroai.app.data.DocKind
import com.loroai.app.data.FollowUp
import com.loroai.app.data.GuideAsk
import com.loroai.app.data.Lang
import com.loroai.app.data.LoroService
import com.loroai.app.data.ParsedRequest
import com.loroai.app.data.Phone
import com.loroai.app.data.PriceUnit
import com.loroai.app.data.Settings
import com.loroai.app.data.Words
import com.loroai.app.data.message
import com.loroai.app.docs.GuideLogic
import com.loroai.app.docs.GuideView
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay

// The whole flow for one document: the words go in, Loro's draft comes back, the person checks it,
// and it is saved. Voice and typing both drive this same model; the screens only show it.
// (native/Sources/LoroCreate/CreateModel.swift)

/** How one step of understanding ended. */
sealed class CreateOutcome {
  /**
   * Not enough to work with (too few words, or — spoken — nothing that reads as a job). Nothing
   * opens. `sayThis` is the line Loro says out loud; `notice` on the model is the line to show.
   */
  data class TooLittle(val sayThis: String) : CreateOutcome() {
    val say: String get() = sayThis
  }

  /** Loro wants to ask 1–3 things first. Collect the answers and call `answer(…)`. */
  data class Questions(val questions: List<FollowUp>) : CreateOutcome() {
    val list: List<FollowUp> get() = questions
  }

  /** The draft is ready to review. `summary` is what Loro says (and shows) about it. */
  data class Ready(val summary: String) : CreateOutcome()

  /**
   * It didn't work. `message` is the sentence to show; in the voice conversation Loro says
   * `CreateRules.voiceFailure(lang)` instead.
   */
  data class Failed(val message: String) : CreateOutcome()

  /** The AI isn't switched on at the server: offer typing by hand (`startByHand`), never fake it. */
  data class NotSetUp(val message: String) : CreateOutcome()
}

/** Where the flow is, for the screens. */
sealed class CreatePhase {
  /** Nothing asked yet. */
  data object Idle : CreatePhase()
  /** The first pass is running. */
  data object Thinking : CreatePhase()
  /** Loro's questions are waiting for answers. */
  data object Questions : CreatePhase()
  /** The second pass (with the answers) is running. */
  data object Writing : CreatePhase()
  /** The draft is on screen to check and save. */
  data object Review : CreatePhase()
  /** Understanding stopped: too little, failed, or not set up. */
  data class Stopped(val outcome: CreateOutcome) : CreatePhase()
}

/** How a save ended. */
sealed class SaveResult {
  /** Saved as a draft on the server; `id` is the document's. */
  data class Saved(val id: String) : SaveResult()

  /** Why the save didn't happen, one sentence each (none when a save was already running). */
  data class Refused(val sentences: List<String>) : SaveResult() {
    /** All of it as one line. */
    val message: String get() = sentences.joinToString(" ")
  }
}

class CreateModel(
  val service: LoroService,
  val settings: Settings,
  /** The app's language (the document's own language is `draft.docLang`). */
  val lang: Lang,
) {
  private var draftState by mutableStateOf(CreateDraft(settings, lang))

  /**
   * The document being reviewed. The screens replace it with changed copies
   * (`model.draft = model.draft.copy(…)`). A change after a refused save clears the old reasons:
   * they no longer describe it.
   */
  var draft: CreateDraft
    get() = draftState
    set(value) {
      if (value != draftState) {
        draftState = value
        clearSaveErrors()
      }
    }

  var phase: CreatePhase by mutableStateOf<CreatePhase>(CreatePhase.Idle)
    private set
  /** Loro's summary of the draft, spoken and shown. Empty for a document typed by hand. */
  var summary: String by mutableStateOf("")
    private set
  /** The questions from the first pass. */
  var questions: List<FollowUp> by mutableStateOf<List<FollowUp>>(emptyList())
    private set
  /** The on-screen line for the last `TooLittle`. */
  var notice: String by mutableStateOf("")
    private set
  /** The sentence to show when the second pass failed (the questions stay on screen). */
  var questionError: String? by mutableStateOf<String?>(null)
    private set
  /** The last failed call, so the app can react to a session that ended (`AppModel.handle`). */
  var lastError: ApiError? by mutableStateOf<ApiError?>(null)
    private set
  /** Saved clients whose name matches what is typed. */
  var suggestions: List<Customer> by mutableStateOf<List<Customer>>(emptyList())
    private set
  /**
   * The saved client with exactly the name on screen, when they have an address of their own:
   * offered in one tap while the job has no address ("Usar la dirección de María: …").
   */
  var clientAddress: ClientAddress? by mutableStateOf<ClientAddress?>(null)
    private set
  var saving: Boolean by mutableStateOf(false)
    private set
  /** Why the last save was refused, one sentence each. */
  var saveErrors: List<String> by mutableStateOf<List<String>>(emptyList())
    private set
  /** The saved document's id, once there is one. */
  var savedId: String? by mutableStateOf<String?>(null)
    private set
  /** What was picked before talking or typing; null lets Loro tell from the words. */
  var chosenKind: DocKind? by mutableStateOf<DocKind?>(null)
    private set
  /** True when the words came from the voice conversation. */
  var spoken: Boolean by mutableStateOf(false)
    private set
  /** Lines whose price was sent to "Mis precios", by the line's id. */
  var priceSaves: Map<String, PriceSave> by mutableStateOf<Map<String, PriceSave>>(emptyMap())
    private set

  /** Loro's price guide under a line ("¿Cuánto cobrar?"), by the line's id. */
  var lineGuides: Map<String, GuideView> by mutableStateOf<Map<String, GuideView>>(emptyMap())
    private set

  private var firstPass: ParsedRequest? = null

  /** Loro's own lead-in to his first question ("Va, una cosita: ¿cuántas ventanas fueron?"), when the server wrote one. */
  var spokenLead: String? = null
    private set

  /** A model already in a given state, for previews, tests and picking work back up. */
  constructor(
    service: LoroService,
    settings: Settings,
    lang: Lang,
    draft: CreateDraft,
    phase: CreatePhase = CreatePhase.Review,
    summary: String = "",
    questions: List<FollowUp> = emptyList(),
    suggestions: List<Customer> = emptyList(),
    saveErrors: List<String> = emptyList(),
    questionError: String? = null,
    /** The saved document being changed; null when making a new one. */
    editing: String? = null,
  ) : this(service, settings, lang) {
    this.editingId = editing
    if (editing != null) this.original = draft
    this.draftState = draft
    this.phase = phase
    this.summary = summary
    this.questions = questions
    this.suggestions = suggestions
    this.saveErrors = saveErrors
    this.questionError = questionError
  }

  /** The id of the saved document being changed; null when this is a new one. */
  var editingId: String? = null
    private set
  /** The document as it was when the editing started: closing only asks when something changed. */
  private var original: CreateDraft? = null
  val editing: Boolean get() = editingId != null

  private val text: CreateText get() = CreateText(lang)

  // MARK: Understanding

  /**
   * The first pass: sends the words to Loro and says what happened.
   * - `chosenKind`: the kind picked on screen (it wins over Loro's guess), or null.
   * - `spoken`: true from the voice conversation. Spoken words need at least three, and something
   *   short with no client and no price is "not a job"; typed text only needs three characters.
   */
  suspend fun understand(text: String, chosenKind: DocKind?, spoken: Boolean): CreateOutcome {
    val words = CreateRules.trimmed(text)
    this.chosenKind = chosenKind
    this.spoken = spoken
    notice = ""
    questionError = null
    lastError = null
    saveErrors = emptyList()
    firstPass = null
    spokenLead = null
    questions = emptyList()
    draft = draft.copy(transcript = words)

    if (CreateRules.tooLittle(words, spoken)) {
      notice = if (spoken) CreateRules.tooLittleOnScreen(words, lang) else CreateRules.tooLittleSpoken(words, lang)
      draft = draft.copy(transcript = "")
      return stop(CreateOutcome.TooLittle(CreateRules.tooLittleSpoken(words, lang)))
    }

    phase = CreatePhase.Thinking
    val parsed: ParsedRequest = try {
      service.parse(words, null)
    } catch (e: ApiError) {
      return stop(outcome(e))
    } catch (e: CancellationException) {
      // The screen went away before the answer came: nothing was asked, as far as the flow goes.
      phase = CreatePhase.Idle
      throw e
    }

    if (spoken && CreateRules.notAJob(parsed.customerName, parsed.items.map { it.unitPriceCents }, words)) {
      notice = CreateRules.notAJobOnScreen(words, lang)
      draft = draft.copy(transcript = "")
      return stop(CreateOutcome.TooLittle(CreateRules.notAJobSpoken(lang)))
    }

    if (parsed.questions.isNotEmpty()) {
      firstPass = parsed
      questions = parsed.questions
      phase = CreatePhase.Questions
      return CreateOutcome.Questions(parsed.questions)
    }
    return show(parsed)
  }

  /**
   * The voice conversation already has Loro's reading of what was said (it came with the turn):
   * take it as the first pass, exactly as `understand` would after asking for it.
   */
  fun take(parsed: ParsedRequest, transcript: String, chosenKind: DocKind?): CreateOutcome {
    this.chosenKind = chosenKind
    spoken = true
    notice = ""
    questionError = null
    lastError = null
    saveErrors = emptyList()
    firstPass = null
    spokenLead = null
    questions = emptyList()
    draft = draft.copy(transcript = CreateRules.trimmed(transcript))
    if (parsed.questions.isNotEmpty()) {
      firstPass = parsed
      questions = parsed.questions
      // How Loro leads into his first question, in his own words.
      spokenLead = parsed.say
      phase = CreatePhase.Questions
      return CreateOutcome.Questions(parsed.questions)
    }
    return show(parsed)
  }

  /**
   * The second pass. Only answered questions are sent; with none answered the first pass is used
   * as it is. On failure the questions stay, and `questionError` says why.
   */
  suspend fun answer(answers: List<Answer>): CreateOutcome {
    val first = firstPass ?: return CreateOutcome.Failed(text.errorGeneric)
    questionError = null
    val answered = CreateRules.answered(answers)
    if (answered.isEmpty()) return show(first)
    phase = CreatePhase.Writing
    val parsed: ParsedRequest = try {
      service.parse(draft.transcript, answered)
    } catch (e: ApiError) {
      val out = outcome(e)
      questionError = when (out) {
        is CreateOutcome.Failed -> out.message
        is CreateOutcome.NotSetUp -> out.message
        else -> text.errorGeneric
      }
      phase = CreatePhase.Questions
      return out
    } catch (e: CancellationException) {
      phase = CreatePhase.Questions
      throw e
    }
    return show(parsed)
  }

  /** Skips the questions: the first pass already has everything that was said. */
  suspend fun skipQuestions(): CreateOutcome = answer(emptyList())

  private fun show(parsed: ParsedRequest): CreateOutcome {
    draft = draft.applied(parsed, chosenKind)
    // Loro's own words about the draft when the server sent them; the plain summary otherwise.
    val said = CreateRules.trimmed(parsed.say ?: "")
    summary = if (said.isEmpty()) draft.summary(lang) else said
    phase = CreatePhase.Review
    // The review screen looks up saved clients for the heard name when it opens
    // (`customerNameChanged`): a model never starts work of its own.
    return CreateOutcome.Ready(summary)
  }

  private fun stop(outcome: CreateOutcome): CreateOutcome {
    phase = CreatePhase.Stopped(outcome)
    return outcome
  }

  private fun outcome(e: ApiError): CreateOutcome {
    lastError = e
    val w = Words(lang)
    if (e.notSetUp) return CreateOutcome.NotSetUp(text.notConnected)
    if (e.planBlock) return CreateOutcome.Failed(w.message(e.code))
    if (e.code == "not_understood" || e.code == "offline") return CreateOutcome.Failed(w.message(e.code))
    return CreateOutcome.Failed(text.errorGeneric)
  }

  /**
   * "Escribir a mano": straight to review with one empty line to fill in. What was typed or said
   * before stays as "what I heard".
   */
  fun startByHand(kind: DocKind? = null) {
    val words = draft.transcript
    draft = CreateDraft(settings, lang, kind ?: chosenKind ?: DocKind.INVOICE).copy(transcript = words).addLine()
    summary = ""
    questions = emptyList()
    firstPass = null
    saveErrors = emptyList()
    questionError = null
    phase = CreatePhase.Review
  }

  /**
   * Puts the flow where an outcome obtained elsewhere (the voice conversation) left it. Only needed
   * when the outcome didn't come from this model's own `understand` / `answer`.
   */
  fun adopt(outcome: CreateOutcome) {
    when (outcome) {
      is CreateOutcome.Questions -> {
        if (questions.isEmpty()) questions = outcome.questions
        phase = CreatePhase.Questions
      }
      is CreateOutcome.Ready -> {
        if (summary.isEmpty()) summary = outcome.summary
        phase = CreatePhase.Review
      }
      is CreateOutcome.TooLittle, is CreateOutcome.Failed, is CreateOutcome.NotSetUp -> phase = CreatePhase.Stopped(outcome)
    }
  }

  // MARK: Reviewing

  /** Invoice or estimate. Loro's summary is said again for the new kind. */
  fun setKind(kind: DocKind) {
    if (draft.kind == kind) return
    draft = draft.copy(kind = kind)
    if (summary.isNotEmpty()) summary = draft.summary(lang)
  }

  /** Everything that still stops the save, checked the way the server will check it. */
  val problems: CreateRules.Problems get() = CreateRules.problems(draft, lang)
  val canContinue: Boolean get() = !saving && savedId == null && problems.isEmpty
  /** The details, in plain words, for the review page. */
  val terms: List<CreateRules.Term> get() = CreateRules.terms(draft, lang)
  /** True once closing would throw work away. */
  val hasWork: Boolean
    get() = phase == CreatePhase.Review && savedId == null && (if (editing) draft != original else draft.hasWork)

  /**
   * Call when the client's name changes (and when the review opens): looks for saved clients a
   * moment after the typing stops. Run it in a coroutine that is cancelled when the name changes
   * again — `LaunchedEffect(model.draft.customer.name) { model.customerNameChanged() }`.
   */
  suspend fun customerNameChanged() {
    val name = draft.customer.name
    delay(300)
    findCustomers(name)
  }

  /** Looks up saved clients for a name right away. A failed search leaves what was there. */
  suspend fun findCustomers(name: String) {
    if (CreateRules.trimmed(name).length < 2) {
      suggestions = emptyList()
      clientAddress = null
      return
    }
    val found = try {
      service.searchCustomers(name)
    } catch (_: ApiError) {
      return
    }
    if (draft.customer.name == name) {
      // The address stays out of the draft's client: it belongs to the client, not to this job.
      suggestions = found.map { it.copy(address = "") }
      clientAddress = ClientAddress.of(name, found)
    }
  }

  /** The offer to show under the job's address: only while that field is empty. */
  val addressOffer: ClientAddress?
    get() = if (CreateRules.address(draft.jobAddress).isEmpty()) clientAddress else null

  /** One tap: the job is at the client's own address. */
  fun useClientAddress() {
    val offer = addressOffer ?: return
    draft = draft.copy(jobAddress = offer.address)
  }

  /** The suggestions worth showing: none once the client on screen already is one of them. */
  val visibleSuggestions: List<Customer>
    get() {
      val phone = CreateRules.normalizePhone(draft.customer.phone)
      val differs = suggestions.any { it.email != draft.customer.email || CreateRules.normalizePhone(it.phone) != phone }
      return if (differs) suggestions else emptyList()
    }

  /** Fills all four of the client's fields from a saved client. */
  fun pick(customer: Customer) {
    // Their own address stays out of the document's client: it is offered for the job instead.
    draft = draft.copy(customer = customer.copy(phone = Phone.pretty(customer.phone), address = ""))
    suggestions = emptyList()
  }

  // MARK: Loro's price guide

  /** "¿Cuánto cobrar?" is offered under a line once it says what the work is. */
  fun offersGuide(line: CreateDraft.Line): Boolean = GuideLogic.askable(line.description)

  /**
   * The guide a line shows. It is for the words and the quantity it was asked about: change
   * either and the question comes back.
   */
  fun lineGuide(line: CreateDraft.Line): GuideView? {
    val seen = lineGuides[line.id] ?: return null
    val about = seen.about
    return if (about == null || about == GuideLogic.lineKey(line.description, line.quantityValue)) seen else null
  }

  /**
   * Asks Loro what is typical for one line's work in his state (for one unit of it). Nothing is
   * filled in: the price is whatever he types or taps. True when a guide came.
   */
  suspend fun askLineGuide(id: String): Boolean {
    val line = draft.lines.firstOrNull { it.id == id } ?: return false
    if (!offersGuide(line) || lineGuides[id] is GuideView.Busy) return false
    val of = GuideLogic.lineKey(line.description, line.quantityValue)
    lineGuides = lineGuides + (id to GuideView.Busy)
    try {
      val answer = service.priceGuide(listOf(GuideAsk(GuideLogic.name(line.description), PriceUnit.JOB, GuideLogic.lineQuantity(line.quantityValue))))
      val guide = answer.guides.firstOrNull()
      lineGuides = lineGuides + (id to if (guide == null) GuideView.None(of) else GuideView.Ok(of, guide, answer.yours.firstOrNull(), answer.state))
      return guide != null
    } catch (e: ApiError) {
      lastError = e
      lineGuides = lineGuides + (id to GuideView.Bad(of, GuideLogic.failure(e, Words(lang))))
      return false
    }
  }

  /** A tap on one of the guide's amounts: the line's price, as if he had typed it. */
  fun useLineGuide(id: String, cents: Int) {
    draft = draft.setPrice(id, CreateRules.priceText(cents))
  }

  /** The draft changed after a refused save: the old reasons no longer describe it. */
  fun clearSaveErrors() {
    if (saveErrors.isNotEmpty()) saveErrors = emptyList()
  }

  // MARK: Saving a price to his list

  /**
   * Where "Guardar como mi precio" stands for a line: null when it hasn't been pressed, or when
   * the line has changed since (a new price can be saved again).
   */
  fun priceSave(line: CreateDraft.Line): PriceSave.State? {
    val s = priceSaves[line.id] ?: return null
    return if (CreateRules.myPriceDraft(line) == s.draft) s.state else null
  }

  /**
   * Saves a line's price to "Mis precios". Once saved, the line says so and can't be sent again
   * as it is; a failure says why under the line. Returns how it ended (`Saved` or `Failed`), or
   * null when nothing was sent — the screen gives the feel for it.
   */
  suspend fun saveAsMyPrice(id: String): PriceSave.State? {
    val line = draft.lines.firstOrNull { it.id == id } ?: return null
    val price = CreateRules.myPriceDraft(line) ?: return null
    when (priceSave(line)) {
      is PriceSave.State.Saving, is PriceSave.State.Saved -> return null
      is PriceSave.State.Failed, null -> {}
    }
    priceSaves = priceSaves + (id to PriceSave(PriceSave.State.Saving, price))
    val ended: PriceSave.State = try {
      service.saveMyPrices(listOf(price))
      PriceSave.State.Saved
    } catch (e: ApiError) {
      lastError = e
      val w = Words(lang)
      val why = if (e.planBlock || e.code == "offline") {
        w.message(e.code)
      } else if (e.notSetUp) {
        text.myPricesNotConnected
      } else {
        text.myPriceFailed
      }
      PriceSave.State.Failed(why)
    } catch (e: CancellationException) {
      priceSaves = priceSaves - id
      throw e
    }
    priceSaves = priceSaves + (id to PriceSave(ended, price))
    return ended
  }

  // MARK: Saving

  /**
   * Saves the document on the server and returns its id: a new one as a draft, or the changes to
   * the one being edited. Nothing is sent while a
   * problem is still open. A refusal comes back as sentences (also kept in `saveErrors`).
   */
  suspend fun save(): SaveResult {
    val already = savedId
    if (already != null) return SaveResult.Saved(already)
    if (saving) return SaveResult.Refused(emptyList())
    val open = problems
    if (!open.isEmpty) {
      saveErrors = open.sentences
      return SaveResult.Refused(saveErrors)
    }
    saving = true
    saveErrors = emptyList()
    try {
      val changing = editingId
      val id = if (changing != null) service.updateDocument(changing, draft.newDocument()) else service.createDocument(draft.newDocument())
      savedId = id
      return SaveResult.Saved(id)
    } catch (e: ApiError) {
      lastError = e
      val w = Words(lang)
      val own = if (editing) com.loroai.app.docs.EditLogic.failure(e, draft.kind, w) else null
      saveErrors = if (own != null) {
        listOf(own)
      } else if (e.planBlock) {
        listOf(w.message(e.code))
      } else if (e.errors.isNotEmpty()) {
        e.errors.map { CreateRules.errorText(it, lang) }.distinct()
      } else if (e.code == "offline") {
        listOf(w.message("offline"))
      } else {
        listOf(text.errorGeneric)
      }
      return SaveResult.Refused(saveErrors)
    } finally {
      saving = false
    }
  }
}

/** A saved client's own address, offered for the job. */
data class ClientAddress(val name: String, val address: String) {
  companion object {
    /** The first saved client called exactly `name` (capitals aside) that has an address. */
    fun of(name: String, found: List<Customer>): ClientAddress? {
      val wanted = CreateRules.trimmed(name)
      if (wanted.length < 2) return null
      val match = found.firstOrNull { it.name.trim().equals(wanted, ignoreCase = true) && CreateRules.address(it.address).isNotEmpty() } ?: return null
      return ClientAddress(match.name.trim().ifEmpty { wanted }, CreateRules.address(match.address))
    }
  }
}
