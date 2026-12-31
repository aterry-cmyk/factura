import Foundation
import LoroKit

// The words of the create flow, Spanish first. Taken from the web app (lib/i18n.ts and the lines
// written inline in components/Creator.tsx) so the app and the site say the same things.

struct CreateText {
  let w: Words
  init(_ lang: Lang) { w = Words(lang) }
  var es: Bool { w.es }

  // Kinds
  var invoice: String { w("Factura", "Invoice") }
  var estimate: String { w("Estimado", "Estimate") }
  func kind(_ k: DocKind) -> String { k == .invoice ? invoice : estimate }

  // While Loro reads the job
  var thinkLines: [String] {
    es ? ["Leyendo el trabajo…", "Revisando tus precios…", "Armando la factura…", "Casi listo…"]
      : ["Reading the job…", "Checking your prices…", "Putting it together…", "Almost there…"]
  }
  var errorGeneric: String { w("Algo salió mal. Inténtalo otra vez.", "Something went wrong. Please try again.") }
  var notConnected: String {
    w("Loro no está conectado todavía. Mientras tanto, puedes escribir los conceptos tú.", "Loro isn't connected yet. Meanwhile, you can type the items yourself.")
  }
  var tryAgain: String { w("Intentar otra vez", "Try again") }
  var byHand: String { w("Escribir a mano", "Type it myself") }
  var goBack: String { w("Volver", "Go back") }
  var close: String { w("Cerrar", "Close") }

  // Questions
  var detailsTitle: String { w("Unas preguntas rápidas", "A few quick questions") }
  /// The web's hint also offers saying the answer; here the voice conversation has its own screen.
  var detailsHint: String { w("Para que la factura se vea profesional. Toca una respuesta o escríbela.", "So the invoice looks professional. Tap an answer or type it.") }
  var otherAnswer: String { w("Otra respuesta…", "Another answer…") }
  var otherAnswerLabel: String { w("O escribe tu respuesta", "Or type your answer") }
  var skip: String { w("Saltar", "Skip") }
  var skipAll: String { w("Hacer la factura sin más detalles", "Make the invoice without more details") }
  var writingInvoice: String { w("Escribiendo la factura con tus respuestas…", "Writing the invoice with your answers…") }
  var next: String { w("Siguiente", "Next") }
  var of: String { w("de", "of") }

