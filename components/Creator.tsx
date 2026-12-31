"use client";

import { errorText } from "@/lib/error-text";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { dict, US_STATES } from "@/lib/i18n";
import { formatMoney, lineTotalCents, parseMoney, totals } from "@/lib/money";
import type { Doc, DocKind, Lang, LateFee, PaymentMethods, PriceSource, Settings } from "@/lib/types";
import { REMINDER_CHOICES } from "@/lib/types";
import { localeFor, speaksLocal, spokenSummary } from "@/lib/voice";
import { flavor } from "@/lib/persona";
import { LineGuide } from "./LineGuide";
import { useSpeech } from "./useSpeech";
import { VoiceMode } from "./VoiceMode";
import { useVoice } from "./useVoice";
import { shrinkPhoto } from "./shrinkPhoto";
import { blockMessage } from "@/lib/plans";

interface EditItem {
  key: number;
  description: string;
  quantity: string;
  price: string;
  source: PriceSource;
  basis?: string;
  /** The professional sentences under the title. */
  detail?: string;
  confirmed: boolean;
}

interface Parsed {
  kind: DocKind;
  customerName: string;
  items: { description: string; detail?: string; quantity: number; unitPriceCents: number; source: PriceSource; basis?: string; needsConfirm: boolean }[];
  notes: string;
  /** Where the work is done, when he said it ("" otherwise; missing from an older server). */
  jobAddress?: string;
  questions: { question: string; options: string[] }[];
  /** What Loro says out loud about the draft, in his own words (the server checked its amounts). */
  say?: string;
  model: string;
  promptVersion: string;
}

const DUE_CHOICES = [0, 7, 15, 30];
let nextKey = 1;
const centsText = (c: number) => (c / 100).toFixed(2).replace(/\.00$/, "");

function toEditItems(items: { description: string; detail?: string; quantity: number; unitPriceCents: number; source: PriceSource; basis?: string }[], fresh: boolean): EditItem[] {
  return items.map((i) => ({
    key: nextKey++,
    description: i.description,
    detail: i.detail,
    quantity: String(i.quantity),
    price: centsText(i.unitPriceCents),
    source: i.source,
    basis: i.basis,
    // Prices on a saved document were already confirmed; a fresh suggestion isn't.
    confirmed: !fresh || i.source !== "suggested",
  }));
}

type Stage = "speak" | "details" | "review" | "wizard";

/** What he was in the middle of last time (lib/wip.ts), offered on Home. */
export interface ResumeOffer {
  label: string;
  data: Record<string, unknown>;
  updatedAt: string;
}

/** A draft made elsewhere (the estimator): opens straight in review, its suggested prices still to confirm. */
export interface Prefill {
  kind: DocKind;
  items: { description: string; detail?: string; quantity: number; unitPriceCents: number; source: PriceSource; basis?: string }[];
  notes: string;
  /** Where the work is done, when the estimator knows it. */
  jobAddress?: string;
  ai: { model: string; promptVersion: string };
}

