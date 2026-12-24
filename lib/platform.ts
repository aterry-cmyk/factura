import { EMBEDDED_UA } from "./embedded";

// Where a request came from: the iPhone app, the Android app or the website. The apps say who they
// are in their User-Agent ("LoroNative/1 (iOS)", "LoroNative/1 (Android)"); anything else is the
// website. Used for support tickets and for the console's activity, never to decide what someone may do.

export type Platform = "ios" | "android" | "web";
/** Where an AI call or an event came from: an app, the website, or Loro's WhatsApp number. */
export type Surface = Platform | "whatsapp";
export const SURFACES: Surface[] = ["ios", "android", "web", "whatsapp"];

export function platformOf(userAgent: string | null | undefined): Platform {
  const ua = userAgent ?? "";
  if (!ua.includes(EMBEDDED_UA)) return "web";
  return /\(android\)/i.test(ua) ? "android" : "ios";
}

const clean = (v: string | null | undefined, max: number): string => (v ?? "").replace(/[^\w .+()-]/g, "").trim().slice(0, max);

/**
 * The app's version when the client sends it: the `X-App-Version` header, else nothing. The number
 * in the User-Agent ("LoroNative/1") is the version of the app-to-server contract, not of the app.
 */
export function appVersionOf(headers: Headers): string {
  return clean(headers.get("x-app-version"), 40);
}

/** Platform and version of the request in hand. */
export function clientOf(req: Request): { platform: Platform; appVersion: string } {
  return { platform: platformOf(req.headers.get("user-agent")), appVersion: appVersionOf(req.headers) };
}
