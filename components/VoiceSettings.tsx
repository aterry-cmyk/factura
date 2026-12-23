"use client";

import { useEffect, useRef, useState } from "react";
import { dict } from "@/lib/i18n";
import type { Lang } from "@/lib/types";
import { azureVoiceFor, azureVoiceLabel, voiceChoice, COUNTRIES, countryName, localeFor, type VoiceChoice, type VoiceGender } from "@/lib/voice";
import { useVoice } from "./useVoice";

export function VoiceSettings({
  lang,
  country: initialCountry,
  voiceOn: initialOn,
  voiceGender: initialGender,
  voiceName: initialName = "",
  cloud,
}: {
  lang: Lang;
  country: string;
  voiceOn: boolean;
  voiceGender: VoiceGender;
  voiceName?: string;
  cloud: boolean;
}) {
  const t = dict(lang);
  const [country, setCountry] = useState(initialCountry);
  const [on, setOn] = useState(initialOn);
  const [msg, setMsg] = useState<{ kind: "" | "bad"; text: string } | null>(null);
  const [gender, setGender] = useState<VoiceGender>(initialGender);
  const [picked, setPicked] = useState(initialName);
  const voice = useVoice(localeFor(country, lang), on, cloud, `${country}-${gender}-${picked}`);

  // The voices to pick by ear: only the ones Loro's Azure account really has.
  const [choices, setChoices] = useState<VoiceChoice[] | null>(null);
  const [current, setCurrent] = useState("");
  useEffect(() => {
    if (!cloud) return;
    let live = true;
    fetch("/api/voices")
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { voices: VoiceChoice[]; current: string } | null) => {
        if (!live) return;
        setChoices(j?.voices ?? []);
        setCurrent(j?.current ?? "");
      })
      .catch(() => live && setChoices([]));
    return () => {
      live = false;
    };
  }, [cloud, country, gender]);

  // A sample of one voice, without choosing it.
  const sampler = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState("");
  async function sample(name: string) {
    sampler.current?.pause();
    voice.stop();
    if (playing === name) return setPlaying("");
    setPlaying(name);
    const a = (sampler.current ??= new Audio());
    a.onended = () => setPlaying("");
    a.onerror = () => setPlaying("");
    try {
      const res = await fetch("/api/speak", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: t.voiceSample, voice: name }) });
      if (!res.ok) throw new Error(String(res.status));
      a.src = URL.createObjectURL(await res.blob());
      await a.play();
    } catch {
      setPlaying("");
      setMsg({ kind: "bad", text: lang === "es" ? "Esa voz no se pudo escuchar ahora. Prueba otra." : "That voice couldn't play just now. Try another." });
    }
  }
  async function choose(name: string) {
    setPicked(name);
    setCurrent(name);
    await save({ voiceName: name });
  }

  async function save(patch: { country?: string; voiceOn?: boolean; voiceGender?: VoiceGender; voiceName?: string | null }) {
    const res = await fetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    }).catch(() => null);
    setMsg(res?.ok ? { kind: "", text: t.saved } : { kind: "bad", text: t.errorGeneric });
    return Boolean(res?.ok);
  }

  const place = countryName(country, lang);
  const status = cloud
    ? (() => {
        const name = current || picked || azureVoiceFor(country, lang, gender, picked).name;
        return t.voiceAzure(voiceChoice(name)?.label ?? azureVoiceLabel(name), voiceChoice(name)?.[lang] ?? "");
      })()
    : !voice.supported
    ? t.voiceUnsupported
    : !voice.loaded
      ? ""
      : voice.match === "exact"
        ? t.voiceExact(place)
        : voice.match === "language" && voice.voice
          ? t.voiceNear(place, `${voice.voice.name}, ${voice.voice.lang}`)
          : t.voiceNone;

  return (
    <section className="card stack" id="voice" data-testid="voice-settings">
      <h3 style={{ margin: 0 }}>{t.voiceTitle}</h3>
      <div>
        <label htmlFor="country">{t.country}</label>
        <select
          id="country"
          value={country}
          onChange={(e) => {
            setCountry(e.target.value);
            save({ country: e.target.value });
          }}
        >
          {COUNTRIES.map((c) => (
            <option key={c.code} value={c.code}>{c[lang]}</option>
          ))}
        </select>
        <p className="muted small">{t.countryHint}</p>
      </div>
      <label className="check">
        <input
          type="checkbox"
          checked={on}
          onChange={(e) => {
            setOn(e.target.checked);
            save({ voiceOn: e.target.checked });
          }}
        />
        {t.voiceOnLabel}
      </label>
      {cloud && choices && choices.length > 0 ? (
        <div>
          <label id="voice-pick-label">{lang === "es" ? "Elige la voz de Loro" : "Pick Loro's voice"}</label>
          <p className="muted small" style={{ margin: "2px 0 8px" }}>
            {lang === "es" ? "Toca ▶ para escucharla y elige la que te guste." : "Tap ▶ to hear it, then pick the one you like."}
          </p>
          <ul className="voice-list" role="radiogroup" aria-labelledby="voice-pick-label" data-testid="voice-list">
            {choices.map((v) => {
              const on = current === v.name;
              return (
                <li key={v.name} className={`voice-row${on ? " on" : ""}`}>
                  <button
                    type="button"
                    className={`voice-play${playing === v.name ? " playing" : ""}`}
                    onClick={() => sample(v.name)}
                    aria-label={`${lang === "es" ? "Escuchar a" : "Hear"} ${v.label}, ${v[lang]}`}
                  >
                    {playing === v.name ? (
                      <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="6" width="3.5" height="12" rx="1" /><rect x="13.5" y="6" width="3.5" height="12" rx="1" /></svg>
                    ) : (
                      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5z" /></svg>
                    )}
                  </button>
                  <button type="button" role="radio" aria-checked={on} className="voice-pick" onClick={() => choose(v.name)}>
                    <span className="vn">{v.label}{v.hd && <span className="hd">HD</span>}</span>
                    <span className="vd">{v[lang]}</span>
                    <span className="vc" aria-hidden="true">{on ? "✓" : ""}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ) : cloud && choices !== null ? (
        <div>
          <label>{t.voiceWho}</label>
          <div className="chips">
            {(["female", "male"] as const).map((g) => (
              <button
                key={g}
                className="chip"
                aria-pressed={gender === g}
                onClick={() => {
                  setGender(g);
                  save({ voiceGender: g });
                }}
              >
                {g === "female" ? t.voiceFemale : t.voiceMale}
              </button>
            ))}
          </div>
        </div>
      ) : null}
      {status && <p className={`note ${voice.match === "exact" ? "" : "warn"}`} data-testid="voice-status">{status}</p>}
      {voice.supported && voice.match !== "none" && (
        <div>
          <button className="btn" onClick={() => voice.speak(t.voiceSample, true)}>🔊 {t.testVoice}</button>
        </div>
      )}
      {msg && <p className={`note ${msg.kind}`} role="status">{msg.text}</p>}
    </section>
  );
}
