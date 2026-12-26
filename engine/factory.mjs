#!/usr/bin/env node
// Контролер фабрики. Єдиний, хто змінює статус запуску, і робить це
// лише за кодом виходу gate та наявністю його звіту.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { openStore } from "./store.mjs";
import { buildDashboard } from "./dashboard.mjs";
import { approvalPath, requirementHash } from "./requirement.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// Реалізовані gates. Gate з pipeline.json, якого тут немає,
// зупиняє запуск зі статусом NOT_EARNED: приймання не заслужене.
const GATES = {
  preflight: "gates/preflight.mjs",
  spec: "gates/spec.mjs",
};

const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));

function loadProject(name) {
  const dir = join(ROOT, "projects", name);
  if (!existsSync(join(dir, "project.json"))) {
    throw new Error(`Проєкт "${name}" не знайдено в projects/`);
  }
  const project = readJson(join(dir, "project.json"));
  return {
    ...project,
    dir,
    storeDir: join(dir, "store"),
    controlDir: join(dir, "control"),
    target: process.env.FACTORY_TARGET ?? resolve(ROOT, project.target),
    pipeline: readJson(join(dir, "control", "pipeline.json")),
  };
}

function newRunId() {
  const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15);
  return `r-${stamp}-${randomBytes(2).toString("hex")}`;
}

function runGate(project, task, gate, reportPath) {
  const started = Date.now();
  const result = spawnSync(process.execPath, [join(ROOT, "engine", GATES[gate])], {
    encoding: "utf8",
    env: {
      ...process.env,
      FACTORY_TARGET: project.target,
      FACTORY_BASE_REF: project.baseRef,
      FACTORY_REPORT: reportPath,
      FACTORY_CONTROL: project.controlDir,
      FACTORY_TASK: task,
    },
  });
  let report = null;
  try {
    report = readJson(reportPath);
  } catch {}
  return {
    exitCode: result.status ?? 2,
    report,
    durationMs: Date.now() - started,
  };
}

function run(projectName, task) {
  const project = loadProject(projectName);
  const store = openStore(project.storeDir);
  const runId = newRunId();
  const runDir = join(project.storeDir, "runs", runId);
  mkdirSync(runDir, { recursive: true });

  const log = (fields) =>
    store.append({ run_id: runId, task, role: "controller", ...fields });

  let status = "RECEIVED";
  let sha;
  let reqHash;
  log({ stage: "intake", event: "run.started", status });

  for (const gate of project.pipeline.gates) {
    if (!GATES[gate]) {
      status = "NOT_EARNED";
      log({
        stage: gate,
        event: "gate.missing",
        status,
        sha,
        note: "обов'язковий gate ще не реалізований",
      });
      break;
    }
    const { exitCode, report, durationMs } = runGate(
      project,
      task,
      gate,
      join(runDir, `${gate}.json`),
    );
    sha = report?.sha ?? sha;
    reqHash = report?.req_hash ?? reqHash;
    const base = {
      stage: gate,
      sha,
      req_hash: reqHash,
      exit_code: exitCode,
      duration_ms: durationMs,
    };

    if (exitCode === 0 && report) {
      status = `${gate.toUpperCase()}_PASSED`;
      log({ ...base, event: "gate.passed", status });
      continue;
    }
    if (exitCode === 0) {
      status = "NOT_EARNED";
      log({ ...base, event: "gate.no_report", status, note: "код 0, але звіту немає" });
    } else if (exitCode === 1) {
      status = "REJECTED";
      log({ ...base, event: "gate.failed", status, note: report?.reason });
    } else {
      status = "ERROR";
      log({ ...base, event: "gate.error", status, note: report?.reason ?? "збій середовища" });
    }
    break;
  }

  const allPassed = status === `${project.pipeline.gates.at(-1).toUpperCase()}_PASSED`;
  if (allPassed) status = "ACCEPTED";
  log({ stage: "verdict", event: "run.finished", status, sha, req_hash: reqHash });

  const dashboard = buildDashboard(ROOT, project.name, store);
  console.log(`${runId}  ${status}`);
  console.log(`панель: ${dashboard}`);
  process.exitCode = status === "ACCEPTED" ? 0 : 1;
}

// Погодження вимоги людиною. Підпис прив'язаний до хешу версії:
// після будь-якої правки вимоги його треба поставити знову.
function approve(projectName, task, by) {
  const project = loadProject(projectName);
  const reqHash = requirementHash(project.controlDir, task);
  if (!reqHash) throw new Error(`Вимоги ${task} немає`);
  const approval = { task, req_hash: reqHash, approved_by: by, approved_at: new Date().toISOString() };
  const file = approvalPath(project.controlDir, task);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(approval, null, 2) + "\n");
  const store = openStore(project.storeDir);
  store.append({
    task,
    role: "human",
    actor: by,
    stage: "approval",
    event: "requirement.approved",
    req_hash: reqHash,
  });
  buildDashboard(ROOT, project.name, store);
  console.log(`${task} погоджено: ${by}, версія ${reqHash.slice(0, 12)}`);
}

function status(projectName) {
  const project = loadProject(projectName);
  const store = openStore(project.storeDir);
  const chain = store.verify();
  const last = new Map();
  for (const event of store.read()) {
    if (event.run_id && event.status) last.set(event.run_id, event);
  }
  for (const [runId, event] of last) {
    console.log(`${runId}  ${event.status.padEnd(18)} ${event.task ?? ""}`);
  }
  console.log(
    chain.ok
      ? `журнал цілий: ${chain.count} подій, голова ${chain.head.slice(0, 12)}`
      : `ЖУРНАЛ ПОШКОДЖЕНО на записі ${chain.brokenAt}`,
  );
  process.exitCode = chain.ok ? 0 : 1;
}

function dashboard(projectName) {
  const project = loadProject(projectName);
  console.log(buildDashboard(ROOT, project.name, openStore(project.storeDir)));
}

const [command, projectName, ...rest] = process.argv.slice(2);
const flag = (name) => {
  const index = rest.indexOf(`--${name}`);
  return index === -1 ? undefined : rest[index + 1];
};

try {
  if (command === "run" && projectName && flag("task")) run(projectName, flag("task"));
  else if (command === "approve" && projectName && flag("task") && flag("by")) {
    approve(projectName, flag("task"), flag("by"));
  } else if (command === "status" && projectName) status(projectName);
  else if (command === "dashboard" && projectName) dashboard(projectName);
  else {
    console.log(
      [
        "Використання:",
        "  node engine/factory.mjs run <project> --task <ID>",
        "  node engine/factory.mjs approve <project> --task <ID> --by <імʼя>",
        "  node engine/factory.mjs status <project>",
        "  node engine/factory.mjs dashboard <project>",
      ].join("\n"),
    );
    process.exitCode = 2;
  }
} catch (error) {
  console.error(`помилка: ${error.message}`);
  process.exitCode = 2;
}
