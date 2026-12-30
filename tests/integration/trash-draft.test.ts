import "fake-indexeddb/auto";
import { expect, it } from "vitest";
import { blank, db, save } from "../../src/infra/db/local";
import { inspectImport, restore } from "../../src/infra/db/restore";

const at = "2024-02-29T15:59:59Z";

it("skips a trash entry that a local draft would block and says so", async () => {
  const page = {
    ...blank("2024-02-29"),
    version: 1,
    updated: at,
    entries: [{ at, text: "被删掉的正文" }],
    summary: "",
    stale: false,
  };
  await save(
    {
      day: "2024-02-29",
      entries: [{ at, text: "本机正文" }],
      summary: "",
      stale: false,
    },
    0,
  );
  await db.drafts.put({
    day: "2024-02-29",
    text: "未保存的草稿",
    base: 1,
    token: "draft",
  });

  const plan = await inspectImport(
    [
      {
        day: "2024-02-29",
        entries: [{ at, text: "被删掉的正文" }],
        summary: "",
        stale: false,
      },
    ],
    {
      weeks: [],
      reviews: [],
      trash: [
        {
          id: "trash-1",
          page,
          expires: Date.now() + 86400000,
        },
      ],
    },
  );

  expect(plan.extras?.trash).toHaveLength(0);
  expect(plan.drafts).toContain("2024-02-29");

  await restore(plan, {});
  expect(await db.trash.count()).toBe(0);
});
