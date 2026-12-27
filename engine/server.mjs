// Локальний сервер панелі: живий перегляд журналу плюс усі дії людини,
// яких вимагає флоу (погодити вимогу, дозволити чи відхилити коміт,
// продовжити запуск, запустити роботу, STOP). Слухає лише 127.0.0.1.
// Право запису отримує лише той, хто відкрив одноразове посилання з
// термінала оператора: воно обмінюється на сесійну cookie. Без cookie
// сторінка віддається лише для читання і без токена, тому інший локальний
// процес (зокрема агент) не може нічого погодити сам собі.
// Дії виконуються тими самими командами CLI, що й з термінала: сервер не
// має власної логіки рішень.
import { createServer } from "node:http";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { buildDashboard, listProjects, renderDashboard } from "./dashboard.mjs";
import { approveRequirement, saveRequirement } from "./requirement.mjs";

const MAX_BODY = 1_000_000;
const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/;
const RUN = /^r-[A-Za-z0-9-]{6,60}$/;
// git-ref готового коміту: без пробілів і без початкового дефіса,
// щоб значення не могло стати прапорцем команди.
const REF = /^[A-Za-z0-9][A-Za-z0-9._\/-]{0,120}$/;

function readBody(request) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    request.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) reject(new Error("завеликий запит"));
      else chunks.push(chunk);
    });
    request.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"));
      } catch {
        reject(new Error("тіло запиту не є JSON"));
      }
    });
    request.on("error", reject);
  });
}

