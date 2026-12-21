import { expect, it } from "vitest";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, URL } from "node:url";
import process from "node:process";

it("blocks synthetic leaks in source and build without printing values", () => {
  const cwd = mkdtempSync(join(tmpdir(), "lifelog-scan-"));
  try {
    execFileSync("git", ["init", "-q"], { cwd });
    const scan = () =>
      spawnSync(
        process.execPath,
        [fileURLToPath(new URL("../../scripts/scan.mjs", import.meta.url))],
        { cwd, encoding: "utf8" },
      );
    writeFileSync(join(cwd, ".gitignore"), "dist/\n");
    expect(scan().status).toBe(0);
    mkdirSync(join(cwd, "dist"));
    const synthetic = "github_pat_" + "z".repeat(45);
    for (const path of ["dist/output.js", "source.js"]) {
      writeFileSync(join(cwd, path), synthetic);
      const result = scan();
      expect(result.status).toBe(1);
      expect(result.stderr).toContain(path.split("/").pop());
      expect(result.stderr).not.toContain(synthetic);
    }
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
