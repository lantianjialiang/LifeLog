import "fake-indexeddb/auto";
import { expect, it, vi } from "vitest";
import { startAutoBackup } from "../../src/app/autoBackup";
import { blank, save, withBody } from "../../src/infra/db/local";
import { unpack } from "../../src/infra/export/archive";
import { latestSnapshot } from "../../src/infra/export/snapshots";
import { installStorage } from "../helpers/storage";

it("backs up a save from the cooldown period without another edit", async () => {
  installStorage();
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("document", new EventTarget());
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  const stop = startAutoBackup();
  const day = "2024-02-29";
  async function backedUpText() {
    const snapshot = await latestSnapshot();
    if (!snapshot) return undefined;
    return (await unpack(snapshot.blob)).records[0]?.entries[0]?.text;
  }
  try {
    const first = await save(withBody(blank(day), "第一次"), 0);
    await vi.advanceTimersByTimeAsync(8000);
    await vi.waitFor(async () => expect(await backedUpText()).toBe("第一次"));

    await save(withBody(first, "冷却期间的修改"), first.version);
    await vi.advanceTimersByTimeAsync(8000);
    expect(await backedUpText()).toBe("第一次");
    await vi.advanceTimersByTimeAsync(600000);
    await vi.waitFor(async () =>
      expect(await backedUpText()).toBe("冷却期间的修改"),
    );
  } finally {
    stop();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
