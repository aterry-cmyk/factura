import type { Lang } from "@/lib/types";

// The moving picture on the screens before sign-in: three columns of rounded tiles drifting slowly
// upward, each at its own speed, looping forever. Loro's story in tiles: he listens, writes the
// invoice, sends it and the money comes in. Loro tiles are the transparent cutouts on a brand
// colour (never the .jpg/.mp4 files, whose white background showed as a box around him); the
// product tiles are drawn here, not screenshots. Decoration only: hidden from screen readers.

type Tile =
  | { kind: "loro"; pose: "hola" | "habla" | "escribe" | "pagada"; tone: "sun" | "forest" | "mint" | "sky" }
  | { kind: "invoice" | "voice" | "sent" | "money" | "estimate" | "talk" };

const COLUMNS: Tile[][] = [
  [{ kind: "loro", pose: "hola", tone: "sun" }, { kind: "invoice" }, { kind: "loro", pose: "escribe", tone: "sky" }, { kind: "sent" }],
  [{ kind: "voice" }, { kind: "loro", pose: "habla", tone: "forest" }, { kind: "money" }, { kind: "loro", pose: "pagada", tone: "mint" }],
  [{ kind: "loro", pose: "escribe", tone: "mint" }, { kind: "estimate" }, { kind: "talk" }, { kind: "loro", pose: "hola", tone: "sky" }, { kind: "loro", pose: "pagada", tone: "sun" }],
];

// Bar heights of the little voice wave, in percent.
const WAVE = [35, 70, 50, 95, 60, 30, 80, 55, 90, 40, 65, 30];

function TileBody({ tile, es }: { tile: Tile; es: boolean }) {
  if (tile.kind === "loro") return <img src={`/brand/loro-${tile.pose}.png`} alt="" width={240} height={240} decoding="async" />;
  if (tile.kind === "invoice" || tile.kind === "estimate") {
    const invoice = tile.kind === "invoice";
    return (
      <>
        <small>{invoice ? (es ? "Factura F-0012" : "Invoice F-0012") : es ? "Estimado E-0031" : "Estimate E-0031"}</small>
        <b>{invoice ? "Ana Ruiz" : "Luis Mora"}</b>
        <span className="clg-lines"><i /><i /><i /></span>
        <span className="clg-row">
          <strong>{invoice ? "$1,200" : "$4,800"}</strong>
          <em className={invoice ? "" : "wait"}>{invoice ? (es ? "Pagada" : "Paid") : es ? "Enviado" : "Sent"}</em>
        </span>
      </>
    );
  }
  if (tile.kind === "voice") {
    return (
      <>
        <span className="clg-wave">{WAVE.map((h, i) => <i key={i} style={{ height: `${h}%` }} />)}</span>
        <q>{es ? "Pinté la sala…" : "I painted the living room…"}</q>
      </>
    );
  }
  if (tile.kind === "sent") {
    return (
      <>
        <span className="clg-msg">{es ? "Aquí está tu factura, Ana 👋" : "Here's your invoice, Ana 👋"}</span>
        <small>{es ? "Enviada" : "Sent"} <span className="clg-ticks">✓✓</span></small>
      </>
    );
  }
  if (tile.kind === "talk") {
    return (
      <>
        <span className="clg-mic">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
            <rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" />
          </svg>
        </span>
        <small>{es ? "Dile a Loro" : "Tell Loro"}</small>
      </>
    );
  }
  return (
    <>
      <strong>$2,450</strong>
      <small>{es ? "cobrado este mes" : "collected this month"}</small>
    </>
  );
}

export function AuthCollage({ lang }: { lang: Lang }) {
  const es = lang === "es";
  return (
    <div className="clg" aria-hidden="true" data-testid="auth-collage">
      {COLUMNS.map((tiles, c) => (
        <div className="clg-col" key={c}>
          {/* Each column holds its tiles four times: sliding up by one copy loops without a seam, and
              three copies are always enough to fill a tall, narrow window. */}
          <div className="clg-track">
            {[...tiles, ...tiles, ...tiles, ...tiles].map((tile, i) => (
              <div
                key={i}
                className={`clg-tile ${tile.kind === "loro" ? `bird ${tile.tone}` : tile.kind}`}
                // The order tiles pop in when the screen opens: row by row, left to right. Only the
                // first copy is in view then.
                style={{ ["--i" as string]: i < tiles.length ? i * COLUMNS.length + c : 0 }}
              >
                <TileBody tile={tile} es={es} />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
