export type Lang = "es" | "en";
export type DocKind = "invoice" | "estimate";
export type DocStatus = "draft" | "sent" | "paid" | "void" | "accepted";

/**
 * Where a price came from. "said": the owner said it (checked against what was heard).
 * "catalog": a price he charged before. "suggested": the estimator's guess, which he must confirm.
 * "typed": he typed or changed it himself.
 */
export type PriceSource = "said" | "catalog" | "suggested" | "typed";

export interface LineItem {
  /** The service named the way a contractor's office writes it: "Interior Wall Painting". */
  description: string;
  /** One or two sentences under the title, in professional wording, saying what the work was. */
  detail?: string;
  quantity: number;
  unitPriceCents: number;
  source: PriceSource;
  /** Why the estimator picked this price (only for suggested prices). */
  basis?: string;
}

export type LateFee =
  | { type: "none" }
  | { type: "flat"; amountCents: number; graceDays: number }
  | { type: "percent"; percent: number; graceDays: number };

export type LegalEntity = "llc" | "corp" | "sole" | "none";

export interface PaymentMethods {
  check?: { enabled: boolean; payableTo: string };
  zelle?: { enabled: boolean; handle: string };
  venmo?: { enabled: boolean; handle: string };
  bank?: { enabled: boolean; details: string };
  cash?: { enabled: boolean };
  card?: { enabled: boolean; link: string };
  other?: { enabled: boolean; text: string };
}

export interface Business {
  name: string;
  ownerName: string;
  address: string;
  phone: string;
  email: string;
  website: string;
}

export interface Customer {
  name: string;
  company: string;
  email: string;
  phone: string;
}

export interface Settings extends Business {
  hasLogo: boolean;
  lang: Lang;
  state: string;
  taxEnabled: boolean;
  taxRate: number;
  dueDays: number;
  reminderDays: number;
  lateFee: LateFee;
  paymentMethods: PaymentMethods;
  onboarded: boolean;
  /** ISO country code (lib/voice.ts COUNTRIES): the Spanish the app listens for and speaks in. */
  country: string;
  voiceOn: boolean;
  /** Which of the country's two Azure voices: a woman's or a man's. */
  voiceGender: "female" | "male";
  /** An Azure voice from lib/voice.ts VOICE_CHOICES; "" is the country's default. */
  voiceName: string;
  /** Their trade (lib/waitlist.ts TRADES), from the setup questions; "" until answered. */
  trade: string;
  /** Asked in setup: how the business is registered, and whether it has an EIN. null = not asked yet. */
  legalEntity?: LegalEntity | null;
  hasEin?: boolean | null;
  /** Online payments: the business's Stripe account and whether it can take payments yet. */
  stripeAccountId: string;
  stripeReady: boolean;
  stripeDetailsSubmitted: boolean;
  /** The owner's pricing rules for proposals, in percent: markup on cost, contingency on the price. */
  markupPercent: number;
  contingencyPercent: number;
  /** What a customer covers for paying online, by method: basis points, and a cap in cents for ACH (0 = no cap). */
  achFeeBps: number;
  achFeeCapCents: number;
  cardFeeBps: number;
  /** Whether the business's Stripe account can take bank (ACH) payments; the option is hidden otherwise. */
  stripeAchEnabled: boolean;
}

export interface Doc {
  id: string;
  accountId: string;
  kind: DocKind;
  number: string;
  status: DocStatus;
  customer: Customer;
  business: Business;
  lang: Lang;
  items: LineItem[];
  state: string;
  taxRate: number;
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
  issueDate: string;
  dueDate: string;
  reminderDays: number;
  lateFee: LateFee;
  paymentMethods: PaymentMethods;
  notes: string;
  /** Where the work is done, one line. Not the client's own address; "" when nobody gave one. */
  jobAddress: string;
  publicToken: string;
  sentAt: string | null;
  /** The client's page: first and last time someone outside the business opened it, and how many visits. */
  viewedAt?: string | null;
  lastViewedAt?: string | null;
  viewCount?: number;
  paidAt: string | null;
  lastReminderAt: string | null;
  reminderCount: number;
  createdAt: string;
  /** An estimate the customer accepted from their link: when, and the name they typed. */
  acceptedAt: string | null;
  acceptedBy: string;
  /** "online" when paid through Loro's Pagar button, "manual" when the owner marked it paid. */
  paidVia: "online" | "manual" | null;
  paidAmountCents: number | null;
  /** How the customer chose to pay online, and the method fee they covered on top of the invoice. */
  payMethod: "card" | "ach" | null;
  payMethodFeeCents: number;
  /** Waiting to be sent: when (an instant, UTC) and how. Both null when nothing is scheduled. */
  scheduledSendAt: string | null;
  scheduledChannel: SendChannel | null;
  /** The owner's switch for automatic follow-ups on this document, and what was already sent. */
  followUpsOn: boolean;
  followUpsSent: FollowUpSent[];
}

export type SendChannel = "email" | "sms" | "whatsapp";

/** Why Loro writes to a client on its own (lib/reminders.ts). */
export type FollowUpKind = "unopened" | "due_soon" | "due" | "overdue" | "expiring";
export interface FollowUpSent {
  kind: FollowUpKind;
  /** The UTC day it went out, YYYY-MM-DD. */
  on: string;
}

export const REMINDER_CHOICES = [0, 3, 7, 14, 30] as const;