// context: { loadProject(name), openStore(dir), defaultProject, cli }
export function serve(root, context, port) {
  const token = randomBytes(32).toString("hex");
  const bootstrap = randomBytes(32).toString("hex");
  const session = randomBytes(32).toString("hex");
  let bootstrapUsed = false;
  const same = (given, expected) => {
    const a = Buffer.from(String(given ?? ""));
    const b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a, b);
  };
  const hasSession = (request) => {
    const cookie = (request.headers.cookie ?? "")
      .split(";")
      .map((part) => part.trim().split("="))
      .find(([name]) => name === "factory_session");
    return same(cookie?.[1], session);
  };
  const canWrite = (request) => hasSession(request) && same(request.headers["x-factory-token"], token);
  const defaultBy = spawnSync("git", ["-C", root, "config", "user.name"], { encoding: "utf8" }).stdout.trim();

  const send = (response, code, body, type = "application/json; charset=utf-8") => {
    response.writeHead(code, { "content-type": type, "cache-control": "no-store" });
    response.end(typeof body === "string" ? body : JSON.stringify(body));
  };
  const open = (name) => {
    if (!NAME.test(name) || !listProjects(root).includes(name)) throw new Error(`проєкту "${name}" немає`);
    const project = context.loadProject(name);
    return { project, store: context.openStore(project.storeDir) };
  };

  // Довгі роботи (запуск, регресія) йдуть окремим процесом; сторінка
  // стежить за ними опитуванням. Одночасно на проєкт лише одна робота.
  const jobs = [];
  const tail = (file) => {
    try {
      return readFileSync(file, "utf8").trim().split("\n").slice(-4).join("\n");
    } catch {
      return "";
    }
  };
  function startJob(project, label, args) {
    if (jobs.some((job) => job.project === project.name && job.running)) {
      throw new Error("для цього проєкту вже виконується робота: дочекайся її завершення");
    }
    const dir = join(project.storeDir, "jobs");
    mkdirSync(dir, { recursive: true });
    const job = { id: `j-${Date.now()}`, project: project.name, label, started: new Date().toISOString(), running: true, exitCode: null };
    job.log = join(dir, `${job.id}.log`);
    const out = openSync(job.log, "a");
    const child = spawn(process.execPath, [context.cli, ...args], { cwd: root, stdio: ["ignore", out, out] });
    const done = (code) => {
      if (!job.running) return;
      job.running = false;
      job.exitCode = code;
      closeSync(out);
    };
    child.on("exit", (code) => done(code ?? 2));
    child.on("error", () => done(2));
    jobs.push(job);
    return { job: job.id };
  }
  // Короткі дії виконуються одразу; помилка команди стає відповіддю.
  function runNow(args) {
    const result = spawnSync(process.execPath, [context.cli, ...args], { cwd: root, encoding: "utf8" });
    if (result.status !== 0) throw new Error((result.stderr || result.stdout || "команда не вдалась").trim().replace(/^помилка:\s*/, ""));
    return { ok: true, output: result.stdout.trim() };
  }
  const person = (value) => {
    const name = String(value ?? "").trim();
    if (!name) throw new Error("не вказано, хто діє");
    if (name.startsWith("-") || name.length > 80) throw new Error("некоректне імʼя");
    return name;
  };

  const server = createServer(async (request, response) => {
    try {
      const host = (request.headers.host ?? "").split(":")[0];
      if (host !== "127.0.0.1" && host !== "localhost") return send(response, 403, { error: "заборонено" });
      const { pathname, searchParams } = new URL(request.url, "http://localhost");

      if (request.method === "GET" && pathname === "/login") {
        if (bootstrapUsed || !same(searchParams.get("k"), bootstrap)) {
          return send(response, 403, { error: "посилання недійсне або вже використане; перезапустіть serve" });
        }
        bootstrapUsed = true;
        response.writeHead(302, {
          "set-cookie": `factory_session=${session}; HttpOnly; SameSite=Strict; Path=/`,
          location: "/",
        });
        return response.end();
      }

      if (request.method === "GET" && pathname === "/") {
        const { project, store } = open(searchParams.get("project") ?? context.defaultProject);
        const html = renderDashboard(root, project, store, {
          live: hasSession(request) ? { token, defaultBy } : null,
          evidenceBase: `/evidence/${project.name}/`,
          projectHref: "/?project={name}",
        });
        return send(response, 200, html, "text/html; charset=utf-8");
      }

      // Звіти й знімки запусків: лише читання, лише відомі типи з теки runs.
      const file = pathname.match(/^\/evidence\/([^/]+)\/(r-[A-Za-z0-9-]+)\/([A-Za-z0-9._-]+\.(json|png|md))$/);
      if (request.method === "GET" && file && !file[3].includes("..")) {
        const { project } = open(file[1]);
        const path = join(project.storeDir, "runs", file[2], file[3]);
        if (!existsSync(path)) return send(response, 404, { error: "не знайдено" });
        const types = { png: "image/png", md: "text/plain; charset=utf-8", json: "application/json; charset=utf-8" };
        response.writeHead(200, { "content-type": types[file[4]], "cache-control": "no-store" });
        return response.end(readFileSync(path));
      }

      const api = pathname.match(/^\/api\/([^/]+)\/(.+)$/);
      if (!api) return send(response, 404, { error: "не знайдено" });
      if (!canWrite(request)) return send(response, 403, { error: "немає права запису" });
      const { project, store } = open(api[1]);
      const route = api[2];

      if (request.method === "GET" && route === "state") {
        return send(response, 200, {
          head: store.verify().head,
          stopped: existsSync(project.stopFile),
          jobs: jobs
            .filter((job) => job.project === project.name)
            .slice(-5)
            .map((job) => ({ id: job.id, label: job.label, started: job.started, running: job.running, exitCode: job.exitCode, tail: tail(job.log) })),
        });
      }
      if (request.method !== "POST") return send(response, 404, { error: "не знайдено" });
      const body = await readBody(request);
      let result;
      let match;

      if ((match = route.match(/^requirements\/([A-Za-z0-9][A-Za-z0-9-]*)\/(save|approve)$/))) {
        if (match[2] === "save") {
          const reqHash = saveRequirement(project.controlDir, store, match[1], body.files ?? {}, body.by || defaultBy || "невідомо");
          result = { changed: reqHash !== null, req_hash: reqHash };
        } else {
          result = approveRequirement(project.controlDir, store, match[1], person(body.by));
        }
        buildDashboard(root, project, store);
      } else if ((match = route.match(/^runs\/([^/]+)\/(promote|dismiss|resume)$/))) {
        if (!RUN.test(match[1])) throw new Error("некоректний ідентифікатор запуску");
        if (match[2] === "promote") result = runNow(["promote", project.name, "--run", match[1], "--by", person(body.by)]);
        else if (match[2] === "dismiss") {
          const why = String(body.why ?? "").trim().slice(0, 200);
          if (!why || why.startsWith("-")) throw new Error("вкажи причину відхилення");
          result = runNow(["dismiss", project.name, "--run", match[1], "--by", person(body.by), "--why", why]);
        } else result = startJob(project, `продовження ${match[1]}`, ["resume", project.name, "--run", match[1]]);
      } else if ((match = route.match(/^tasks\/([A-Za-z0-9][A-Za-z0-9-]*)\/(run|regress)$/))) {
        if (match[2] === "regress") result = startJob(project, `регресійний набір ${match[1]}`, ["regress", project.name, "--task", match[1]]);
        else if (body.candidate) {
          if (!REF.test(String(body.candidate))) throw new Error("некоректний git-ref");
          result = startJob(project, `перевірка коміту ${body.candidate} для ${match[1]}`, ["run", project.name, "--task", match[1], "--candidate", String(body.candidate)]);
        } else result = startJob(project, `запуск ${match[1]}`, ["run", project.name, "--task", match[1]]);
      } else if (route === "probe") {
        result = startJob(project, "перевірка ізоляції виконавця", ["probe", project.name]);
      } else if (route === "stop") {
        if (body.on) writeFileSync(project.stopFile, `увімкнено з панелі: ${new Date().toISOString()}\n`);
        else if (existsSync(project.stopFile)) unlinkSync(project.stopFile);
        result = { stopped: Boolean(body.on) };
      } else {
        return send(response, 404, { error: "не знайдено" });
      }
      return send(response, 200, result);
    } catch (error) {
      return send(response, 400, { error: error.message });
    }
  });

  server.listen(port, "127.0.0.1", () => {
    console.log(`панель з правом дій (посилання одноразове):`);
    console.log(`  http://127.0.0.1:${port}/login?k=${bootstrap}`);
    console.log(`лише перегляд: http://127.0.0.1:${port}/`);
    console.log("зупинити: Ctrl+C");
  });
  return server;
}
