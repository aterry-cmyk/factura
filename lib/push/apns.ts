import { connect } from "node:http2";
import { createPrivateKey, sign } from "node:crypto";

// iPhone notifications straight to Apple (APNs) over HTTP/2 with a token key (.p8), no SDK.
// Without the key, nothing is sent and the app says push isn't set up. Nothing is faked.
//   APNS_KEY_P8  the key file's text (-----BEGIN PRIVATE KEY----- …)
//   APNS_KEY_ID  its 10-character id · APNS_TEAM_ID  the Apple team · APNS_TOPIC  the app's bundle id

export const pushConfigured = (): boolean =>
  Boolean(process.env.APNS_KEY_P8 && /^[A-Z0-9]{10}$/.test(process.env.APNS_KEY_ID ?? "") && /^[A-Z0-9]{10}$/.test(process.env.APNS_TEAM_ID ?? ""));

const topic = () => process.env.APNS_TOPIC || "com.loroai.app";
// TestFlight and App Store builds use Apple's production service; APNS_HOST is for tests.
const host = () => process.env.APNS_HOST || "https://api.push.apple.com";

const b64url = (b: Buffer | string) => Buffer.from(b).toString("base64url");

/** Apple's provider token: ES256 over {iss, iat}, good for an hour; a fresh one every 50 minutes. */
let cached: { jwt: string; at: number } | null = null;
export function providerToken(now = Date.now()): string {
  if (cached && now - cached.at < 50 * 60_000) return cached.jwt;
  const header = b64url(JSON.stringify({ alg: "ES256", kid: process.env.APNS_KEY_ID }));
  const claims = b64url(JSON.stringify({ iss: process.env.APNS_TEAM_ID, iat: Math.floor(now / 1000) }));
  const key = createPrivateKey(process.env.APNS_KEY_P8!.replace(/\\n/g, "\n"));
  const sig = sign("sha256", Buffer.from(`${header}.${claims}`), { key, dsaEncoding: "ieee-p1363" });
  cached = { jwt: `${header}.${claims}.${b64url(sig)}`, at: now };
  return cached.jwt;
}

export interface Push {
  title: string;
  body: string;
  /** The page the app opens when he taps it. */
  url?: string;
}

export type PushResult = { token: string; ok: boolean; gone: boolean; detail: string };

/** One notification to each phone. `gone` = Apple says the token is dead (app deleted, push turned off). */
export async function sendPush(tokens: string[], push: Push): Promise<PushResult[]> {
  if (!pushConfigured() || tokens.length === 0) return [];
  const jwt = providerToken();
  const payload = JSON.stringify({
    aps: { alert: { title: push.title.slice(0, 120), body: push.body.slice(0, 400) }, sound: "default" },
    url: push.url ?? "/",
  });
  return new Promise((resolve) => {
    const client = connect(host());
    const results: PushResult[] = [];
    let left = tokens.length;
    const finish = (r: PushResult) => {
      results.push(r);
      if (--left === 0) {
        client.close();
        resolve(results);
      }
    };
    client.on("error", (err) => {
      client.destroy();
      resolve([...results, ...tokens.slice(results.length).map((token) => ({ token, ok: false, gone: false, detail: `APNs unreachable: ${err.message}` }))]);
    });
    client.setTimeout(15_000, () => client.destroy(new Error("timeout")));
    for (const token of tokens) {
      const req = client.request({
        ":method": "POST",
        ":path": `/3/device/${token}`,
        authorization: `bearer ${jwt}`,
        "apns-topic": topic(),
        "apns-push-type": "alert",
        "apns-priority": "10",
        "content-type": "application/json",
      });
      let status = 0;
      let body = "";
      req.on("response", (h) => (status = Number(h[":status"])));
      req.setEncoding("utf8");
      req.on("data", (c) => (body += c));
      req.on("error", (err) => finish({ token, ok: false, gone: false, detail: err.message }));
      req.on("end", () => {
        const reason = (() => {
          try {
            return (JSON.parse(body) as { reason?: string }).reason ?? "";
          } catch {
            return "";
          }
        })();
        finish({ token, ok: status === 200, gone: status === 410 || reason === "BadDeviceToken" || reason === "Unregistered", detail: status === 200 ? "" : `APNs ${status}: ${reason}` });
      });
      req.end(payload);
    }
  });
}
