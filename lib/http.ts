/** Errors go to the server log with their real text; the browser only gets a short code. */
export function fail(code: string, status: number, err?: unknown): Response {
  if (err) console.error(`[${code}]`, err);
  return Response.json({ error: code }, { status });
}

/** Data the phone app reads: always fresh, never kept by a cache on the way. */
export function fresh(body: unknown): Response {
  return Response.json(body, { headers: { "Cache-Control": "no-store" } });
}

export async function readJson(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    return null;
  }
}

/** The caller's address as Vercel reports it, for slowing down guessing. */
export function clientIp(req: Request): string {
  return (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim().slice(0, 64) || "local";
}

/**
 * A short code for what went wrong with an AI call, when the owner can act on it: "ai_key" means
 * the provider rejected our key (set up in the deployment, not in the app). Anything else is null.
 */
export function aiErrorCode(err: unknown): "ai_key" | null {
  const status = (err as { status?: unknown })?.status;
  return status === 401 || status === 403 ? "ai_key" : null;
}
