import { appClient } from "@/lib/app-api";
import { fail, fresh } from "@/lib/http";
import { listClients } from "@/lib/projects-store";
import { routeCtx } from "@/lib/session";

/** Every client of the business, by name, with what each owes and has paid (the Clientes list). */
export async function GET() {
  const ctx = await routeCtx();
  if (ctx instanceof Response) return ctx;
  try {
    return fresh({ clients: (await listClients(ctx.accountId)).map(appClient) });
  } catch (err) {
    return fail("load_failed", 500, err);
  }
}
