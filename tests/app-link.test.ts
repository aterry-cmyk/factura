import { expect, it } from "vitest";
import { appLinkPath } from "@/lib/app-link";

it("opens only Loro's own pages from loroai:// links", () => {
  expect(appLinkPath("loroai://open/documents")).toBe("/documents");
  expect(appLinkPath("loroai://open/documents/48c22c4c-fb91-4b24-a16e-f99b9e04f643")).toBe("/documents/48c22c4c-fb91-4b24-a16e-f99b9e04f643");
  expect(appLinkPath("loroai://open")).toBe("/");
  expect(appLinkPath("loroai://open/projects?tab=timeline")).toBe("/projects?tab=timeline");
  for (const bad of ["loroai://open//evil.com", "loroai://other/documents", "https://evil.com", "loroai://open/javascript:alert(1)", "loroai://open/\\\\evil"])
    expect(appLinkPath(bad), bad).toBeNull();
});
