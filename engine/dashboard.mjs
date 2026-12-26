// Панель будується лише з events.jsonl: жодного іншого джерела даних.
// Тому будь-яке число на панелі можна звірити із сирим журналом.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export function buildDashboard(root, projectName, store) {
  const data = {
    project: projectName,
    builtAt: new Date().toISOString(),
    chain: store.verify(),
    events: store.read(),
  };
  const json = JSON.stringify(data).replace(/</g, "\\u003c");
  const outDir = join(root, "dashboard");
  mkdirSync(outDir, { recursive: true });
  const outFile = join(outDir, `${projectName}.html`);
  writeFileSync(outFile, TEMPLATE.replace("__DATA__", () => json));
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
  .muted { color: var(--muted); }
  .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; }
  .tiles { display: grid; gap: 12px; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); }
  .tile, .card { background: var(--card); border: 1px solid var(--line); border-radius: 10px; }
  .tile { padding: 14px 16px; }
  .tile b { display: block; font-size: 24px; font-variant-numeric: tabular-nums; }
  .card { padding: 16px; }
  .chain { padding: 10px 16px; border-radius: 10px; border: 1px solid var(--line); background: var(--card); }
  .chain.ok { border-left: 4px solid var(--ok); }
  .chain.bad { border-left: 4px solid var(--bad); }
  details { border-top: 1px solid var(--line); }
  details:first-of-type { border-top: 0; }
  summary { cursor: pointer; padding: 10px 0; display: flex; gap: 12px; align-items: center; flex-wrap: wrap; }
  .badge { padding: 2px 8px; border-radius: 999px; font-size: 12px; font-weight: 600; border: 1px solid currentColor; }
  .ACCEPTED { color: var(--ok); } .REJECTED { color: var(--bad); }
  .NOT_EARNED, .ERROR { color: var(--warn); } .other { color: var(--info); }
  .scroll { overflow-x: auto; }
  table { border-collapse: collapse; width: 100%; margin-bottom: 12px; }
  th, td { text-align: left; padding: 6px 10px; border-bottom: 1px solid var(--line); white-space: nowrap; }
  th { color: var(--muted); font-weight: 500; font-size: 12px; }
  td.note { white-space: normal; min-width: 220px; }
</style>
</head>
<body>
<main>
  <header>
    <h1>Панель фабрики · <span id="project"></span></h1>
    <div class="muted">Побудовано з events.jsonl · <span id="built"></span></div>
  </header>
  <div id="chain" class="chain"></div>
  <section class="tiles" id="tiles"></section>
  <section class="card">
    <h2>Запуски</h2>
    <div id="runs"></div>
  </section>
  <section class="card">
    <h2>Рішення людини</h2>
    <div id="decisions" class="scroll"></div>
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
  const FINAL = ["ACCEPTED", "REJECTED", "NOT_EARNED", "ERROR"];

  document.getElementById("project").textContent = data.project;
  document.getElementById("built").textContent = time(data.builtAt);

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
  const total = list.reduce((sum, run) => sum + run.cost, 0);
  const accepted = count("ACCEPTED");

  const tiles = [
    ["Запусків", list.length],
    ["Прийнято", accepted],
    ["Відхилено", count("REJECTED")],
    ["Не заслужено", count("NOT_EARNED")],
    ["Збої середовища", count("ERROR")],
    ["Витрати разом", money(total)],
    ["Ціна прийнятої зміни", accepted ? money(total / accepted) : "не визначено"],
  ];
  for (const [label, value] of tiles) {
    const tile = el("div", null, "tile");
    tile.append(el("span", label, "muted"), el("b", String(value)));
    document.getElementById("tiles").append(tile);
  }

  const decisionsNode = document.getElementById("decisions");
  if (!decisions.length) decisionsNode.append(el("p", "Рішень ще немає.", "muted"));
  else {
    const table = el("table");
    const head = el("tr");
    ["#", "Час", "Хто", "Задача", "Подія", "Версія вимоги", "Хеш"].forEach((name) => head.append(el("th", name)));
    table.append(head);
    for (const event of decisions) {
      const row = el("tr");
      [event.seq, time(event.ts), event.actor || event.role, event.task || "", event.event]
        .forEach((value) => row.append(el("td", String(value))));
      row.append(
        el("td", event.req_hash ? event.req_hash.slice(0, 12) : "", "mono"),
        el("td", event.hash.slice(0, 10), "mono"),
      );
      table.append(row);
    }
    decisionsNode.append(table);
  }

  const columns = ["#", "Час", "Роль", "Етап", "Подія", "Статус", "Код", "мс", "$", "SHA", "Вимога", "Примітка", "Хеш"];
  const runsNode = document.getElementById("runs");
  if (!list.length) runsNode.append(el("p", "Запусків ще немає.", "muted"));
  list.forEach((run, index) => {
    const details = el("details");
    details.open = index === 0;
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
        event.seq, time(event.ts), event.role, event.stage, event.event, event.status,
        event.exit_code, event.duration_ms,
        event.cost_usd === undefined ? "" : money(event.cost_usd),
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
    details.append(summary, scroll);
    runsNode.append(details);
  });
</script>
</body>
</html>
`;
