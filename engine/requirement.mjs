// Версія вимоги: SHA-256 від усіх файлів її теки. Будь-яка правка картки,
// змісту чи трасування змінює хеш, і старе погодження перестає діяти.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";

export function requirementDir(controlDir, task) {
  return join(controlDir, "requirements", task);
}

export function approvalPath(controlDir, task) {
  return join(controlDir, "approvals", `${task}.json`);
}

export function requirementHash(controlDir, task) {
  const dir = requirementDir(controlDir, task);
  if (!existsSync(dir)) return null;
  const hash = createHash("sha256");
  for (const name of readdirSync(dir).sort()) {
    if (name.startsWith(".")) continue;
    hash.update(name + "\0");
    hash.update(readFileSync(join(dir, name)));
    hash.update("\0");
  }
  return hash.digest("hex");
}
