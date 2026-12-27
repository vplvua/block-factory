#!/usr/bin/env node
// Контролер фабрики. Єдиний, хто змінює статус запуску, і робить це
// лише за кодом виходу gate та наявністю його звіту. Весь стан запуску
// живе в журналі, тому перерваний запуск можна продовжити без чату.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { openStore } from "./store.mjs";
import { buildDashboard } from "./dashboard.mjs";
import { approveRequirement, requirementDir } from "./requirement.mjs";
import { callAgent } from "./executor.mjs";
import { serve } from "./server.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// Реалізовані gates. Gate з pipeline.json, якого тут немає,
// зупиняє запуск зі статусом NOT_EARNED: приймання не заслужене.
const GATES = {
  preflight: "gates/preflight.mjs",
  spec: "gates/spec.mjs",
  public: "gates/public.mjs",
  holdout: "gates/holdout.mjs",
};
// Кроки, де працює модель. Усе інше в конвеєрі є детермінованим gate.
const FINAL = new Set(["ACCEPTED", "REJECTED", "NOT_EARNED", "ERROR"]);
const EXECUTOR_TOOLS = ["Read", "Edit", "Write", "Glob", "Grep"];
const REVIEWER_TOOLS = ["Read", "Glob", "Grep"];

const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));

function loadProject(name) {
  const dir = join(ROOT, "projects", name);
  if (!existsSync(join(dir, "project.json"))) {
    throw new Error(`Проєкт "${name}" не знайдено в projects/`);
  }
  const project = readJson(join(dir, "project.json"));
  const controlDir = join(dir, "control");
  return {
    ...project,
    dir,
    controlDir,
    storeDir: join(dir, "store"),
    stopFile: join(dir, "STOP"),
    target: process.env.FACTORY_TARGET ?? resolve(ROOT, project.target),
    worktrees: process.env.FACTORY_WORKTREES ?? join(tmpdir(), "block-factory", name),
    pipeline: readJson(join(controlDir, "pipeline.json")),
    limits: readJson(join(controlDir, "limits.json")),
    routing: readJson(join(controlDir, "routing.json")),
  };
}

function newRunId() {
  const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15);
  return `r-${stamp}-${randomBytes(2).toString("hex")}`;
}

const git = (cwd, ...args) => spawnSync("git", ["-C", cwd, ...args], { encoding: "utf8" });

