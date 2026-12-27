import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FOLLOW_UPS_LIVE, followUpDue, followUpsOn, followUpState, MAX_REMINDERS, nextFollowUp, pickFollowUps } from "@/lib/reminders";
import type { Doc } from "@/lib/types";
import { sampleDoc } from "./fixtures";

// An invoice sent on Oct 1, due Oct 16, reminded every 7 days, never opened.
const inv = (over: Partial<Doc> = {}): Doc => sampleDoc({ sentAt: "2026-10-01T15:00:00Z", viewCount: 0, ...over });
// An estimate sent on Oct 1, valid until Oct 16. Estimates are always saved with reminderDays 0.
const est = (over: Partial<Doc> = {}): Doc => inv({ kind: "estimate", number: "P-0001", reminderDays: 0, lateFee: { type: "none" }, ...over });

// These documents are from October 2026; follow-ups are taken as live since before then, except in
// the last group, which is about the real go-live day.
beforeAll(() => { process.env.FOLLOW_UPS_SINCE = "2026-01-01"; });
afterAll(() => { delete process.env.FOLLOW_UPS_SINCE; });

describe("when Loro writes to a client on its own", () => {
  it("never on the day it was sent, even when it's due that day", () => {
    const dueOnReceipt = inv({ dueDate: "2026-10-01" });
    expect(followUpDue(dueOnReceipt, "2026-10-01")).toBeNull();
    expect(followUpDue(inv(), "2026-10-01")).toBeNull();
  });

  it("not opened: two days after sending, and once more at five", () => {
    expect(followUpDue(inv(), "2026-10-02")).toBeNull();
    expect(followUpDue(inv(), "2026-10-03")).toBe("unopened");
    const once = inv({ reminderCount: 1, followUpsSent: [{ kind: "unopened", on: "2026-10-03" }] });
    expect(followUpDue(once, "2026-10-05")).toBeNull();
    expect(followUpDue(once, "2026-10-06")).toBe("unopened");
    const twice = inv({ reminderCount: 2, followUpsSent: [{ kind: "unopened", on: "2026-10-03" }, { kind: "unopened", on: "2026-10-06" }] });
    expect(followUpDue(twice, "2026-10-10")).toBeNull();
    // Once the client has opened it, that step is over.
    expect(followUpDue(inv({ viewCount: 1 }), "2026-10-03")).toBeNull();
  });

  it("the day before it's due, the day it's due, then every N days after", () => {
    const seen = inv({ viewCount: 2 });
    expect(followUpDue(seen, "2026-10-14")).toBeNull();
    expect(followUpDue(seen, "2026-10-15")).toBe("due_soon");
    expect(followUpDue(seen, "2026-10-16")).toBe("due");
    expect(followUpDue(seen, "2026-10-17")).toBeNull();
    expect(followUpDue(seen, "2026-10-22")).toBeNull();
    expect(followUpDue(seen, "2026-10-23")).toBe("overdue");
    // Each step once.
    const told = inv({ viewCount: 2, reminderCount: 2, followUpsSent: [{ kind: "due_soon", on: "2026-10-15" }, { kind: "due", on: "2026-10-16" }] });
    expect(followUpDue(told, "2026-10-15")).toBeNull();
    expect(followUpDue(told, "2026-10-16")).toBeNull();
    // Overdue counts from the last time it was told about the due date.
    const late = inv({ viewCount: 2, reminderCount: 3, followUpsSent: [{ kind: "due", on: "2026-10-16" }, { kind: "overdue", on: "2026-10-23" }] });
    expect(followUpDue(late, "2026-10-29")).toBeNull();
    expect(followUpDue(late, "2026-10-30")).toBe("overdue");
  });

  it("an invoice reminded before follow-ups existed goes by its last reminder", () => {
    const old = inv({ viewCount: 1, reminderCount: 2, lastReminderAt: "2026-10-23T15:00:00Z" });
    expect(followUpDue(old, "2026-10-29")).toBeNull();
    expect(followUpDue(old, "2026-10-30")).toBe("overdue");
  });

  it("an overdue invoice nobody opened is told it's overdue, not sent again as new", () => {
    expect(followUpDue(inv(), "2026-10-23")).toBe("overdue");
    expect(followUpDue(inv({ followUpsSent: [{ kind: "overdue", on: "2026-10-23" }], reminderCount: 1 }), "2026-10-24")).toBeNull();
  });

  it("an estimate: not opened, then once when it's about to expire; nothing after", () => {
    expect(followUpsOn(est())).toBe(true);
    expect(followUpDue(est(), "2026-10-03")).toBe("unopened");
    const seen = est({ viewCount: 1 });
    expect(followUpDue(seen, "2026-10-13")).toBeNull();
    expect(followUpDue(seen, "2026-10-14")).toBe("expiring");
    expect(followUpDue(seen, "2026-10-16")).toBe("expiring");
    expect(followUpDue(est({ viewCount: 1, reminderCount: 1, followUpsSent: [{ kind: "expiring", on: "2026-10-14" }] }), "2026-10-15")).toBeNull();
    expect(followUpDue(seen, "2026-10-17")).toBeNull();
    expect(followUpDue(est(), "2026-10-20")).toBeNull();
  });

  it("never for a draft, paid, void or accepted document, 'never remind', the switch off, no contact, or past the limit", () => {
    for (const status of ["draft", "paid", "void", "accepted"] as const) expect(followUpDue(inv({ status }), "2026-10-23")).toBeNull();
    expect(followUpDue(inv({ reminderDays: 0 }), "2026-10-23")).toBeNull();
    expect(followUpDue(inv({ followUpsOn: false }), "2026-10-23")).toBeNull();
    expect(followUpDue(est({ followUpsOn: false }), "2026-10-03")).toBeNull();
    expect(followUpDue(inv({ customer: { name: "Juan", company: "", email: "", phone: "" } }), "2026-10-23")).toBeNull();
    expect(followUpDue(inv({ reminderCount: MAX_REMINDERS }), "2026-12-20")).toBeNull();
    expect(MAX_REMINDERS).toBe(8);
  });
});

