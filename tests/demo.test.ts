import { afterEach, describe, expect, it } from "vitest";
import { DEMO_AI_PER_DAY, isDemo, isDemoEmail } from "@/lib/demo";
import { blockMessage } from "@/lib/plans";
import { TOUR } from "@/components/DemoTour";

// The public demo's rules: it's off unless the deployment says so, its sign-ins are recognisable,
// the AI cap has a plain message, and every tour step either has a page or is skipped.
describe("demo", () => {
  const was = process.env.NEXT_PUBLIC_LORO_DEMO;
  afterEach(() => { process.env.NEXT_PUBLIC_LORO_DEMO = was; });

  it("is off unless the deployment turns it on", () => {
    delete process.env.NEXT_PUBLIC_LORO_DEMO;
    expect(isDemo()).toBe(false);
    process.env.NEXT_PUBLIC_LORO_DEMO = "true";
    expect(isDemo()).toBe(false);
    process.env.NEXT_PUBLIC_LORO_DEMO = "1";
    expect(isDemo()).toBe(true);
  });

  it("knows a demo sign-in from a real one", () => {
    expect(isDemoEmail("visit-0a1b2c3d4e5f6a7b@demo.loro.invalid")).toBe(true);
    expect(isDemoEmail("jose@example.com")).toBe(false);
    expect(isDemoEmail("demo.loro.invalid@gmail.com")).toBe(false);
  });

  it("has a daily AI cap and says so plainly", () => {
    expect(DEMO_AI_PER_DAY).toBeGreaterThan(0);
    expect(blockMessage("demo_ai", "es")).toMatch(/demo/i);
    expect(blockMessage("demo_ai", "en")).toMatch(/demo/i);
  });

  it("has a page for every tour step, or skips it when that part doesn't exist", () => {
    const ids = { invoiceId: "i1", estimateId: "e1", projectId: "p1" };
    const none = { invoiceId: null, estimateId: null, projectId: null };
    for (const step of TOUR) {
      expect(step.path(ids)).toMatch(/^\//);
      expect(step.es[0] && step.es[1] && step.en[0] && step.en[1]).toBeTruthy();
    }
    expect(TOUR.filter((s) => s.path(none) === null).length).toBeGreaterThan(0);
  });
});