function execute(project, store, runId, task, candidateRef = null) {
  const runDir = join(project.storeDir, "runs", runId);
  mkdirSync(runDir, { recursive: true });
  const history = store.read().filter((event) => event.run_id === runId);
  // Завершені операції за ключем: при відновленні вони не повторюються.
  const done = new Map(
    history
      .filter((event) => event.op && ["gate.passed", "gate.failed", "call.finished", "candidate.provided"].includes(event.event))
      .map((event) => [event.op, event]),
  );
  const startedAt = history.length ? Date.parse(history[0].ts) : Date.now();
  let spent = history.reduce((sum, event) => sum + (event.cost_usd ?? 0), 0);
  const state = {
    sha: history.findLast((event) => event.sha)?.sha,
    reqHash: history.findLast((event) => event.req_hash)?.req_hash,
  };
  // Запуск із наданим ззовні кандидатом: виконавець не викликається,
  // кандидат проходить ті самі gates. Так перевіряється відомий дефект.
  const external = Boolean(candidateRef) || history.some((event) => event.event === "candidate.provided");
  const worktree = join(project.worktrees, runId);
  const branch = `factory/${task}/${runId}`;

  const log = (fields) =>
    store.append({ run_id: runId, task, sha: state.sha, req_hash: state.reqHash, ...fields });

  function end(status, fields = {}) {
    const paused = status === "AWAITING_HUMAN";
    log({
      role: "controller",
      stage: "verdict",
      event: paused ? "run.paused" : "run.finished",
      status,
      ...fields,
    });
    const dashboard = buildDashboard(ROOT, project, store);
    console.log(`${runId}  ${status}${fields.note ? `  (${fields.note})` : ""}`);
    if (paused) console.log(`продовжити: node engine/factory.mjs resume ${project.name} --run ${runId}`);
    console.log(`панель: ${dashboard}`);
    process.exitCode = status === "ACCEPTED" ? 0 : 1;
  }

  // Причина, з якої не можна починати новий платний виклик, або null.
  function limitReached() {
    if (existsSync(project.stopFile)) return "знайдено файл STOP";
    const minutes = (Date.now() - startedAt) / 60000;
    if (minutes >= project.limits.maxMinutes) return `вичерпано час: ${project.limits.maxMinutes} хв`;
    if (spent >= project.limits.maxCostUsd) return `вичерпано бюджет: $${project.limits.maxCostUsd}`;
    return null;
  }

  function gate(name, attempt) {
    const op = `${name}:${attempt}`;
    const reportPath = join(runDir, attempt ? `${name}-${attempt}.json` : `${name}.json`);
    const readReport = () => {
      try {
        return readJson(reportPath);
      } catch {
        return null;
      }
    };
    if (done.has(op)) {
      return { kind: done.get(op).event === "gate.passed" ? "pass" : "fail", report: readReport() };
    }
    if (!GATES[name]) {
      return { kind: "missing" };
    }
    const started = Date.now();
    const result = spawnSync(process.execPath, [join(ROOT, "engine", GATES[name])], {
      encoding: "utf8",
      env: {
        ...process.env,
        FACTORY_TARGET: project.target,
        FACTORY_BASE_REF: project.baseRef,
        FACTORY_CONTROL: project.controlDir,
        FACTORY_TASK: task,
        FACTORY_REPORT: reportPath,
        FACTORY_RUN_DIR: runDir,
        FACTORY_WORKTREE: worktree,
        FACTORY_CANDIDATE: state.sha ?? "",
        FACTORY_ATTEMPT: String(attempt),
      },
    });
    const exitCode = result.status ?? 2;
    const report = readReport();
    if (!attempt) state.sha = report?.sha ?? state.sha;
    state.reqHash = report?.req_hash ?? state.reqHash;
    const base = {
      role: "controller",
      stage: name,
      op,
      attempt: attempt || undefined,
      exit_code: exitCode,
      duration_ms: Date.now() - started,
    };
    if (exitCode === 0 && report) {
      log({ ...base, event: "gate.passed", status: `${name.toUpperCase()}_PASSED` });
      return { kind: "pass", report };
    }
    if (exitCode === 0) return { kind: "no_report", base };
    if (exitCode === 1) {
      log({ ...base, event: "gate.failed", status: `${name.toUpperCase()}_FAILED`, note: report?.reason });
      return { kind: "fail", report };
    }
    return { kind: "error", base, report };
  }

  function prepareWorktree(startSha = state.sha) {
    if (!existsSync(worktree)) {
      mkdirSync(project.worktrees, { recursive: true });
      git(project.target, "worktree", "prune");
      const exists = git(project.target, "rev-parse", "--verify", branch).status === 0;
      const added = exists
        ? git(project.target, "worktree", "add", worktree, branch)
        : git(project.target, "worktree", "add", "-b", branch, worktree, startSha);
      if (added.status !== 0) throw new Error(`не вдалося створити робочу копію: ${added.stderr.trim()}`);
    }
    // Незакомічені залишки перерваної спроби відкидаємо.
    git(worktree, "reset", "--hard");
    git(worktree, "clean", "-fd");
  }

  function buildPrompt(attempt, feedback) {
    const dir = requirementDir(project.controlDir, task);
    const parts = [
      readFileSync(join(project.controlDir, "brief.md"), "utf8"),
      `Версія вимоги, погоджена людиною: ${state.reqHash}`,
      "=== ВИМОГА ===",
      readFileSync(join(dir, "requirement.md"), "utf8"),
      "=== ЗМІСТ (content.json) ===",
      readFileSync(join(dir, "content.json"), "utf8"),
    ];
    if (attempt > 1) {
      parts.push(
        `=== СПРОБА ${attempt} ===`,
        "Попередня спроба вже лежить у робочій копії, але не пройшла перевірку. Виправ її.",
        `Результат перевірки: ${feedback ?? "без подробиць"}`,
      );
    }
    return parts.join("\n\n");
  }

  function implement(attempt, feedback) {
    const op = `implement:${attempt}`;
    if (done.has(op)) {
      state.sha = done.get(op).sha;
      return { kind: "pass" };
    }
    if (external) {
      const resolved = git(project.target, "rev-parse", "--verify", `${candidateRef}^{commit}`);
      if (resolved.status !== 0) throw new Error(`кандидата ${candidateRef} не знайдено в target`);
      prepareWorktree(resolved.stdout.trim());
      state.sha = resolved.stdout.trim();
      log({ role: "human", stage: "implement", attempt, op, event: "candidate.provided", note: `кандидат ${candidateRef}` });
      return { kind: "pass" };
    }
    const reason = limitReached();
    if (reason) return { kind: "paused", note: reason };

    prepareWorktree();
    const ladder = project.routing.implement.ladder;
    const model = ladder[Math.min(attempt - 1, ladder.length - 1)];
    const perCall = project.limits.perCall.implement;
    const budget = Math.min(perCall.maxCostUsd, project.limits.maxCostUsd - spent);
    const base = { role: "executor", stage: "implement", attempt };
    log({ ...base, event: "call.started", model, note: `ліміт виклику $${budget.toFixed(2)}` });

    const call = callAgent({
      cwd: worktree,
      prompt: buildPrompt(attempt, feedback),
      model,
      maxCostUsd: budget,
      timeoutMs: perCall.timeoutMinutes * 60000,
      tools: EXECUTOR_TOOLS,
      transcriptPath: join(runDir, `implement-${attempt}.transcript.jsonl`),
    });
    spent += call.costUsd;
    writeFileSync(
      join(runDir, `implement-${attempt}.json`),
      JSON.stringify({ stage: "implement", attempt, requested_model: model, ...call }, null, 2) + "\n",
    );
    const measured = {
      ...base,
      model: call.model,
      cost_usd: call.costUsd,
      duration_ms: call.durationMs,
    };
    if (!call.ok) {
      const cost = call.costKnown ? "" : "; вартість невідома, враховано ліміт виклику";
      log({ ...measured, event: "call.failed", note: call.error + cost });
      return { kind: "paused", note: `виклик виконавця не вдався: ${call.error}` };
    }

    // Виконавець не має інструмента видалення, тому порожній файл
    // контролер трактує як прохання його видалити.
    const touched = git(worktree, "ls-files", "--modified", "--others", "--exclude-standard").stdout;
    for (const file of touched.split("\n").filter(Boolean)) {
      const path = join(worktree, file);
      if (existsSync(path) && statSync(path).size === 0) unlinkSync(path);
    }
    // Коміт робить контролер: виконавець не має доступу до git.
    git(worktree, "add", "-A");
    const empty = git(worktree, "diff", "--cached", "--quiet").status === 0;
    if (!empty) {
      const commit = git(
        worktree,
        "-c", "user.name=block-factory",
        "-c", "user.email=block-factory@localhost",
        "commit", "-q", "-m", `factory: ${task} спроба ${attempt} (${runId})`,
      );
      if (commit.status !== 0) throw new Error(`коміт кандидата не вдався: ${commit.stderr.trim()}`);
      state.sha = git(worktree, "rev-parse", "HEAD").stdout.trim();
    }
    log({
      ...measured,
      op,
      event: "call.finished",
      note: `ходів ${call.turns}, прочитано файлів ${call.filesRead.length}, змінено ${call.filesWritten.length}${empty ? "; змін немає" : ""}`,
    });
    return empty ? { kind: "fail", report: { reason: "виконавець нічого не змінив" } } : { kind: "pass" };
  }

  // Незалежний рецензент: окрема сесія, інша модель, лише читання.
  // На вхід отримує вимогу і патч, без історії виконавця. Модель лише
  // пропонує зауваження; чи блокують вони приймання, вирішує код нижче.
  function review(attempt) {
    const op = `review:${attempt}`;
    const reportPath = join(runDir, `review-${attempt}.json`);
    if (done.has(op)) {
      return { kind: done.get(op).event === "gate.passed" ? "pass" : "fail", report: readJson(reportPath) };
    }
    const reason = limitReached();
    if (reason) return { kind: "paused", note: reason };

    const dir = requirementDir(project.controlDir, task);
    const base = git(worktree, "merge-base", state.sha, project.baseRef).stdout.trim();
    const prompt = [
      readFileSync(join(project.controlDir, "review-brief.md"), "utf8"),
      "=== ВИМОГА ===",
      readFileSync(join(dir, "requirement.md"), "utf8"),
      "=== ЗМІСТ (content.json) ===",
      readFileSync(join(dir, "content.json"), "utf8"),
      `=== ПАТЧ ${base.slice(0, 10)}..${state.sha.slice(0, 10)} ===`,
      git(worktree, "diff", `${base}..${state.sha}`).stdout,
    ].join("\n\n");
    writeFileSync(join(runDir, `review-${attempt}.prompt.md`), prompt);

    const model = project.routing.review.model;
    const perCall = project.limits.perCall.review;
    const budget = Math.min(perCall.maxCostUsd, project.limits.maxCostUsd - spent);
    const who = { role: "reviewer", stage: "review", attempt };
    log({ ...who, event: "call.started", model, note: `ліміт виклику $${budget.toFixed(2)}` });
    const call = callAgent({
      cwd: worktree,
      prompt,
      model,
      maxCostUsd: budget,
      timeoutMs: perCall.timeoutMinutes * 60000,
      tools: REVIEWER_TOOLS,
      transcriptPath: join(runDir, `review-${attempt}.transcript.jsonl`),
    });
    spent += call.costUsd;
    const measured = { ...who, model: call.model, cost_usd: call.costUsd, duration_ms: call.durationMs };
    if (!call.ok) {
      log({ ...measured, event: "call.failed", note: call.error });
      return { kind: "paused", note: `виклик рецензента не вдався: ${call.error}` };
    }
    log({ ...measured, event: "call.finished", note: `ходів ${call.turns}, прочитано файлів ${call.filesRead.length}` });

    let findings = null;
    try {
      const text = call.resultText;
      findings = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)).findings;
    } catch {}
    if (!Array.isArray(findings)) {
      return { kind: "paused", note: "рецензент не повернув зауваження у форматі JSON" };
    }
    // Блокує лише зауваження до наявного критерію з конкретним доказом.
    const criteria = Object.keys(readJson(join(dir, "requirement.json")).criteria);
    const blockers = findings.filter(
      (finding) =>
        finding.severity === "blocker" &&
        criteria.includes(finding.criterion) &&
        String(finding.evidence ?? "").trim().length > 0,
    );
    const pass = blockers.length === 0;
    const reasonText = pass ? null : `рецензент: блокерів ${blockers.length}`;
    const report = {
      gate: "review",
      attempt,
      sha: state.sha,
      model: call.model,
      files_read: call.filesRead,
      verdict: pass ? "PASS" : "FAIL",
      findings,
      blockers: blockers.length,
      reason: reasonText,
      feedback: pass
        ? null
        : blockers.map((f) => `${f.criterion}: ${f.problem} Доказ: ${f.evidence}`).join("\n"),
    };
    writeFileSync(reportPath, JSON.stringify(report, null, 2) + "\n");
    log({
      role: "controller",
      stage: "review",
      op,
      attempt,
      exit_code: pass ? 0 : 1,
      event: pass ? "gate.passed" : "gate.failed",
      status: pass ? "REVIEW_PASSED" : "REVIEW_FAILED",
      note: reasonText ?? `зауважень ${findings.length}, блокерів 0`,
    });
    return { kind: pass ? "pass" : "fail", report };
  }

  // Спільна реакція на результат кроку. Повертає true, якщо запуск завершено.
  function stops(step, outcome) {
    if (outcome.kind === "missing") {
      end("NOT_EARNED", { stage: step, note: `обов'язковий gate "${step}" ще не реалізований` });
    } else if (outcome.kind === "no_report") {
      end("NOT_EARNED", { stage: step, note: `gate "${step}" повернув 0, але звіту немає` });
    } else if (outcome.kind === "error") {
      end("ERROR", { stage: step, exit_code: outcome.base.exit_code, note: outcome.report?.reason ?? "збій середовища" });
    } else if (outcome.kind === "paused") {
      end("AWAITING_HUMAN", { stage: step, note: outcome.note });
    } else return false;
    return true;
  }

  if (!history.length) {
    log({ role: "controller", stage: "intake", event: "run.started", status: "RECEIVED" });
  } else {
    log({ role: "controller", stage: "intake", event: "run.resumed", status: "RESUMED" });
  }

  for (const step of project.pipeline.pre) {
    const outcome = gate(step, 0);
    if (stops(step, outcome)) return;
    if (outcome.kind === "fail") return end("REJECTED", { stage: step, note: outcome.report?.reason });
  }

  let feedback = null;
  let failedAt = null;
  const maxAttempts = external ? 1 : project.limits.maxAttempts;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    failedAt = null;
    for (const step of project.pipeline.attempt) {
      const outcome =
        step === "implement"
          ? implement(attempt, feedback)
          : step === "review"
            ? review(attempt)
            : gate(step, attempt);
      if (stops(step, outcome)) return;
      if (outcome.kind === "fail") {
        failedAt = step;
        // Gate сам вирішує, що можна показати виконавцю (поле feedback).
        feedback = outcome.report?.feedback ?? outcome.report?.reason ?? null;
        break;
      }
    }
    if (!failedAt) return end("ACCEPTED");
  }
  end("REJECTED", {
    stage: failedAt,
    note: external
      ? `наданого кандидата відхилив "${failedAt}"`
      : `вичерпано спроби (${maxAttempts}); останню відхилив "${failedAt}"`,
  });
}

