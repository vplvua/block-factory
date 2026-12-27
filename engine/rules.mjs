// Відбиток правил фабрики: усі файли control/ проєкту і код engine/.
// Контролер записує його на старті запуску і звіряє перед вердиктом:
// якщо правила змінились посеред запуску, вердикт не видається.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path, out);
    else if (entry.isFile()) out.push(path);
  }
  return out;
}

export function rulesHash(root, controlDir) {
  const hash = createHash("sha256");
  for (const dir of [join(root, "engine"), controlDir]) {
    for (const file of walk(dir)) {
      hash.update(relative(root, file) + "\0").update(readFileSync(file)).update("\0");
    }
  }
  return hash.digest("hex");
}
