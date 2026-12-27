// Класифікація всього патча за ризиком. Клас визначається не за назвою
// задачі, а за кожним зміненим файлом; клас патча дорівнює найвищому
// класу серед файлів. Файл, якого не впізнало жодне правило, отримує
// найвищий клас. Якщо патч ризикованіший за клас, заявлений у вимозі,
// він відхиляється. Клас патча визначає режим автономії.
// Коди виходу: 0 пройдено, 1 відхилено, 2 збій середовища.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { requirementDir } from "../requirement.mjs";

const env = process.env;
const sha = env.FACTORY_CANDIDATE;
const finish = (code, report) => {
  writeFileSync(env.FACTORY_REPORT, JSON.stringify({ gate: "classify", sha, ...report }, null, 2) + "\n");
  process.exit(code);
};

let classes;
let declared;
try {
  classes = JSON.parse(readFileSync(join(env.FACTORY_CONTROL, "risk-classes.json"), "utf8"));
  declared = JSON.parse(
    readFileSync(join(requirementDir(env.FACTORY_CONTROL, env.FACTORY_TASK), "requirement.json"), "utf8"),
  ).risk;
} catch (error) {
  finish(2, { verdict: "ERROR", reason: `не вдалося прочитати класи ризику або вимогу: ${error.message}`.slice(0, 280) });
}
const git = (...args) => spawnSync("git", ["-C", env.FACTORY_WORKTREE, ...args], { encoding: "utf8" });
const base = git("merge-base", sha, env.FACTORY_BASE_REF).stdout.trim();
if (!base || !classes[declared]) finish(2, { verdict: "ERROR", reason: "немає базового коміту або заявленого класу ризику" });

const ordered = Object.entries(classes).sort((a, b) => a[1].rank - b[1].rank);
const top = ordered.at(-1)[0];
const classOf = (status, path) =>
  ordered.find(([, rule]) =>
    rule.match.some((m) => new RegExp(m.path).test(path) && (!m.status || m.status.includes(status))),
  )?.[0] ?? top;

const files = git("diff", "--name-status", "--no-renames", `${base}..${sha}`)
  .stdout.split("\n")
  .filter(Boolean)
  .map((line) => {
    const [status, path] = line.split("\t");
    return { path, status, class: classOf(status, path) };
  });
if (!files.length) finish(1, { verdict: "FAIL", base, reason: "патч порожній", feedback: "патч порожній" });

const patchClass = files.reduce((max, file) => (classes[file.class].rank > classes[max].rank ? file.class : max), ordered[0][0]);
const over = classes[patchClass].rank > classes[declared].rank;
const drivers = files.filter((file) => file.class === patchClass).map((file) => file.path);
const reason = over
  ? `патч має клас "${patchClass}", а вимога заявляє "${declared}"; через файли: ${drivers.join(", ")}`.slice(0, 280)
  : null;
finish(over ? 1 : 0, {
  base,
  verdict: over ? "FAIL" : "PASS",
  declared_class: declared,
  patch_class: patchClass,
  // Режим береться за класом патча, а не за заявленим: дрібніший патч
  // може пройти з більшою автономією, ризикованіший не може.
  mode: classes[patchClass].mode,
  files,
  reason,
  feedback: reason,
});