export function Creator({ lang, defaults, ai, cloudVoice = false, cloudEars = false, edit, prefill, resume, children }: { lang: Lang; defaults: Settings; ai: boolean; cloudVoice?: boolean; cloudEars?: boolean; edit?: Doc; prefill?: Prefill; resume?: ResumeOffer | null; children?: React.ReactNode }) {
  const t = dict(lang);
  const [stage, setStage] = useState<Stage>(edit || prefill ? "review" : "speak");
  const [transcript, setTranscript] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  // Follow-up questions from the first pass, and his answers, asked in a pop-up before review.
  const [followUps, setFollowUps] = useState<{ question: string; options: string[] }[]>([]);
  const [answers, setAnswers] = useState<string[]>([]);
  const [asking, setAsking] = useState(0);
  const [draftAnswer, setDraftAnswer] = useState("");
  const [firstPass, setFirstPass] = useState<Parsed | null>(null);
  const [aiMeta, setAiMeta] = useState<{ model: string; promptVersion: string } | null>(prefill?.ai ?? null);

  const [kind, setKind] = useState<DocKind>(edit?.kind ?? prefill?.kind ?? "invoice");
  /** What the owner picked on Home; null lets Loro tell from the words. */
  const [chosenKind, setChosenKind] = useState<DocKind | null>(null);
  /** Listening full screen (VoiceMode), the typing box on phones, and "I heard no job". */
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [typeOpen, setTypeOpen] = useState(false);
  /** The "+" menu under the box: invoice or estimate, photo, plans, by hand. */
  const [plusOpen, setPlusOpen] = useState(false);
  const [nothing, setNothing] = useState("");
  const heardBox = useRef<HTMLTextAreaElement>(null);
  const examples = useMemo(
    () =>
      lang === "es"
        ? ["«Factura para Juan, pinté la cocina, $2,200»", "«Estimado para Ana: baño completo, $8,500»", "«Factura a Carlos, 3 cuartos, $3,100 y materiales $400»"]
        : ["“Invoice for Juan, painted the kitchen, $2,200”", "“Estimate for Ana: full bathroom, $8,500”", "“Invoice Carlos, 3 rooms, $3,100 plus $400 materials”"],
    [lang],
  );
  const [photoNote, setPhotoNote] = useState<{ kind: "ok" | "bad"; text: string } | null>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const plansInput = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<EditItem[]>(edit ? toEditItems(edit.items, false) : prefill ? toEditItems(prefill.items, true) : []);
  const [customer, setCustomer] = useState(edit?.customer ?? { name: "", company: "", email: "", phone: "" });
  const [business, setBusiness] = useState(
    edit?.business ?? {
      name: defaults.name,
      ownerName: defaults.ownerName,
      address: defaults.address,
      phone: defaults.phone,
      email: defaults.email,
      website: defaults.website,
    },
  );
  const [state, setState] = useState(edit?.state ?? defaults.state);
  const [taxEnabled, setTaxEnabled] = useState(edit ? edit.taxRate > 0 : defaults.taxEnabled);
  const [taxRate, setTaxRate] = useState(String(edit?.taxRate || defaults.taxRate || ""));
  const [dueDays, setDueDays] = useState(edit ? Math.max(0, Math.round((Date.parse(edit.dueDate) - Date.parse(edit.issueDate)) / 86_400_000)) : defaults.dueDays);
  const [reminderDays, setReminderDays] = useState(edit?.reminderDays ?? defaults.reminderDays);
  const [lateFee, setLateFee] = useState<LateFee>(edit?.lateFee ?? defaults.lateFee);
  const [payment, setPayment] = useState<PaymentMethods>(edit?.paymentMethods ?? defaults.paymentMethods);
  const [docLang, setDocLang] = useState<Lang>(edit?.lang ?? lang);
  const [notes, setNotes] = useState(edit?.notes ?? prefill?.notes ?? "");
  const [jobAddress, setJobAddress] = useState(edit?.jobAddress ?? prefill?.jobAddress ?? "");
  /** The saved client with this exact name, when they have an address of their own: offered in one tap. */
  const [clientAddress, setClientAddress] = useState<{ name: string; address: string } | null>(null);
  const [step, setStep] = useState(0);
  const [suggestions, setSuggestions] = useState<{ id: string; name: string; company: string; email: string; phone: string }[]>([]);

  // In the voice conversation, an answer to Loro's question goes to the answer, not the job.
  const answering = useRef(false);
  const appendHeard = useCallback((text: string) => {
    const add = (prev: string) => (prev ? `${prev} ${text}` : text);
    if (answering.current) setDraftAnswer(add);
    else setTranscript(add);
  }, []);
  const locale = localeFor(defaults.country, lang);
  const speech = useSpeech(locale, appendHeard, cloudEars, cloudVoice);
  // The box grows with what's written, like a chat box, up to a few lines.
  useEffect(() => {
    const el = heardBox.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [transcript, speech.interim]);
  const voice = useVoice(locale, defaults.voiceOn, cloudVoice);
  const [summary, setSummary] = useState("");

  function listen() {
    voice.stop(); // never let the microphone hear the app talking
    speech.start();
  }

  /**
   * The voice conversation (like ChatGPT's): he talks, Loro notices when he stops, answers out loud,
   * asks what's missing out loud, listens to the answer on its own, and opens the invoice when it has
   * everything. convo is what was said, for the captions.
   */
  const [convo, setConvo] = useState<{ who: "loro" | "me"; text: string }[]>([]);
  const voiceOn = useRef(false);
  const viaVoice = useRef(false);
  const vqs = useRef<{ list: { question: string; options: string[] }[]; i: number; given: string[] }>({ list: [], i: 0, given: [] });
  const say = (who: "loro" | "me", text: string) => setConvo((c) => [...c.slice(-7), { who, text }]);
  const sayTurn = useRef(0);
  // How Loro words things for this owner: his country's way when he speaks with its accent.
  const tone = { lang, country: defaults.country, local: speaksLocal(lang, defaults.country, defaults.voiceName) };

  async function loroSays(plain: string, then?: () => void) {
    const turn = ++sayTurn.current;
    const text = flavor(plain, tone);
    say("loro", text);
    await voice.speak(text, true);
    // Cut off (he tapped to talk) or closed: he's already listening, or gone.
    if (voiceOn.current && turn === sayTurn.current) then?.();
  }

  function openVoice() {
    setNothing("");
    setError("");
    setConvo([]);
    answering.current = false;
    viaVoice.current = false;
    voiceOn.current = true;
    voice.prime();
    setVoiceOpen(true);
    if (speech.state !== "listening" && speech.state !== "transcribing") listen();
  }
  const stopSpeech = speech.stop;
  const stopVoice = voice.stop;
  const closeVoice = useCallback(() => {
    voiceOn.current = false;
    answering.current = false;
    stopSpeech();
    stopVoice();
    setVoiceOpen(false);
    setNothing("");
  }, [stopSpeech, stopVoice]);
  /** The circle: while Loro talks, a tap cuts him off and listens (like ChatGPT); otherwise it listens. */
  function talkNow() {
    sayTurn.current++;
    voice.stop();
    setNothing("");
    listen();
  }
  function openTyping() {
    setTypeOpen(true);
    window.setTimeout(() => heardBox.current?.focus(), 60);
  }
  /** "Listo" in VoiceMode: stop listening, then (once the words are in) let Loro write it. */
  const [doneAsked, setDoneAsked] = useState(false);
  function voiceDone() {
    if (speech.state === "listening") speech.stop();
    setDoneAsked(true);
  }
  // Once listening has stopped, wait a moment for the last words, then judge them in a fresh render
  // (so the words checked and sent are the latest ones, not the ones from when "Listo" was tapped).
  const [judge, setJudge] = useState(0);
  useEffect(() => {
    if (!doneAsked || speech.state === "listening" || speech.state === "transcribing") return;
    const id = window.setTimeout(() => {
      setDoneAsked(false);
      setJudge((n) => n + 1);
    }, 350);
    return () => window.clearTimeout(id);
  }, [doneAsked, speech.state]);
  // He stopped talking: a pause after his words ends his turn (no button needed). Only where the words
  // show up as he talks; with the recorder he taps when he's done.
  const liveWords = `${answering.current ? draftAnswer : transcript} ${speech.interim}`.trim();
  useEffect(() => {
    if (!voiceOpen || speech.state !== "listening" || !speech.streams || doneAsked) return;
    const id = window.setTimeout(voiceDone, liveWords ? 1600 : 9000);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voiceOpen, speech.state, speech.streams, liveWords, doneAsked]);

  // With the recorder, it noticed he stopped talking: same as tapping Listo.
  useEffect(() => {
    if (!speech.turns || !voiceOpen || doneAsked) return;
    setDoneAsked(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [speech.turns]);

  useEffect(() => {
    if (!judge) return;
    if (answering.current) {
      voiceAnswer(draftAnswer.trim());
      return;
    }
    const words = transcript.trim().split(/\s+/).filter(Boolean);
    if (voiceOpen && words.length) say("me", transcript.trim());
    if (words.length < 3) {
      if (voiceOpen) {
        void loroSays(
          words.length
            ? lang === "es" ? "Necesito un poco más. Dime el cliente, el trabajo y el precio." : "I need a bit more. Tell me the client, the job and the price."
            : lang === "es" ? "No te escuché. Toca el círculo y dime el cliente, el trabajo y el precio." : "I didn't hear you. Tap the circle and tell me the client, the job and the price.",
        );
      }
      setNothing(
        words.length
          ? lang === "es" ? `Solo escuché «${transcript.trim()}». Dime el cliente, el trabajo y el precio: «Factura para Juan, pinté la cocina, $2,200».` : `I only heard “${transcript.trim()}”. Tell me the client, the job and the price: “Invoice for Juan, painted the kitchen, $2,200.”`
          : lang === "es" ? "No escuché nada. Toca el círculo y dime el trabajo." : "I didn't hear anything. Tap the circle and tell me the job.",
      );
      setTranscript("");
      return;
    }
    void understand(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [judge]);
  // The microphone in the menu: on Home it opens listening here (loro:talk); from another page it
  // comes with ?talk=1.
  useEffect(() => {
    const onTalk = () => openVoice();
    window.addEventListener("loro:talk", onTalk);
    if (new URLSearchParams(window.location.search).get("talk") === "1") {
      window.history.replaceState(null, "", window.location.pathname);
      openVoice();
    }
    return () => window.removeEventListener("loro:talk", onTalk);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Leaving the speaking screen (review, questions) closes listening.
  useEffect(() => {
    if (stage !== "speak") setVoiceOpen(false);
  }, [stage]);

  const answerSpeech = useSpeech(locale, useCallback((text: string) => setDraftAnswer((d) => (d ? `${d} ${text}` : text)), []), cloudEars, cloudVoice);

  async function parse(withAnswers?: { question: string; answer: string }[]): Promise<Parsed | null> {
    setBusy(true);
    setError("");
    const res = await fetch("/api/parse", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(withAnswers ? { transcript, answers: withAnswers } : { transcript }),
    }).catch(() => null);
    setBusy(false);
    if (!res || !res.ok) {
      const failed = res ? ((await res.json().catch(() => ({}))) as { error?: string; reply?: string }) : {};
      const code = failed.error ?? "";
      setError(
        blockMessage(code, lang) ??
        // What he said wasn't a job: Loro's own answer, instead of asking him to repeat it.
        (code === "not_understood" && failed.reply ? failed.reply : null) ??
        (code === "not_understood"
          ? lang === "es"
            ? "No entendí los conceptos. Dilo otra vez con cada cosa y su precio, o escríbelos tú."
            : "I couldn't make out the items. Say it again with each thing and its price, or type them yourself."
          : t.errorGeneric),
      );
      return null;
    }
    return (await res.json()) as Parsed;
  }

  async function understand(fromVoice = false) {
    speech.stop();
    voice.prime();
    setNothing("");
    const p = await parse();
    if (!p) {
      if (fromVoice && voiceOn.current) void loroSays(lang === "es" ? "No te entendí. Dímelo otra vez con cada cosa y su precio." : "I didn't get that. Say it again with each thing and its price.");
      return;
    }
    // Something short with no client and no price ("Hola") isn't a job: say so instead of opening an
    // empty $0 invoice to review.
    if (fromVoice && !p.customerName && p.items.every((i) => !i.unitPriceCents) && transcript.trim().split(/\s+/).length < 8) {
      setNothing(
        lang === "es"
          ? `No escuché un trabajo en «${transcript.trim()}». Dime el cliente, el trabajo y el precio: «Factura para Juan, pinté la cocina, $2,200».`
          : `I didn't hear a job in “${transcript.trim()}”. Tell me the client, the job and the price: “Invoice for Juan, painted the kitchen, $2,200.”`,
      );
      if (voiceOn.current) void loroSays(lang === "es" ? "No escuché un trabajo. Dime el cliente, el trabajo y el precio." : "I didn't hear a job. Tell me the client, the job and the price.");
      setTranscript("");
      return;
    }
    viaVoice.current = fromVoice && voiceOn.current;
    if (p.questions.length && viaVoice.current) {
      // In the conversation, Loro asks out loud and listens for each answer.
      setFirstPass(p);
      setFollowUps(p.questions);
      vqs.current = { list: p.questions, i: 0, given: p.questions.map(() => "") };
      askVoice(0);
      return;
    }
    if (p.questions.length) {
      // Ask first; the invoice is written once he's answered or skipped.
      setFirstPass(p);
      setFollowUps(p.questions);
      setAnswers(p.questions.map(() => ""));
      setAsking(0);
      setDraftAnswer("");
      setStage("details");
      voice.speak(`${t.detailsTitle}. ${p.questions[0].question}`);
      return;
    }
    showParsed(p);
  }

  function askVoice(i: number) {
    vqs.current.i = i;
    answering.current = true;
    setDraftAnswer("");
    setNothing("");
    const q = vqs.current.list[i].question;
    void loroSays(i === 0 ? `${lang === "es" ? "Bien." : "Got it."} ${q}` : q, () => listen());
  }

  /** His spoken answer to Loro's question; an empty one skips it. */
  function voiceAnswer(text: string) {
    if (text) say("me", text);
    const v = vqs.current;
    v.given[v.i] = text;
    setDraftAnswer("");
    if (v.i + 1 < v.list.length) return askVoice(v.i + 1);
    answering.current = false;
    void finishVoice(v.given);
  }

  async function finishVoice(given: string[]) {
    const answered = vqs.current.list.map((f, i) => ({ question: f.question, answer: given[i] ?? "" })).filter((a) => a.answer);
    const p = answered.length ? await parse(answered) : firstPass;
    if (!p) return;
    showParsed(p);
  }

  function answerQuestion(value: string) {
    answerSpeech.stop();
    const next = answers.map((a, i) => (i === asking ? value.trim() : a));
    setAnswers(next);
    setDraftAnswer("");
    if (asking + 1 < followUps.length) {
      setAsking(asking + 1);
      voice.speak(followUps[asking + 1].question);
    } else {
      finishDetails(next);
    }
  }

  async function finishDetails(given: string[]) {
    answerSpeech.stop();
    voice.prime();
    const answered = followUps.map((f, i) => ({ question: f.question, answer: given[i] ?? "" })).filter((a) => a.answer);
    // Nothing answered: the first pass already has everything he said.
    const p = answered.length ? await parse(answered) : firstPass;
    if (!p) return;
    showParsed(p);
  }

  function showParsed(p: Parsed) {
    const k = chosenKind ?? p.kind;
    setKind(k);
    setCustomer((c) => ({ ...c, name: p.customerName || c.name }));
    setItems(toEditItems(p.items, true));
    setNotes(p.notes);
    // An address he said fills the field; with none, what is already typed stays.
    if (p.jobAddress) setJobAddress(p.jobAddress);
    setAiMeta({ model: p.model, promptVersion: p.promptVersion });
    if (p.customerName) lookupCustomer(p.customerName);
    // Loro's own words when the server wrote them; the plain summary otherwise.
    const said = p.say?.trim() || flavor(spokenSummary({
      lang,
      kind: k,
      customerName: p.customerName,
      items: p.items.map((i) => ({ description: i.description, quantity: i.quantity, unitPriceCents: i.unitPriceCents, suggested: i.needsConfirm })),
      totalCents: totals(p.items.map((i) => ({ ...i })), 0).totalCents,
      questions: [],
    }), tone);
    setSummary(said);
    void voice.speak(said, viaVoice.current);
    viaVoice.current = false;
    setStage("review");
  }

  async function readPhoto(list: FileList | null) {
    const files = Array.from(list ?? []);
    if (photoInput.current) photoInput.current.value = "";
    if (!files.length) return;
    if (files.length > 4) return setPhotoNote({ kind: "bad", text: t.photoTooMany });
    speech.stop();
    setBusy(true);
    setError("");
    setPhotoNote({ kind: "ok", text: t.readingPhoto });
    const form = new FormData();
    for (const f of files) form.append("photos", await shrinkPhoto(f), "photo.jpg");
    const res = await fetch("/api/read-photo", { method: "POST", body: form }).catch(() => null);
    setBusy(false);
    const json = res ? ((await res.json().catch(() => ({}))) as { text?: string; kindHint?: DocKind | null; error?: string }) : {};
    if (res?.ok && json.text) {
      setTranscript((prev) => (prev.trim() ? `${prev.trim()}\n${json.text}` : json.text!));
      if (!chosenKind && json.kindHint) setChosenKind(json.kindHint);
      setPhotoNote({ kind: "ok", text: t.photoRead });
      return;
    }
    setPhotoNote({
      kind: "bad",
      text: blockMessage(json.error, lang) ?? (json.error === "unreadable" ? t.photoUnreadable : json.error?.startsWith("photo") ? t.photoBad : t.errorGeneric),
    });
  }

  async function readPlans(list: FileList | null) {
    const file = list?.[0];
    if (plansInput.current) plansInput.current.value = "";
    if (!file) return;
    speech.stop();
    setBusy(true);
    setError("");
    setPhotoNote({ kind: "ok", text: lang === "es" ? "Leyendo los planos… puede tardar un minuto." : "Reading the plans… this can take a minute." });
    const form = new FormData();
    form.append("plans", file, "planos.pdf");
    const res = await fetch("/api/read-plans", { method: "POST", body: form }).catch(() => null);
    setBusy(false);
    const json = res ? ((await res.json().catch(() => ({}))) as { text?: string; summary?: string; error?: string }) : {};
    if (res?.ok && json.text) {
      setTranscript((prev) => (prev.trim() ? `${prev.trim()}\n${json.text}` : json.text!));
      if (!chosenKind) setChosenKind("estimate");
      setPhotoNote({ kind: "ok", text: lang === "es" ? `Esto es lo que leí en los planos (${json.summary ?? ""}). Son cantidades, no precios: revísalas, agrega los precios y toca Continuar.` : `This is what I read on the plans (${json.summary ?? ""}). Quantities only, no prices: check them, add the prices and tap Continue.` });
      return;
    }
    setPhotoNote({
      kind: "bad",
      text: blockMessage(json.error, lang) ?? (json.error === "unreadable" ? (lang === "es" ? "No encontré medidas en ese PDF. Sube los planos con dimensiones o la lista de cantidades." : "I found no dimensions in that PDF. Upload plans with dimensions or a quantity list.") : json.error === "not_pdf" ? (lang === "es" ? "Sube un PDF." : "Upload a PDF.") : json.error === "file_too_big" ? (lang === "es" ? "El PDF pasa de 20 MB." : "The PDF is over 20 MB.") : t.errorGeneric),
    });
  }

  function manual() {
    speech.stop();
    setItems([{ key: nextKey++, description: "", quantity: "1", price: "", source: "typed", confirmed: true }]);
    setStage("review");
  }

  async function lookupCustomer(name: string) {
    if (name.trim().length < 2) return setSuggestions([]);
    const res = await fetch(`/api/customers?q=${encodeURIComponent(name)}`).catch(() => null);
    if (res?.ok) setSuggestions(await res.json());
  }

  // The client's own saved address, looked up by name while the review screen is open, so the job
  // address can be filled in one tap when the work is at their place.
  const clientName = customer.name.trim();
  useEffect(() => {
    if (stage !== "review" || clientName.length < 2) return setClientAddress(null);
    let stale = false;
    const timer = window.setTimeout(async () => {
      const res = await fetch(`/api/customers?q=${encodeURIComponent(clientName)}`).catch(() => null);
      if (stale || !res?.ok) return;
      const list = (await res.json().catch(() => [])) as { name?: string; address?: string }[];
      const match = Array.isArray(list) ? list.find((c) => (c.name ?? "").toLowerCase() === clientName.toLowerCase() && (c.address ?? "").trim()) : undefined;
      setClientAddress(match ? { name: match.name ?? clientName, address: (match.address ?? "").trim() } : null);
    }, 350);
    return () => {
      stale = true;
      window.clearTimeout(timer);
    };
  }, [stage, clientName]);

  const updateItem = (key: number, patch: Partial<EditItem>) =>
    setItems((list) => list.map((i) => (i.key === key ? { ...i, ...patch } : i)));

  const cleanItems = useMemo(
    () =>
      items.map((i) => ({
        description: i.description.trim(),
        detail: i.detail?.trim() || undefined,
        quantity: Number(i.quantity),
        unitPriceCents: parseMoney(i.price) ?? NaN,
        source: i.source,
        basis: i.basis,
        confirmed: i.confirmed,
      })),
    [items],
  );
  const itemsOk =
    cleanItems.length > 0 &&
    cleanItems.every((i) => i.description && i.quantity > 0 && Number.isFinite(i.unitPriceCents) && (i.source !== "suggested" || i.confirmed));
  const unconfirmed = items.some((i) => i.source === "suggested" && !i.confirmed);
  const rate = taxEnabled ? Number(taxRate) || 0 : 0;
  const preview = totals(
    cleanItems.filter((i) => Number.isFinite(i.unitPriceCents) && i.quantity > 0).map((i) => ({ ...i, source: i.source })),
    rate,
  );

  // ---------- work in progress: kept on the server while he works, offered back on Home ----------
  const [offer, setOffer] = useState<ResumeOffer | null>(edit || prefill ? null : resume ?? null);
  const keeping = !edit && !prefill;
  const wipLabel = useMemo(() => {
    const what = kind === "invoice" ? t.invoice : t.estimate;
    const who = customer.name.trim();
    const money = items.length ? ` · ${formatMoney(preview.totalCents, lang)}` : "";
    return `${what}${who ? (lang === "es" ? ` para ${who}` : ` for ${who}`) : ""}${money}`;
  }, [kind, customer.name, items.length, preview.totalCents, lang, t]);
  const snapshot = useMemo(() => {
    const started = stage === "review" || stage === "wizard" ? items.length > 0 || customer.name.trim() !== "" : transcript.trim().length > 3;
    if (!started) return null;
    return {
      v: 1,
      stage: stage === "wizard" || stage === "review" ? "review" : "speak",
      transcript, kind, chosenKind, customer, state, taxEnabled, taxRate, dueDays, reminderDays, lateFee, payment, docLang, notes, jobAddress, aiMeta,
      items: items.map(({ description, detail, quantity, price, source, basis, confirmed }) => ({ description, detail, quantity, price, source, basis, confirmed })),
    };
  }, [stage, transcript, kind, chosenKind, customer, state, taxEnabled, taxRate, dueDays, reminderDays, lateFee, payment, docLang, notes, jobAddress, aiMeta, items]);
  const lastSaved = useRef("");
  useEffect(() => {
    // While an offer from last time is on screen, nothing new overwrites it until he picks.
    if (!keeping || offer || !snapshot) return;
    const body = JSON.stringify({ label: wipLabel, data: snapshot });
    if (body === lastSaved.current) return;
    const timer = window.setTimeout(() => {
      lastSaved.current = body;
      void fetch("/api/wip", { method: "PUT", headers: { "Content-Type": "application/json" }, body, keepalive: true }).catch(() => {});
    }, 700);
    return () => window.clearTimeout(timer);
  }, [keeping, offer, snapshot, wipLabel]);

  function pickUp(o: ResumeOffer) {
    const d = o.data as Record<string, unknown>;
    const str = (v: unknown, dflt = "") => (typeof v === "string" ? v : dflt);
    const num = (v: unknown, dflt: number) => (typeof v === "number" && Number.isFinite(v) ? v : dflt);
    setTranscript(str(d.transcript));
    if (d.kind === "invoice" || d.kind === "estimate") setKind(d.kind);
    if (d.chosenKind === "invoice" || d.chosenKind === "estimate") setChosenKind(d.chosenKind);
    const c = d.customer as Record<string, unknown> | undefined;
    if (c) setCustomer({ name: str(c.name), company: str(c.company), email: str(c.email), phone: str(c.phone) });
    setState(str(d.state, defaults.state));
    setTaxEnabled(Boolean(d.taxEnabled));
    setTaxRate(str(d.taxRate));
    setDueDays(num(d.dueDays, defaults.dueDays));
    setReminderDays(num(d.reminderDays, defaults.reminderDays));
    if (d.lateFee && typeof d.lateFee === "object") setLateFee(d.lateFee as LateFee);
    if (d.payment && typeof d.payment === "object") setPayment(d.payment as PaymentMethods);
    if (d.docLang === "es" || d.docLang === "en") setDocLang(d.docLang);
    setNotes(str(d.notes));
    setJobAddress(str(d.jobAddress));
    const ai = d.aiMeta as { model?: unknown; promptVersion?: unknown } | null;
    if (ai && typeof ai.model === "string" && typeof ai.promptVersion === "string") setAiMeta({ model: ai.model, promptVersion: ai.promptVersion });
    const list = Array.isArray(d.items) ? (d.items as Record<string, unknown>[]) : [];
    setItems(list.map((i) => ({
      key: nextKey++,
      description: str(i.description),
      detail: typeof i.detail === "string" && i.detail ? i.detail : undefined,
      quantity: str(i.quantity, "1"),
      price: str(i.price),
      source: (["said", "catalog", "suggested", "typed"].includes(str(i.source)) ? str(i.source) : "typed") as PriceSource,
      basis: typeof i.basis === "string" ? i.basis : undefined,
      confirmed: Boolean(i.confirmed),
    })));
    setOffer(null);
    if (d.stage === "review" && list.length > 0) setStage("review");
    else openTyping();
  }
  function dropOffer() {
    setOffer(null);
    lastSaved.current = "";
    void fetch("/api/wip", { method: "DELETE" }).catch(() => {});
  }

  // ---------- motion: Loro "writing" while it reads the job, like a chat answering ----------
  const thinkingNow = busy && !voiceOpen && (stage === "speak" || stage === "details") && transcript.trim().length > 0;
  const thinkLines = lang === "es"
    ? ["Leyendo el trabajo…", "Revisando tus precios…", "Armando la factura…", "Casi listo…"]
    : ["Reading the job…", "Checking your prices…", "Putting it together…", "Almost there…"];
  const [thinkStep, setThinkStep] = useState(0);
  useEffect(() => {
    if (!thinkingNow) return;
    setThinkStep(0);
    const id = window.setInterval(() => setThinkStep((n) => Math.min(n + 1, 3)), 1500);
    return () => window.clearInterval(id);
  }, [thinkingNow]);
  // Each new screen starts at the top, smoothly.
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [stage]);

  const steps = kind === "invoice" ? ["customer", "business", "tax", "due", "late", "pay"] : ["customer", "business", "tax", "due", "pay"];
  const current = steps[step];

  function stepQuestion(name: string): string {
    if (name === "customer") return t.qCustomer;
    if (name === "business") return t.qBusiness;
    if (name === "tax") return `${t.qState} ${t.qTax}`;
    if (name === "due") return kind === "invoice" ? `${t.qDue} ${t.qReminders}` : lang === "es" ? "¿Por cuántos días vale el estimado?" : "How many days is the estimate valid?";
    if (name === "late") return t.qLate;
    if (name === "pay") return t.qPay;
    return "";
  }

  function goToStep(next: number) {
    setStep(next);
    voice.speak(stepQuestion(steps[next]));
  }

  function stepOk(): boolean {
    if (current === "customer") return customer.name.trim().length > 0;
    if (current === "business") return business.name.trim().length > 0;
    if (current === "tax") return !taxEnabled || (Number(taxRate) > 0 && Number(taxRate) <= 30);
    if (current === "late")
      return lateFee.type === "none" || (lateFee.type === "flat" ? lateFee.amountCents > 0 : lateFee.percent > 0 && lateFee.percent <= 10);
    if (current === "pay") return Object.values(payment).some((m) => m?.enabled);
    return true;
  }

  async function create() {
    voice.stop();
    setBusy(true);
    setErrors([]);
    const body = {
      kind,
      lang: docLang,
      customer,
      business,
      items: cleanItems,
      state,
      taxEnabled,
      taxRate: Number(taxRate),
      dueDays,
      reminderDays: kind === "invoice" ? reminderDays : 0,
      lateFee,
      paymentMethods: payment,
      notes,
      jobAddress,
      transcript,
      ai: aiMeta ?? undefined,
    };
    const res = await fetch(edit ? `/api/documents/${edit.id}` : "/api/documents", {
      method: edit ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    if (res?.ok) {
      const { id, wasSent } = (await res.json()) as { id: string; wasSent?: boolean };
      // Changes to one that was already sent: its page offers to send the new version.
      window.location.href = `/documents/${id}${wasSent ? "?edited=1" : ""}`;
      return;
    }
    setBusy(false);
    const json = res ? ((await res.json().catch(() => ({}))) as { errors?: string[]; error?: string }) : {};
    const blocked = json.error === "closed" ? (lang === "es" ? "Esta ya está pagada o anulada." : "This one is already paid or void.") : blockMessage(json.error, lang);
    setErrors(blocked ? [blocked] : json.errors?.map((e) => errorText(e, lang)) ?? [t.errorGeneric]);
  }

  // ---------- speak (and the follow-up questions over it) ----------
  if (stage === "speak" || stage === "details") {
    const listening = speech.state === "listening";
    const q = followUps[asking];
    const hearingAnswer = answerSpeech.state === "listening";
    return (
      <>
      <section className="chat-home" data-typing={typeOpen || undefined} data-thinking={thinkingNow || undefined}>
        {thinkingNow ? (
          <div className="ch-thread" aria-live="polite" data-testid="thinking">
            <div className="msg me"><p>{transcript.trim()}</p></div>
            <div className="msg from-loro">
              <span className="msg-mark" aria-hidden="true"><img src="/brand/loro-icon.svg" alt="" width={28} height={28} /></span>
              <div className="msg-think">
                <span className="dots" aria-hidden="true"><i /><i /><i /></span>
                <span className="shimmer" key={thinkStep}>{thinkLines[thinkStep % thinkLines.length]}</span>
              </div>
            </div>
          </div>
        ) : (
        <div className="ch-hello">
          <span className="ch-mark" aria-hidden="true">
            <video src="/brand/loro-hola.mp4" poster="/brand/loro-hola.jpg" autoPlay muted loop playsInline />
          </span>
          <h1>{t.speakPrompt}</h1>
          <p>{lang === "es" ? "Dime el trabajo y te hago la factura o el estimado." : "Tell me the job and I'll write the invoice or estimate."}</p>
          {!transcript && (
            <div className="ch-ideas">
              {examples.map((ex) => {
                const plain = ex.replace(/[«»"“”]/g, "");
                return (
                  <button key={ex} type="button" className="ch-idea" onClick={() => { setTranscript(plain); openTyping(); }}>
                    {plain}
                  </button>
                );
              })}
            </div>
          )}
        </div>
        )}
        <div className="ch-dock">
          {offer && (
            <div className="ch-resume" data-testid="resume">
              <span className="grow">
                <strong>{lang === "es" ? "Te quedaste aquí" : "You left off here"}</strong>
                <span className="muted small">{offer.label}</span>
              </span>
              <button type="button" className="btn small primary" onClick={() => pickUp(offer)}>{lang === "es" ? "Seguir" : "Continue"}</button>
              <button type="button" className="btn small ghost" onClick={dropOffer}>{lang === "es" ? "Descartar" : "Discard"}</button>
            </div>
          )}
          {photoNote && <p className={`note ${photoNote.kind === "bad" ? "bad" : ""}`} role="status" data-testid="photo-note">{photoNote.text}</p>}
          {!ai && (
            <p className="note warn">
              {lang === "es"
                ? "Loro no está conectado todavía. Mientras tanto, puedes escribir los conceptos tú."
                : "Loro isn't connected yet. Meanwhile, you can type the items yourself."}
            </p>
          )}
          {error && !voiceOpen && <p className="note bad" role="alert">{error}</p>}
          {plusOpen && (
            <div className="ch-plus" data-testid="type-box">
              <div className="kind-pick" role="group" aria-label={t.whatToMake}>
                <div className="seg">
                  {([[null, t.makeAuto], ["invoice", t.makeInvoice], ["estimate", t.makeEstimate]] as const).map(([k, label]) => (
                    <button key={label} type="button" aria-pressed={chosenKind === k} onClick={() => { setChosenKind(k); setPlusOpen(false); }}>{label}</button>
                  ))}
                </div>
                <span className="muted small" data-testid="kind-goes">
                  {!chosenKind
                    ? lang === "es" ? "Una factura va a Facturas; un estimado, a Proyectos" : "An invoice goes to Invoices; an estimate, to Projects"
                    : chosenKind === "invoice"
                      ? lang === "es" ? "Va a Facturas y se cobra" : "It goes to Invoices, to be paid"
                      : lang === "es" ? "Va a Proyectos: si el cliente acepta, se vuelve proyecto" : "It goes to Projects: if the client accepts, it becomes one"}
                </span>
              </div>
              <div className="ch-plus-row">
                {ai && (
                  <label className="qk" htmlFor="photo-in">
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg>
                    <span>{lang === "es" ? "Foto" : "Photo"}</span>
                  </label>
                )}
                {ai && (
                  <label className="qk" htmlFor="plans-in">
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h9l4 4v14H6z M14 3v5h5 M9 13h6 M9 17h6" /></svg>
                    <span>{lang === "es" ? "Planos PDF" : "Plans PDF"}</span>
                  </label>
                )}
                <button type="button" className="qk" onClick={manual}>
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z" /></svg>
                  <span>{lang === "es" ? "Escribir a mano" : "Type it myself"}</span>
                </button>
              </div>
            </div>
          )}
          {ai && <input id="photo-in" ref={photoInput} type="file" accept="image/*" multiple className="sr" aria-label={t.fromPhoto} onChange={(e) => { setPlusOpen(false); readPhoto(e.target.files); }} disabled={busy} data-testid="photo-input" />}
          {ai && <input id="plans-in" ref={plansInput} type="file" accept="application/pdf" className="sr" aria-label={lang === "es" ? "Desde los planos (PDF)" : "From the plans (PDF)"} onChange={(e) => { setPlusOpen(false); readPlans(e.target.files); }} disabled={busy} data-testid="plans-input" />}
          <div className="ch-box">
            <button type="button" className="ch-ic" onClick={() => setPlusOpen((o) => !o)} aria-expanded={plusOpen} aria-label={lang === "es" ? "Más opciones" : "More options"} data-testid="open-typing">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
            </button>
            {chosenKind && !plusOpen && (
              <button type="button" className="ch-kind" aria-pressed="true" aria-label={chosenKind === "invoice" ? t.makeInvoice : t.makeEstimate} title={lang === "es" ? "Quitar" : "Remove"} onClick={() => setChosenKind(null)}>
                {chosenKind === "invoice" ? t.makeInvoice : t.makeEstimate}
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17" /></svg>
              </button>
            )}
            <textarea
              id="heard"
              ref={heardBox}
              rows={1}
              aria-label={t.orType}
              value={transcript + (speech.interim && !voiceOpen ? ` ${speech.interim}` : "")}
              onChange={(e) => setTranscript(e.target.value)}
              onFocus={() => setTypeOpen(true)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && window.matchMedia("(hover: hover)").matches && ai && !busy && transcript.trim().length >= 3) {
                  e.preventDefault();
                  understand();
                }
              }}
              placeholder={chosenKind === "estimate" ? (lang === "es" ? "El trabajo para el estimado…" : "The job to estimate…") : chosenKind === "invoice" ? (lang === "es" ? "El trabajo para la factura…" : "The job to invoice…") : lang === "es" ? "Dile a Loro el trabajo…" : "Tell Loro about the job…"}
            />
            {transcript.trim().length > 0 ? (
              <button type="button" className="ch-send" onClick={() => understand()} disabled={!ai || busy || transcript.trim().length < 3} aria-label={t.continue} aria-busy={busy || undefined}>
                {busy ? <span className="ch-spin" aria-hidden="true" /> : <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6" /></svg>}
              </button>
            ) : (
              <button type="button" className="ch-talk" onClick={openVoice} disabled={speech.state === "unsupported"} data-testid="mic" aria-label={speech.state === "unsupported" ? t.noVoice : speech.state === "denied" ? t.micDenied : t.tapToTalk}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 10v4M10 6v12M14 8v8M18 10v4" /></svg>
              </button>
            )}
          </div>
          <p className="ch-foot">{busy ? t.thinking : lang === "es" ? "Escribe o toca el botón para hablar con Loro" : "Type, or tap the button to talk with Loro"}</p>
        </div>
      </section>
      {voiceOpen && (
        <VoiceMode
          lang={lang}
          state={speech.state}
          heard={answering.current ? draftAnswer : transcript}
          interim={speech.interim}
          thinking={busy}
          speaking={voice.speaking}
          convo={convo}
          nothing={nothing}
          error={error}
          chosenKind={chosenKind}
          onKind={setChosenKind}
          onTalk={talkNow}
          onDone={voiceDone}
          onKeyboard={() => { closeVoice(); openTyping(); }}
          onClose={closeVoice}
        />
      )}
      {children}
      {stage === "details" && q && (
        <div className="overlay" role="presentation">
          <section className="card dialog stack" role="dialog" aria-modal="true" aria-labelledby="details-q" data-testid="details">
            <div className="row">
              <span className="muted small grow">{t.detailsTitle} · {asking + 1} {t.of} {followUps.length}</span>
              <button className="btn small ghost" onClick={() => answerQuestion("")} disabled={busy} aria-busy={busy || undefined}>{t.skip}</button>
            </div>
            <div className="progress"><span style={{ width: `${((asking + 1) / followUps.length) * 100}%` }} /></div>
            <h2 id="details-q" style={{ margin: "4px 0" }}>{q.question}</h2>
            {q.options.length > 0 && (
              <div className="chips">
                {q.options.map((o) => (
                  <button key={o} className="chip big" onClick={() => answerQuestion(o)} disabled={busy} aria-busy={busy || undefined}>{o}</button>
                ))}
              </div>
            )}
            <div className="row">
              <input
                className="grow"
                aria-label={t.otherAnswer}
                placeholder={t.otherAnswer}
                value={draftAnswer + (answerSpeech.interim ? ` ${answerSpeech.interim}` : "")}
                onChange={(e) => setDraftAnswer(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && draftAnswer.trim()) answerQuestion(draftAnswer); }}
                disabled={busy} aria-busy={busy || undefined}
              />
              {answerSpeech.state !== "unsupported" && (
                <button
                  className={`btn small${hearingAnswer ? " danger" : ""}`}
                  aria-label={hearingAnswer ? t.listening : t.tapToTalk}
                  onClick={() => (hearingAnswer ? answerSpeech.stop() : (voice.stop(), answerSpeech.start()))}
                  disabled={busy} aria-busy={busy || undefined}
                >
                  🎤
                </button>
              )}
              <button className="btn small primary" onClick={() => answerQuestion(draftAnswer)} disabled={busy || !draftAnswer.trim()}>{t.next}</button>
            </div>
            <p className="muted small" style={{ margin: 0 }}>{t.detailsHint}</p>
            {error && <p className="note bad" role="alert">{error}</p>}
            {busy ? (
              <p className="note" role="status">{t.writingInvoice}</p>
            ) : (
              <button className="btn ghost" onClick={() => finishDetails(answers.map((a, i) => (i < asking ? a : "")))}>{t.skipAll}</button>
            )}
          </section>
        </div>
      )}
      </>
    );
  }

  // ---------- review items ----------
  if (stage === "review") {
    return (
      <section className="stack rv-in">
        <div className="card stack">
          <div className="row">
            <h2 className="grow" style={{ margin: 0, minWidth: 180 }}>{t.reviewItems}</h2>
            {!edit && (
              <div className="chips">
                {(["invoice", "estimate"] as const).map((k) => (
                  <button key={k} className="chip" aria-pressed={kind === k} onClick={() => { setKind(k); setStep(0); }}>
                    {k === "invoice" ? t.invoice : t.estimate}
                  </button>
                ))}
              </div>
            )}
          </div>
          {edit && edit.status === "sent" && (
            <p className="note" style={{ margin: 0 }} data-testid="editing-sent">
              {lang === "es"
                ? `Estás cambiando ${kind === "invoice" ? "la factura" : "el estimado"} ${edit.number}, que ya ${kind === "invoice" ? "fue enviada" : "fue enviado"}. Conserva su número y su enlace: tu cliente ve los cambios en cuanto guardes.`
                : `You're changing ${kind === "invoice" ? "invoice" : "estimate"} ${edit.number}, which was already sent. It keeps its number and its link: your client sees the changes as soon as you save.`}
            </p>
          )}
          {summary && !edit && (
            <div className="msg from-loro rv-say" data-testid="loro-summary">
              <span className="msg-mark" aria-hidden="true"><img src="/brand/loro-icon.svg" alt="" width={28} height={28} /></span>
              <p>{summary.split(" ").map((w, n) => <span key={n} className="w" style={{ animationDelay: `${Math.min(n, 60) * 28}ms` }}>{w} </span>)}</p>
            </div>
          )}
          {transcript && (
            <p className="muted small">
              <strong>{t.heard}:</strong> “{transcript}”
            </p>
          )}
          {summary && defaults.voiceOn && voice.supported && voice.match !== "none" && (
            <div>
              <button className="btn small" onClick={() => voice.speak(summary)} data-testid="listen-again">{t.listenAgain}</button>
            </div>
          )}
          <div>
            <label htmlFor="cust">{t.customerName}</label>
            <input id="cust" value={customer.name} onChange={(e) => setCustomer({ ...customer, name: e.target.value })} />
          </div>
          <div className="row rv-contact">
            <div className="grow"><label htmlFor="cust-phone">{t.customerPhone}</label><input id="cust-phone" type="tel" inputMode="tel" autoComplete="off" value={customer.phone.replace(/^\+1/, "")} onChange={(e) => setCustomer({ ...customer, phone: e.target.value })} /></div>
            <div className="grow"><label htmlFor="cust-email">{t.customerEmail}</label><input id="cust-email" type="email" inputMode="email" autoComplete="off" value={customer.email} onChange={(e) => setCustomer({ ...customer, email: e.target.value })} /></div>
          </div>
          <p className="muted small" style={{ margin: 0 }} data-testid="contact-why">
            {lang === "es" ? `Para mandarle ${kind === "invoice" ? "la factura" : "el estimado"} por texto o correo.` : `To send them the ${kind === "invoice" ? "invoice" : "estimate"} by text or email.`}
          </p>
          <div>
            <label htmlFor="job-address">{t.jobAddress}</label>
            <input id="job-address" value={jobAddress} onChange={(e) => setJobAddress(e.target.value)} maxLength={300} autoComplete="off" data-testid="job-address" />
            <p className="muted small" style={{ margin: "4px 0 0" }} data-testid="job-address-hint">{kind === "invoice" ? t.jobAddressHint : t.jobAddressHintEstimate}</p>
            {!jobAddress.trim() && clientAddress && (
              <button type="button" className="btn small" style={{ marginTop: 8, textAlign: "left", whiteSpace: "normal", height: "auto" }} onClick={() => setJobAddress(clientAddress.address)} data-testid="job-address-use">
                {t.jobAddressUse(clientAddress.name, clientAddress.address)}
              </button>
            )}
          </div>
          {items.map((i, n) => {
            const attention = i.source === "suggested" && !i.confirmed;
            const cents = parseMoney(i.price);
            return (
              <div key={i.key} className={`item${attention ? " attention" : ""}`} data-testid="item" style={{ ["--i" as string]: n }}>
                <div className="row">
                  {i.source === "suggested" && <span className="badge warn">{t.suggested}</span>}
                  {i.source === "catalog" && <span className="badge">{t.fromBefore}</span>}
                  <span className="grow" />
                  <button className="btn small ghost danger" onClick={() => setItems(items.filter((x) => x.key !== i.key))}>
                    {t.remove}
                  </button>
                </div>
                <div className="item-grid">
                  <div><span className="field-label">{t.description}</span>
                    <input aria-label={t.description} value={i.description} onChange={(e) => updateItem(i.key, { description: e.target.value })} /></div>
                  <div><span className="field-label">{t.quantity}</span>
                    <input aria-label={t.quantity} inputMode="decimal" value={i.quantity} onChange={(e) => updateItem(i.key, { quantity: e.target.value })} /></div>
                  <div><span className="field-label">{t.price} ($)</span>
                    <input
                      aria-label={t.price}
                      inputMode="decimal"
                      value={i.price}
                      onChange={(e) => updateItem(i.key, { price: e.target.value, source: "typed", confirmed: true, basis: undefined })}
                    /></div>
                </div>
                {/* Loro's guide for this line: what's typical, to decide with. Tapping an amount is him choosing it. */}
                {ai && <LineGuide lang={lang} description={i.description} quantity={Number(i.quantity) || 1} priceCents={cents} onUse={(c) => updateItem(i.key, { price: centsText(c), source: "typed", confirmed: true, basis: undefined })} />}
                <div style={{ marginTop: 8 }}><span className="field-label">{t.itemDetail}</span>
                  <textarea aria-label={t.itemDetail} data-testid="item-detail" rows={2} maxLength={400} value={i.detail ?? ""} placeholder={t.itemDetailHint}
                    onChange={(e) => updateItem(i.key, { detail: e.target.value })} /></div>
                {i.source === "suggested" && (
                  <div className="stack" style={{ marginTop: 8 }}>
                    {i.basis && <p className="small muted" style={{ margin: 0 }}>{i.basis}</p>}
                    <label className="check">
                      <input type="checkbox" checked={i.confirmed} onChange={(e) => updateItem(i.key, { confirmed: e.target.checked })} />
                      {t.confirmPrice}
                    </label>
                  </div>
                )}
                {cents != null && Number(i.quantity) > 0 && (
                  <p className="small muted" style={{ margin: "6px 0 0", textAlign: "right" }}>
                    {formatMoney(lineTotalCents({ quantity: Number(i.quantity), unitPriceCents: cents }), lang)}
                  </p>
                )}
              </div>
            );
          })}
          <button className="btn" onClick={() => setItems([...items, { key: nextKey++, description: "", quantity: "1", price: "", source: "typed", confirmed: true }])}>
            + {t.addItem}
          </button>
          <div className="row" style={{ justifyContent: "flex-end" }}>
            <span className="muted">{t.subtotal}</span>
            <span className="amount">{formatMoney(preview.subtotalCents, lang)}</span>
          </div>
          {unconfirmed && <p className="note warn">{t.confirmAll}</p>}
        </div>
        <div className="footer-bar">
          {!edit && <button className="btn" onClick={() => setStage("speak")}>{t.back}</button>}
          <button className="btn primary" disabled={!itemsOk || !customer.name.trim()} onClick={() => { setStage("wizard"); goToStep(0); }}>
            {t.next}
          </button>
        </div>
      </section>
    );
  }

  // ---------- wizard ----------
  const setMethod = <K extends keyof PaymentMethods>(k: K, v: PaymentMethods[K] | undefined) => setPayment({ ...payment, [k]: v });
  const last = step === steps.length - 1;

  return (
    <section>
      <p className="muted small" style={{ margin: 0 }}>
        {t.step} {step + 1} {t.of} {steps.length} · {kind === "invoice" ? t.invoice : t.estimate}
      </p>
      <div className="progress"><span style={{ width: `${((step + 1) / steps.length) * 100}%` }} /></div>
      <div className="card stack step-in" data-step={current} key={current}>
        {current === "customer" && (
          <>
            <h2>{t.qCustomer}</h2>
            <div>
              <label htmlFor="c-name">{t.customerName}</label>
              <input id="c-name" value={customer.name} onChange={(e) => { setCustomer({ ...customer, name: e.target.value }); lookupCustomer(e.target.value); }} />
              {suggestions.filter((s) => s.email !== customer.email || s.phone !== customer.phone).length > 0 && (
                <div className="chips" style={{ marginTop: 8 }}>
                  {suggestions.map((s) => (
                    <button key={s.id} className="chip" onClick={() => { setCustomer({ name: s.name, company: s.company, email: s.email, phone: s.phone }); setSuggestions([]); }}>
                      {s.name}{s.company ? ` · ${s.company}` : ""}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div><label htmlFor="c-company">{t.customerCompany}</label><input id="c-company" value={customer.company} onChange={(e) => setCustomer({ ...customer, company: e.target.value })} /></div>
            <div><label htmlFor="c-email">{t.customerEmail}</label><input id="c-email" type="email" inputMode="email" value={customer.email} onChange={(e) => setCustomer({ ...customer, email: e.target.value })} /></div>
            <div><label htmlFor="c-phone">{t.customerPhone}</label><input id="c-phone" type="tel" inputMode="tel" value={customer.phone.replace(/^\+1/, "")} onChange={(e) => setCustomer({ ...customer, phone: e.target.value })} /></div>
            <p className="muted small">{t.contactHint}</p>
          </>
        )}
        {current === "business" && (
          <>
            <h2>{t.qBusiness}</h2>
            <div><label htmlFor="b-name">{t.businessName}</label><input id="b-name" value={business.name} onChange={(e) => setBusiness({ ...business, name: e.target.value })} /></div>
            <div><label htmlFor="b-owner">{t.yourName}</label><input id="b-owner" value={business.ownerName} onChange={(e) => setBusiness({ ...business, ownerName: e.target.value })} /></div>
            <div><label htmlFor="b-phone">{t.yourPhone}</label><input id="b-phone" type="tel" value={business.phone.replace(/^\+1/, "")} onChange={(e) => setBusiness({ ...business, phone: e.target.value })} /></div>
            <div><label htmlFor="b-email">{t.yourEmail}</label><input id="b-email" type="email" value={business.email} onChange={(e) => setBusiness({ ...business, email: e.target.value })} /></div>
            <div><label htmlFor="b-address">{t.yourAddress}</label><input id="b-address" value={business.address} onChange={(e) => setBusiness({ ...business, address: e.target.value })} /></div>
            <p className="muted small">{t.rememberHint}</p>
          </>
        )}
        {current === "tax" && (
          <>
            <h2>{t.qState}</h2>
            <select aria-label={t.qState} value={state} onChange={(e) => setState(e.target.value)}>
              <option value="">—</option>
              {US_STATES.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
            </select>
            <h2 style={{ marginTop: 18 }}>{t.qTax}</h2>
            <div className="chips">
              <button className="chip" aria-pressed={taxEnabled} onClick={() => setTaxEnabled(true)}>{t.yes}</button>
              <button className="chip" aria-pressed={!taxEnabled} onClick={() => setTaxEnabled(false)}>{t.no}</button>
            </div>
            {taxEnabled && (
              <div>
                <label htmlFor="tax">{t.taxRate}</label>
                <input id="tax" inputMode="decimal" value={taxRate} onChange={(e) => setTaxRate(e.target.value)} placeholder="6" />
                <p className="muted small">{t.taxHint}</p>
              </div>
            )}
          </>
        )}
        {current === "due" && (
          <>
            <h2>{kind === "invoice" ? t.qDue : lang === "es" ? "¿Por cuántos días vale el estimado?" : "How many days is the estimate valid?"}</h2>
            <div className="chips">
              {DUE_CHOICES.filter((d) => kind === "invoice" || d > 0).map((d) => (
                <button key={d} className="chip" aria-pressed={dueDays === d} onClick={() => setDueDays(d)}>
                  {d === 0 ? t.onReceipt : t.inDays(d)}
                </button>
              ))}
            </div>
            {kind === "invoice" && (
              <>
                <h2 style={{ marginTop: 18 }}>{t.qReminders}</h2>
                <div className="chips">
                  {REMINDER_CHOICES.map((d) => (
                    <button key={d} className="chip" aria-pressed={reminderDays === d} onClick={() => setReminderDays(d)}>
                      {d === 0 ? t.never : t.everyDays(d)}
                    </button>
                  ))}
                </div>
                <p className="muted small">{t.remindersHint}</p>
              </>
            )}
          </>
        )}
        {current === "late" && (
          <>
            <h2>{t.qLate}</h2>
            <div className="chips">
              <button className="chip" aria-pressed={lateFee.type === "none"} onClick={() => setLateFee({ type: "none" })}>{t.lateNone}</button>
              <button className="chip" aria-pressed={lateFee.type === "flat"} onClick={() => setLateFee({ type: "flat", amountCents: 2500, graceDays: lateFee.type === "none" ? 5 : lateFee.graceDays })}>{t.lateFlat}</button>
              <button className="chip" aria-pressed={lateFee.type === "percent"} onClick={() => setLateFee({ type: "percent", percent: 1.5, graceDays: lateFee.type === "none" ? 5 : lateFee.graceDays })}>{t.latePercent}</button>
            </div>
            {lateFee.type === "flat" && (
              <div><label htmlFor="late-amt">{t.lateAmount}</label>
                <input id="late-amt" inputMode="decimal" defaultValue={centsText(lateFee.amountCents)} onChange={(e) => setLateFee({ ...lateFee, amountCents: parseMoney(e.target.value) ?? 0 })} /></div>
            )}
            {lateFee.type === "percent" && (
              <div><label htmlFor="late-pct">{t.latePercentLabel}</label>
                <input id="late-pct" inputMode="decimal" defaultValue={String(lateFee.percent)} onChange={(e) => setLateFee({ ...lateFee, percent: Number(e.target.value) || 0 })} /></div>
            )}
            {lateFee.type !== "none" && (
              <>
                <div><label htmlFor="grace">{t.graceDays}</label>
                  <input id="grace" inputMode="numeric" value={String(lateFee.graceDays)} onChange={(e) => setLateFee({ ...lateFee, graceDays: Math.max(0, Math.min(90, Number(e.target.value.replace(/\D/g, "")) || 0)) })} /></div>
                <p className="note warn">{t.lateHint}</p>
              </>
            )}
          </>
        )}
        {current === "pay" && (
          <>
            <h2>{t.qPay}</h2>
            <div>
              <div className="pay-option">
                <label className="check"><input type="checkbox" checked={!!payment.zelle?.enabled} onChange={(e) => setMethod("zelle", e.target.checked ? { enabled: true, handle: payment.zelle?.handle ?? business.phone.replace(/^\+1/, "") } : undefined)} />{t.payZelle}</label>
                {payment.zelle?.enabled && <input type="text" aria-label={t.zelleHandle} placeholder={t.zelleHandle} value={payment.zelle.handle} onChange={(e) => setMethod("zelle", { enabled: true, handle: e.target.value })} />}
              </div>
              <div className="pay-option">
                <label className="check"><input type="checkbox" checked={!!payment.venmo?.enabled} onChange={(e) => setMethod("venmo", e.target.checked ? { enabled: true, handle: payment.venmo?.handle ?? "" } : undefined)} />{t.payVenmo}</label>
                {payment.venmo?.enabled && <input type="text" aria-label={t.venmoHandle} placeholder={t.venmoHandle} value={payment.venmo.handle} onChange={(e) => setMethod("venmo", { enabled: true, handle: e.target.value })} />}
              </div>
              <div className="pay-option">
                <label className="check"><input type="checkbox" checked={!!payment.check?.enabled} onChange={(e) => setMethod("check", e.target.checked ? { enabled: true, payableTo: payment.check?.payableTo ?? business.name } : undefined)} />{t.payCheck}</label>
                {payment.check?.enabled && <input type="text" aria-label={t.payableTo} placeholder={t.payableTo} value={payment.check.payableTo} onChange={(e) => setMethod("check", { enabled: true, payableTo: e.target.value })} />}
              </div>
              <div className="pay-option">
                <label className="check"><input type="checkbox" checked={!!payment.bank?.enabled} onChange={(e) => setMethod("bank", e.target.checked ? { enabled: true, details: payment.bank?.details ?? "" } : undefined)} />{t.payBank}</label>
                {payment.bank?.enabled && <textarea aria-label={t.bankDetails} placeholder={t.bankDetails} value={payment.bank.details} onChange={(e) => setMethod("bank", { enabled: true, details: e.target.value })} />}
              </div>
              <div className="pay-option">
                <label className="check"><input type="checkbox" checked={!!payment.cash?.enabled} onChange={(e) => setMethod("cash", e.target.checked ? { enabled: true } : undefined)} />{t.payCash}</label>
              </div>
              <div className="pay-option">
                <label className="check"><input type="checkbox" checked={!!payment.card?.enabled} onChange={(e) => setMethod("card", e.target.checked ? { enabled: true, link: payment.card?.link ?? "" } : undefined)} />{t.payCard}</label>
                {payment.card?.enabled && <input type="text" inputMode="url" aria-label={t.cardLink} placeholder="https://" value={payment.card.link} onChange={(e) => setMethod("card", { enabled: true, link: e.target.value })} />}
              </div>
              <div className="pay-option">
                <label className="check"><input type="checkbox" checked={!!payment.other?.enabled} onChange={(e) => setMethod("other", e.target.checked ? { enabled: true, text: payment.other?.text ?? "" } : undefined)} />{t.payOther}</label>
                {payment.other?.enabled && <input type="text" aria-label={t.otherText} placeholder={t.otherText} value={payment.other.text} onChange={(e) => setMethod("other", { enabled: true, text: e.target.value })} />}
              </div>
            </div>
            <div>
              <label>{t.docLang}</label>
              <div className="chips">
                <button className="chip" aria-pressed={docLang === "es"} onClick={() => setDocLang("es")}>Español</button>
                <button className="chip" aria-pressed={docLang === "en"} onClick={() => setDocLang("en")}>English</button>
              </div>
            </div>
            <div><label htmlFor="notes">{t.notes}</label><textarea id="notes" value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
            <div className="row" style={{ justifyContent: "space-between" }}>
              <span className="muted">{t.total}</span>
              <span className="amount" data-testid="total">{formatMoney(preview.totalCents, lang)}</span>
            </div>
          </>
        )}
        {errors.length > 0 && (
          <div className="note bad" role="alert">
            <ul style={{ margin: 0, paddingLeft: 18 }}>{errors.map((e) => <li key={e}>{e}</li>)}</ul>
          </div>
        )}
      </div>
      <div className="footer-bar">
        <button className="btn" onClick={() => (step === 0 ? (voice.stop(), setStage("review")) : goToStep(step - 1))}>{t.back}</button>
        {last ? (
          <button className="btn primary" disabled={busy || !stepOk()} aria-busy={busy || undefined} onClick={create} data-testid="save-doc">{busy ? t.generating : edit ? t.save : t.generate}</button>
        ) : (
          <button className="btn primary" disabled={!stepOk()} onClick={() => goToStep(step + 1)}>{t.next}</button>
        )}
      </div>
    </section>
  );
}
