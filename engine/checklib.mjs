// Спільний запуск наборів перевірок (public і holdout) проти кандидата.
// Перевіряється не робоча тека виконавця, а знімок конкретного SHA:
// він розгортається в окрему теку, збирається і віддається локальним
// сервером в ізольований браузер.
// Коди виходу: 0 пройдено, 1 відхилено за правилом, 2 збій середовища.
import { spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { extname, join, normalize } from "node:path";
import { pathToFileURL } from "node:url";
import { requirementDir } from "./requirement.mjs";

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
};

// Стек проєкту (команда збірки, тека результату) задається в project.json,
// щоб рушій не знав про конкретний збирач.
function stack() {
  let custom = {};
  try {
    custom = JSON.parse(process.env.FACTORY_STACK ?? "{}");
  } catch {}
  return { build: ["npm", "run", "build"], outDir: "dist", entry: "index.html", deps: "node_modules", ...custom };
}

export function prepareBuild(worktree, sha, target) {
  const { build: command, outDir, entry, deps } = stack();
  const dir = join(tmpdir(), "block-factory", "build", sha);
  const marker = join(dir, ".factory-build.json");
  if (existsSync(marker)) return { dir, ...JSON.parse(readFileSync(marker, "utf8")) };
  mkdirSync(dir, { recursive: true });
  const archive = spawnSync("git", ["-C", worktree, "archive", sha], { maxBuffer: 1024 ** 3 });
  if (archive.status !== 0) return { dir, ok: false, log: "git archive не вдався" };
  spawnSync("tar", ["-x", "-C", dir], { input: archive.stdout });
  if (deps && !existsSync(join(dir, deps))) symlinkSync(join(target, deps), join(dir, deps));
  // Збірка отримує мінімальне оточення: без токенів і змінних фабрики.
  const build = spawnSync(command[0], command.slice(1), {
    cwd: dir,
    encoding: "utf8",
    timeout: 180000,
    env: { PATH: process.env.PATH, HOME: process.env.HOME, LANG: process.env.LANG ?? "C.UTF-8" },
  });
  const result = {
    ok: build.status === 0 && existsSync(join(dir, outDir, entry)),
    log: `${build.stdout ?? ""}${build.stderr ?? ""}`.slice(-1500),
  };
  writeFileSync(marker, JSON.stringify(result));
  return { dir, ...result };
}

// Збірка виконує код із репозиторію (скрипти package.json, конфіги збирача),
// тому кандидат, який змінив щось поза дозволеними для збірки шляхами,
// не збирається взагалі. Без файла правил збірка заборонена.
function buildGuard(controlDir, changed) {
  const file = join(controlDir, "build-policy.json");
  if (!existsSync(file)) return { ok: false, missing: true, unsafe: [] };
  const policy = JSON.parse(readFileSync(file, "utf8"));
  const allow = policy.allow.map((pattern) => new RegExp(pattern));
  const deny = policy.deny.map((pattern) => new RegExp(pattern));
  const unsafe = changed.filter(
    (path) => !allow.some((re) => re.test(path)) || deny.some((re) => re.test(path)),
  );
  return { ok: unsafe.length === 0, unsafe };
}

function serveDir(root) {
  const server = createServer((request, response) => {
    const path = normalize(decodeURIComponent(new URL(request.url, "http://x").pathname));
    const file = join(root, path === "/" ? "index.html" : path);
    if (!file.startsWith(root) || !existsSync(file) || !statSync(file).isFile()) {
      response.writeHead(404);
      return response.end();
    }
    response.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" });
    response.end(readFileSync(file));
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server)));
}

// Хеш набору перевірок: у звіті видно, якими саме правилами судили.
function checksHash(dir) {
  const hash = createHash("sha256");
  for (const name of readdirSync(dir).sort()) {
    hash.update(name + "\0").update(readFileSync(join(dir, name))).update("\0");
  }
  return hash.digest("hex");
}