function run(projectName, task, candidateRef) {
  const project = loadProject(projectName);
  execute(project, openStore(project.storeDir), newRunId(), task, candidateRef);
}

function resume(projectName, runId) {
  const project = loadProject(projectName);
  const store = openStore(project.storeDir);
  const history = store.read().filter((event) => event.run_id === runId);
  if (!history.length) throw new Error(`Запуску ${runId} немає в журналі`);
  const last = history.findLast((event) => event.status)?.status;
  if (FINAL.has(last)) throw new Error(`Запуск ${runId} уже завершено зі статусом ${last}`);
  execute(project, store, runId, history[0].task);
}

function approve(projectName, task, by) {
  const project = loadProject(projectName);
  const store = openStore(project.storeDir);
  const approval = approveRequirement(project.controlDir, store, task, by);
  buildDashboard(ROOT, project, store);
  console.log(`${task} погоджено: ${approval.approved_by}, версія ${approval.req_hash.slice(0, 12)}`);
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
  console.log(buildDashboard(ROOT, project, openStore(project.storeDir)));
}

const [command, projectName, ...rest] = process.argv.slice(2);
const flag = (name) => {
  const index = rest.indexOf(`--${name}`);
  return index === -1 ? undefined : rest[index + 1];
};

try {
  if (command === "run" && projectName && flag("task")) run(projectName, flag("task"), flag("candidate"));
  else if (command === "resume" && projectName && flag("run")) resume(projectName, flag("run"));
  else if (command === "approve" && projectName && flag("task") && flag("by")) {
    approve(projectName, flag("task"), flag("by"));
  } else if (command === "serve" && projectName) {
    const project = loadProject(projectName);
    serve(ROOT, project, openStore(project.storeDir), Number(flag("port") ?? 4173));
  } else if (command === "status" && projectName) status(projectName);
  else if (command === "dashboard" && projectName) dashboard(projectName);
  else {
    console.log(
      [
        "Використання:",
        "  node engine/factory.mjs run <project> --task <ID> [--candidate <git-ref>]",
        "  node engine/factory.mjs resume <project> --run <ID запуску>",
        "  node engine/factory.mjs approve <project> --task <ID> --by <імʼя>",
        "  node engine/factory.mjs serve <project> [--port 4173]",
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
