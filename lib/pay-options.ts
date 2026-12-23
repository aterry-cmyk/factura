import { formatMoney } from "./money";
import type { Doc, Lang, PaymentMethods } from "./types";

// What the client sees under "How to pay": one option per way the business takes money, each with the
// one thing to do (open Venmo with the amount filled in, open the card link, copy the Zelle or bank
// details). Only what the business set up; nothing is invented.

export interface PayOption {
  key: keyof PaymentMethods;
  title: string;
  /** The detail to show (and copy): a Zelle phone/email, bank details, who checks go to. */
  detail: string;
  /** What to do, in a sentence. */
  how: string;
  /** A button that opens something (Venmo, the card page). */
  open?: { label: string; url: string };
  copy?: boolean;
}

const venmoUser = (handle: string) => handle.trim().replace(/^@/, "").replace(/[^A-Za-z0-9_-]/g, "");

export function payOptions(doc: Pick<Doc, "paymentMethods" | "lang" | "number" | "business">, dueCents: number): PayOption[] {
  const p = doc.paymentMethods;
  const es = doc.lang === "es";
  const L = (a: string, b: string) => (es ? a : b);
  const amount = formatMoney(dueCents, doc.lang as Lang);
  const note = `${L("Factura", "Invoice")} ${doc.number}`;
  const out: PayOption[] = [];
  if (p.zelle?.enabled && p.zelle.handle)
    out.push({ key: "zelle", title: "Zelle", detail: p.zelle.handle, copy: true,
      how: L(`Abre la app de tu banco → Zelle, y envía ${amount} a este teléfono o correo. En la nota pon «${note}».`, `Open your bank's app → Zelle and send ${amount} to this phone or email. Put "${note}" in the memo.`) });
  if (p.venmo?.enabled && venmoUser(p.venmo.handle)) {
    const user = venmoUser(p.venmo.handle);
    out.push({ key: "venmo", title: "Venmo", detail: `@${user}`, copy: true,
      how: L(`Toca el botón: Venmo se abre con ${amount} y la nota ya escritos.`, `Tap the button: Venmo opens with ${amount} and the note already filled in.`),
      open: { label: L("Pagar con Venmo", "Pay with Venmo"), url: `https://venmo.com/${encodeURIComponent(user)}?txn=pay&amount=${(dueCents / 100).toFixed(2)}&note=${encodeURIComponent(note)}` } });
  }
  if (p.card?.enabled && /^https:\/\/\S+$/.test(p.card.link))
    out.push({ key: "card", title: L("Tarjeta de crédito o débito", "Credit or debit card"), detail: "",
      how: L(`Paga ${amount} con tarjeta en la página de pago de ${doc.business.name}.`, `Pay ${amount} by card on ${doc.business.name}'s payment page.`),
      open: { label: L("Pagar con tarjeta", "Pay by card"), url: p.card.link } });
  if (p.bank?.enabled && p.bank.details)
    out.push({ key: "bank", title: L("Depósito, ACH o transferencia", "Deposit, ACH or wire"), detail: p.bank.details, copy: true,
      how: L(`Deposita o transfiere ${amount} a esta cuenta. Pon «${note}» como referencia.`, `Deposit or transfer ${amount} to this account. Use "${note}" as the reference.`) });
  if (p.check?.enabled && p.check.payableTo)
    out.push({ key: "check", title: L("Cheque", "Check"), detail: p.check.payableTo,
      how: L(`Haz el cheque por ${amount} a nombre de:`, `Make the check for ${amount} payable to:`) });
  if (p.cash?.enabled)
    out.push({ key: "cash", title: L("Efectivo", "Cash"), detail: "", how: L(`Paga ${amount} en efectivo a ${doc.business.name}.`, `Pay ${amount} in cash to ${doc.business.name}.`) });
  if (p.other?.enabled && p.other.text)
    out.push({ key: "other", title: L("Otra forma", "Another way"), detail: p.other.text, how: "" });
  return out;
}
