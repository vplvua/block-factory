// Gate "preflight": дешева детермінована перевірка перед будь-якою роботою.
// Коди виходу: 0 пройдено, 1 відхилено за правилом, 2 збій середовища.
import { spawnSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";

const target = process.env.FACTORY_TARGET;
const baseRef = process.env.FACTORY_BASE_REF;
const reportPath = process.env.FACTORY_REPORT;

const git = (...args) =>
  spawnSync("git", ["-C", target, ...args], { encoding: "utf8" });

function finish(code, report) {
  writeFileSync(reportPath, JSON.stringify({ gate: "preflight", ...report }, null, 2) + "\n");
  process.exit(code);
}

if (!target || !existsSync(target) || git("rev-parse", "--git-dir").status !== 0) {
  finish(2, { verdict: "ERROR", reason: "target не є git-репозиторієм" });
}

const sha = git("rev-parse", "--verify", `${baseRef}^{commit}`);
if (sha.status !== 0) {
  finish(2, { verdict: "ERROR", reason: `базова гілка ${baseRef} не знайдена` });
}

const dirty = git("status", "--porcelain").stdout.trim();
const checks = [{ id: "clean-tree", pass: dirty === "" }];
const pass = checks.every((check) => check.pass);

finish(pass ? 0 : 1, {
  verdict: pass ? "PASS" : "FAIL",
  sha: sha.stdout.trim(),
  checks,
  reason: pass ? null : "у target є незакомічені зміни",
});