  // Review
  var reviewItems: String { w("Revisa los conceptos", "Check the items") }
  var heard: String { w("Lo que escuché", "What I heard") }
  var client: String { w("Cliente", "Client") }
  var customerName: String { w("Nombre del cliente", "Customer name") }
  var customerCompany: String { w("Empresa del cliente (opcional)", "Customer's company (optional)") }
  var customerEmail: String { w("Correo del cliente (opcional)", "Customer email (optional)") }
  var customerPhone: String { w("Celular del cliente (opcional)", "Customer cell phone (optional)") }
  /// Why the cell and the email are asked for, right under them.
  func contactHint(_ k: DocKind) -> String {
    k == .invoice ? w("Para mandarle la factura por texto o correo.", "To send them the invoice by text or email.")
      : w("Para mandarle el estimado por texto o correo.", "To send them the estimate by text or email.")
  }
  // Where the work is done (lib/i18n.ts: jobAddress, jobAddressHint, jobAddressUse)
  var jobAddress: String { w("Dirección del trabajo", "Job address") }
  func jobAddressHint(_ k: DocKind) -> String {
    k == .invoice ? w("Dónde se hace el trabajo. Sale en la factura.", "Where the work is done. It shows on the invoice.")
      : w("Dónde se hace el trabajo. Sale en el estimado.", "Where the work is done. It shows on the estimate.")
  }
  func jobAddressUse(_ name: String, _ address: String) -> String { w("Usar la dirección de \(name): \(address)", "Use \(name)'s address: \(address)") }
  var addCompany: String { w("Agregar su empresa", "Add their company") }
  var suggested: String { w("Precio sugerido", "Suggested price") }
  var fromBefore: String { w("Precio que cobraste antes", "Price you charged before") }
  var confirmPrice: String { w("Confirmo este precio", "I confirm this price") }
  var confirmAll: String { w("Confirma o cambia los precios sugeridos para continuar.", "Confirm or change the suggested prices to continue.") }
  var description: String { w("Descripción", "Description") }
  var itemDetail: String { w("Detalle del trabajo (opcional)", "Work details (optional)") }
  var quantity: String { w("Cant.", "Qty") }
  var price: String { w("Precio ($)", "Price ($)") }
  var remove: String { w("Quitar", "Remove") }
  var addItem: String { w("Agregar concepto", "Add item") }
  var saveAsMyPrice: String { w("Guardar como mi precio", "Save as my price") }
  var savingMyPrice: String { w("Guardando…", "Saving…") }
  var savedToMyPrices: String { w("Guardado en Mis precios", "Saved to My prices") }
  func item(_ n: Int) -> String { w("Concepto \(n)", "Item \(n)") }
  var subtotal: String { w("Subtotal", "Subtotal") }
  var tax: String { w("Impuesto", "Tax") }
  var total: String { w("Total", "Total") }
  var details: String { w("Detalles", "Details") }
  var change: String { w("Cambiar", "Change") }
  func create(_ k: DocKind) -> String { k == .invoice ? w("Crear factura", "Create invoice") : w("Crear estimado", "Create estimate") }
  var creating: String { w("Creando…", "Creating…") }
  func created(_ k: DocKind) -> String { k == .invoice ? w("Factura creada", "Invoice created") : w("Estimado creado", "Estimate created") }
  var byHandHello: String {
    w("Escríbelo tú: el cliente, cada concepto y su precio. Yo hago las cuentas.", "Type it yourself: the client, each item and its price. I'll do the math.")
  }
  func saved(_ k: DocKind) -> String { k == .invoice ? w("¡Lista! Ya guardé tu factura.", "Done! Your invoice is saved.") : w("¡Listo! Ya guardé tu estimado.", "Done! Your estimate is saved.") }

  // Changing a saved document
  func editTitle(_ k: DocKind, number: String) -> String { "\(kind(k)) \(number)" }
  func editHello(_ k: DocKind, sent: Bool) -> String {
    let f = k == .invoice
    if !sent { return w("Cambia lo que haga falta y guarda.", "Change what you need and save.") }
    return w("Cambia lo que haga falta. Al guardar, tu cliente ve \(f ? "la factura nueva" : "el estimado nuevo") en el mismo enlace.",
             "Change what you need. Once you save, your client sees the new \(f ? "invoice" : "estimate") at the same link.")
  }
  var saveChanges: String { w("Guardar cambios", "Save changes") }
  var savingChanges: String { w("Guardando…", "Saving…") }
  var changesSaved: String { w("Cambios guardados", "Changes saved") }
  func savedChanges(_ k: DocKind) -> String { k == .invoice ? w("¡Lista! Ya guardé los cambios.", "Done! Your changes are saved.") : w("¡Listo! Ya guardé los cambios.", "Done! Your changes are saved.") }
  var nothingChanged: String { w("Cuando cambies algo, aquí lo guardas.", "Once you change something, save it here.") }
  var leaveEditTitle: String { w("¿Salir sin guardar los cambios?", "Leave without saving your changes?") }
  var leaveEditMessage: String { w("Lo que cambiaste aquí se pierde.", "What you changed here will be lost.") }
  var leaveEdit: String { w("Salir sin guardar", "Leave without saving") }

  // Leaving
  func leaveTitle(_ k: DocKind) -> String {
    k == .invoice ? w("¿Salir sin crear la factura?", "Leave without creating the invoice?") : w("¿Salir sin crear el estimado?", "Leave without creating the estimate?")
  }
  var leaveMessage: String { w("Lo que escribiste aquí se pierde.", "What you entered here will be lost.") }
  var leave: String { w("Salir y descartar", "Leave and discard") }
  var stay: String { w("Seguir aquí", "Keep going") }

