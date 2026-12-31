package com.loroai.app.create

import com.loroai.app.data.DocKind
import com.loroai.app.data.Lang
import com.loroai.app.data.Words

// The words of the create flow, Spanish first. The iPhone app's wording, string for string
// (native/Sources/LoroCreate/CreateText.swift), which is the web app's (lib/i18n.ts and the lines
// written inline in components/Creator.tsx), so the app and the site say the same things.

class CreateText(lang: Lang) {
  val w: Words = Words(lang)
  val es: Boolean get() = w.es

  // Kinds
  val invoice: String get() = w("Factura", "Invoice")
  val estimate: String get() = w("Estimado", "Estimate")
  fun kind(k: DocKind): String = if (k == DocKind.INVOICE) invoice else estimate

  // While Loro reads the job
  val thinkLines: List<String>
    get() = if (es) {
      listOf("Leyendo el trabajo…", "Revisando tus precios…", "Armando la factura…", "Casi listo…")
    } else {
      listOf("Reading the job…", "Checking your prices…", "Putting it together…", "Almost there…")
    }
  val errorGeneric: String get() = w("Algo salió mal. Inténtalo otra vez.", "Something went wrong. Please try again.")
  val notConnected: String
    get() = w("Loro no está conectado todavía. Mientras tanto, puedes escribir los conceptos tú.", "Loro isn't connected yet. Meanwhile, you can type the items yourself.")
  val tryAgain: String get() = w("Intentar otra vez", "Try again")
  val byHand: String get() = w("Escribir a mano", "Type it myself")
  val goBack: String get() = w("Volver", "Go back")
  val close: String get() = w("Cerrar", "Close")
  val back: String get() = w("Atrás", "Back")

  // Questions
  val detailsTitle: String get() = w("Unas preguntas rápidas", "A few quick questions")
  /** The web's hint also offers saying the answer; here the voice conversation has its own screen. */
  val detailsHint: String get() = w("Para que la factura se vea profesional. Toca una respuesta o escríbela.", "So the invoice looks professional. Tap an answer or type it.")
  val otherAnswer: String get() = w("Otra respuesta…", "Another answer…")
  val otherAnswerLabel: String get() = w("O escribe tu respuesta", "Or type your answer")
  val skip: String get() = w("Saltar", "Skip")
  val skipAll: String get() = w("Hacer la factura sin más detalles", "Make the invoice without more details")
  val writingInvoice: String get() = w("Escribiendo la factura con tus respuestas…", "Writing the invoice with your answers…")
  val next: String get() = w("Siguiente", "Next")
  val of: String get() = w("de", "of")

