import type Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import { askLoro, plainReply, readTurns } from "@/lib/ai/loro";
import type { AiClient } from "@/lib/ai/parse";
import { appGuide, loroSystemPrompt } from "@/lib/ai/prompts/loro";
import { aiErrorCode } from "@/lib/http";
import { pageOf } from "@/lib/loro/context";
import { aiSetupMessage } from "@/lib/plans";

const msg = (content: unknown[], stop = "end_turn") =>
  ({ id: "m", type: "message", role: "assistant", model: "claude-test", stop_reason: stop, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 5 }, content }) as unknown as Anthropic.Message;
const script = (...answers: Anthropic.Message[]) => {
  const calls: Anthropic.MessageCreateParamsNonStreaming[] = [];
  const client: AiClient = { create: async (p) => { calls.push(p); return answers.shift()!; } };
  return { client, calls };
};
const PLAN = { milestones: [
  { name: "Anticipo", share_percent: 20, days: 1, steps: ["Fecha"] },
  { name: "Trabajo", share_percent: 60, days: 5, steps: ["Hacerlo"] },
  { name: "Entrega", share_percent: 20, days: 1, steps: ["Recorrido"] },
] };

describe("Loro's chat", () => {
  it("knows which page a path is", () => {
    const id = "11111111-1111-1111-1111-111111111111";
    expect(pageOf("/projects/new")).toEqual({ kind: "planner", id: null });
    expect(pageOf(`/projects/${id}?tab=cambios`)).toEqual({ kind: "project", id });
    expect(pageOf(`/projects/${id}/pnl`)).toEqual({ kind: "project", id });
    expect(pageOf("/projects")).toEqual({ kind: "projects", id: null });
    expect(pageOf(`/documents/${id}`)).toEqual({ kind: "document", id });
    expect(pageOf("/documents/not-an-id")).toEqual({ kind: "documents", id: null });
    expect(pageOf(`/clients/${id}/`)).toEqual({ kind: "client", id });
    expect(pageOf("/settings/crew")).toEqual({ kind: "settings", id: null });
    expect(pageOf("/")).toEqual({ kind: "home", id: null });
  });

  it("reads the browser's conversation strictly", () => {
    expect(readTurns([{ role: "user", text: " ¿Cuánto me deben? " }])).toEqual([{ role: "user", text: "¿Cuánto me deben?" }]);
    expect(readTurns([{ role: "user", text: "a" }, { role: "assistant", text: "b" }, { role: "user", text: "c" }])).toHaveLength(3);
    expect(readTurns([])).toBeNull();
    expect(readTurns([{ role: "assistant", text: "hola" }])).toBeNull();
    expect(readTurns([{ role: "user", text: "a" }, { role: "assistant", text: "b" }])).toBeNull();
    expect(readTurns([{ role: "user", text: "a" }, { role: "user", text: "b" }])).toBeNull();
    expect(readTurns([{ role: "user", text: "" }])).toBeNull();
    expect(readTurns([{ role: "system", text: "x" }])).toBeNull();
    expect(readTurns([{ role: "user", text: "x".repeat(5000) }])![0].text).toHaveLength(2000);
  });

  it("strips the markdown the model slips in", () => {
    expect(plainReply("**Te deben $500.**\n\n## Facturas\n* F-1\n* F-2")).toBe("Te deben $500.\n\nFacturas\n- F-1\n- F-2");
    expect(plainReply("El total es `$25,000.00` y *falta* poco.")).toBe("El total es $25,000.00 y falta poco.");
  });

  it("answers from the page and tells the model the rules and the guide", async () => {
    const { client, calls } = script(msg([{ type: "text", text: "**Te deben $1,200.00.**" }]));
    const r = await askLoro({ lang: "es", facts: "Owed: $1,200.00", canPlan: false, turns: [{ role: "user", text: "¿Cuánto me deben?" }], client });
    expect(r).toMatchObject({ ok: true, reply: "Te deben $1,200.00.", plan: null });
    const p = calls[0];
    expect(String(p.system)).toContain("You are Loro");
    expect(String(p.system)).toContain("Never invent a number");
    expect(String(p.system)).toContain(appGuide("es").split("\n")[1]);
    expect(String(p.system)).toContain("cannot make a plan here");
    expect(p.tools).toBeUndefined();
    expect(String(p.messages[0].content)).toContain("<page>\nOwed: $1,200.00\n</page>");
  });

  it("on the new-project page a plan comes back checked, and a broken one is refused", async () => {
    const good = script(msg([{ type: "text", text: "Listo." }, { type: "tool_use", id: "t", name: "plan_project", input: PLAN }], "tool_use"));
    const r = await askLoro({ lang: "es", facts: "Project name typed: Baño", canPlan: true, turns: [{ role: "user", text: "proponme el plan" }], client: good.client });
    expect(r.ok && r.plan?.map((m) => m.sharePercent)).toEqual([20, 60, 20]);
    expect((good.calls[0].tools?.[0] as { name?: string })?.name).toBe("plan_project");
    expect(String(good.calls[0].system)).toContain("call the plan_project tool");

    const bad = script(msg([{ type: "tool_use", id: "t", name: "plan_project", input: { milestones: [{ name: "Solo uno", share_percent: 100, days: 1, steps: ["x"] }] } }], "tool_use"));
    const r2 = await askLoro({ lang: "es", facts: "", canPlan: true, turns: [{ role: "user", text: "plan" }], client: bad.client });
    expect(r2.ok).toBe(false);

    // Without the planner's permission a plan call is ignored and the text is the answer.
    const stray = script(msg([{ type: "text", text: "Aquí no puedo planear." }, { type: "tool_use", id: "t", name: "plan_project", input: PLAN }], "tool_use"));
    const r3 = await askLoro({ lang: "en", facts: "", canPlan: false, turns: [{ role: "user", text: "plan" }], client: stray.client });
    expect(r3).toMatchObject({ ok: true, plan: null, reply: "Aquí no puedo planear." });
    expect(stray.calls[0].tools).toBeUndefined();
  });

  it("a rejected key is named, not hidden behind a generic failure", () => {
    expect(aiErrorCode({ status: 401 })).toBe("ai_key");
    expect(aiErrorCode({ status: 403 })).toBe("ai_key");
    expect(aiErrorCode({ status: 500 })).toBeNull();
    expect(aiErrorCode(new Error("x"))).toBeNull();
    expect(aiSetupMessage("ai_key", "es")).toContain("rechazada");
    expect(aiSetupMessage("ai_setup", "en")).toContain("isn't connected");
    expect(aiSetupMessage("plan_failed", "en")).toBeNull();
    expect(loroSystemPrompt("en", { canPlan: false })).toContain("Answer in English");
  });
});
