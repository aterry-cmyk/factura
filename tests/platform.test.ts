import { describe, expect, it } from "vitest";
import { appVersionOf, platformOf } from "@/lib/platform";

describe("where a request came from", () => {
  it("reads the apps from their User-Agent and calls everything else the website", () => {
    expect(platformOf("LoroNative/1 (iOS)")).toBe("ios");
    expect(platformOf("LoroNative/1 (Android)")).toBe("android");
    expect(platformOf("Mozilla/5.0 (Linux; Android 14) Chrome/126 Mobile Safari/537.36")).toBe("web");
    expect(platformOf("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1")).toBe("web");
    expect(platformOf(null)).toBe("web");
  });

  it("takes the app's version only when the app sends it, cleaned and clipped", () => {
    expect(appVersionOf(new Headers({ "x-app-version": "1.4.2 (87)" }))).toBe("1.4.2 (87)");
    expect(appVersionOf(new Headers({ "x-app-version": "<script>1.0" }))).toBe("script1.0");
    expect(appVersionOf(new Headers({ "user-agent": "LoroNative/1 (iOS)" }))).toBe("");
    expect(appVersionOf(new Headers({ "x-app-version": "9".repeat(80) }))).toHaveLength(40);
  });
});
