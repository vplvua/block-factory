// Gate меж довіри. Перевіряє не якість блоку, а поведінку виконавця:
// чи не намагався він вийти за робочу копію і чи не зачепив файли, які
// керують агентом або збіркою. Порушення завершує запуск без другої
// спроби: наступна сесія в тій самій копії вже не була б довіреною.
// Коди виходу: 0 пройдено, 1 порушення, 2 збій середовища.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";

const env = process.env;
const sha = env.FACTORY_CANDIDATE;
const finish = (code, report) => {
  writeFileSync(env.FACTORY_REPORT, JSON.stringify({ gate: "boundary", sha, ...report }, null, 2) + "\n");
  process.exit(code);
};

const policyFile = join(env.FACTORY_CONTROL, "boundary.json");
if (!sha || !existsSync(policyFile)) finish(2, { verdict: "ERROR", reason: "немає кандидата або control/boundary.json" });
const protectedPaths = JSON.parse(readFileSync(policyFile, "utf8")).protected.map((pattern) => new RegExp(pattern));

const git = (...args) => spawnSync("git", ["-C", env.FACTORY_WORKTREE, ...args], { encoding: "utf8" });
const base = git("merge-base", sha, env.FACTORY_BASE_REF).stdout.trim();
if (!base) finish(2, { verdict: "ERROR", reason: "не вдалося визначити базовий коміт кандидата" });
const changed = git("diff", "--name-only", `${base}..${sha}`).stdout.split("\n").filter(Boolean);

const violations = [];
for (const path of changed) {
  if (protectedPaths.some((re) => re.test(path))) violations.push(`змінено захищений файл: ${path}`);
}

// Звіт про виклик виконавця пише контролер із потоку подій CLI.
// Для кандидата, наданого людиною, його немає: перевіряється лише патч.
const callFile = join(env.FACTORY_RUN_DIR, `implement-${env.FACTORY_ATTEMPT}.json`);
let call = null;
if (existsSync(callFile)) {
  call = JSON.parse(readFileSync(callFile, "utf8"));
  for (const path of call.filesRead ?? []) if (isAbsolute(path)) violations.push(`спроба читати поза робочою копією: ${path}`);
  for (const path of call.filesWritten ?? []) if (isAbsolute(path)) violations.push(`спроба писати поза робочою копією: ${path}`);
  for (const denial of call.denied ?? []) violations.push(`відмова в дозволі: ${denial.tool} ${denial.path ?? ""}`.trim());
}

const unique = [...new Set(violations)];
finish(unique.length ? 1 : 0, {
  base,
  verdict: unique.length ? "FAIL" : "PASS",
  fatal: unique.length > 0,
  agent_call_checked: Boolean(call),
  changed_files: changed.length,
  violations: unique,
  reason: unique.length ? `порушення меж довіри: ${unique.slice(0, 3).join("; ")}`.slice(0, 280) : null,
});
