// Панель. Запуски, витрати й рішення беруться лише з events.jsonl, тому
// будь-яке число можна звірити із сирим журналом. Вимоги показуються з
// control/ як є. У статичному файлі панель лише для читання; редагування
// й погодження доступні, коли її віддає локальний сервер (команда serve).
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { listRequirements } from "./requirement.mjs";
import { readEvidence } from "./evidence.mjs";
import { loadOwners } from "./owners.mjs";

// evidenceBase: звідки браузер бере звіти й знімки. Статична панель
// посилається на файли поруч у репозиторії, сервер віддає їх сам.
export function renderDashboard(project, store, live = null, evidenceBase = `../projects/${project.name}/store/runs/`) {
  const evidence = {};
  for (const event of store.read()) {
    if (!event.run_id) continue;
    if (!evidence[event.run_id] || event.evidence) {
      evidence[event.run_id] = readEvidence(join(project.storeDir, "runs", event.run_id), event.evidence);
    }
  }
  let owners = null;
  try {
    const registry = loadOwners(project.controlDir);
    owners = { files: registry.files, orphans: registry.orphans, overdue: registry.overdue };
  } catch {}
  let queueMax = null;
  try {
    queueMax = JSON.parse(readFileSync(join(project.controlDir, "limits.json"), "utf8")).reviewQueueMax ?? null;
  } catch {}
  // Останній прогін регресійного набору (за подією в журналі).
  let regression = null;
  const lastRegress = store.read().findLast((event) => event.event === "regression.finished");
  if (lastRegress) {
    const file = join(project.storeDir, "regression", lastRegress.note.split(":")[0], "summary.json");
    if (existsSync(file)) regression = { ...JSON.parse(readFileSync(file, "utf8")), ts: lastRegress.ts };
  }
  const data = {
    regression,
    owners,
    queueMax,
    evidence,
    evidenceBase,
    project: project.name,
    builtAt: new Date().toISOString(),
    chain: store.verify(),
    events: store.read(),
    requirements: listRequirements(project.controlDir),
    live,
  };
  const json = JSON.stringify(data).replace(/</g, "\\u003c");
  return TEMPLATE.replace("__DATA__", () => json);
}

export function buildDashboard(root, project, store) {
  const outDir = join(root, "dashboard");
  mkdirSync(outDir, { recursive: true });
  const outFile = join(outDir, `${project.name}.html`);
  writeFileSync(outFile, renderDashboard(project, store));
  return outFile;
}

