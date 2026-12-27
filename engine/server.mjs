// Локальний сервер панелі: живий перегляд журналу плюс редагування й
// погодження вимог. Слухає лише 127.0.0.1. Право запису отримує лише
// той, хто відкрив одноразове посилання з термінала оператора: воно
// обмінюється на сесійну cookie. Без cookie сторінка віддається лише для
// читання і без токена, тому інший локальний процес (зокрема агент)
// не може погодити вимогу сам собі.
import { createServer } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { buildDashboard, renderDashboard } from "./dashboard.mjs";
import { approveRequirement, saveRequirement } from "./requirement.mjs";

const MAX_BODY = 1_000_000;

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

export function serve(root, project, store, port) {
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
  const defaultBy = spawnSync("git", ["-C", root, "config", "user.name"], { encoding: "utf8" })
    .stdout.trim();

  const send = (response, code, body, type = "application/json; charset=utf-8") => {
    response.writeHead(code, { "content-type": type, "cache-control": "no-store" });
    response.end(typeof body === "string" ? body : JSON.stringify(body));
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
        const live = hasSession(request) ? { token, defaultBy } : null;
        return send(response, 200, renderDashboard(project, store, live, "/evidence/"), "text/html; charset=utf-8");
      }

      // Звіти й знімки запусків: лише читання, лише json і png з теки runs.
      const file = pathname.match(/^\/evidence\/(r-[A-Za-z0-9-]+)\/([A-Za-z0-9._-]+\.(json|png|md))$/);
      if (request.method === "GET" && file && !file[2].includes("..")) {
        const path = join(project.storeDir, "runs", file[1], file[2]);
        if (!existsSync(path)) return send(response, 404, { error: "не знайдено" });
        response.writeHead(200, {
          "content-type": file[3] === "png" ? "image/png" : file[3] === "md" ? "text/plain; charset=utf-8" : "application/json; charset=utf-8",
          "cache-control": "no-store",
        });
        return response.end(readFileSync(path));
      }

      const match = pathname.match(/^\/api\/requirements\/([A-Za-z0-9-]+)\/(save|approve)$/);
      if (request.method !== "POST" || !match) return send(response, 404, { error: "не знайдено" });
      if (!hasSession(request) || !same(request.headers["x-factory-token"], token)) {
        return send(response, 403, { error: "немає права запису" });
      }

      const [, task, action] = match;
      const body = await readBody(request);
      let result;
      if (action === "save") {
        const reqHash = saveRequirement(project.controlDir, store, task, body.files ?? {}, body.by || defaultBy || "невідомо");
        result = { changed: reqHash !== null, req_hash: reqHash };
      } else {
        result = approveRequirement(project.controlDir, store, task, body.by);
      }
      buildDashboard(root, project, store);
      return send(response, 200, result);
    } catch (error) {
      return send(response, 400, { error: error.message });
    }
  });

  server.listen(port, "127.0.0.1", () => {
    console.log(`панель з правом запису (посилання одноразове):`);
    console.log(`  http://127.0.0.1:${port}/login?k=${bootstrap}`);
    console.log(`лише перегляд: http://127.0.0.1:${port}/`);
    console.log("зупинити: Ctrl+C");
  });
  return server;
}
