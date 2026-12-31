"use client";

import { useEffect, useRef, useState } from "react";
import { errorText } from "@/lib/error-text";
import { MAX_LINES_PER_REQUEST, PRICE_UNITS, priceKey, unitLabel, type PriceItem, type PriceLine, type PriceStarter, type PriceUnit } from "@/lib/my-prices";
import { formatMoney, parseMoney } from "@/lib/money";
import { aiSetupMessage, blockMessage } from "@/lib/plans";
import { guideMid, guideRange, guideWarning, ownPriceText, type Guide, type OwnPrice } from "@/lib/price-guide";
import type { Lang } from "@/lib/types";
import { isTrade, tradeList, tradeName } from "@/lib/waitlist";

const L = (lang: Lang, es: string, en: string) => (lang === "es" ? es : en);

/** One line on screen. `id` once it's saved; `was` is how it was saved, to know what changed. */
interface Row {
  key: string;
  id?: string;
  description: string;
  unit: PriceUnit;
  price: string;
  trade: string;
  was?: string;
  /** Loro read it from his words: shown first, marked, until he saves it. */
  heard?: boolean;
}

/** Loro's guide for one line: asked for, none to give, or the range (for the job and unit it was asked about). */
type GuideView = { at: "busy" } | { at: "none"; of: string } | { at: "ok"; of: string; guide: Guide; yours: OwnPrice | null };
const guideKey = (r: Pick<Row, "description" | "unit">): string => `${r.description.trim().toLowerCase()}|${r.unit}`;
/** How many lines one question to Loro carries. */
const GUIDES_AT_ONCE = 12;

/** Where Loro's lines wait to be checked; never a trade. */
const HEARD = "~heard";

const dollars = (cents: number): string => (cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2));
const stamp = (r: Pick<Row, "description" | "unit" | "price">): string => `${r.description.trim()}|${r.unit}|${parseMoney(r.price) ?? r.price.trim()}`;
const centsOf = (r: Row): number | null => {
  const cents = parseMoney(r.price);
  return cents !== null && cents >= 1 ? cents : null;
};
const complete = (r: Row): boolean => r.description.trim().length > 0 && centsOf(r) !== null;
const changed = (r: Row): boolean => !r.id || r.was !== stamp(r);

/** A job's name can be long ("Acabado de drywall (tape y mud)"): its box grows to show all of it instead of cutting it. */
function fitHeight(el: HTMLTextAreaElement | null) {
  if (!el) return;
  el.style.height = "auto";
  // Not on screen yet (nothing to measure): leave it at its normal height.
  if (el.scrollHeight > 0) el.style.height = `${el.scrollHeight + 2}px`;
}

let nextKey = 0;
const newKey = (): string => `n${++nextKey}`;

function savedRow(i: PriceItem): Row {
  const row: Row = { key: i.id, id: i.id, description: i.description, unit: i.unit, price: dollars(i.unitPriceCents), trade: i.trade };
  return { ...row, was: stamp(row) };
}
const starterRow = (s: PriceStarter): Row => ({ key: `s:${s.key}`, description: s.description, unit: s.unit, price: "", trade: s.trade });

/**
 * "Mis precios": what he charges, one line per job with its unit. Loro uses these prices when he
 * doesn't say one. He fills in the common jobs of his trades, adds his own, or says them all at
 * once ("Dile a Loro tus precios") and checks what Loro read before saving. `compact` is the same
 * list inside the first-time questions, with Saltar / Siguiente instead of Guardar.
 */
