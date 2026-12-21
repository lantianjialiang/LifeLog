import { it, expect } from "vitest";
import { range, stamp, parseDay } from "../../src/domain/dates";
it("local midnight and travel preserve chosen day", () => {
  const now = new Date("2024-02-29T15:59:59Z");
  expect(stamp(now, "Asia/Shanghai").day).toBe("2024-02-29");
  now.setUTCSeconds(60);
  expect(stamp(now, "Asia/Shanghai").day).toBe("2024-03-01");
  expect(stamp(now, "America/New_York").day).toBe("2024-02-29");
  expect(stamp(now, "Asia/Shanghai", "2024-02-28")).toMatchObject({
    day: "2024-02-28",
    recordedAt: "2024-02-29T16:00:00.000Z",
  });
});
it("calendar ranges", () => {
  expect(range("2023-01-01", "week")).toEqual({
    from: "2022-12-26",
    to: "2023-01-01",
  });
  expect(range("2024-02-01", "month").to).toBe("2024-02-29");
  expect(range("2024-02-29", "year")).toEqual({
    from: "2024-01-01",
    to: "2024-12-31",
  });
  expect(() => parseDay("2023-02-29")).toThrow();
  expect(() => stamp(new Date(), "Invalid")).toThrow();
});
