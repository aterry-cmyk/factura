import { after } from "next/server";

/**
 * Runs bookkeeping (the console's records) after the response has gone out, so it never slows a
 * person down, and never lets it fail the request: an error goes to the log. Outside a request
 * (a test, a script) there is no "after", so it runs right away and the returned promise waits for it.
 */
export async function later(what: string, run: () => Promise<unknown>): Promise<void> {
  const safe = () => run().then(() => undefined, (err) => console.error(`[${what}]`, err));
  try {
    after(safe);
  } catch {
    await safe();
  }
}
