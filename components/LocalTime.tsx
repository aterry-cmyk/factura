"use client";

import { useEffect, useState } from "react";
import type { Lang } from "@/lib/types";

const format = (iso: string, lang: Lang, timeZone?: string): string =>
  new Date(iso).toLocaleString(lang === "es" ? "es-US" : "en-US", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", ...(timeZone ? { timeZone } : {}) });

/**
 * A moment shown in the reader's own time zone. The server doesn't know it, so the page arrives with
 * the time in UTC (marked as such) and switches to local time once it is on screen.
 */
export function LocalTime({ iso, lang }: { iso: string; lang: Lang }) {
  const [text, setText] = useState(`${format(iso, lang, "UTC")} UTC`);
  useEffect(() => setText(format(iso, lang)), [iso, lang]);
  return <time dateTime={iso}>{text}</time>;
}