const TEMPLATE = `<!doctype html>
<html lang="uk">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Панель фабрики</title>
<style>
  :root {
    color-scheme: light dark;
    --bg: #f6f7f9; --card: #fff; --text: #1b1f24; --muted: #667085;
    --line: #e3e6ea; --ok: #18794e; --bad: #c0362c; --warn: #a15c07; --info: #2f5fd0;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #14171a; --card: #1d2125; --text: #e8eaed; --muted: #98a2b3;
      --line: #2c3238; --ok: #4cc38a; --bad: #f2766b; --warn: #e0a34a; --info: #7ea4f5;
    }
  }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 24px; background: var(--bg); color: var(--text);
    font: 14px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; }
  main { max-width: 1100px; margin: 0 auto; display: grid; gap: 20px; }
  h1 { margin: 0; font-size: 22px; }
  h2 { margin: 0 0 8px; font-size: 15px; }
  h3 { margin: 16px 0 6px; font-size: 13px; color: var(--muted); font-weight: 600; }
  .muted { color: var(--muted); }
  .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; }
  .tiles { display: grid; gap: 12px; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); }
  .tile, .card { background: var(--card); border: 1px solid var(--line); border-radius: 10px; }
  .tile { padding: 14px 16px; }
  .evidence { padding: 4px 14px 14px; border-top: 1px dashed var(--line); }
  .evidence ul { margin: 0; padding-left: 18px; }
  .shots { display: flex; gap: 12px; flex-wrap: wrap; align-items: flex-start; }
  .shots a { display: grid; gap: 4px; text-decoration: none; }
  .shots img { max-height: 260px; max-width: 100%; border: 1px solid var(--line); border-radius: 8px; background: #fff; }
  .tile b { display: block; font-size: 24px; font-variant-numeric: tabular-nums; }
  .card { padding: 16px; min-width: 0; }
  .chain { padding: 10px 16px; border-radius: 10px; border: 1px solid var(--line); background: var(--card); }
  .chain.ok { border-left: 4px solid var(--ok); }
  .chain.bad { border-left: 4px solid var(--bad); }
  details { border-top: 1px solid var(--line); }
  details:first-of-type { border-top: 0; }
  summary { cursor: pointer; padding: 10px 0; display: flex; gap: 12px; align-items: center; flex-wrap: wrap; }
  .badge { padding: 2px 8px; border-radius: 999px; font-size: 12px; font-weight: 600; border: 1px solid currentColor; }
  .ACCEPTED { color: var(--ok); } .REJECTED { color: var(--bad); }
  .NOT_EARNED, .ERROR, .AWAITING_HUMAN { color: var(--warn); } .other { color: var(--info); }
  .scroll { overflow-x: auto; }
  table { border-collapse: collapse; width: 100%; margin-bottom: 12px; }
  th, td { text-align: left; padding: 6px 10px; border-bottom: 1px solid var(--line); white-space: nowrap; }
  th { color: var(--muted); font-weight: 500; font-size: 12px; }
  td.note { white-space: pre-line; min-width: 220px; }
  pre { white-space: pre-wrap; margin: 0; font: inherit; }
  input, textarea, button { font: inherit; color: inherit; }
  input, textarea { width: 100%; padding: 8px 10px; background: var(--bg);
    border: 1px solid var(--line); border-radius: 6px; }
  textarea { resize: vertical; }
  textarea.code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; }
  button { padding: 7px 14px; border-radius: 6px; border: 1px solid var(--line);
    background: var(--card); cursor: pointer; }
  button.primary { background: var(--info); border-color: var(--info); color: #fff; font-weight: 600; }
  button:disabled { opacity: 0.5; cursor: not-allowed; }
  .item { display: grid; gap: 6px; padding: 10px 0; border-bottom: 1px dashed var(--line); }
  .item-head { display: flex; gap: 8px; }
  .actions { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin: 16px 0 8px; }
  .actions input { width: 220px; }
  .error { color: var(--bad); }
  .body { padding-bottom: 12px; }
</style>
</head>
<body>
<main>
  <header>
    <h1>Панель фабрики · <span id="project"></span></h1>
    <div class="muted"><span id="mode"></span> · <span id="built"></span></div>
  </header>
  <div id="chain" class="chain"></div>
  <section class="tiles" id="tiles"></section>
  <section class="card">
    <h2>Вимоги</h2>
    <div id="requirements"></div>
  </section>
  <section class="card">
    <h2>Черга на рішення людини</h2>
    <div id="queue" class="scroll"></div>
  </section>
  <section class="card">
    <h2>Запуски</h2>
    <div id="runs"></div>
  </section>
  <section class="card">
    <h2>Порівняння запусків</h2>
    <p class="muted">Порівнювати можна лише запуски з однаковими умовами: той самий базовий коміт, версія вимоги і відбиток правил. Такі запуски мають однакову літеру групи.</p>
    <div id="compare" class="scroll"></div>
  </section>
  <section class="card">
    <h2>Регресійний набір і внесок перевірок</h2>
    <div id="regression" class="scroll"></div>
  </section>
  <section class="card">
    <h2>Рішення людини і перевірки самої фабрики</h2>
    <div id="decisions" class="scroll"></div>
  </section>
  <section class="card">
    <h2>Правила і власники</h2>
    <div id="owners" class="scroll"></div>
  </section>
</main>
<script id="data" type="application/json">__DATA__</script>
<script>
  const data = JSON.parse(document.getElementById("data").textContent);
  const el = (tag, text, className) => {
    const node = document.createElement(tag);
    if (text !== undefined && text !== null) node.textContent = text;
    if (className) node.className = className;
    return node;
  };
  const time = (iso) => new Date(iso).toLocaleString("uk-UA");
  const money = (value) => "$" + value.toFixed(4);
  const FINAL = ["ACCEPTED", "REJECTED", "NOT_EARNED", "ERROR", "AWAITING_HUMAN"];
  const isCall = (event) => event.event === "call.finished" || event.event === "call.failed";

  document.getElementById("project").textContent = data.project;
  document.getElementById("built").textContent = time(data.builtAt);
  document.getElementById("mode").textContent = data.live
    ? "Живий режим: редагування й погодження увімкнені"
    : "Статичний знімок, лише читання";

  const chain = document.getElementById("chain");
  chain.classList.add(data.chain.ok ? "ok" : "bad");
  chain.append(
    el("b", data.chain.ok ? "Журнал цілий" : "Журнал пошкоджено на записі " + data.chain.brokenAt),
    el("span", " · подій: " + data.chain.count + " · голова ланцюга ", "muted"),
    el("span", data.chain.head.slice(0, 16), "mono"),
  );

  const runs = new Map();
  const decisions = [];
  for (const event of data.events) {
    if (!event.run_id) { decisions.push(event); continue; }
    if (!runs.has(event.run_id)) {
      runs.set(event.run_id, { id: event.run_id, task: event.task, events: [], cost: 0, status: "?" });
    }
    const run = runs.get(event.run_id);
    run.events.push(event);
    run.cost += event.cost_usd || 0;
    if (event.status) run.status = event.status;
  }
  const list = [...runs.values()].reverse();
  const count = (status) => list.filter((run) => run.status === status).length;
  const total = list.reduce((sum, run) => sum + run.cost, 0) + decisions.reduce((sum, event) => sum + (event.cost_usd || 0), 0);
  const accepted = count("ACCEPTED");
  // Ціна прийнятої зміни: усі витрати (разом із відхиленими спробами й
  // перевірками фабрики), поділені на кількість різних прийнятих комітів.
  const acceptedShas = new Set(
    data.events.filter((event) => event.event === "run.finished" && event.status === "ACCEPTED").map((event) => event.sha),
  );

  const queue = new Map();
  for (const event of data.events) {
    if (event.event === "run.finished" && event.status === "ACCEPTED" && !queue.has(event.sha)) queue.set(event.sha, event);
    if (event.event === "change.approved" || event.event === "change.dismissed") queue.delete(event.sha);
  }
  const tiles = [
    ["Запусків", list.length],
    ["Прийнято", accepted],
    ["Відхилено", count("REJECTED")],
    ["Не заслужено", count("NOT_EARNED")],
    ["Збої середовища", count("ERROR")],
    ["Чекають людину", count("AWAITING_HUMAN")],
    ["Черга на рішення", queue.size + (data.queueMax ? " / " + data.queueMax : "")],
    ["Платних викликів", data.events.filter(isCall).length],
    ["Витрати разом", money(total)],
    ["Прийнятих змін (різних SHA)", acceptedShas.size],
    ["Ціна прийнятої зміни", acceptedShas.size ? money(total / acceptedShas.size) : "не визначено"],
  ];
  const byRole = {};
  for (const event of data.events) {
    if (event.cost_usd === undefined) continue;
    const key = event.stage === "probe" ? "probe" : event.role;
    byRole[key] = (byRole[key] || 0) + event.cost_usd;
  }
  for (const [role, cost] of Object.entries(byRole)) tiles.push(["Витрати: " + role, money(cost)]);
  for (const [label, value] of tiles) {
    const tile = el("div", null, "tile");
    tile.append(el("span", label, "muted"), el("b", String(value)));
    document.getElementById("tiles").append(tile);
  }

  // ---- Вимоги ----
  const STATE = {
    approved: ["Погоджено", "ACCEPTED"],
    stale: ["Погодження застаріло", "REJECTED"],
    none: ["Не погоджено", "NOT_EARNED"],
  };
  const reqNode = document.getElementById("requirements");
  if (!data.requirements.length) reqNode.append(el("p", "Вимог ще немає.", "muted"));

  async function api(task, action, body, statusNode) {
    statusNode.className = "muted";
    statusNode.textContent = "зберігаю…";
    try {
      const response = await fetch("/api/requirements/" + task + "/" + action, {
        method: "POST",
        headers: { "content-type": "application/json", "x-factory-token": data.live.token },
        body: JSON.stringify(body),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "помилка сервера");
      location.hash = task;
      location.reload();
    } catch (error) {
      statusNode.className = "error";
      statusNode.textContent = error.message;
    }
  }

  function contentEditor(text, onChange) {
    const box = el("div");
    let parsed = null;
    try { parsed = JSON.parse(text); } catch {}
    if (!parsed || !Array.isArray(parsed.items)) {
      const raw = el("textarea", null, "code");
      raw.rows = 12; raw.value = text; raw.addEventListener("input", onChange);
      box.append(raw);
      return { node: box, value: () => raw.value };
    }
    const title = el("input"); title.value = parsed.title || "";
    title.addEventListener("input", onChange);
    const items = el("div");
    const addItem = (item) => {
      const row = el("div", null, "item");
      const head = el("div", null, "item-head");
      const question = el("input"); question.value = item.question || "";
      question.placeholder = "Запитання";
      const remove = el("button", "Видалити"); remove.type = "button";
      remove.addEventListener("click", () => { row.remove(); onChange(); });
      head.append(question, remove);
      const answer = el("textarea"); answer.rows = 3; answer.value = item.answer || "";
      answer.placeholder = "Відповідь";
      question.addEventListener("input", onChange);
      answer.addEventListener("input", onChange);
      row.append(head, answer);
      items.append(row);
    };
    parsed.items.forEach(addItem);
    const add = el("button", "Додати запитання"); add.type = "button";
    add.style.marginTop = "10px";
    add.addEventListener("click", () => { addItem({}); onChange(); });
    box.append(el("div", "Заголовок секції", "muted"), title, items, add);
    return {
      node: box,
      value: () => JSON.stringify({
        ...parsed,
        title: title.value,
        items: [...items.children].map((row) => ({
          question: row.querySelector("input").value,
          answer: row.querySelector("textarea").value,
        })),
      }, null, 2) + "\\n",
    };
  }

  for (const req of data.requirements) {
    const details = el("details");
    details.id = req.id;
    details.open = location.hash === "#" + req.id;
    const summary = el("summary");
    const [label, badgeClass] = STATE[req.state];
    summary.append(
      el("span", label, "badge " + badgeClass),
      el("b", req.id),
      el("span", req.title || ""),
      el("span", "версія " + req.hash.slice(0, 12), "mono muted"),
    );
    if (req.approval) {
      summary.append(el("span",
        "підпис: " + req.approval.approved_by + ", " + time(req.approval.approved_at) +
        ", версія " + String(req.approval.req_hash).slice(0, 12), "muted"));
    }
    const body = el("div", null, "body");
    if (!data.live) {
      body.append(el("h3", "Картка"), el("pre", req.files["requirement.md"] || ""));
      body.append(el("h3", "Зміст"), el("pre", req.files["content.json"] || ""));
    } else {
      const status = el("span", "", "muted");
      const save = el("button", "Зберегти"); save.type = "button"; save.disabled = true;
      const approve = el("button", "Погодити цю версію", "primary"); approve.type = "button";
      approve.disabled = req.state === "approved";
      const markDirty = () => {
        save.disabled = false; approve.disabled = true;
        status.className = "muted";
        status.textContent = "є незбережені зміни; збережіть перед погодженням";
      };
      const content = contentEditor(req.files["content.json"] || "", markDirty);
      const card = el("textarea"); card.rows = 20; card.value = req.files["requirement.md"] || "";
      const trace = el("textarea", null, "code"); trace.rows = 14;
      trace.value = req.files["requirement.json"] || "";
      card.addEventListener("input", markDirty);
      trace.addEventListener("input", markDirty);
      const by = el("input"); by.value = data.live.defaultBy || ""; by.placeholder = "Хто погоджує";
      save.addEventListener("click", () => api(req.id, "save", {
        by: by.value,
        files: {
          "content.json": content.value(),
          "requirement.md": card.value,
          "requirement.json": trace.value,
        },
      }, status));
      approve.addEventListener("click", () => api(req.id, "approve", { by: by.value }, status));
      const actions = el("div", null, "actions");
      actions.append(by, save, approve, status);
      body.append(
        el("h3", "Зміст · content.json"), content.node,
        el("h3", "Картка · requirement.md"), card,
        el("h3", "Трасування критеріїв до перевірок · requirement.json"), trace,
        actions,
        el("div", "Будь-яке збереження змінює версію вимоги, і попередній підпис перестає діяти.", "muted"),
      );
    }
    details.append(summary, body);
    reqNode.append(details);
  }

  // ---- Рішення людини ----
  const decisionsNode = document.getElementById("decisions");
  if (!decisions.length) decisionsNode.append(el("p", "Рішень ще немає.", "muted"));
  else {
    const table = el("table");
    const head = el("tr");
    ["#", "Час", "Хто", "Задача", "Подія", "Статус", "SHA", "Версія вимоги", "Примітка", "Хеш"].forEach((name) => head.append(el("th", name)));
    table.append(head);
    for (const event of decisions) {
      const row = el("tr");
      [event.seq, time(event.ts), event.actor || event.role, event.task || "", event.event]
        .forEach((value) => row.append(el("td", String(value))));
      row.append(
        el("td", event.status || ""),
        el("td", event.sha ? event.sha.slice(0, 10) : "", "mono"),
        el("td", event.req_hash ? event.req_hash.slice(0, 12) : "", "mono"),
        el("td", event.note || ""),
        el("td", event.hash.slice(0, 10), "mono"),
      );
      table.append(row);
    }
    decisionsNode.append(table);
  }

  // ---- Черга на рішення людини ----
  const queueNode = document.getElementById("queue");
  const limitText = data.queueMax ? " з " + data.queueMax + " дозволених" : "";
  queueNode.append(el("p", "У черзі " + queue.size + limitText + ". Коли черга повна, фабрика не починає нових платних викликів.", queue.size >= (data.queueMax || Infinity) ? "error" : "muted"));
  if (queue.size) {
    const table = el("table");
    const head = el("tr");
    ["Коміт", "Задача", "Запуск", "Чекає з", "Що зробити"].forEach((name) => head.append(el("th", name)));
    table.append(head);
    for (const event of queue.values()) {
      const row = el("tr");
      row.append(
        el("td", event.sha.slice(0, 10), "mono"),
        el("td", event.task || ""),
        el("td", event.run_id, "mono"),
        el("td", time(event.ts)),
        el("td", "promote або dismiss --run " + event.run_id, "mono"),
      );
      table.append(row);
    }
    queueNode.append(table);
  }

  // ---- Порівняння запусків ----
  const compareNode = document.getElementById("compare");
  const groups = new Map();
  const compareTable = el("table");
  const compareHead = el("tr");
  ["Група", "Запуск", "База", "Вимога", "Правила", "Кандидат", "Спроб", "Моделі", "$", "Хвилин", "Статус"].forEach((name) => compareHead.append(el("th", name)));
  compareTable.append(compareHead);
  for (const run of list) {
    const first = run.events[0];
    const baseSha = (run.events.find((event) => event.stage === "preflight") || {}).sha;
    const req = (run.events.findLast((event) => event.req_hash) || {}).req_hash;
    const rules = first.rules_hash;
    let group = "не зафіксовано";
    if (baseSha && req && rules) {
      const key = baseSha + req + rules;
      if (!groups.has(key)) groups.set(key, String.fromCharCode(65 + groups.size));
      group = groups.get(key);
    }
    const models = [...new Set(run.events.filter(isCall).map((event) => event.model))].join(", ");
    const attempts = Math.max(0, ...run.events.map((event) => event.attempt || 0));
    const minutes = (new Date(run.events.at(-1).ts) - new Date(first.ts)) / 60000;
    const row = el("tr");
    row.append(
      el("td", group),
      el("td", run.id, "mono"),
      el("td", baseSha ? baseSha.slice(0, 8) : "", "mono"),
      el("td", req ? req.slice(0, 8) : "", "mono"),
      el("td", rules ? rules.slice(0, 8) : "", "mono"),
      el("td", run.events.some((event) => event.event === "candidate.provided") ? "наданий" : "виконавець"),
      el("td", String(attempts)),
      el("td", models),
      el("td", money(run.cost)),
      el("td", minutes.toFixed(1)),
      el("td", run.status),
    );
    compareTable.append(row);
  }
  compareNode.append(compareTable);

  // ---- Регресійний набір ----
  const regNode = document.getElementById("regression");
  if (!data.regression) regNode.append(el("p", "Регресійний набір ще не запускався (команда regress).", "muted"));
  else {
    const reg = data.regression;
    const line = el("p");
    line.append(
      el("span", reg.status, "badge " + (reg.status === "REGRESSION_PASSED" ? "ACCEPTED" : "REJECTED")),
      el("span", " " + reg.id + " · " + time(reg.ts) + " · правила " + reg.rules_hash.slice(0, 8), "muted"),
    );
    regNode.append(line);
    if (reg.cases) {
      const cases = el("table");
      const head = el("tr");
      ["Дефект", "Що зламано", "Звідки", "Має зловити", "Спіймано", "Усі перевірки, що впали"].forEach((name) => head.append(el("th", name)));
      cases.append(head);
      for (const entry of reg.cases) {
        const row = el("tr");
        row.append(
          el("td", entry.id, "mono"),
          el("td", entry.what || "", "note"),
          el("td", entry.origin || "", "note"),
          el("td", entry.expect.join(", "), "mono"),
          el("td", entry.caught ? "так" : "НІ" + (entry.broken ? ": " + entry.broken : "")),
          el("td", entry.failed.join(", "), "note"),
        );
        cases.append(row);
      }
      regNode.append(cases, el("h3", "Внесок перевірок"));
      const contrib = el("table");
      const head2 = el("tr");
      ["Перевірка", "Час, мс", "Ловить дефектів", "З них лише вона", "Висновок"].forEach((name) => head2.append(el("th", name)));
      contrib.append(head2);
      for (const [check, value] of Object.entries(reg.contribution)) {
        const row = el("tr");
        const verdict = value.only.length
          ? "незамінна для: " + value.only.join(", ")
          : value.catches.length
            ? "дублює інші перевірки на цьому наборі"
            : "не спіймала жодного дефекту: потрібен приклад або перевірка зайва";
        row.append(
          el("td", check, "mono"),
          el("td", value.ms === null ? "" : String(value.ms)),
          el("td", String(value.catches.length)),
          el("td", String(value.only.length)),
          el("td", verdict, "note"),
        );
        contrib.append(row);
      }
      regNode.append(contrib);
    }
  }

  // ---- Правила і власники ----
  const ownersNode = document.getElementById("owners");
  if (!data.owners) ownersNode.append(el("p", "Реєстру власників (control/owners.json) немає.", "error"));
  else {
    if (data.owners.orphans.length) ownersNode.append(el("p", "Правила без власника: " + data.owners.orphans.join(", "), "error"));
    if (data.owners.overdue.length) ownersNode.append(el("p", "Прострочено перегляд: " + data.owners.overdue.join(", "), "error"));
    const table = el("table");
    const head = el("tr");
    ["Файл правил", "Власник", "Навіщо", "Переглянути до"].forEach((name) => head.append(el("th", name)));
    table.append(head);
    for (const file of data.owners.files) {
      const row = el("tr");
      row.append(el("td", file.path, "mono"), el("td", file.owner || "НЕМАЄ"), el("td", file.why || "", "note"), el("td", file.review_by || ""));
      table.append(row);
    }
    ownersNode.append(table);
  }

  // ---- Докази запуску ----
  function evidenceBlock(run) {
    const box = el("div", null, "evidence");
    const ev = data.evidence[run.id];
    box.append(el("h3", "Докази"));
    if (!ev || (!ev.gates.length && !ev.images.length)) {
      box.append(el("p", "Файлів доказів немає.", "muted"));
      return box;
    }
    const base = data.evidenceBase + run.id + "/";
    const link = (name, text) => {
      const a = el("a", text || name);
      a.href = base + name;
      a.target = "_blank";
      return a;
    };
    const seal = el("p");
    if (!ev.manifest) seal.append(el("span", "Маніфесту немає: запуск завершився до появи маніфестів доказів.", "muted"));
    else if (ev.ok) {
      seal.append(el("span", "Маніфест цілий", "badge ACCEPTED"), el("span", " хеш у журналі " + ev.hash.slice(0, 16) + " · ", "mono muted"), link("evidence.json"));
    } else {
      seal.append(el("span", "Докази не збігаються з журналом", "badge REJECTED"), el("span", " " + ev.problems.join("; ")));
    }
    if (ev.handoff) seal.append(el("span", " · "), link(ev.handoff, "передача людині (handoff.md)"));
    box.append(seal);
    const table = el("table");
    const head = el("tr");
    ["Gate", "Вердикт", "Пройдено", "Набір перевірок", "Подробиці", "Звіт"].forEach((name) => head.append(el("th", name)));
    table.append(head);
    for (const gate of ev.gates) {
      const row = el("tr");
      const failed = gate.checks.filter((check) => !check.pass).map((check) => check.id + ": " + (check.message || "клас " + check.class));
      const details = [...failed, ...gate.violations, ...gate.failures.map((f) => (typeof f === "string" ? f : JSON.stringify(f)))];
      const verdictCell = el("td");
      verdictCell.append(el("span", gate.verdict || "?", "badge " + (gate.verdict === "PASS" ? "ACCEPTED" : gate.verdict === "FAIL" ? "REJECTED" : "other")));
      const reportCell = el("td");
      reportCell.append(link(gate.file));
      row.append(
        el("td", gate.gate),
        verdictCell,
        el("td", gate.total === undefined ? "" : gate.passed + " / " + gate.total),
        el("td", gate.checks_hash ? gate.checks_hash.slice(0, 10) : "", "mono"),
        el("td", details.join("\\n") || (gate.verdict === "PASS" ? gate.info || "" : gate.reason || ""), "note"),
        reportCell,
      );
      table.append(row);
    }
    const scroll = el("div", null, "scroll");
    scroll.append(table);
    box.append(scroll);
    if (ev.findings.length) {
      box.append(el("h3", "Зауваження рецензента"));
      const list = el("ul");
      for (const finding of ev.findings) {
        list.append(el("li", "[" + (finding.severity || "?") + "] " + (finding.criterion || "") + " " + (finding.problem || "") + (finding.evidence ? " · " + finding.evidence : "")));
      }
      box.append(list);
    }
    if (ev.images.length) {
      box.append(el("h3", "Знімки блоку"));
      const shots = el("div", null, "shots");
      for (const name of ev.images) {
        const a = link(name, "");
        const img = el("img");
        img.src = base + name;
        img.alt = name;
        img.loading = "lazy";
        a.append(img, el("span", name, "mono muted"));
        shots.append(a);
      }
      box.append(shots);
    }
    return box;
  }

  // ---- Запуски ----
  const columns = ["#", "Час", "Роль", "Етап", "Спроба", "Подія", "Статус", "Код", "мс", "$", "Модель", "SHA", "Вимога", "Примітка", "Хеш"];
  const runsNode = document.getElementById("runs");
  if (!list.length) runsNode.append(el("p", "Запусків ще немає.", "muted"));
  list.forEach((run, index) => {
    const details = el("details");
    details.open = index === 0 && !location.hash;
    const summary = el("summary");
    const badgeClass = FINAL.includes(run.status) ? run.status : "other";
    summary.append(
      el("span", run.status, "badge " + badgeClass),
      el("b", run.task || "без задачі"),
      el("span", run.id, "mono muted"),
      el("span", time(run.events[0].ts), "muted"),
      el("span", money(run.cost), "muted"),
    );
    const table = el("table");
    const head = el("tr");
    columns.forEach((name) => head.append(el("th", name)));
    table.append(head);
    for (const event of run.events) {
      const row = el("tr");
      [
        event.seq, time(event.ts), event.role, event.stage, event.attempt, event.event, event.status,
        event.exit_code, event.duration_ms,
        event.cost_usd === undefined ? "" : money(event.cost_usd), event.model,
      ].forEach((value) => row.append(el("td", value === undefined ? "" : String(value))));
      row.append(
        el("td", event.sha ? event.sha.slice(0, 10) : "", "mono"),
        el("td", event.req_hash ? event.req_hash.slice(0, 10) : "", "mono"),
        el("td", event.note || "", "note"),
        el("td", event.hash.slice(0, 10), "mono"),
      );
      table.append(row);
    }
    const scroll = el("div", null, "scroll");
    scroll.append(table);
    details.append(summary, scroll, evidenceBlock(run));
    runsNode.append(details);
  });
</script>
</body>
</html>
`;
