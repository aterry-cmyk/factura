import { fail, readJson } from "@/lib/http";
import { routeCtx } from "@/lib/session";
import { getDocument, setCustomerContact } from "@/lib/store";
import { normalizePhone } from "@/lib/validate";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * The client's cell number and email, asked for when a document is about to be sent and has
 * neither. Saved on the document and on the client, so the next one already has them.
 * A field left out isn't touched; "" clears it.
 */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await routeCtx();
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const body = (await readJson(req)) as { phone?: unknown; email?: unknown } | null;
  const patch: { phone?: string; email?: string } = {};
  if (typeof body?.phone === "string") {
    const phone = normalizePhone(body.phone.trim().slice(0, 40));
    if (phone === null) return fail("phone_invalid", 400);
    patch.phone = phone;
  }
  if (typeof body?.email === "string") {
    const email = body.email.trim().slice(0, 200).toLowerCase();
    if (email && !EMAIL.test(email)) return fail("invalid_email", 400);
    patch.email = email;
  }
  if (patch.phone === undefined && patch.email === undefined) return fail("invalid", 400);
  const doc = await getDocument(ctx.accountId, id);
  if (!doc) return fail("not_found", 404);
  if (doc.status === "void") return fail("closed", 409);
  try {
    const customer = await setCustomerContact(ctx.accountId, id, patch);
    if (!customer) return fail("closed", 409);
    return Response.json({ customer });
  } catch (err) {
    return fail("save_failed", 500, err);
  }
}
