// Версія вимоги: SHA-256 від усіх файлів її теки. Будь-яка правка картки,
// змісту чи трасування змінює хеш, і старе погодження перестає діяти.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";

export const REQUIREMENT_FILES = ["requirement.md", "content.json", "requirement.json"];
const TASK_ID = /^[A-Za-z0-9][A-Za-z0-9-]*$/;

export function requirementDir(controlDir, task) {
  if (!TASK_ID.test(task)) throw new Error(`Некоректний ID задачі "${task}"`);
  return join(controlDir, "requirements", task);
}

export function approvalPath(controlDir, task) {
  if (!TASK_ID.test(task)) throw new Error(`Некоректний ID задачі "${task}"`);
  return join(controlDir, "approvals", `${task}.json`);
}

export function requirementHash(controlDir, task) {
  const dir = requirementDir(controlDir, task);
  if (!existsSync(dir)) return null;
  const hash = createHash("sha256");
  for (const name of readdirSync(dir).sort()) {
    if (name.startsWith(".")) continue;
    hash.update(name + "\0");
    hash.update(readFileSync(join(dir, name)));
    hash.update("\0");
  }
  return hash.digest("hex");
}

function readApproval(controlDir, task) {
  try {
    return JSON.parse(readFileSync(approvalPath(controlDir, task), "utf8"));
  } catch {
    return null;
  }
}

// Стан усіх вимог проєкту для панелі.
export function listRequirements(controlDir) {
  const root = join(controlDir, "requirements");
  if (!existsSync(root)) return [];
  return readdirSync(root)
    .filter((task) => TASK_ID.test(task))
    .sort()
    .map((task) => {
      const dir = join(root, task);
      const files = {};
      for (const name of REQUIREMENT_FILES) {
        if (existsSync(join(dir, name))) files[name] = readFileSync(join(dir, name), "utf8");
      }
      let title = "";
      try {
        title = JSON.parse(files["requirement.json"]).title ?? "";
      } catch {}
      const hash = requirementHash(controlDir, task);
      const approval = readApproval(controlDir, task);
      const state = !approval ? "none" : approval.req_hash === hash ? "approved" : "stale";
      return { id: task, title, hash, approval, state, files };
    });
}

// Правка вимоги людиною. Повертає новий хеш або null, якщо нічого не змінилось.
export function saveRequirement(controlDir, store, task, files, by) {
  const dir = requirementDir(controlDir, task);
  if (!existsSync(dir)) throw new Error(`Вимоги ${task} немає`);
  for (const [name, text] of Object.entries(files)) {
    if (!REQUIREMENT_FILES.includes(name)) throw new Error(`Файл "${name}" редагувати не можна`);
    if (typeof text !== "string") throw new Error(`Файл "${name}" має бути текстом`);
    if (name.endsWith(".json")) {
      try {
        JSON.parse(text);
      } catch {
        throw new Error(`${name} не є коректним JSON, зміни не збережено`);
      }
    }
  }
  const before = requirementHash(controlDir, task);
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  const after = requirementHash(controlDir, task);
  if (after === before) return null;
  store.append({
    task,
    role: "human",
    actor: by,
    stage: "requirement",
    event: "requirement.edited",
    req_hash: after,
  });
  return after;
}

// Погодження вимоги людиною. Підпис прив'язаний до хешу версії.
export function approveRequirement(controlDir, store, task, by) {
  if (!by || !String(by).trim()) throw new Error("Вкажіть, хто погоджує");
  const reqHash = requirementHash(controlDir, task);
  if (!reqHash) throw new Error(`Вимоги ${task} немає`);
  const approval = {
    task,
    req_hash: reqHash,
    approved_by: String(by).trim(),
    approved_at: new Date().toISOString(),
  };
  const file = approvalPath(controlDir, task);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(approval, null, 2) + "\n");
  store.append({
    task,
    role: "human",
    actor: approval.approved_by,
    stage: "approval",
    event: "requirement.approved",
    req_hash: reqHash,
  });
  return approval;
}
