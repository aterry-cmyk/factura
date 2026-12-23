import { describe, expect, it } from "vitest";
import { EMBEDDED_CLASS, EMBEDDED_SCRIPT, isEmbeddedUA } from "@/lib/embedded";

const SAFARI = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

/** Runs the <head> script against a stand-in browser and returns the classes it put on <html>. */
function classesFor(userAgent: string | undefined): string[] {
  const added: string[] = [];
  const navigator = userAgent === undefined ? undefined : { userAgent };
  const document = { documentElement: { classList: { add: (c: string) => added.push(c) } } };
  new Function("navigator", "document", EMBEDDED_SCRIPT)(navigator, document);
  return added;
}

describe("pages inside the native app's web view", () => {
  it("knows the native app by its User-Agent, and nothing else", () => {
    expect(isEmbeddedUA("LoroNative/1 (iOS)")).toBe(true);
    expect(isEmbeddedUA(`${SAFARI} LoroNative/2.3`)).toBe(true);
    expect(isEmbeddedUA(SAFARI)).toBe(false);
    expect(isEmbeddedUA("LoroNative")).toBe(false);
    expect(isEmbeddedUA("loronative/1")).toBe(false);
    expect(isEmbeddedUA("")).toBe(false);
    expect(isEmbeddedUA(null)).toBe(false);
    expect(isEmbeddedUA(undefined)).toBe(false);
  });

  it("the script in <head> marks <html> only there, and never throws", () => {
    expect(classesFor("LoroNative/1 (iOS)")).toEqual([EMBEDDED_CLASS]);
    expect(classesFor(`${SAFARI} LoroNative/1`)).toEqual(["embedded"]);
    expect(classesFor(SAFARI)).toEqual([]);
    expect(() => classesFor(undefined)).not.toThrow();
    expect(classesFor(undefined)).toEqual([]);
  });
});