describe("what the document's page says comes next", () => {
  it("is the first day the job itself would write", () => {
    expect(nextFollowUp(inv(), "2026-10-01")).toEqual({ on: "2026-10-03", kind: "unopened" });
    expect(nextFollowUp(inv({ viewCount: 1 }), "2026-10-05")).toEqual({ on: "2026-10-15", kind: "due_soon" });
    expect(nextFollowUp(inv({ viewCount: 1 }), "2026-10-17")).toEqual({ on: "2026-10-23", kind: "overdue" });
  });
  it("is tomorrow at the earliest once Loro has written today", () => {
    const d = inv({ reminderCount: 1, followUpsSent: [{ kind: "overdue", on: "2026-10-23" }], lastReminderAt: "2026-10-23T16:00:00Z" });
    expect(nextFollowUp(d, "2026-10-23")).toEqual({ on: "2026-10-30", kind: "overdue" });
  });
  it("is nothing when it's off, closed, or finished", () => {
    expect(followUpState(inv({ followUpsOn: false, reminderCount: 2 }), "2026-10-05")).toEqual({ on: false, sent: 2, next: null });
    expect(followUpState(inv({ status: "paid", reminderCount: 3 }), "2026-10-05")).toEqual({ on: true, sent: 3, next: null });
    expect(followUpState(inv({ reminderDays: 0 }), "2026-10-05")).toEqual({ on: false, sent: 0, next: null });
    expect(nextFollowUp(est({ viewCount: 1, followUpsSent: [{ kind: "expiring", on: "2026-10-14" }], reminderCount: 1 }), "2026-10-15")).toBeNull();
  });
});

