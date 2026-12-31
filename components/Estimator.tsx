"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { blockMessage } from "@/lib/plans";
import { PRICED_EXAMPLES, PRICED_LOOK, SPACES, designFor, spaceIds } from "@/lib/estimator/catalog";
import { draftItems, draftNotes, pricedAll, rangeText, totalRange, type EstimatorProduct } from "@/lib/estimator/draft";
import { MAX_ROOMS, applyMeasure, measureNotes, measureUse, parseFeet, roomText, rooms as measuredRooms, totals, type Room, type RoomInput } from "@/lib/estimator/measure";
import { HOME, STORIES, TRADES, choiceKeys, complete, homeBand, tradeIds, weeksFor, weeksText, withDefaults, type Answers, type Home, type Opt, type Question, type Space } from "@/lib/estimator/pricebook";
import { estimatorText } from "@/lib/estimator/text";
import type { Lang, Settings } from "@/lib/types";
import { Creator, type Prefill } from "./Creator";
import { shrinkPhoto } from "./shrinkPhoto";

interface Reading {
  space: Space;
  summary: string;
  observations: string[];
  suggestions: { trade: string; reason: string; priority: "high" | "medium" | "low" }[];
  /** false when Loro couldn't see the space he named in the photos. */
  recognized?: boolean;
  tips?: string[];
}
/** Photos of one job, read together. The first is the main one: the preview is made from it. */
const MAX_PHOTOS = 6;
/** What one request may carry (the host stops at 4.5 MB); the server checks the same. */
const MAX_PHOTOS_CHARS = 3_900_000;
const NEW_ROOM: RoomInput = { name: "", length: "", width: "", height: "" };
type Look = Reading | { error: string } | null;
interface Product extends EstimatorProduct { search: string }

// Line icons, the same weight as the rest of the app.
const ICONS: Record<Space, string> = {
  exterior: "M3 11 12 4l9 7 M5 10v10h14V10 M10 20v-6h4v6",
  kitchen: "M4 4h16v6H4z M4 10v10h16V10 M8 7h.01 M12 7h.01 M9 14h6",
  bathroom: "M4 12h16v3a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z M6 12V6a2 2 0 0 1 4 0 M7 20l-1 2 M17 20l1 2",
  basement: "M3 9 12 3l9 6v12H3z M7 21v-5h10v5 M7 13h10",
  room: "M4 4h16v16H4z M12 4v16 M4 12h16",
};

const toDataUrl = (blob: Blob) =>
  new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = no; r.readAsDataURL(blob); });

async function postJson<T>(url: string, body: unknown): Promise<{ ok: true; data: T } | { ok: false; code: string }> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  if (!res) return { ok: false, code: "" };
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  return res.ok ? { ok: true, data } : { ok: false, code: data.error ?? "" };
}

/** The exact number beside a slider: what he types stands while he types it, then follows the answer. */
function Exact({ value, max, label, onChange }: { value: number; max: number; label: string; onChange: (n: number) => void }) {
  const [text, setText] = useState("");
  const [typing, setTyping] = useState(false);
  return (
    <input className="est-num" type="text" inputMode="numeric" aria-label={label} value={typing ? text : String(value)}
      onFocus={() => { setText(String(value)); setTyping(true); }}
      onBlur={() => setTyping(false)}
      onChange={(e) => { const raw = e.target.value.replace(/\D/g, "").slice(0, 5); setText(raw); if (Number(raw) > 0) onChange(Math.min(max, Number(raw))); }} />
  );
}

/**
 * Where the job is and one to six photos → what Loro sees in all of them and which projects fit → a
 * few questions per project, with the tape's measurements when he has them (and AI example pictures
 * for the quality and material choices) → the look → a preview made from the main photo, with
 * similar products at Home Depot → a price range and time on site → a Loro estimate, every line a
 * suggested price the owner confirms.
 */
