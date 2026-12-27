// Gate "spec": вимога придатна до роботи. Виконується до будь-якого
// виклику моделі, тому відмова тут не коштує нічого.
// Коди виходу: 0 пройдено, 1 відхилено за правилом, 2 збій середовища.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { approvalPath, requirementDir, requirementHash } from "../requirement.mjs";
import { loadOwners } from "../owners.mjs";

const controlDir = process.env.FACTORY_CONTROL;
const task = process.env.FACTORY_TASK;
const reportPath = process.env.FACTORY_REPORT;

function finish(code, report) {
  writeFileSync(reportPath, JSON.stringify({ gate: "spec", task, ...report }, null, 2) + "\n");
  process.exit(code);
}

if (!controlDir || !task || !existsSync(controlDir)) {
  finish(2, { verdict: "ERROR", reason: "не задано control або задачу" });
}

const failures = [];
const fail = (id, message) => failures.push({ id, message });
const readJson = (path, label) => {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    fail("valid-json", `${label}: файл відсутній або не є коректним JSON`);
    return null;
  }
};

const dir = requirementDir(controlDir, task);
const reqHash = requirementHash(controlDir, task);
if (!reqHash) {
  finish(1, { verdict: "FAIL", failures: [{ id: "exists", message: `вимоги ${task} немає` }], reason: `вимоги ${task} немає` });
}

const meta = readJson(join(dir, "requirement.json"), "requirement.json");
const content = readJson(join(dir, "content.json"), "content.json");
const card = existsSync(join(dir, "requirement.md"))
  ? readFileSync(join(dir, "requirement.md"), "utf8")
  : "";
if (!card) fail("card", "немає requirement.md");

// Критерії в картці та в трасуванні мають збігатися один до одного.
const escaped = task.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const inCard = [...card.matchAll(new RegExp(`\\*\\*(${escaped}\\.\\d+)\\*\\*`, "g"))].map((m) => m[1]);
const inMeta = Object.keys(meta?.criteria ?? {});
for (const id of inCard) if (!inMeta.includes(id)) fail("trace", `${id} є в картці, але не має трасування`);
for (const id of inMeta) if (!inCard.includes(id)) fail("trace", `${id} є в трасуванні, але не описаний у картці`);
if (!inCard.length) fail("criteria", "у картці немає жодного критерію");

// Кожен критерій має хоча б одну перевірку, і її файл існує.
const checkExists = (ref) => {
  const [kind, name] = ref.split("/");
  const folder = join(controlDir, "checks", kind);
  return existsSync(folder) && readdirSync(folder).some((file) => file.split(".")[0] === name);
};
for (const id of inMeta) {
  const checks = meta.criteria[id]?.checks ?? [];
  if (!checks.length) fail("check", `${id} не має жодної перевірки`);
  for (const ref of checks) if (!checkExists(ref)) fail("check", `${id}: перевірки ${ref} не існує`);
}

// Кожне правило фабрики має власника.
let owners = null;
try {
  owners = loadOwners(controlDir);
} catch {}
if (!owners) fail("owners", "немає control/owners.json або він некоректний");
for (const path of owners?.orphans ?? []) fail("owners", `правило без власника: ${path}`);

// Клас ризику відомий.
const riskClasses = readJson(join(controlDir, "risk-classes.json"), "risk-classes.json") ?? {};
if (meta && !riskClasses[meta.risk]) fail("risk", `невідомий клас ризику "${meta.risk}"`);
// Клас "manual" фабрика не веде взагалі: такі зміни робить людина.
if (meta && riskClasses[meta.risk]?.mode === "manual") {
  fail("risk", `клас ризику "${meta.risk}" фабрика не приймає: лише вручну`);
}

// У змісті не лишилось незавершених місць.
const unfinished = (content?.items ?? []).filter((item) => /TODO/.test(item.question + item.answer));
if (unfinished.length) fail("content", `незавершених відповідей у content.json: ${unfinished.length}`);
if (content && !(content.items?.length > 0)) fail("content", "content.json не містить запитань");

// Людина погодила саме цю версію вимоги.
const approvalFile = approvalPath(controlDir, task);
if (!existsSync(approvalFile)) {
  fail("approval", "вимогу ніхто не погодив");
} else {
  const approval = readJson(approvalFile, "погодження");
  if (approval && approval.req_hash !== reqHash) {
    fail("approval", `погоджено версію ${String(approval.req_hash).slice(0, 12)}, а поточна ${reqHash.slice(0, 12)}`);
  }
}

const pass = failures.length === 0;
finish(pass ? 0 : 1, {
  verdict: pass ? "PASS" : "FAIL",
  req_hash: reqHash,
  criteria: inMeta.length,
  failures,
  reason: pass ? null : failures.map((f) => f.message).join("; "),
});