describe("one message per client per day", () => {
  const A = "acct|maria";
  const B = "acct|pedro";
  it("of a client's documents, writes about the one that matters most", () => {
    const overdue = inv({ id: "1", number: "F-0001", viewCount: 1, dueDate: "2026-10-10" });
    const older = inv({ id: "2", number: "F-0002", viewCount: 1, dueDate: "2026-10-03" });
    const unopened = inv({ id: "3", number: "F-0003", dueDate: "2026-11-30" });
    const picked = pickFollowUps([{ doc: unopened, client: A }, { doc: overdue, client: A }, { doc: older, client: A }], "2026-10-17", new Set());
    expect(picked).toHaveLength(1);
    expect(picked[0].doc.number).toBe("F-0002");
    expect(picked[0].kind).toBe("overdue");
  });
  it("each client gets their own, and one who already heard from the business today gets none", () => {
    const d1 = inv({ id: "1", number: "F-0001" });
    const d2 = inv({ id: "2", number: "F-0002" });
    expect(pickFollowUps([{ doc: d1, client: A }, { doc: d2, client: B }], "2026-10-03", new Set()).map((p) => p.doc.number).sort()).toEqual(["F-0001", "F-0002"]);
    expect(pickFollowUps([{ doc: d1, client: A }, { doc: d2, client: B }], "2026-10-03", new Set([A])).map((p) => p.doc.number)).toEqual(["F-0002"]);
  });
  it("writes to nobody when nothing is due", () => {
    expect(pickFollowUps([{ doc: inv(), client: A }], "2026-10-02", new Set())).toEqual([]);
  });
});

describe("documents sent before follow-ups went live", () => {
  const live = () => { delete process.env.FOLLOW_UPS_SINCE; };
  const back = () => { process.env.FOLLOW_UPS_SINCE = "2026-01-01"; };
  it("keep only the reminders they always had: the due date, and every N days after", () => {
    live();
    try {
      expect(FOLLOW_UPS_LIVE).toBe("2026-12-27");
      // Sent Dec 20, due Jan 4, never opened: no "not opened" and no "due tomorrow" message.
      const old = inv({ sentAt: "2026-12-20T15:00:00Z", issueDate: "2026-12-20", dueDate: "2027-01-04" });
      expect(followUpDue(old, "2026-12-28")).toBeNull();
      expect(followUpDue(old, "2027-01-03")).toBeNull();
      expect(followUpDue(old, "2027-01-04")).toBe("due");
      expect(followUpDue(old, "2027-01-11")).toBe("overdue");
      expect(nextFollowUp(old, "2026-12-28")).toEqual({ on: "2027-01-04", kind: "due" });
      // An older estimate is left alone altogether.
      const oldEst = est({ sentAt: "2026-12-20T15:00:00Z", issueDate: "2026-12-20", dueDate: "2027-01-04" });
      expect(followUpDue(oldEst, "2026-12-28")).toBeNull();
      expect(followUpDue(oldEst, "2027-01-03")).toBeNull();
      // Marked sent by copying its link, so no sending time was kept: its own date decides.
      expect(followUpDue(inv({ sentAt: null, issueDate: "2026-12-20", dueDate: "2027-01-04" }), "2027-01-03")).toBeNull();
      // Sent on the day it went live or after: everything.
      const fresh = inv({ sentAt: "2026-12-27T15:00:00Z", issueDate: "2026-12-27", dueDate: "2027-01-11" });
      expect(followUpDue(fresh, "2026-12-29")).toBe("unopened");
      expect(followUpDue(inv({ ...fresh, viewCount: 1 }), "2027-01-10")).toBe("due_soon");
      expect(followUpDue(est({ sentAt: "2026-12-27T15:00:00Z", issueDate: "2026-12-27", dueDate: "2027-01-11", viewCount: 1 }), "2027-01-09")).toBe("expiring");
    } finally {
      back();
    }
  });
});
