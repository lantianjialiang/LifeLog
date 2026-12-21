import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import { sensitive } from "./detect.mjs";
const files = execFileSync(
  "git",
  ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
  { encoding: "utf8" },
)
  .split("\0")
  .filter(Boolean);
if (existsSync("dist"))
  for (const entry of readdirSync("dist", {
    recursive: true,
    withFileTypes: true,
  }))
    if (entry.isFile()) files.push(join(entry.parentPath, entry.name));
for (const file of files)
  if (
    existsSync(file) &&
    (/(^|\/)\.env|\.(pem|key)$/.test(file) ||
      sensitive(readFileSync(file, "utf8")))
  ) {
    process.stderr.write("Potential secret in " + file + "\n");
    process.exitCode = 1;
  }
