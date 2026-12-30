import "fake-indexeddb/auto";
import { expect, it } from "vitest";
import { blank, db, save } from "../../src/infra/db/local";
import {
  assemble,
  digest,
  fileOf,
  keyOf,
  localShards,
  parse,
  reviewKey,
  serialize,
} from "../../src/infra/sync/shards";

it("splits the diary into monthly shards and separate review files", async () => {
  await save(
    {
      ...blank("2026-12-01"),
      entries: [{ at: "2026-12-01T08:00:00Z", text: "十二月" }],
    },
    0,
  );
  await save(
    {
      ...blank("2027-01-02"),
      entries: [{ at: "2027-01-02T08:00:00Z", text: "一月" }],
    },
    0,
  );
  await db.weeks.put({
    start: "2026-12-21",
    text: "周记",
    updated: "2026-12-27T00:00:00Z",
  });
  await db.reviews.put({
    id: "2026-12",
    text: "月",
    source: "s",
    revision: "r",
  });
  await db.reviews.put({ id: "2026", text: "年", source: "s", revision: "r" });
  await db.reviews.put({ id: "all", text: "全部", source: "s", revision: "r" });

  const shards = await localShards();
  expect(shards.map((shard) => shard.key)).toEqual([
    "2026-12",
    "2027-01",
    "reviews-2026",
    "reviews-all",
  ]);
  expect(shards[0]!.days[0]!.day).toBe("2026-12-01");
  expect(shards[0]!.weeks[0]!.start).toBe("2026-12-21");
  expect(shards[0]!.reviews[0]!.id).toBe("2026-12");
  expect(reviewKey("all")).toBe("reviews-all");
  expect(reviewKey("2026")).toBe("reviews-2026");
  expect(reviewKey("2026-12")).toBe("2026-12");
});

it("round trips a shard and rejects foreign data", async () => {
  const shard = {
    key: "2026-12",
    days: [
      {
        day: "2026-12-01",
        entries: [{ at: "2026-12-01T08:00:00Z", text: "正文 🌈" }],
        summary: "总结",
        stale: false,
      },
    ],
    weeks: [],
    reviews: [],
    drafts: [],
    trash: [],
  };
  const restored = parse(keyOf(fileOf(shard.key)), serialize(shard));
  expect(restored.days).toEqual(shard.days);
  expect(() => parse("2026-12", '{"format":"other"}')).toThrow();
  expect(() => parse("2026-12", "not json")).toThrow();
});

it("changes the digest only when the content changes", async () => {
  const shard = {
    key: "2026-12",
    days: [],
    weeks: [],
    reviews: [],
    drafts: [],
    trash: [],
  };
  const first = await digest(shard);
  expect(await digest({ ...shard })).toBe(first);
  expect(
    await digest({
      ...shard,
      weeks: [
        {
          start: "2026-12-21",
          text: "周记",
          updated: "2026-12-27T00:00:00Z",
        },
      ],
    }),
  ).not.toBe(first);
});

it("assembles shards into records and extras for the import preview", () => {
  const { records, extras } = assemble([
    {
      key: "2026-12",
      days: [
        {
          day: "2026-12-01",
          entries: [{ at: "2026-12-01T08:00:00Z", text: "正文" }],
          summary: "",
          stale: false,
        },
      ],
      weeks: [
        {
          start: "2026-12-21",
          text: "周记",
          updated: "2026-12-27T00:00:00Z",
        },
      ],
      reviews: [],
      drafts: [],
      trash: [],
    },
  ]);
  expect(records).toHaveLength(1);
  expect(extras.weeks).toHaveLength(1);
  expect(extras.drafts).toBeUndefined();
});