export async function runChecks(kind) {
  const env = process.env;
  const worktree = env.FACTORY_WORKTREE;
  const sha = env.FACTORY_CANDIDATE;
  const reportPath = env.FACTORY_REPORT;
  const checksDir = join(env.FACTORY_CONTROL, "checks", kind);
  const secret = kind === "holdout";

  const finish = (code, report) => {
    writeFileSync(reportPath, JSON.stringify({ gate: kind, sha, ...report }, null, 2) + "\n");
    process.exit(code);
  };
  if (!sha || !worktree || !existsSync(worktree) || !existsSync(checksDir)) {
    finish(2, { verdict: "ERROR", reason: "немає кандидата, робочої копії або набору перевірок" });
  }

  const git = (...args) => spawnSync("git", ["-C", worktree, ...args], { encoding: "utf8" });
  const base = git("merge-base", sha, env.FACTORY_BASE_REF).stdout.trim();
  if (!base) finish(2, { verdict: "ERROR", reason: "не вдалося визначити базовий коміт кандидата" });
  const changed = git("diff", "--name-only", `${base}..${sha}`).stdout.split("\n").filter(Boolean);
  const guard = buildGuard(env.FACTORY_CONTROL, changed);
  if (guard.missing) finish(2, { verdict: "ERROR", reason: "немає control/build-policy.json: збирати кандидата заборонено" });
  const build = guard.ok
    ? prepareBuild(worktree, sha, env.FACTORY_TARGET)
    : {
        dir: join(tmpdir(), "block-factory", "build", "none"),
        ok: false,
        log: `збірку не запущено: патч змінює файли, небезпечні для збірки: ${guard.unsafe.join(", ")}`.slice(0, 600),
      };
  const reqDir = requirementDir(env.FACTORY_CONTROL, env.FACTORY_TASK);
  const content = JSON.parse(readFileSync(join(reqDir, "content.json"), "utf8"));

  let server = null;
  let browser = null;
  const pages = [];
  try {
    if (build.ok) {
      const { chromium } = await import("playwright");
      server = await serveDir(join(build.dir, stack().outDir));
      browser = await chromium.launch();
    }
  } catch (error) {
    finish(2, { verdict: "ERROR", reason: `браузер не запустився: ${error.message}`.slice(0, 280) });
  }

  const ctx = {
    sha,
    base,
    build,
    content,
    git,
    readFile: (path) => {
      const file = join(build.dir, path);
      return existsSync(file) ? readFileSync(file, "utf8") : null;
    },
    // Сторінка зібраного кандидата на заданій ширині, з уже завантаженим блоком.
    open: async (width, selector) => {
      if (!build.ok) throw new Error("збірка кандидата не вдалась");
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      pages.push(page);
      await page.goto(`http://127.0.0.1:${server.address().port}/${stack().entry}`);
      await page.waitForSelector(selector, { state: "attached", timeout: 8000 });
      await page.waitForTimeout(400);
      return page;
    },
    saveScreenshot: async (page, selector, name) => {
      await page.locator(selector).screenshot({ path: join(env.FACTORY_RUN_DIR, name) });
    },
    attempt: env.FACTORY_ATTEMPT,
  };

  const results = [];
  const flaky = [];
  let repeats = 1;
  try {
    repeats = Number(env.FACTORY_CHECK_REPEATS) || (JSON.parse(readFileSync(join(env.FACTORY_CONTROL, "limits.json"), "utf8")).checkRepeats ?? 1);
  } catch {}
  // Виконуються лише перевірки, на які посилається вимога цього завдання:
  // у спільній теці можуть лежати перевірки інших завдань.
  const wanted = new Set(
    Object.values(JSON.parse(readFileSync(join(reqDir, "requirement.json"), "utf8")).criteria)
      .flatMap((criterion) => criterion.checks)
      .filter((ref) => ref.startsWith(`${kind}/`))
      .map((ref) => `${ref.slice(kind.length + 1)}.mjs`),
  );
  for (const file of readdirSync(checksDir).filter((name) => wanted.has(name)).sort()) {
    const id = `${kind}/${file.replace(/\.mjs$/, "")}`;
    const module = await import(pathToFileURL(join(checksDir, file)).href);
    // Кожна перевірка виконується кілька разів. Якщо результати
    // розходяться, перевірка нестабільна: це не вердикт про кандидата.
    let outcome;
    const seen = [];
    const checkStarted = Date.now();
    for (let round = 0; round < repeats; round += 1) {
      try {
        outcome = await module.default(ctx);
      } catch (error) {
        outcome = { pass: false, message: `перевірка не змогла відпрацювати: ${error.message}`.slice(0, 300) };
      }
      seen.push(Boolean(outcome.pass));
    }
    if (new Set(seen).size > 1) flaky.push({ id, results: seen });
    const entry = { id, pass: Boolean(outcome.pass), ms: Math.round((Date.now() - checkStarted) / repeats) };
    // Для holdout у звіт і до виконавця йде лише клас помилки, без подробиць.
    if (!entry.pass) {
      if (secret) entry.class = module.errorClass ?? "holdout";
      else entry.message = outcome.message;
    }
    results.push(entry);
  }
  for (const page of pages) await page.close().catch(() => {});
  await browser?.close();
  server?.close();

  if (flaky.length) {
    finish(2, {
      base,
      checks_hash: checksHash(checksDir),
      verdict: "ERROR",
      repeats,
      flaky,
      reason: `нестабільні перевірки (${repeats} прогони дали різний результат): ${flaky.map((entry) => entry.id).join(", ")}`.slice(0, 280),
    });
  }
  const failed = results.filter((entry) => !entry.pass);
  const feedback = secret
    ? `закриті перевірки не пройдено; класи помилок: ${[...new Set(failed.map((entry) => entry.class))].join(", ")}`
    : failed.map((entry) => `${entry.id}: ${entry.message}`).join("\n");
  finish(failed.length ? 1 : 0, {
    base,
    checks_hash: checksHash(checksDir),
    repeats,
    flaky: [],
    verdict: failed.length ? "FAIL" : "PASS",
    passed: results.length - failed.length,
    total: results.length,
    checks: results,
    reason: failed.length ? `${kind}: не пройдено ${failed.length} з ${results.length}` : null,
    feedback: failed.length ? feedback : null,
  });
}
