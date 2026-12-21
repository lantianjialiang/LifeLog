import { it, expect } from "vitest";
import { sensitive } from "../../scripts/detect.mjs";
it("permits ordinary text", () => expect(sensitive("LifeLog")).toBe(false));
it("flags synthetic credentials", () =>
  expect(sensitive("ghp_" + "x".repeat(36))).toBe(true));