  // Review
  val reviewItems: String get() = w("Revisa los conceptos", "Check the items")
  val heard: String get() = w("Lo que escuché", "What I heard")
  val client: String get() = w("Cliente", "Client")
  val customerName: String get() = w("Nombre del cliente", "Customer name")
  val customerCompany: String get() = w("Empresa del cliente (opcional)", "Customer's company (optional)")
  val customerEmail: String get() = w("Correo del cliente", "Customer email")
  val customerPhone: String get() = w("Celular del cliente", "Customer cell phone")
  val contactHint: String get() = w("Para mandársela por texto o correo. Con uno basta.", "To send it by text or email. One is enough.")
  val jobAddress: String get() = w("Dirección del trabajo", "Job address")
  fun jobAddressHint(k: DocKind): String = if (k == DocKind.INVOICE) {
    w("Dónde se hace el trabajo. Sale en la factura.", "Where the work is done. It shows on the invoice.")
  } else {
    w("Dónde se hace el trabajo. Sale en el estimado.", "Where the work is done. It shows on the estimate.")
  }
  fun jobAddressUse(name: String, address: String): String = w("Usar la dirección de $name: $address", "Use $name's address: $address")
  val addContact: String get() = w("Agregar datos del cliente", "Add the client's details")
  val addCompany: String get() = w("Agregar su empresa", "Add their company")
  val editHello: String get() = w("Cambia lo que haga falta. Tu cliente ve la versión nueva en su enlace.", "Change what you need. Your client sees the new version at their link.")
  val suggested: String get() = w("Precio sugerido", "Suggested price")
  val fromBefore: String get() = w("Precio que cobraste antes", "Price you charged before")
  val confirmPrice: String get() = w("Confirmo este precio", "I confirm this price")
  val confirmAll: String get() = w("Confirma o cambia los precios sugeridos para continuar.", "Confirm or change the suggested prices to continue.")
  val description: String get() = w("Descripción", "Description")
  val itemDetail: String get() = w("Detalle del trabajo (opcional)", "Work details (optional)")
  val quantity: String get() = w("Cant.", "Qty")
  val price: String get() = w("Precio (\$)", "Price (\$)")
  val remove: String get() = w("Quitar", "Remove")
  val addItem: String get() = w("Agregar concepto", "Add item")
  val saveAsMyPrice: String get() = w("Guardar como mi precio", "Save as my price")
  val savingMyPrice: String get() = w("Guardando…", "Saving…")
  val savedToMyPrices: String get() = w("Guardado en Mis precios", "Saved to My prices")
  fun item(n: Int): String = w("Concepto $n", "Item $n")
  val amount: String get() = w("Importe", "Amount")
  val subtotal: String get() = w("Subtotal", "Subtotal")
  val tax: String get() = w("Impuesto", "Tax")
  val total: String get() = w("Total", "Total")
  val details: String get() = w("Detalles", "Details")
  val change: String get() = w("Cambiar", "Change")
  fun create(k: DocKind): String = if (k == DocKind.INVOICE) w("Crear factura", "Create invoice") else w("Crear estimado", "Create estimate")
  val creating: String get() = w("Creando…", "Creating…")
  // Changing one that already exists
  val saveChanges: String get() = w("Guardar cambios", "Save changes")
  val savingChanges: String get() = w("Guardando…", "Saving…")
  fun changesSaved(k: DocKind): String = if (k == DocKind.INVOICE) w("Factura guardada", "Invoice saved") else w("Estimado guardado", "Estimate saved")
  fun savedChanges(k: DocKind): String = if (k == DocKind.INVOICE) w("¡Lista! Ya guardé los cambios.", "Done! Your changes are saved.") else w("¡Listo! Ya guardé los cambios.", "Done! Your changes are saved.")
  fun editTitle(k: DocKind): String = if (k == DocKind.INVOICE) w("Editar factura", "Edit invoice") else w("Editar estimado", "Edit estimate")
  fun created(k: DocKind): String = if (k == DocKind.INVOICE) w("Factura creada", "Invoice created") else w("Estimado creado", "Estimate created")
  val byHandHello: String
    get() = w("Escríbelo tú: el cliente, cada concepto y su precio. Yo hago las cuentas.", "Type it yourself: the client, each item and its price. I'll do the math.")
  fun saved(k: DocKind): String = if (k == DocKind.INVOICE) w("¡Lista! Ya guardé tu factura.", "Done! Your invoice is saved.") else w("¡Listo! Ya guardé tu estimado.", "Done! Your estimate is saved.")
  val showAll: String get() = w("Ver todo", "Show all")
  val showLess: String get() = w("Ver menos", "Show less")
  val priceTooBig: String get() = w("El precio por unidad llega hasta \$1,000,000.", "The price per unit goes up to \$1,000,000.")
  val myPricesNotConnected: String get() = w("Mis precios todavía no está conectado.", "My prices isn't connected yet.")
  val myPriceFailed: String get() = w("No se pudo guardar el precio. Intenta otra vez.", "Couldn't save the price. Try again.")

  // Leaving
  fun leaveTitle(k: DocKind): String =
    if (k == DocKind.INVOICE) w("¿Salir sin crear la factura?", "Leave without creating the invoice?") else w("¿Salir sin crear el estimado?", "Leave without creating the estimate?")
  val leaveMessage: String get() = w("Lo que escribiste aquí se pierde.", "What you entered here will be lost.")
  val leave: String get() = w("Salir y descartar", "Leave and discard")
  val stay: String get() = w("Seguir aquí", "Keep going")

