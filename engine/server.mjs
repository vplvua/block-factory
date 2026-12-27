// Локальний сервер панелі: живий перегляд журналу плюс редагування й
// погодження вимог. Слухає лише 127.0.0.1. Запис можливий тільки з
// одноразовим токеном, який сервер вкладає у сторінку при старті:
// сторонній сайт або процес без токена нічого змінити не може.
import { createServer } from "node:http";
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
  const token = randomBytes(16).toString("hex");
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
      const { pathname } = new URL(request.url, "http://localhost");

      if (request.method === "GET" && pathname === "/") {
        return send(response, 200, renderDashboard(project, store, { token, defaultBy }), "text/html; charset=utf-8");
      }

      const match = pathname.match(/^\/api\/requirements\/([A-Za-z0-9-]+)\/(save|approve)$/);
      if (request.method !== "POST" || !match) return send(response, 404, { error: "не знайдено" });
      const given = Buffer.from(String(request.headers["x-factory-token"] ?? ""));
      const valid = given.length === token.length && timingSafeEqual(given, Buffer.from(token));
      if (!valid) return send(response, 403, { error: "невірний токен" });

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
    console.log(`панель: http://127.0.0.1:${port}/`);
    console.log("зупинити: Ctrl+C");
  });
  return server;
}
