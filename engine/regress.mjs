// Регресійний набір. Кожен спійманий дефект лишається у фабриці як патч
// поверх еталонного (колись прийнятого) кандидата. Команда regress
// відтворює еталон і всі дефекти та проганяє їх через детерміновані gates
// без моделей: еталон має пройти, кожен дефект має бути спійманий саме
// тією перевіркою, яку для нього записано. Побічний результат: таблиця
// внеску перевірок (скільки дефектів ловить кожна і скільки лише вона).
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { requirementHash } from "./requirement.mjs";
import { rulesHash } from "./rules.mjs";

const GATES = ["boundary", "classify", "public", "holdout"];

export function regress(root, project, store, task, id) {
  const dir = join(project.controlDir, "regression", task);
  if (!existsSync(join(dir, "cases.json"))) throw new Error(`немає регресійного набору для ${task}`);
  const set = JSON.parse(readFileSync(join(dir, "cases.json"), "utf8"));
  const outDir = join(project.storeDir, "regression", id);
  mkdirSync(outDir, { recursive: true });
  const rules = rulesHash(root, project.controlDir);
  const finish = (status, summary, note) => {
    writeFileSync(join(outDir, "summary.json"), JSON.stringify({ id, task, status, rules_hash: rules, ...summary }, null, 2) + "\n");
    store.append({ task, role: "controller", stage: "regression", event: "regression.finished", status, rules_hash: rules, note: `${id}: ${note}` });
    return status;
  };
  // Еталон привʼязаний до версії вимоги: після зміни вимоги його треба оновити.
  if (set.req_hash !== requirementHash(project.controlDir, task)) {
    return finish("REGRESSION_STALE", {}, "вимога змінилась після запису еталона: онови регресійний набір");
  }

  const work = join(tmpdir(), "block-factory", "regress", id);
  mkdirSync(join(work, ".."), { recursive: true });
  const git = (cwd, ...args) =>
    spawnSync("git", ["-C", cwd, "-c", "user.name=block-factory", "-c", "user.email=block-factory@localhost", ...args], {
      encoding: "utf8",
      env: { ...process.env, GIT_AUTHOR_DATE: "2000-01-01T00:00:00Z", GIT_COMMITTER_DATE: "2000-01-01T00:00:00Z" },
    });
  const added = git(project.target, "worktree", "add", "--detach", work, project.baseRef);
  if (added.status !== 0) throw new Error(`не вдалося створити копію: ${added.stderr.trim()}`);

  const commitPatch = (from, patch, message) => {
    git(work, "reset", "-q", "--hard", from);
    git(work, "clean", "-fdq");
    const applied = git(work, "apply", "--index", join(dir, patch));
    if (applied.status !== 0) return null;
    git(work, "commit", "-q", "-m", message);
    return git(work, "rev-parse", "HEAD").stdout.trim();
  };
  const runGates = (name, sha) => {
    const failed = [];
    const timings = {};
    let broken = null;
    for (const gate of GATES) {
      const reportPath = join(outDir, `${name}-${gate}.json`);
      const result = spawnSync(process.execPath, [join(root, "engine", "gates", `${gate}.mjs`)], {
        encoding: "utf8",
        env: {
          ...process.env,
          FACTORY_TARGET: project.target,
          FACTORY_BASE_REF: project.baseRef,
          FACTORY_CONTROL: project.controlDir,
          FACTORY_TASK: task,
          FACTORY_REPORT: reportPath,
          FACTORY_RUN_DIR: outDir,
          FACTORY_WORKTREE: work,
          FACTORY_CANDIDATE: sha,
          FACTORY_ATTEMPT: name,
          FACTORY_STACK: JSON.stringify(project.stack ?? {}),
          // Стабільність перевірок міряє звичайний запуск; тут один прогін.
          FACTORY_CHECK_REPEATS: "1",
        },
      });
      let report = null;
      try {
        report = JSON.parse(readFileSync(reportPath, "utf8"));
      } catch {}
      if ((result.status ?? 2) >= 2 || !report) {
        broken = `${gate}: ${report?.reason ?? "збій середовища"}`;
        break;
      }
      const checks = report.checks ?? [];
      for (const check of checks) {
        if (check.ms !== undefined) timings[check.id] = check.ms;
        if (!check.pass) failed.push(check.id);
      }
      if (result.status === 1 && !checks.some((check) => !check.pass)) failed.push(`gate:${gate}`);
    }
    return { sha, failed, timings, broken };
  };

  let status;
  try {
    const base = git(work, "rev-parse", "HEAD").stdout.trim();
    const goldenSha = commitPatch(base, set.golden.patch, `regress: еталон ${task}`);
    if (!goldenSha) return finish("REGRESSION_ERROR", {}, "еталонний патч не застосувався до базового коміту");
    const golden = runGates("golden", goldenSha);
    const cases = [];
    for (const entry of set.cases) {
      const sha = commitPatch(goldenSha, `${entry.id}.patch`, `regress: ${entry.id}`);
      if (!sha) {
        cases.push({ ...entry, broken: "патч не застосувався до еталона", failed: [], caught: false });
        continue;
      }
      const result = runGates(entry.id, sha);
      cases.push({
        ...entry,
        sha,
        failed: result.failed,
        broken: result.broken,
        caught: !result.broken && entry.expect.every((check) => result.failed.includes(check)),
      });
    }
    // Внесок: які дефекти ловить перевірка і які з них не ловить більше ніхто.
    const contribution = {};
    for (const [check, ms] of Object.entries(golden.timings)) contribution[check] = { ms, catches: [], only: [] };
    for (const entry of cases) {
      for (const check of entry.failed) {
        contribution[check] ??= { ms: null, catches: [], only: [] };
        contribution[check].catches.push(entry.id);
        if (entry.failed.length === 1) contribution[check].only.push(entry.id);
      }
    }
    const goldenOk = !golden.broken && golden.failed.length === 0;
    const missed = cases.filter((entry) => !entry.caught).map((entry) => entry.id);
    const anyBroken = golden.broken || cases.some((entry) => entry.broken);
    status = anyBroken ? "REGRESSION_ERROR" : goldenOk && !missed.length ? "REGRESSION_PASSED" : "REGRESSION_FAILED";
    finish(
      status,
      { golden: { sha: goldenSha, failed: golden.failed, broken: golden.broken }, cases, contribution },
      `еталон ${goldenOk ? "пройшов" : "НЕ пройшов"}; дефектів ${cases.length}, спіймано очікуваною перевіркою ${cases.length - missed.length}${missed.length ? `; пропущено: ${missed.join(", ")}` : ""}`,
    );
  } finally {
    git(project.target, "worktree", "remove", "--force", work);
  }
  return status;
}
