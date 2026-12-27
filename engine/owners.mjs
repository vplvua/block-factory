// Власники правил. Кожен файл правил у control/ має людину, яка за нього
// відповідає, і причину, навіщо правило існує. Правило без власника
// ніхто не перегляне і не прибере, тому фабрика з ним не працює.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

function walk(dir, root, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path, root, out);
    else out.push(relative(root, path).split("\\").join("/"));
  }
  return out.sort();
}

export function loadOwners(controlDir) {
  const file = join(controlDir, "owners.json");
  if (!existsSync(file)) return null;
  const registry = JSON.parse(readFileSync(file, "utf8"));
  const skip = (registry.not_rules ?? []).map((pattern) => new RegExp(pattern));
  const rules = registry.rules.map((rule) => ({ ...rule, re: new RegExp(rule.pattern) }));
  const ownerOf = (path) => {
    const rule = rules.find((entry) => entry.re.test(path));
    return rule ? { owner: rule.owner, why: rule.why, review_by: rule.review_by } : null;
  };
  const files = walk(controlDir, controlDir).filter((path) => !skip.some((re) => re.test(path)));
  const today = new Date().toISOString().slice(0, 10);
  return {
    ownerOf,
    files: files.map((path) => ({ path, ...(ownerOf(path) ?? { owner: null }) })),
    orphans: files.filter((path) => !ownerOf(path)?.owner),
    overdue: registry.rules.filter((rule) => rule.review_by && rule.review_by < today).map((rule) => rule.pattern),
  };
}