  // Terms
  val done: String get() = w("Listo", "Done")
  val qDue: String get() = w("¿Cuándo te tienen que pagar?", "When should they pay you?")
  val qValid: String get() = w("¿Por cuántos días vale el estimado?", "How many days is the estimate valid?")
  val onReceipt: String get() = w("Al recibirla", "On receipt")
  fun inDays(n: Int): String = w("En $n días", "In $n days")
  fun days(n: Int): String = w("$n días", "$n days")
  val qReminders: String get() = w("¿Cada cuánto mandamos recordatorios si no pagan?", "How often should we send reminders if they don't pay?")
  val never: String get() = w("Nunca", "Never")
  fun everyDays(n: Int): String = w("Cada $n días", "Every $n days")
  val remindersHint: String get() = w("Empiezan el día que vence y paran cuando la marques pagada (máximo 6).", "They start on the due date and stop when you mark it paid (6 at most).")
  val qState: String get() = w("¿En qué estado trabajas?", "Which state do you work in?")
  val chooseState: String get() = w("Escoge un estado", "Choose a state")
  val noState: String get() = w("Ninguno", "None")
  val qTax: String get() = w("¿Vas a cobrar impuestos?", "Are you charging sales tax?")
  val yes: String get() = w("Sí", "Yes")
  val no: String get() = w("No", "No")
  val taxRate: String get() = w("Tasa de impuesto (%)", "Tax rate (%)")
  val taxHint: String get() = w("Escribe la tasa que te corresponde. Si no la sabes, pregúntale a tu contador.", "Enter the rate that applies to you. If you're not sure, ask your accountant.")
  val qLate: String get() = w("¿Cobras recargo por pago tardío?", "Do you charge a late fee?")
  val lateNone: String get() = w("No", "No")
  val lateFlat: String get() = w("Cantidad fija", "Flat amount")
  val latePercent: String get() = w("Porcentaje al mes", "Percent per month")
  val lateAmount: String get() = w("Cantidad (\$)", "Amount (\$)")
  val latePercentLabel: String get() = w("Porcentaje mensual (%)", "Monthly percent (%)")
  val graceDays: String get() = w("Días de gracia después del vencimiento", "Grace days after the due date")
  val lateHint: String get() = w("Cada estado tiene límites para recargos. Confírmalo con tu contador o abogado.", "States limit late fees. Check with your accountant or lawyer.")
  val qPay: String get() = w("¿Cómo quieres que te paguen?", "How do you want to get paid?")
  val payZelle: String get() = "Zelle"
  val payVenmo: String get() = "Venmo"
  val payCheck: String get() = w("Cheque", "Check")
  val payBank: String get() = w("Depósito, ACH o transferencia (wire)", "Deposit, ACH or wire transfer")
  val payCash: String get() = w("Efectivo", "Cash")
  val payCard: String get() = w("Tarjeta de crédito (enlace de pago)", "Credit card (payment link)")
  val payOther: String get() = w("Otro", "Other")
  val zelleHandle: String get() = w("Correo o teléfono de Zelle", "Zelle email or phone")
  val venmoHandle: String get() = w("Tu usuario de Venmo (@…)", "Your Venmo username (@…)")
  val payableTo: String get() = w("A nombre de", "Payable to")
  val bankDetails: String get() = w("Banco, número de ruta y de cuenta", "Bank, routing and account number")
  val cardLink: String get() = w("Enlace de pago (Square, Stripe, etc.)", "Payment link (Square, Stripe, etc.)")
  val otherText: String get() = w("Instrucciones", "Instructions")
  val docLang: String get() = w("Idioma del documento", "Document language")
  val notes: String get() = w("Notas (opcional)", "Notes (optional)")
  val notesShort: String get() = w("Notas", "Notes")
  val rememberHint: String get() = w("Guardamos tus respuestas para la próxima vez.", "We save your answers for next time.")
  val business: String get() = w("Tu negocio", "Your business")
  val businessName: String get() = w("Nombre de tu empresa", "Business name")
  val yourName: String get() = w("Tu nombre", "Your name")
  val yourPhone: String get() = w("Tu teléfono", "Your phone")
  val yourEmail: String get() = w("Tu correo", "Your email")
  val yourAddress: String get() = w("Dirección", "Address")
}
