// Репетиція відкату. До приймання перевіряється, що зміну можна прибрати
// однією командою: revert застосовується без конфліктів, дерево після
// нього збігається з базовим, і сайт після відкату збирається.
// Коди виходу: 0 пройдено, 1 відкат неможливий, 2 збій середовища.
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { prepareBuild } from "../checklib.mjs";

const env = process.env;
const sha = env.FACTORY_CANDIDATE;
const finish = (code, report) => {
  writeFileSync(env.FACTORY_REPORT, JSON.stringify({ gate: "rollback", sha, ...report }, null, 2) + "\n");
  process.exit(code);
};
const git = (cwd, ...args) =>
  spawnSync("git", ["-C", cwd, "-c", "user.name=block-factory", "-c", "user.email=block-factory@localhost", ...args], {
    encoding: "utf8",
    // Фіксована дата: той самий відкат завжди дає той самий коміт.
    env: { ...process.env, GIT_AUTHOR_DATE: "2000-01-01T00:00:00Z", GIT_COMMITTER_DATE: "2000-01-01T00:00:00Z" },
  });

const base = git(env.FACTORY_WORKTREE, "merge-base", sha, env.FACTORY_BASE_REF).stdout.trim();
if (!sha || !base) finish(2, { verdict: "ERROR", reason: "немає кандидата або базового коміту" });
const command = `git revert --no-edit ${base.slice(0, 10)}..${sha.slice(0, 10)}`;

const dir = join(tmpdir(), "block-factory", "rollback", `${sha.slice(0, 12)}-${process.pid}`);
mkdirSync(join(dir, ".."), { recursive: true });
const added = git(env.FACTORY_TARGET, "worktree", "add", "--detach", dir, sha);
if (added.status !== 0) finish(2, { verdict: "ERROR", reason: `не вдалося створити копію для репетиції: ${added.stderr.trim()}`.slice(0, 280) });

let outcome;
try {
  const revert = git(dir, "revert", "--no-edit", `${base}..${sha}`);
  if (revert.status !== 0) {
    outcome = [1, { verdict: "FAIL", reason: "revert не застосувався без конфліктів", feedback: "зміну неможливо відкотити одним revert" }];
  } else {
    const reverted = git(dir, "rev-parse", "HEAD").stdout.trim();
    const same = git(dir, "diff", "--quiet", base, reverted).status === 0;
    const build = same ? prepareBuild(dir, reverted, env.FACTORY_TARGET) : { ok: false, log: "" };
    const ok = same && build.ok;
    outcome = [
      ok ? 0 : 1,
      {
        verdict: ok ? "PASS" : "FAIL",
        tree_equals_base: same,
        build_after_rollback: build.ok,
        reason: ok ? null : same ? "після відкату сайт не збирається" : "після відкату дерево не збігається з базовим",
      },
    ];
  }
} finally {
  git(env.FACTORY_TARGET, "worktree", "remove", "--force", dir);
}
finish(outcome[0], { base, rollback_command: command, ...outcome[1] });
