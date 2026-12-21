// The public demo: a separate deployment (its own database, NEXT_PUBLIC_LORO_DEMO=1) where anyone can
// try Loro with one click. Each visitor gets a private copy of a sample business (lib/demo-seed.ts);
// nothing is ever emailed or texted (lib/deliver.ts), and the AI has a daily cap so the demo can't run
// up a bill. Off everywhere else: every demo route answers 404 when this is false.

export const isDemo = (): boolean => process.env.NEXT_PUBLIC_LORO_DEMO === "1";

/** Demo visitors' sign-ins use this domain, which can't receive mail; it also marks what to clean up. */
export const DEMO_EMAIL_DOMAIN = "demo.loro.invalid";
export const isDemoEmail = (email: string): boolean => email.endsWith(`@${DEMO_EMAIL_DOMAIN}`);

/** AI requests across every demo visitor per UTC day, and per visitor. */
export const DEMO_AI_PER_DAY = Number(process.env.LORO_DEMO_AI_PER_DAY) > 0 ? Number(process.env.LORO_DEMO_AI_PER_DAY) : 60;
export const DEMO_AI_PER_VISITOR = 15;
/** New demo copies per hour, all visitors together; a guard against someone scripting the button. */
export const DEMO_STARTS_PER_HOUR = 120;
/** Demo copies older than this are deleted the next time anyone starts one. */
export const DEMO_KEEP_HOURS = 48;