export function Estimator({ lang, defaults, ai, images, cloudVoice, model }: { lang: Lang; defaults: Settings; ai: boolean; images: boolean; cloudVoice: boolean; model: string }) {
  const t = estimatorText(lang);
  const [step, setStep] = useState(0);
  const [hint, setHint] = useState<Space | "none" | "">("");
  const [photos, setPhotos] = useState<string[]>([]);
  const photo = photos[0] ?? "";
  const [address, setAddress] = useState("");
  const [meas, setMeas] = useState<Record<string, RoomInput[]>>({});
  const [look, setLook] = useState<Look>(null);
  const [space, setSpace] = useState<Space | "">("");
  const [trades, setTrades] = useState<string[]>([]);
  const [ans, setAns] = useState<Record<string, Answers>>({});
  const [home, setHome] = useState<Home>({ size: "", stories: "2" });
  const [design, setDesign] = useState<Record<string, string>>({});
  const [ex, setEx] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState({ url: "", busy: false, made: 0, error: "" });
  const [prod, setProd] = useState<{ items: Product[] | null; notes: string[]; busy: boolean; error: string }>({ items: null, notes: [], busy: false, error: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [prefill, setPrefill] = useState<Prefill | null>(null);
  const pending = useRef(new Set<string>());
  const top = useRef<HTMLDivElement>(null);

  const withPhoto = hint !== "" && hint !== "none";
  const looks = space ? designFor(space, trades) : [];
  const steps = useMemo(() => {
    const s = ["start", ...(withPhoto ? ["photo", "look"] : ["trades"]), ...trades.map((x) => `q:${x}`)];
    if (withPhoto && photo && images && space && looks.length) s.push("design");
    if (withPhoto && photo && images && space) s.push("preview");
    s.push("result");
    return s;
  }, [withPhoto, trades, photo, images, space, looks.length]);
  const key = steps[Math.min(step, steps.length - 1)];

  // The tape's numbers, and the answers with them in: what is priced and shown from here on.
  const measured = useMemo(() => Object.fromEntries(trades.map((x) => [x, measuredRooms(meas[x] ?? [])])) as Record<string, Room[]>, [trades, meas]);
  const eff = useMemo(() => Object.fromEntries(trades.map((x) => [x, applyMeasure(x, ans[x] ?? {}, measured[x] ?? [])])) as Record<string, Answers>, [trades, ans, measured]);
  const priced = useMemo(() => pricedAll(trades.filter((x) => complete(x, eff[x] ?? {}, home)), eff, home, defaults.state), [trades, eff, home, defaults.state]);
  const pricedKeys = trades.flatMap((x) => choiceKeys(x, eff[x] ?? {}));

  // ---------- example pictures for what's on screen ----------
  const exKeys = useMemo(() => {
    if (!images) return [];
    if (key.startsWith("q:")) {
      const tr = key.slice(2), a = eff[tr] ?? {};
      return TRADES[tr].q.filter((q) => (!q.when || q.when(a)) && q.type === "choice" && PRICED_EXAMPLES[`${tr}.${q.id}`])
        .flatMap((q) => (q as { opts: Opt[] }).opts.filter((o) => PRICED_LOOK[`${tr}.${q.id}.${o.v}`]).map((o) => `t:${tr}.${q.id}.${o.v}`));
    }
    if (key === "design" && space) return looks.flatMap((q) => q.opts.map((o) => `d:${space}.${q.id}.${o.v}`));
    return [];
  }, [key, eff, images, space, looks]);
  useEffect(() => {
    const want = exKeys.filter((k) => !(k in ex) && !pending.current.has(k));
    for (let i = 0; i < want.length; i += 6) {
      const chunk = want.slice(i, i + 6);
      chunk.forEach((k) => pending.current.add(k));
      postJson<{ images: Record<string, string> }>("/api/estimator/examples", { keys: chunk }).then((r) => {
        setEx((prev) => { const next = { ...prev }; for (const k of chunk) next[k] = r.ok ? r.data.images[k] ?? "" : ""; return next; });
        chunk.forEach((k) => pending.current.delete(k));
      });
    }
  }, [exKeys, ex]);

  // ---------- the preview starts itself the first time its step opens ----------
  useEffect(() => {
    if (key === "preview" && !preview.url && !preview.busy && !preview.made && !preview.error) makePreview();
  }, [key]);

  if (prefill) {
    return <Creator lang={lang} defaults={defaults} ai={ai} cloudVoice={cloudVoice} prefill={prefill} />;
  }

  function addTrade(id: string, list = trades) {
    if (!TRADES[id] || list.includes(id)) return list;
    setAns((a) => ({ ...a, [id]: withDefaults(id, a[id]) }));
    return [...list, id];
  }
  function toggleTrade(id: string) {
    setTrades(trades.includes(id) ? trades.filter((x) => x !== id) : addTrade(id));
    setPreview({ url: "", busy: false, made: 0, error: "" });
  }
  function answer(id: string, qid: string, v: string | number, multi = false) {
    setAns((all) => {
      const a = { ...(all[id] ?? {}) };
      if (multi) { const cur = (a[qid] as string[]) ?? []; a[qid] = cur.includes(String(v)) ? cur.filter((x) => x !== v) : [...cur, String(v)]; }
      else a[qid] = v;
      return { ...all, [id]: a };
    });
    if (preview.url) setPreview({ url: "", busy: false, made: 0, error: "" });
  }

  function problem(): string {
    if (key === "start" && !hint) return t.whatFor;
    if (key === "photo" && !photo) return t.needPhoto;
    if ((key === "look" || key === "trades") && !trades.length) return t.pickOne;
    if (key.startsWith("q:") && (meas[key.slice(2)] ?? []).some(badRoom)) return t.badMeasure;
    if (key.startsWith("q:") && !complete(key.slice(2), eff[key.slice(2)] ?? {}, home)) return t.answerAll;
    if (key === "design") { const miss = looks.find((q) => !design[q.id]); if (miss) return t.pickLook(miss.label[lang]); }
    if (key === "preview" && preview.busy) return t.wait;
    return "";
  }

  async function go(d: number) {
    setError("");
    if (d > 0) {
      const p = problem();
      if (p) return setError(p);
      if (key === "photo" && !look) await readPhoto();
    }
    setStep((s) => Math.max(0, Math.min(steps.length - 1, s + d)));
    top.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  const noPreview = { url: "", busy: false, made: 0, error: "" };
  /** Photos in from the camera or the gallery, shrunk before they travel. Whatever changes, Loro reads again. */
  async function addPhotos(input: HTMLInputElement) {
    const files = Array.from(input.files ?? []);
    input.value = "";
    if (!files.length) return;
    setError("");
    const room = MAX_PHOTOS - photos.length;
    if (room <= 0) return setError(t.photosFull(MAX_PHOTOS));
    const added: string[] = [];
    let bad = false;
    for (const file of files.slice(0, room)) {
      try {
        // The main photo keeps more detail (the preview is made from it); the others are for reading.
        const blob = await shrinkPhoto(file, photos.length + added.length === 0 ? 1280 : 1024);
        if (!/^image\/(jpeg|png|webp)$/.test(blob.type)) { bad = true; continue; }
        added.push(await toDataUrl(blob));
      } catch {
        bad = true;
      }
    }
    const next = [...photos, ...added];
    if (next.reduce((n, x) => n + x.length, 0) > MAX_PHOTOS_CHARS) return setError(t.photosBig);
    if (added.length) { setPhotos(next); setLook(null); if (!photos.length) setPreview(noPreview); }
    if (bad) setError(t.photoBad);
    else if (files.length > room) setError(t.photosFull(MAX_PHOTOS));
  }
  function removePhoto(i: number) {
    setError("");
    setPhotos(photos.filter((_, j) => j !== i));
    setLook(null);
    if (i === 0) setPreview(noPreview);
  }
  function makeMain(i: number) {
    if (i === 0) return;
    setPhotos([photos[i], ...photos.filter((_, j) => j !== i)]);
    setPreview(noPreview);
  }

  async function readPhoto() {
    const fallback = (msg: string) => { setLook({ error: msg }); setSpace(hint as Space); };
    if (!ai) return fallback(t.aiOff);
    setBusy(true);
    const r = await postJson<Reading>("/api/estimator/read", { photos, hint });
    setBusy(false);
    if (!r.ok) return fallback(blockMessage(r.code, lang) ?? (r.code === "not_home" ? t.notHome : r.code === "photos_too_big" ? t.photosBig : t.readFailed));
    setLook(r.data);
    setSpace(r.data.space);
    // What he had already picked stays; a new reading only adds its suggestions.
    let list: string[] = trades;
    for (const s of r.data.suggestions) if (s.priority !== "low") list = addTrade(s.trade, list);
    setTrades(list);
  }

  // ---------- measurements ----------
  const badRoom = (r: RoomInput) => [r.length, r.width, r.height].some((v) => v.trim() !== "" && parseFeet(v) === null);
  const setRoom = (id: string, i: number, patch: Partial<RoomInput>) => {
    setError("");
    setMeas((all) => ({ ...all, [id]: (all[id]?.length ? all[id] : [NEW_ROOM]).map((r, j) => (j === i ? { ...r, ...patch } : r)) }));
    if (preview.url) setPreview(noPreview);
  };

  async function makePreview() {
    if (!space) return;
    setPreview((p) => ({ ...p, busy: true, error: "" }));
    setProd({ items: null, notes: [], busy: false, error: "" });
    const r = await postJson<{ url: string }>("/api/estimator/preview", { photo, space, design, priced: pricedKeys });
    if (!r.ok) return setPreview((p) => ({ ...p, busy: false, error: blockMessage(r.code, lang) ?? t.previewFailed }));
    setPreview((p) => ({ url: r.data.url, busy: false, made: p.made + 1, error: "" }));
    if (!ai) return;
    setProd({ items: null, notes: [], busy: true, error: "" });
    const pr = await postJson<{ products: Product[]; notes: string[] }>("/api/estimator/products", { preview: r.data.url, space, design });
    setProd(pr.ok ? { items: pr.data.products, notes: pr.data.notes, busy: false, error: "" } : { items: null, notes: [], busy: false, error: t.productsFailed });
  }

  function makeEstimate() {
    const items = draftItems(priced, lang);
    if (!items.length) return setError(t.pickOne);
    setPrefill({
      kind: "estimate",
      items: items.map(({ description, quantity, unitPriceCents, source, basis }) => ({ description, quantity, unitPriceCents, source, basis })),
      notes: draftNotes(priced.map((p) => p.id), lang, prod.items ?? [], prod.notes, measureNotes(Object.fromEntries(priced.map((p) => [p.id, measured[p.id] ?? []])), lang)),
      jobAddress: address.replace(/\s+/g, " ").trim().slice(0, 300),
      ai: { model, promptVersion: "estimator@2" },
    });
    window.scrollTo({ top: 0 });
  }

  // ---------- pieces ----------
  const chip = (label: string, on: boolean, onClick: () => void, testid?: string) => (
    <button type="button" className="chip big" aria-pressed={on} onClick={onClick} data-testid={testid}>{label}</button>
  );
  const pic = (k: string, label: string, sub: string | undefined, on: boolean, onClick: () => void) => {
    const url = ex[k];
    return (
      <button type="button" key={k} className="est-pic" aria-pressed={on} onClick={onClick}>
        <span className={`est-ph${k in ex ? " done" : ""}`}>
          {url ? <img src={url} alt="" loading="lazy" /> : null}
          <span className="est-tag">{k in ex && !url ? t.noExample : t.example}</span>
        </span>
        <b>{label}</b>
        {sub && <small className="muted">{sub}</small>}
      </button>
    );
  };
  const before = (url: string) => (
    <div className="est-ba">
      <img src={url} alt={t.aiPreview} />
      <div className="est-before" style={{ clipPath: "inset(0 calc(100% - var(--p, 50%)) 0 0)" }}><img src={photo} alt={t.today} /></div>
      <span className="est-tag l">{t.today}</span><span className="est-tag r">{t.aiPreview}</span>
      <input type="range" min={0} max={100} defaultValue={50} aria-label={t.drag}
        onInput={(e) => (e.currentTarget.parentElement as HTMLElement).style.setProperty("--p", `${e.currentTarget.value}%`)} />
    </div>
  );
  const productsBox = () => (
    <div data-testid="est-products">
      <h3>{t.products}</h3>
      {prod.busy ? <p className="muted">{t.findingProducts}</p> : prod.error ? <p className="muted small">{prod.error}</p> : prod.items ? (
        <>
          <div className="est-prods">
            {prod.items.map((p) => (
              <a key={p.url + p.name} className="est-prod" href={p.url} target="_blank" rel="noopener noreferrer">
                <span className="muted small">{p.category}</span><b>{p.name}</b><small className="muted">{p.details}</small><span className="est-hd">{t.searchHD}</span>
              </a>
            ))}
          </div>
          <p className="muted small">{t.productsNote}</p>
        </>
      ) : null}
    </div>
  );

  function question(id: string, q: Question) {
    const a = eff[id] ?? {};
    if (q.when && !q.when(a)) return null;
    // What the tape already answered is shown as it is, not asked again.
    const tape = a.measured ? measureUse(id) : null;
    const fixed = (text: string) => (
      <div className="est-q" key={q.id}>
        <p className="field-title">{q.label[lang]}</p>
        <p className="est-fixed" data-testid="est-fixed"><b>{text}</b> <span className="pill">{t.fromMeasure}</span></p>
      </div>
    );
    if (q.type === "number") {
      if (q.id === "area" && tape === "area") return fixed(`${Number(a.area).toLocaleString("en-US")} ${q.unit[lang]}`);
      if (q.id === "rooms" && tape === "walls") return fixed(`${a.rooms} ${q.unit[lang]} · ${t.measureTotal(totals(measured[id] ?? []).floor, Number(a.walls)).replace(/^[^:]+: /, "")}`);
      const v = Number(a[q.id]) || q.def;
      return (
        <div className="est-q" key={q.id}>
          <p className="field-title">{q.label[lang]}</p>
          <div className="row"><input className="grow" type="range" min={q.min} max={q.max} step={q.step} value={Math.max(q.min, v)} aria-label={q.label[lang]} onChange={(e) => answer(id, q.id, Number(e.target.value))} />
            <Exact value={v} max={q.max} label={`${q.label[lang]} (${t.exactNumber})`} onChange={(n) => answer(id, q.id, n)} /><b>{q.unit[lang]}</b></div>
          {q.hint && <p className="muted small">{q.hint[lang]}</p>}
        </div>
      );
    }
    if (q.type === "home") {
      return (
        <div className="est-q" key={q.id}>
          <p className="field-title">{q.label[lang]}</p>
          <div className="chips">{HOME.map((h) => chip(h.label[lang], home.size === h.v, () => setHome((x) => ({ ...x, size: h.v, sqft: undefined }))))}</div>
          <label className="est-exact">
            <span className="muted small">{t.exactHome}</span>
            <input className="est-num wide" type="text" inputMode="numeric" placeholder="2350" value={home.sqft ? String(home.sqft) : ""} data-testid="est-home-sqft"
              onChange={(e) => { const n = Number(e.target.value.replace(/\D/g, "").slice(0, 5)); setHome((x) => (n > 0 ? { ...x, sqft: n, size: homeBand(n) } : { ...x, sqft: undefined })); }} />
          </label>
          <p className="field-title" style={{ marginTop: 12 }}>{t.stories}</p>
          <div className="chips">{STORIES.map((s) => chip(s.label[lang], home.stories === s.v, () => setHome((x) => ({ ...x, stories: s.v }))))}</div>
        </div>
      );
    }
    if (q.type === "choice" && q.id === "size" && tape === "kitchen") {
      return fixed(`${q.opts.find((o) => o.v === a.size)?.label[lang] ?? ""} · ${t.sqft(Number(a.sqft))}`);
    }
    const opts = q.opts.filter((o) => !o.when || o.when(a));
    if (q.type === "multi") {
      const cur = (a[q.id] as string[]) ?? [];
      return (
        <div className="est-q" key={q.id}>
          <p className="field-title">{q.label[lang]}</p>
          <div className="chips">{opts.map((o) => chip(o.label[lang], cur.includes(o.v), () => answer(id, q.id, o.v, true)))}</div>
        </div>
      );
    }
    const withPics = images && PRICED_EXAMPLES[`${id}.${q.id}`];
    return (
      <div className="est-q" key={q.id}>
        <p className="field-title">{q.label[lang]}</p>
        {withPics ? (
          <div className="est-pics">{opts.map((o) => PRICED_LOOK[`${id}.${q.id}.${o.v}`]
            ? pic(`t:${id}.${q.id}.${o.v}`, o.label[lang], o.sub?.[lang], a[q.id] === o.v, () => answer(id, q.id, o.v))
            : <button type="button" key={o.v} className="est-pic plain" aria-pressed={a[q.id] === o.v} onClick={() => answer(id, q.id, o.v)}><b>{o.label[lang]}</b>{o.sub && <small className="muted">{o.sub[lang]}</small>}</button>)}</div>
        ) : (
          <div className="chips">{opts.map((o) => chip(o.label[lang] + (o.sub ? ` · ${o.sub[lang]}` : ""), a[q.id] === o.v, () => answer(id, q.id, o.v)))}</div>
        )}
      </div>
    );
  }

  /** The tape's numbers for one project: each room or area as length × width, and the ceiling when walls matter. */
  function measureCard(id: string) {
    const use = measureUse(id);
    if (!use) return null;
    const list = meas[id]?.length ? meas[id] : [NEW_ROOM];
    const sum = totals(measured[id] ?? []);
    const walls = use === "walls";
    const empty = !(meas[id] ?? []).some((r) => r.length || r.width);
    const others = empty ? trades.filter((x) => x !== id && (measured[x] ?? []).length > 0) : [];
    const wrong = (v: string) => (v.trim() !== "" && parseFeet(v) === null) || undefined;
    return (
      <div className="est-measure" data-testid="est-measure">
        <div className="row"><h3 className="grow">{t.measure}</h3><span className="muted small">{t.measureOptional}</span></div>
        <p className="muted small">{t.measureHint[use]} {t.feetHelp}</p>
        {others.length > 0 && (
          <div className="chips">{others.map((x) => (
            <button type="button" className="chip" key={x} onClick={() => setMeas((all) => ({ ...all, [id]: (all[x] ?? []).map((r) => ({ ...r })) }))}>{t.copyFrom(TRADES[x].label[lang])}</button>
          ))}</div>
        )}
        {list.map((r, i) => {
          const ok = measuredRooms([r])[0];
          return (
            <div className={`est-room${walls ? " h" : ""}`} key={i} data-testid="est-room">
              <label className="n"><span className="field-label">{t.roomName}</span><input value={r.name} maxLength={40} placeholder={t.roomNamePh} onChange={(e) => setRoom(id, i, { name: e.target.value })} /></label>
              <label><span className="field-label">{t.length}</span><input inputMode="decimal" value={r.length} maxLength={14} placeholder={t.feetPh} aria-invalid={wrong(r.length)} onChange={(e) => setRoom(id, i, { length: e.target.value })} /></label>
              <label><span className="field-label">{t.width}</span><input inputMode="decimal" value={r.width} maxLength={14} placeholder={t.feetPh} aria-invalid={wrong(r.width)} onChange={(e) => setRoom(id, i, { width: e.target.value })} /></label>
              {walls && <label><span className="field-label">{t.height}</span><input inputMode="decimal" value={r.height} maxLength={14} placeholder="8" aria-invalid={wrong(r.height)} onChange={(e) => setRoom(id, i, { height: e.target.value })} /></label>}
              <span className="est-sq">{ok ? t.sqft(Math.round(ok.length * ok.width)) : "—"}</span>
              {(list.length > 1 || r.name || r.length || r.width || r.height) && (
                <button type="button" className="est-x" aria-label={t.removeRoom(i + 1)} onClick={() => { setMeas((all) => ({ ...all, [id]: list.filter((_, j) => j !== i) })); if (preview.url) setPreview(noPreview); }}>×</button>
              )}
            </div>
          );
        })}
        <div className="row">
          {list.length < MAX_ROOMS && <button type="button" className="btn small" onClick={() => setMeas((all) => ({ ...all, [id]: [...list, NEW_ROOM] }))}>+ {t.addRoom}</button>}
          {sum.rooms > 0 && <b className="est-mtotal" data-testid="est-measure-total">{t.measureTotal(sum.floor, walls ? sum.walls : 0)}</b>}
        </div>
      </div>
    );
  }

  const tradeButton = (id: string, reason?: string, priority?: string) => (
    <button key={id} type="button" className="est-trade" aria-pressed={trades.includes(id)} onClick={() => toggleTrade(id)} data-trade={id}>
      {priority && <span className={`est-pri ${priority}`}>{priority === "high" ? t.recommended : priority === "medium" ? t.worth : t.optional}</span>}
      <b>{TRADES[id].label[lang]}</b>
      <small className="muted">{reason || TRADES[id].sub[lang]}</small>
    </button>
  );

  // ---------- screens ----------
  let body: React.ReactNode = null;
  if (key === "start") {
    body = (
      <>
        <h2>{t.whatFor}</h2>
        <p className="muted">{t.intro}</p>
        <div className="est-spaces">
          {spaceIds.map((s) => (
            <button key={s} type="button" className="est-trade" aria-pressed={hint === s} data-space={s}
              onClick={() => { if (hint !== s) { setHint(s); setPhotos([]); setLook(null); setSpace(s); setTrades([]); setDesign({}); } }}>
              <span className="est-ico" aria-hidden="true"><svg viewBox="0 0 24 24" width="26" height="26"><path d={ICONS[s]} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg></span><b>{SPACES[s].label[lang]}</b>
            </button>
          ))}
          <button type="button" className="est-trade" aria-pressed={hint === "none"} data-space="none"
            onClick={() => { if (hint !== "none") { setHint("none"); setPhotos([]); setLook(null); setSpace(""); setTrades([]); setDesign({}); } }}>
            <span className="est-ico" aria-hidden="true">📝</span><b>{t.noPhoto}</b><small className="muted">{t.noPhotoSub}</small>
          </button>
        </div>
        <label className="field est-address">
          <span className="field-title">{t.address}</span>
          <input type="text" value={address} maxLength={300} autoComplete="street-address" placeholder={t.addressPh} data-testid="est-address" onChange={(e) => setAddress(e.target.value)} />
          <span className="hint">{t.addressHint}</span>
        </label>
        {!images && <p className="note warn small">{t.imagesOff}</p>}
      </>
    );
  } else if (key === "photo") {
    const what = hint === "exterior" ? SPACES.exterior.label[lang].toLowerCase() : (SPACES[hint as Space]?.label[lang] ?? "").toLowerCase();
    body = (
      <>
        <h2>{t.photoTitle(what)}</h2>
        <p className="muted">{hint === "exterior" ? t.photoTipOut : t.photoTipIn}</p>
        {photos.length > 0 && (
          <>
            <div className="est-photo"><img src={photo} alt="" /></div>
            <ul className="est-thumbs" data-testid="est-thumbs">
              {photos.map((p, i) => (
                <li key={p.slice(-40) + i}>
                  <button type="button" className="est-thumb" aria-pressed={i === 0} aria-label={t.makeMain(i + 1)} onClick={() => makeMain(i)}><img src={p} alt="" /></button>
                  {i === 0 && photos.length > 1 && <span className="est-tag">{t.mainPhoto}</span>}
                  <button type="button" className="est-x" aria-label={t.removePhoto(i + 1)} data-testid="est-remove" onClick={() => removePhoto(i)}>×</button>
                </li>
              ))}
            </ul>
            <p className="muted small" data-testid="est-count">{t.photoCount(photos.length, MAX_PHOTOS)}{photos.length > 1 ? ` · ${t.mainHint}` : ""}</p>
          </>
        )}
        {photos.length < MAX_PHOTOS && (
          <div className={photos.length ? "row est-add" : "est-drop"}>
            {!photos.length && <span className="est-ico" aria-hidden="true">📷</span>}
            <div className="row">
              <label className={`btn${photos.length ? "" : " primary"}`}>
                {photos.length ? t.addPhoto : t.takePhoto}
                <input type="file" accept="image/*" capture="environment" className="sr" data-testid="est-camera" onChange={(e) => addPhotos(e.currentTarget)} />
              </label>
              <label className="btn">
                {t.uploadPhotos}
                <input type="file" accept="image/*" multiple className="sr" data-testid="est-file" onChange={(e) => addPhotos(e.currentTarget)} />
              </label>
            </div>
            {!photos.length && <small className="muted">{t.photoPrivate}</small>}
          </div>
        )}
        {busy && <p className="note">{t.reading(photos.length)}</p>}
      </>
    );
  } else if (key === "look") {
    const L = look && "summary" in look ? look : null;
    const seen = L && L.recognized !== false;
    const sp = space ? SPACES[space] : null;
    const sugg = L?.suggestions ?? [];
    const rest = tradeIds.filter((x) => !sugg.some((s) => s.trade === x));
    const near = rest.filter((x) => sp?.trades.includes(x)), other = rest.filter((x) => !sp?.trades.includes(x));
    body = (
      <div className="est-look">
        <div>
          <div className="est-photo"><img src={photo} alt="" /></div>
          {photos.length > 1 && <ul className="est-thumbs still">{photos.slice(1).map((p, i) => <li key={p.slice(-40) + i}><img src={p} alt="" /></li>)}</ul>}
        </div>
        <div>
          {L && seen ? (
            <div data-testid="est-reading">
              <span className="pill">✦ {t.sees}</span>
              <p>{L.summary}</p>
              {L.observations.length > 0 && <ul className="muted">{L.observations.map((o) => <li key={o}>{o}</li>)}</ul>}
            </div>
          ) : L ? (
            <div className="note warn" data-testid="est-unseen">
              <p style={{ margin: 0 }}><b>{t.notSeen((sp?.label[lang] ?? "").toLowerCase(), photos.length)}</b> {L.summary}</p>
              <p style={{ margin: "6px 0 0" }}>{t.notSeenNext}</p>
            </div>
          ) : look && "error" in look ? <p className="note warn">{look.error}</p> : null}
          {L && (L.tips?.length ?? 0) > 0 && <p className="muted small" data-testid="est-tips">{t.betterPhoto}: {L.tips!.join(" ")}</p>}
          {look && !seen && <p><button type="button" className="btn small" data-testid="est-change-photos" onClick={() => { setError(""); setStep(steps.indexOf("photo")); }}>{t.changePhotos}</button></p>}
          <h2>{sp ? sp.ask[lang] : t.whichProjects}</h2>
          <p className="muted small">{t.pickAll}</p>
          {sugg.length > 0 && <p><button type="button" className="btn primary" onClick={() => setTrades(sugg.reduce((acc, s) => addTrade(s.trade, acc), trades))}>{t.yesAll}</button></p>}
          <div className="est-list">{sugg.map((s) => tradeButton(s.trade, s.reason, s.priority))}{near.map((x) => tradeButton(x))}</div>
          {other.length > 0 && <details style={{ marginTop: 12 }}><summary className="muted small">{t.otherProjects}</summary><div className="est-list">{other.map((x) => tradeButton(x))}</div></details>}
          <p className="muted small">{t.onlyPhoto}</p>
        </div>
      </div>
    );
  } else if (key === "trades") {
    body = (
      <>
        <h2>{t.whichProjects}</h2>
        <div className="est-list grid">{tradeIds.map((x) => tradeButton(x))}</div>
      </>
    );
  } else if (key.startsWith("q:")) {
    const id = key.slice(2);
    body = (
      <>
        <h2>{TRADES[id].label[lang]}</h2>
        {measureCard(id)}
        {TRADES[id].q.map((q) => question(id, q))}
      </>
    );
  } else if (key === "design" && space) {
    body = (
      <>
        <h2>{t.lookTitle}</h2>
        <p className="muted">{t.lookHint}</p>
        {looks.map((q) => (
          <div className="est-q" key={q.id}>
            <p className="field-title">{q.label[lang]}</p>
            <div className="est-pics">{q.opts.map((o) => pic(`d:${space}.${q.id}.${o.v}`, o.label[lang], undefined, design[q.id] === o.v, () => { setDesign((d) => ({ ...d, [q.id]: o.v })); setPreview({ url: "", busy: false, made: 0, error: "" }); }))}</div>
          </div>
        ))}
      </>
    );
  } else if (key === "preview") {
    body = (
      <>
        <h2>{t.previewTitle}</h2>
        {preview.busy ? (
          <div className="card center" data-testid="est-making"><p><b>{t.making}</b></p><p className="muted small">{t.makingTime}</p></div>
        ) : preview.url ? (
          <>
            {before(preview.url)}
            <p className="muted small">{t.previewNote}</p>
            {preview.made < 3 && <p><button type="button" className="btn" onClick={makePreview}>{t.another}</button></p>}
            {productsBox()}
          </>
        ) : (
          <>
            {preview.error && <p className="note warn">{preview.error}</p>}
            <p><button type="button" className="btn primary" onClick={makePreview}>{t.makePreview}</button></p>
          </>
        )}
      </>
    );
  } else if (key === "result") {
    const total = totalRange(priced);
    body = (
      <>
        <h2>{t.result}</h2>
        {address.trim() && <p className="muted" data-testid="est-where">{t.address}: {address.trim()}</p>}
        <p className="est-total" data-testid="est-total">{rangeText(total, lang)}</p>
        <p className="muted small">{t.typical}</p>
        <div className="tiles est-facts">
          <div className="tile"><span className="muted small">{t.time}</span><span className="tile-value" data-testid="est-time">{weeksText(weeksFor(priced.map((p) => p.id)), lang)}</span></div>
          <div className="tile"><span className="muted small">{t.projects}</span><span className="tile-value">{priced.length}</span></div>
        </div>
        {preview.url && <>{before(preview.url)}{productsBox()}</>}
        <div className="card">
          {priced.map((p) => (
            <div key={p.id} className="est-break">
              <div className="row"><b className="grow">{TRADES[p.id].label[lang]}</b><b>{rangeText(p.total, lang)}</b></div>
              <ul className="muted small">{p.lines.map((x, i) => <li key={i} className="row"><span className="grow">{x.label[lang]}{x.note ? ` (${x.note[lang]})` : ""}</span><span>{rangeText(x.range, lang)}</span></li>)}</ul>
              {(measured[p.id] ?? []).length > 0 && <p className="muted small">{t.measure}: {measured[p.id].map((r) => roomText(r, lang, measureUse(p.id) === "walls")).join("; ")}</p>}
              <p className="muted small">{t.time}: {weeksText(TRADES[p.id].weeks, lang)}</p>
            </div>
          ))}
        </div>
        <p className="note small">{t.rangeNote}</p>
        <p><button type="button" className="btn primary" onClick={makeEstimate} data-testid="est-make">{t.makeEstimate} →</button></p>
      </>
    );
  }

  return (
    <section className="card est" ref={top} aria-live="polite">
      <div className="row"><h1 className="grow" style={{ margin: 0 }}>{t.title}</h1><span className="muted small">{t.step(step + 1, steps.length)}</span></div>
      <div className="progress est-progress" aria-hidden="true"><i style={{ width: `${((step + 1) / steps.length) * 100}%` }} /></div>
      {body}
      {error && <p className="note bad" role="alert">{error}</p>}
      <div className="row est-nav">
        {step > 0 && <button type="button" className="btn ghost" onClick={() => go(-1)} disabled={busy} aria-busy={busy || undefined}>← {t.back}</button>}
        <span className="grow" />
        {key !== "result" && <button type="button" className="btn secondary" onClick={() => go(1)} disabled={busy} aria-busy={busy || undefined} data-testid="est-next">{busy ? t.reading(photos.length) : `${key === "photo" ? t.readPhoto(photos.length) : t.next} →`}</button>}
      </div>
    </section>
  );
}
