import { sql } from "./db";
import { isPriceId, isPriceUnit, MAX_PRICES, TOO_MANY_PRICES, type PriceItem, type PriceLine } from "./my-prices";

// His price list in the database. Every function takes the account id first and never reads or
// changes another account's lines.

type Row = Record<string, unknown>;

const toItem = (r: Row): PriceItem => ({
  id: String(r.id),
  description: String(r.description),
  unit: isPriceUnit(r.unit) ? r.unit : "job",
  unitPriceCents: Number(r.unit_price_cents),
  trade: String(r.trade ?? ""),
});

/** His list, by trade and then by description. */
export async function listPrices(acct: string): Promise<PriceItem[]> {
  const rows = await sql()`select * from price_items where account_id = ${acct} order by trade, lower(description), unit`;
  return rows.map(toItem);
}

/** Thrown inside the save to undo all of it; the message is what he's told. */
class Refused extends Error {}

/**
 * Saves lines into his list and returns the whole list. A line with an id changes that line, when
 * it's his; a line without one (or with an id that isn't his any more) is added, or replaces the
 * price of the line with the same job and unit. Nothing else in the list is touched and nothing is
 * removed. All of it or none: a list that would pass 200 lines, or a line renamed onto another
 * one, saves nothing and says why.
 */
export async function savePrices(acct: string, lines: PriceLine[]): Promise<{ ok: true; items: PriceItem[] } | { ok: false; errors: string[] }> {
  try {
    await sql().begin(async (tx) => {
      for (const [i, line] of lines.entries()) {
        if (line.id) {
          const [twin] = await tx`select id from price_items
            where account_id = ${acct} and lower(description) = lower(${line.description}) and unit = ${line.unit} and id <> ${line.id}`;
          const [mine] = await tx`select id from price_items where account_id = ${acct} and id = ${line.id}`;
          if (mine) {
            if (twin) throw new Refused(`items.${i}.description: "${line.description}" is already in your list with that unit.`);
            await tx`update price_items set description = ${line.description}, unit = ${line.unit}, unit_price_cents = ${line.unitPriceCents},
              trade = coalesce(${line.trade ?? null}::text, trade), updated_at = now() where account_id = ${acct} and id = ${line.id}`;
            continue;
          }
        }
        await tx`insert into price_items (account_id, description, unit, unit_price_cents, trade)
          values (${acct}, ${line.description}, ${line.unit}, ${line.unitPriceCents}, ${line.trade ?? ""})
          on conflict (account_id, lower(description), unit) do update set description = excluded.description,
            unit_price_cents = excluded.unit_price_cents, trade = coalesce(${line.trade ?? null}::text, price_items.trade), updated_at = now()`;
      }
      const [count] = await tx`select count(*)::int as n from price_items where account_id = ${acct}`;
      if (Number(count.n) > MAX_PRICES) throw new Refused(TOO_MANY_PRICES);
    });
  } catch (err) {
    if (err instanceof Refused) return { ok: false, errors: [err.message] };
    throw err;
  }
  return { ok: true, items: await listPrices(acct) };
}

/** Removes one line of his list. False when it isn't his (or isn't there). */
export async function deletePrice(acct: string, id: string): Promise<boolean> {
  if (!isPriceId(id)) return false;
  const rows = await sql()`delete from price_items where account_id = ${acct} and id = ${id} returning id`;
  return rows.length === 1;
}