export function MyPrices(props: {
  lang: Lang;
  /** Left out in the first-time questions: the list is fetched then, because his trades were only just saved. */
  items?: PriceItem[];
  starters?: PriceStarter[];
  /** His trades as saved ("painting,drywall"): the order of the groups. */
  trades?: string;
  canEdit?: boolean;
  aiReady: boolean;
  compact?: boolean;
  onDone?: () => void;
}) {
  const { lang, compact = false, canEdit = true, aiReady, onDone, trades = "" } = props;
  const [rows, setRows] = useState<Row[]>(() => [...(props.items ?? []).map(savedRow), ...(props.starters ?? []).map(starterRow)]);
  // The order of the groups: his trades as he picked them, then the general jobs.
  const [order, setOrder] = useState<string[]>(() => groupOrder(trades, props.starters ?? [], props.items ?? []));
  const [loading, setLoading] = useState(props.items === undefined);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ kind: "ok" | "bad"; text: string } | null>(null);
  const [text, setText] = useState("");
  const [reading, setReading] = useState(false);
  const [tellNote, setTellNote] = useState<{ kind: "ok" | "bad"; text: string } | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const fetched = useRef(false);
  const [guides, setGuides] = useState<Record<string, GuideView>>({});
  const [guideState, setGuideState] = useState("");
  const [guideNote, setGuideNote] = useState("");

  useEffect(() => {
    if (props.items !== undefined || fetched.current) return;
    fetched.current = true;
    void (async () => {
      const res = await fetch("/api/my-prices", { cache: "no-store" }).catch(() => null);
      const json = res?.ok ? ((await res.json().catch(() => null)) as { items?: PriceItem[]; starters?: PriceStarter[] } | null) : null;
      if (json) {
        setRows([...(json.items ?? []).map(savedRow), ...(json.starters ?? []).map(starterRow)]);
        setOrder(groupOrder(trades, json.starters ?? [], json.items ?? []));
      } else setNote({ kind: "bad", text: L(lang, "No se pudo cargar tu lista. La puedes llenar después en Precios.", "Couldn't load your list. You can fill it in later under Prices.") });
      setLoading(false);
    })();
  }, [props.items, lang, trades]);

  const edit = (key: string, change: Partial<Row>) => setRows((all) => all.map((r) => (r.key === key ? { ...r, ...change } : r)));
  const add = (trade: string) => setRows((all) => [...all, { key: newKey(), description: "", unit: "job", price: "", trade }]);

  async function remove(row: Row) {
    if (!row.id) return setRows((all) => all.filter((r) => r.key !== row.key));
    if (!confirm(L(lang, `¿Quitar «${row.description}» de tu lista?`, `Remove “${row.description}” from your list?`))) return;
    setBusy(true);
    const res = await fetch(`/api/my-prices/${row.id}`, { method: "DELETE" }).catch(() => null);
    setBusy(false);
    // Already gone (removed on another phone) is as good as removed.
    if (res?.ok || res?.status === 404) setRows((all) => all.filter((r) => r.key !== row.key));
    else setNote({ kind: "bad", text: L(lang, "No se pudo quitar. Intenta otra vez.", "Couldn't remove it. Try again.") });
  }

  /** Sends the complete lines that are new or changed. True when everything that could be saved was. */
  async function save(): Promise<boolean> {
    setNote(null);
    const half = rows.find((r) => r.price.trim() !== "" && !complete(r));
    if (half) {
      setNote({
        kind: "bad",
        text: half.description.trim()
          ? L(lang, `Revisa el precio de «${half.description.trim()}»: solo números, por ejemplo 65 o 3.50.`, `Check the price of “${half.description.trim()}”: numbers only, for example 65 or 3.50.`)
          : L(lang, "Hay un precio sin nombre de trabajo. Escribe qué trabajo es.", "There's a price with no job name. Type which job it is."),
      });
      return false;
    }
    const send = rows.filter((r) => complete(r) && changed(r));
    if (!send.length) {
      if (!compact) setNote({ kind: "ok", text: L(lang, "No hay precios nuevos que guardar. Pon un precio y toca Guardar.", "No new prices to save. Fill in a price and tap Save.") });
      return true;
    }
    const twice = send.find((r, i) => send.findIndex((x) => priceKey(x) === priceKey(r)) !== i);
    if (twice) {
      setNote({ kind: "bad", text: L(lang, `«${twice.description.trim()}» está dos veces con la misma unidad.`, `“${twice.description.trim()}” is here twice with the same unit.`) });
      return false;
    }
    setBusy(true);
    let items: PriceItem[] | null = null;
    let problem = "";
    for (let i = 0; i < send.length && !problem; i += MAX_LINES_PER_REQUEST) {
      const lines: PriceLine[] = send.slice(i, i + MAX_LINES_PER_REQUEST).map((r) => ({
        ...(r.id ? { id: r.id } : {}), description: r.description.trim(), unit: r.unit, unitPriceCents: centsOf(r)!,
        ...(r.id ? {} : { trade: isTrade(r.trade) ? r.trade : "" }),
      }));
      const res = await fetch("/api/my-prices", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items: lines }) }).catch(() => null);
      const json = res ? ((await res.json().catch(() => ({}))) as { items?: PriceItem[]; error?: string; errors?: string[] }) : {};
      if (res?.ok && json.items) items = json.items;
      else if (json.errors?.length) problem = [...new Set(json.errors.map((e) => errorText(e, lang)))].join(" ");
      else if (json.error === "owner_only") problem = L(lang, "Solo el dueño del negocio puede cambiar los precios.", "Only the business owner can change the prices.");
      else problem = L(lang, "No se pudo guardar. Intenta otra vez.", "Couldn't save. Try again.");
    }
    setBusy(false);
    if (items) {
      // What the server has now, then the lines still waiting for a price.
      const saved = items;
      const have = new Set(saved.map(priceKey));
      setRows((all) => [...saved.map(savedRow), ...all.filter((r) => !r.id && !complete(r) && !have.has(priceKey(r)))]);
      setOrder((o) => [...o, ...saved.map((i) => i.trade).filter((t) => !o.includes(t))].filter((t, i, a) => a.indexOf(t) === i));
    }
    if (problem) {
      setNote({ kind: "bad", text: problem });
      return false;
    }
    setNote({ kind: "ok", text: send.length === 1 ? L(lang, "Guardado: 1 precio.", "Saved: 1 price.") : L(lang, `Guardados: ${send.length} precios.`, `Saved: ${send.length} prices.`) });
    return true;
  }

  /**
   * "¿Cuánto cobrar?": Loro's typical range for these lines, up to twelve in one question. It only
   * guides: nothing is filled in or saved until he types a price or taps one of the amounts.
   */
  async function askGuide(want: Row[]) {
    const ask = want.filter((r) => r.description.trim().length >= 3 && guides[r.key]?.at !== "busy").slice(0, GUIDES_AT_ONCE);
    if (!ask.length) return;
    setGuideNote("");
    setGuides((g) => ({ ...g, ...Object.fromEntries(ask.map((r) => [r.key, { at: "busy" } as GuideView])) }));
    const res = await fetch("/api/prices/guide", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items: ask.map((r) => ({ description: r.description.trim(), unit: r.unit })) }) }).catch(() => null);
    const json = res ? ((await res.json().catch(() => ({}))) as { guides?: (Guide | null)[]; yours?: (OwnPrice | null)[]; state?: string; error?: string }) : {};
    if (!res?.ok || !json.guides) {
      setGuides((g) => Object.fromEntries(Object.entries(g).filter(([k]) => !ask.some((r) => r.key === k))));
      return setGuideNote((res?.status === 402 ? blockMessage(json.error, lang) : aiSetupMessage(json.error, lang))
        ?? L(lang, "Loro no pudo dar la guía esta vez. Intenta otra vez.", "Loro couldn't give the guide this time. Try again."));
    }
    setGuideState(json.state ?? "");
    const found = json.guides, yours = json.yours ?? [];
    setGuides((g) => ({
      ...g,
      ...Object.fromEntries(ask.map((r, i): [string, GuideView] => [r.key, found[i] ? { at: "ok", of: guideKey(r), guide: found[i]!, yours: yours[i] ?? null } : { at: "none", of: guideKey(r) }])),
    }));
  }

  /** "Leer": Loro reads the prices in his words into lines, which wait unsaved for him to check. */
  async function read() {
    if (text.trim().length < 3 || reading) return;
    setReading(true);
    setTellNote(null);
    const res = await fetch("/api/my-prices/parse", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) }).catch(() => null);
    const json = res ? ((await res.json().catch(() => ({}))) as { items?: { description: string; unit: PriceUnit; unitPriceCents: number }[]; error?: string }) : {};
    setReading(false);
    if (!res?.ok || !json.items) {
      const bad = res?.status === 402 ? blockMessage(json.error, lang)
        : res?.status === 422 ? L(lang, "No encontré precios ahí. Dímelo con el trabajo y lo que cobras: «65 la hora, 3 el pie de pintura interior».", "I didn't find prices in that. Say the job and what you charge: “65 an hour, 3 a foot for interior painting”.")
        : aiSetupMessage(json.error, lang);
      return setTellNote({ kind: "bad", text: bad ?? L(lang, "Loro no pudo leerlo. Intenta otra vez, o escribe los precios en la lista.", "Loro couldn't read it. Try again, or type the prices into the list.") });
    }
    const found = json.items;
    setRows((all) => {
      const next = [...all];
      for (const f of found) {
        const at = next.findIndex((r) => priceKey(r) === priceKey(f));
        // A job that's already on the list (saved, or one of the suggested ones) gets the price he said.
        if (at >= 0) next[at] = { ...next[at], price: dollars(f.unitPriceCents), heard: true };
        else next.push({ key: newKey(), description: f.description, unit: f.unit, price: dollars(f.unitPriceCents), trade: "", heard: true });
      }
      return next;
    });
    setText("");
    setTellNote({
      kind: "ok",
      text: found.length === 1
        ? L(lang, `Leí 1 precio. Revísalo abajo y toca ${compact ? "Siguiente" : "Guardar"}.`, `I read 1 price. Check it below and tap ${compact ? "Next" : "Save"}.`)
        : L(lang, `Leí ${found.length} precios. Revísalos abajo y toca ${compact ? "Siguiente" : "Guardar"}.`, `I read ${found.length} prices. Check them below and tap ${compact ? "Next" : "Save"}.`),
    });
    list.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  const groupOf = (r: Row): string => (r.heard && !r.id && r.key.startsWith("n") ? HEARD : isTrade(r.trade) ? r.trade : "");
  const groups = [HEARD, ...order, ...rows.map(groupOf).filter((g) => g !== HEARD && !order.includes(g))]
    .filter((g, i, a) => a.indexOf(g) === i)
    .map((g) => ({ id: g, rows: rows.filter((r) => groupOf(r) === g) }))
    .filter((g) => g.id !== HEARD || g.rows.length > 0);
  const groupName = (g: string): string =>
    g === HEARD ? L(lang, "Lo que leí: revísalo", "What I read: check it") : isTrade(g) ? tradeName(g, lang) : L(lang, "General", "General");
  const unitChoices = PRICE_UNITS.map((u) => <option key={u} value={u}>{unitLabel(u, lang)}</option>);

  if (!canEdit) {
    const saved = rows.filter((r) => r.id);
    return (
      <section className="card" data-testid="my-prices">
        {saved.length ? (
          <ul className="mp-read">
            {saved.map((r) => (
              <li key={r.key} data-testid="price-row"><span className="grow">{r.description}</span><strong>{formatMoney(centsOf(r) ?? 0, lang)}</strong> <span className="muted">{unitLabel(r.unit, lang)}</span></li>
            ))}
          </ul>
        ) : <p className="muted" style={{ margin: 0 }}>{L(lang, "Todavía no hay precios en la lista.", "No prices on the list yet.")}</p>}
        <p className="muted small" style={{ margin: "10px 0 0" }}>{L(lang, "Solo el dueño del negocio puede cambiar los precios.", "Only the business owner can change the prices.")}</p>
      </section>
    );
  }

  const example = L(lang, "«Cobro 3 dólares el pie de pintura interior, 65 la hora y 450 por cuarto»", "“I charge 3 dollars a foot for interior painting, 65 an hour and 450 a room”");
  const tell = aiReady ? (
    <div className="card mp-tell" data-testid="tell-loro">
      <h3>{L(lang, "Dile a Loro tus precios", "Tell Loro your prices")}</h3>
      <p className="muted small">
        {L(lang, "Escríbelo, o díctalo con el micrófono del teclado.", "Type it, or dictate it with the keyboard's microphone.")}
        {/* In the first-time questions the example sits inside the box, to leave room for the list. */}
        {!compact && ` ${L(lang, "Por ejemplo:", "For example:")} ${example}.`}
      </p>
      <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} rows={compact ? 2 : 3} placeholder={compact ? example : undefined}
        aria-label={L(lang, "Tus precios, con tus palabras", "Your prices, in your own words")} data-testid="tell-text" />
      {tellNote && <p className={`note ${tellNote.kind === "bad" ? "bad" : ""}`} role="status">{tellNote.text}</p>}
      <div className="mp-foot">
        <button type="button" className="btn" onClick={read} disabled={reading || text.trim().length < 3} aria-busy={reading || undefined} data-testid="tell-read">{reading ? L(lang, "Leyendo…", "Reading…") : L(lang, "Leer", "Read")}</button>
      </div>
    </div>
  ) : compact ? null : (
    <p className="note" data-testid="tell-loro-off">{aiSetupMessage("ai_setup", lang)} {L(lang, "Escribe tus precios en la lista.", "Type your prices into the list.")}</p>
  );

  return (
    <section className={`mp${compact ? " compact" : ""}`} data-testid="my-prices">
      {tell}
      <div className="card mp-list" ref={list}>
        {loading && <p className="muted" style={{ margin: 0 }}>{L(lang, "Cargando tus precios…", "Loading your prices…")}</p>}
        {groups.map((g) => (
          <div key={g.id} className="mp-group" data-testid="price-group" data-group={g.id === HEARD ? "heard" : g.id || "general"}>
            <div className="mp-head">
              <h3>{groupName(g.id)}</h3>
              {aiReady && g.rows.some((r) => r.description.trim().length >= 3) && (
                <button type="button" className="btn mp-guide-all" data-testid="guide-group"
                  onClick={() => void askGuide([...g.rows.filter((r) => !guides[r.key] && !r.price.trim()), ...g.rows.filter((r) => !guides[r.key] && r.price.trim())])}
                  disabled={g.rows.some((r) => guides[r.key]?.at === "busy") || g.rows.every((r) => guides[r.key] || r.description.trim().length < 3)}
                  aria-busy={g.rows.some((r) => guides[r.key]?.at === "busy") || undefined}>
                  ✦ {L(lang, "Guía de precios de Loro", "Loro's price guide")}
                </button>
              )}
            </div>
            {g.rows.map((r) => {
              const name = r.description.trim() || L(lang, "precio nuevo", "new price");
              // A guide belongs to the job and unit it was asked about: change either and it's gone.
              const seen = guides[r.key];
              const view = seen && (seen.at === "busy" || seen.of === guideKey(r)) ? seen : undefined;
              const cents = centsOf(r);
              const warn = view?.at === "ok" && cents !== null ? guideWarning(cents, view.guide, lang) : "";
              return (
                <div key={r.key} className={`mp-row${r.heard ? " heard" : ""}`} data-testid="price-row" data-job={r.description.trim()} data-saved={r.id && !changed(r) ? "yes" : "no"}>
                  <textarea className="mp-desc" rows={1} ref={fitHeight} value={r.description} maxLength={120}
                    onChange={(e) => { edit(r.key, { description: e.target.value.replace(/\s*\n\s*/g, " ") }); fitHeight(e.target); }}
                    placeholder={L(lang, "Trabajo: Pintura de cerca", "Job: Fence painting")} aria-label={L(lang, "Trabajo", "Job")} />
                  <button type="button" className="btn ghost mp-x" onClick={() => remove(r)} disabled={busy} aria-label={L(lang, `Quitar ${name}`, `Remove ${name}`)}>×</button>
                  <div className="mp-price">
                    <span aria-hidden="true">$</span>
                    <input value={r.price} onChange={(e) => edit(r.key, { price: e.target.value.replace(/[^0-9.,]/g, "") })} inputMode="decimal" placeholder="0"
                      aria-label={L(lang, `Precio de ${name}`, `Price of ${name}`)} />
                  </div>
                  <select className="mp-unit" value={r.unit} onChange={(e) => edit(r.key, { unit: e.target.value as PriceUnit })} aria-label={L(lang, `Unidad de ${name}`, `Unit of ${name}`)}>
                    {unitChoices}
                  </select>
                  {view && (
                    <div className="mp-guide" data-testid="price-guide">
                      {view.at === "busy" ? (
                        <span className="muted small">{L(lang, "Loro está viendo qué se cobra…", "Loro is checking what's typical…")}</span>
                      ) : view.at === "none" ? (
                        <span className="muted small">{L(lang, "Loro no tiene una guía para este trabajo con esta unidad.", "Loro has no guide for this job with this unit.")}</span>
                      ) : (
                        <>
                          <span className="small"><b>✦ {L(lang, "Lo típico", "Typical")}: {guideRange(view.guide, r.unit, guideState, lang)}.</b> {view.guide.note}{view.yours?.from === "past" ? ` ${ownPriceText(view.yours, lang)}` : ""}</span>
                          <span className="mp-use">
                            {[view.guide.lowCents, guideMid(view.guide), view.guide.highCents].filter((c, i, a) => a.indexOf(c) === i).map((c) => (
                              <button type="button" className="chip" key={c} aria-pressed={cents === c} onClick={() => edit(r.key, { price: dollars(c) })}
                                aria-label={L(lang, `Usar ${formatMoney(c, lang)} para ${name}`, `Use ${formatMoney(c, lang)} for ${name}`)}>{formatMoney(c, lang).replace(/[.,]00(?=\D*$)/, "")}</button>
                            ))}
                          </span>
                          {warn && <span className="small mp-warn" role="status">{warn}</span>}
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
            {g.id !== HEARD && (
              <button type="button" className="btn ghost mp-add" onClick={() => add(g.id)} data-testid="price-add"
                aria-label={L(lang, `Agregar un precio en ${groupName(g.id)}`, `Add a price under ${groupName(g.id)}`)}>
                + {L(lang, "Agregar un precio", "Add a price")}
              </button>
            )}
          </div>
        ))}
        {guideNote && <p className="note bad" role="status" data-testid="guide-note">{guideNote}</p>}
        {aiReady && Object.values(guides).some((v) => v.at === "ok") && (
          <p className="muted small" data-testid="guide-caution">{L(lang, "La guía es lo que se cobra normalmente por un trabajo así, según Loro. No es una cotización: tu precio lo decides tú.", "The guide is what's normally charged for a job like this, according to Loro. It isn't a quote: you decide your price.")}</p>
        )}
        {note && <p className={`note ${note.kind === "bad" ? "bad" : ""}`} role="status" data-testid="price-note">{note.text}</p>}
        {!compact && (
          <div className="mp-foot">
            <button type="button" className="btn secondary" onClick={() => void save()} disabled={busy || loading} aria-busy={busy || undefined} data-testid="price-save">{L(lang, "Guardar", "Save")}</button>
          </div>
        )}
      </div>
      {compact && (
        <div className="setup-actions">
          <button type="button" className="btn ghost" onClick={() => onDone?.()} disabled={busy}>{L(lang, "Saltar", "Skip")}</button>
          <button type="button" className="btn primary" onClick={async () => { if (await save()) onDone?.(); }} disabled={busy || loading} aria-busy={busy || undefined}>{L(lang, "Siguiente", "Next")}</button>
        </div>
      )}
    </section>
  );
}

/** His trades in the order he picked them, then any other trade in his list, then the general jobs. */
function groupOrder(tradesCsv: string, starters: PriceStarter[], items: PriceItem[]): string[] {
  const trades: string[] = [...tradeList(tradesCsv), ...[...starters, ...items].map((x) => x.trade).filter(isTrade)];
  return [...trades.filter((t, i) => trades.indexOf(t) === i), ""];
}
