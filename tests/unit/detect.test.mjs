import { it, expect } from "vitest";
import { sensitive } from "../../scripts/detect.mjs";
it("permits ordinary text", () => expect(sensitive("LifeLog")).toBe(false));
it("flags synthetic credentials", () =>
  expect(sensitive("ghp_" + "x".repeat(36))).toBe(true));
it("ignores clearing two fields but detects subsequent credentials", () => {
  const clear = "password=x.rawPassword=null;";
  expect(sensitive(clear)).toBe(false);
  expect(sensitive(clear + "password=" + "a".repeat(24))).toBe(true);
});
