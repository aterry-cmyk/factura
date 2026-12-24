import type { Lang } from "./types";

// The checks in lib/validate.ts speak English ("field: message"), for the logs and the tests. People
// read them in their own language: this turns each one into plain Spanish (or plain English without
// the field name). Anything unknown comes back as it was, without the field name.

const ES: [RegExp, (m: RegExpExecArray) => string][] = [
  [/^The customer needs a name\.$/, () => "Falta el nombre del cliente."],
  [/^That email doesn't look right\.$/, () => "Ese correo no se ve bien."],
  [/^Use a 10-digit US cell number\.$/, () => "Usa un celular de 10 dígitos."],
  [/^Your business needs a name\.$/, () => "Tu negocio necesita un nombre."],
  [/^Use a 10-digit US phone number\.$/, () => "Usa un teléfono de 10 dígitos."],
  [/^Add at least one item\.$/, () => "Agrega por lo menos un concepto."],
  [/^(\d+) items at most\.$/, (m) => `Máximo ${m[1]} conceptos.`],
  [/^Every item needs a description\.$/, () => "Cada concepto necesita una descripción."],
  [/^Quantity must be more than 0\.$/, () => "La cantidad tiene que ser mayor que 0."],
  [/^The price isn't a valid amount\.$/, () => "Ese precio no es una cantidad válida."],
  [/^Confirm the suggested price for "(.*)"\.$/, (m) => `Confirma el precio sugerido de «${m[1]}».`],
  [/^Enter the late fee amount\.$/, () => "Escribe el monto del cargo por atraso."],
  [/^Grace days must be 0 to 90\.$/, () => "Los días de gracia van de 0 a 90."],
  [/^The monthly percent must be between 0 and 10\.$/, () => "El porcentaje mensual va de 0 a 10."],
  [/^Fill in who checks are payable to\.$/, () => "Escribe a nombre de quién van los cheques."],
  [/^Fill in your Zelle email or phone\.$/, () => "Escribe tu correo o teléfono de Zelle."],
  [/^Fill in your Venmo username\.$/, () => "Escribe tu usuario de Venmo."],
  [/^Fill in your bank details\.$/, () => "Escribe los datos de tu banco."],
  [/^Fill in your payment link\.$/, () => "Escribe tu enlace de pago."],
  [/^Fill in the payment instructions\.$/, () => "Escribe las instrucciones de pago."],
  [/^The payment link must start with https:\/\/$/, () => "El enlace de pago tiene que empezar con https://"],
  [/^Choose at least one way to get paid\.$/, () => "Escoge por lo menos una forma de pago."],
  [/^Pick a state from the list\.$/, () => "Escoge un estado de la lista."],
  [/^Enter a tax rate between 0 and 30%\.$/, () => "El impuesto va de 0 a 30%."],
  [/^Choose when it's due\.$/, () => "Escoge cuándo vence."],
  [/^Choose how often to remind\.$/, () => "Escoge cada cuánto recordar."],
  [/^Pick your trade from the list\.$/, () => "Escoge tu oficio de la lista."],
  [/^Pick the state where you work\.$/, () => "Escoge el estado donde trabajas."],
  [/^The tax rate must be between 0 and 30%\.$/, () => "El impuesto va de 0 a 30%."],
  [/^Pick when invoices are due\.$/, () => "Escoge cuándo vencen las facturas."],
  [/^Pick how often to remind\.$/, () => "Escoge cada cuánto recordar."],
  [/^Pick your country\.$/, () => "Escoge tu país."],
  [/^Pick a voice\.$/, () => "Escoge una voz."],
  [/^Pick a language\.$/, () => "Escoge un idioma."],
  [/^Pick how your business is registered\.$/, () => "Escoge cómo está registrado tu negocio."],
  [/^Say whether you have an EIN\.$/, () => "Dinos si tienes EIN."],
  // "Mis precios" (lib/my-prices.ts).
  [/^Add at least one price\.$/, () => "Agrega por lo menos un precio."],
  [/^(\d+) prices at a time at most\.$/, (m) => `Máximo ${m[1]} precios a la vez.`],
  [/^Every price needs a description\.$/, () => "Cada precio necesita una descripción."],
  [/^Keep the description under 120 characters\.$/, () => "La descripción puede tener hasta 120 letras."],
  [/^Pick a unit from the list\.$/, () => "Escoge una unidad de la lista."],
  [/^The price must be between \$0\.01 and \$1,000,000\.$/, () => "El precio va de $0.01 a $1,000,000."],
  [/^That price isn't in your list\.$/, () => "Ese precio no está en tu lista."],
  [/^Pick a trade from the list\.$/, () => "Escoge un oficio de la lista."],
  [/^"(.*)" is here twice with the same unit\.$/, (m) => `«${m[1]}» está dos veces con la misma unidad.`],
  [/^"(.*)" is already in your list with that unit\.$/, (m) => `«${m[1]}» ya está en tu lista con esa unidad.`],
  [/^Your list can have (\d+) prices at most\.$/, (m) => `Tu lista puede tener hasta ${m[1]} precios.`],
];

export function errorText(error: string, lang: Lang): string {
  const msg = error.replace(/^[\w.]+: /, "");
  if (lang !== "es") return msg;
  for (const [re, say] of ES) {
    const m = re.exec(msg);
    if (m) return say(m);
  }
  return msg;
}
