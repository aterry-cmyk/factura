import { cleanName } from "@/lib/auth";
import { decideChangeOrderByToken } from "@/lib/change-orders-store";
import { fail, readJson } from "@/lib/http";

/**
 * The customer approves or declines a change order from their project link, with their name as
 * the signature. No sign-in: the link is the key. Only a sent one, only once.
 */
export async function POST(req: Request, { params }: { params: Promise<{ token: string; coId: string }> }) {
  const { token, coId } = await params;
  const body = (await readJson(req)) as { decision?: unknown; name?: unknown } | null;
  const name = cleanName(body?.name);
  if (!name) return fail("name_missing", 400);
  if (body?.decision !== "approve" && body?.decision !== "decline") return fail("invalid", 400);
  const co = await decideChangeOrderByToken(token, coId, body.decision, name);
  if (!co) return fail("not_decidable", 409);
  return Response.json({ ok: true, status: co.status });
}
