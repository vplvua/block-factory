// Панель. Запуски, витрати й рішення беруться лише з events.jsonl, тому
// будь-яке число можна звірити із сирим журналом. Вимоги, правила й
// докази показуються з control/ і store/ як є. Тут збираються дані;
// розмітка й логіка сторінки лежать у dashboard.html поруч.
// У статичному файлі панель лише для читання; дії людини доступні, коли
// її віддає локальний сервер (команда serve).
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { listRequirements } from "./requirement.mjs";
import { readEvidence } from "./evidence.mjs";
import { loadOwners } from "./owners.mjs";

const TEMPLATE_FILE = join(dirname(fileURLToPath(import.meta.url)), "dashboard.html");

const readJson = (path) => {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
};

export function listProjects(root) {
  const dir = join(root, "projects");
  return readdirSync(dir)
    .filter((name) => existsSync(join(dir, name, "project.json")))
    .sort();
}

// options.live: права запису (лише сервер). options.evidenceBase: звідки
// браузер бере звіти й знімки. options.projectHref: шаблон посилання на
// панель іншого проєкту, де {name} замінюється назвою.
export function renderDashboard(root, project, store, options = {}) {
  const events = store.read();
  const evidence = {};
  for (const event of events) {
    if (!event.run_id) continue;
    if (!evidence[event.run_id] || event.evidence) {
      evidence[event.run_id] = readEvidence(join(project.storeDir, "runs", event.run_id), event.evidence);
    }
  }
  // Останній прогін регресійного набору для кожного завдання.
  const regression = {};
  for (const event of events) {
    if (event.event !== "regression.finished") continue;
    const summary = readJson(join(project.storeDir, "regression", String(event.note).split(":")[0], "summary.json"));
    if (summary) regression[event.task] = { ...summary, ts: event.ts };
  }
  let owners = null;
  try {
    const registry = loadOwners(project.controlDir);
    owners = { files: registry.files, orphans: registry.orphans, overdue: registry.overdue };
  } catch {}

  const data = {
    project: project.name,
    projects: listProjects(root),
    projectHref: options.projectHref ?? "{name}.html",
    target: project.target,
    baseRef: project.baseRef,
    builtAt: new Date().toISOString(),
    chain: store.verify(),
    events,
    requirements: listRequirements(project.controlDir),
    evidence,
    evidenceBase: options.evidenceBase ?? `../projects/${project.name}/store/runs/`,
    regression,
    owners,
    pipeline: readJson(join(project.controlDir, "pipeline.json")),
    limits: readJson(join(project.controlDir, "limits.json")),
    routing: readJson(join(project.controlDir, "routing.json")),
    riskClasses: readJson(join(project.controlDir, "risk-classes.json")),
    stopped: existsSync(project.stopFile),
    live: options.live ?? null,
  };
  const json = JSON.stringify(data).replace(/</g, "\\u003c");
  return readFileSync(TEMPLATE_FILE, "utf8").replace("__DATA__", () => json);
}

export function buildDashboard(root, project, store) {
  const outDir = join(root, "dashboard");
  mkdirSync(outDir, { recursive: true });
  const outFile = join(outDir, `${project.name}.html`);
  writeFileSync(outFile, renderDashboard(root, project, store));
  return outFile;
}
