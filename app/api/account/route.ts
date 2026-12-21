import { clearedCookie } from "@/lib/auth";
import { deleteMyAccount, updateProfile } from "@/lib/accounts";
import { isDemo } from "@/lib/demo";
import { fail, readJson } from "@/lib/http";
import { routeCtx } from "@/lib/session";

/** The signed-in person's own name. */
export async function PATCH(req: Request) {
  const ctx = await routeCtx();
  if (ctx instanceof Response) return ctx;
  const body = (await readJson(req)) as { name?: unknown } | null;
  const error = await updateProfile(ctx.userId, body?.name);
  if (error) return fail(error, 400);
  return Response.json({ ok: true });
}

/** Deletes the signed-in person's account (an owner's deletes the business). Password and the typed word required. */
export async function DELETE(req: Request) {
  const ctx = await routeCtx();
  if (ctx instanceof Response) return ctx;
  if (isDemo()) return fail("demo", 409);
  const body = (await readJson(req)) as { password?: unknown; confirm?: unknown } | null;
  const word = typeof body?.confirm === "string" ? body.confirm.trim().toUpperCase() : "";
  if (word !== "ELIMINAR" && word !== "DELETE") return fail("confirm_needed", 400);
  const r = await deleteMyAccount(ctx, body?.password);
  if (!r.ok) return fail(r.error, 400);
  const res = Response.json({ ok: true, wholeBusiness: r.wholeBusiness });
  res.headers.append("Set-Cookie", clearedCookie());
  return res;
}