  // Terms
  var done: String { w("Listo", "Done") }
  var qDue: String { w("¿Cuándo te tienen que pagar?", "When should they pay you?") }
  var qValid: String { w("¿Por cuántos días vale el estimado?", "How many days is the estimate valid?") }
  var onReceipt: String { w("Al recibirla", "On receipt") }
  func inDays(_ n: Int) -> String { w("En \(n) días", "In \(n) days") }
  func days(_ n: Int) -> String { w("\(n) días", "\(n) days") }
  var qReminders: String { w("¿Cada cuánto mandamos recordatorios si no pagan?", "How often should we send reminders if they don't pay?") }
  var never: String { w("Nunca", "Never") }
  func everyDays(_ n: Int) -> String { w("Cada \(n) días", "Every \(n) days") }
  var remindersHint: String { w("Empiezan el día que vence y paran cuando la marques pagada.", "They start on the due date and stop when you mark it paid.") }
  var qState: String { w("¿En qué estado trabajas?", "Which state do you work in?") }
  var chooseState: String { w("Escoge un estado", "Choose a state") }
  var noState: String { w("Ninguno", "None") }
  var qTax: String { w("¿Vas a cobrar impuestos?", "Are you charging sales tax?") }
  var yes: String { w("Sí", "Yes") }
  var no: String { w("No", "No") }
  var taxRate: String { w("Tasa de impuesto (%)", "Tax rate (%)") }
  var taxHint: String { w("Escribe la tasa que te corresponde. Si no la sabes, pregúntale a tu contador.", "Enter the rate that applies to you. If you're not sure, ask your accountant.") }
  var qLate: String { w("¿Cobras recargo por pago tardío?", "Do you charge a late fee?") }
  var lateNone: String { w("No", "No") }
  var lateFlat: String { w("Cantidad fija", "Flat amount") }
  var latePercent: String { w("Porcentaje al mes", "Percent per month") }
  var lateAmount: String { w("Cantidad ($)", "Amount ($)") }
  var latePercentLabel: String { w("Porcentaje mensual (%)", "Monthly percent (%)") }
  var graceDays: String { w("Días de gracia después del vencimiento", "Grace days after the due date") }
  var lateHint: String { w("Cada estado tiene límites para recargos. Confírmalo con tu contador o abogado.", "States limit late fees. Check with your accountant or lawyer.") }
  var qPay: String { w("¿Cómo quieres que te paguen?", "How do you want to get paid?") }
  var payZelle: String { "Zelle" }
  var payVenmo: String { "Venmo" }
  var payCheck: String { w("Cheque", "Check") }
  var payBank: String { w("Depósito, ACH o transferencia (wire)", "Deposit, ACH or wire transfer") }
  var payCash: String { w("Efectivo", "Cash") }
  var payCard: String { w("Tarjeta de crédito (enlace de pago)", "Credit card (payment link)") }
  var payOther: String { w("Otro", "Other") }
  var zelleHandle: String { w("Correo o teléfono de Zelle", "Zelle email or phone") }
  var venmoHandle: String { w("Tu usuario de Venmo (@…)", "Your Venmo username (@…)") }
  var payableTo: String { w("A nombre de", "Payable to") }
  var bankDetails: String { w("Banco, número de ruta y de cuenta", "Bank, routing and account number") }
  var cardLink: String { w("Enlace de pago (Square, Stripe, etc.)", "Payment link (Square, Stripe, etc.)") }
  var otherText: String { w("Instrucciones", "Instructions") }
  var docLang: String { w("Idioma del documento", "Document language") }
  var notes: String { w("Notas (opcional)", "Notes (optional)") }
  var notesShort: String { w("Notas", "Notes") }
  var rememberHint: String { w("Guardamos tus respuestas para la próxima vez.", "We save your answers for next time.") }
  var business: String { w("Tu negocio", "Your business") }
  var businessName: String { w("Nombre de tu empresa", "Business name") }
  var yourName: String { w("Tu nombre", "Your name") }
  var yourPhone: String { w("Tu teléfono", "Your phone") }
  var yourEmail: String { w("Tu correo", "Your email") }
  var yourAddress: String { w("Dirección", "Address") }
}
