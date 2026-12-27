// Store: append-only журнал подій. Кожен запис містить хеш попереднього,
// тому переписати історію непомітно неможливо.
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";

// Дозволений набір полів. Усе інше відхиляється, щоб у журнал
// випадково не потрапили секрети чи довільний вивід моделі.
const ALLOWED = new Set([
  "run_id",
  "task",
  "role",
  "stage",
  "event",
  "status",
  "sha",
  "exit_code",
  "duration_ms",
  "cost_usd",
  "model",
  "note",
  "req_hash",
  "actor",
  "op",
  "attempt",
  "rules_hash",
  "evidence",
]);
const REQUIRED = ["role", "stage", "event"];
const NOTE_LIMIT = 300;
// Те, що схоже на ключ або токен, у журнал не потрапляє навіть випадково.
const SECRETS = [
  /sk-[A-Za-z0-9_-]{16,}/g,
  /gh[pousr]_[A-Za-z0-9]{20,}/g,
  /(Bearer|Basic)\s+[A-Za-z0-9._~+\/=-]{16,}/gi,
  /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/g,
  /AKIA[0-9A-Z]{16}/g,
  /((?:password|passwd|secret|token|api[_-]?key)\s*[=:]\s*)\S+/gi,
];
export const redact = (text) =>
  SECRETS.reduce((value, pattern) => value.replace(pattern, (match, prefix) => (typeof prefix === "string" && match.startsWith(prefix) && !/^(Bearer|Basic)$/i.test(prefix) ? prefix : "") + "[ПРИХОВАНО]"), String(text));
const GENESIS = "0".repeat(64);

const digest = (record) =>
  createHash("sha256").update(JSON.stringify(record)).digest("hex");

export function openStore(storeDir) {
  mkdirSync(storeDir, { recursive: true });
  const file = join(storeDir, "events.jsonl");

  function read() {
    if (!existsSync(file)) return [];
    return readFileSync(file, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  }

  function verify() {
    const events = read();
    let prev = GENESIS;
    for (const [index, event] of events.entries()) {
      const { hash, ...rest } = event;
      if (rest.prev !== prev || rest.seq !== index + 1 || digest(rest) !== hash) {
        return { ok: false, count: events.length, brokenAt: index + 1, head: prev };
      }
      prev = hash;
    }
    return { ok: true, count: events.length, brokenAt: null, head: prev };
  }

  // Журнал можуть дописувати два процеси одразу (запуск і дія людини з
  // панелі). Замок через атомарне створення теки не дає їм розірвати ланцюжок.
  function locked(action) {
    const lock = join(storeDir, ".lock");
    const deadline = Date.now() + 15000;
    for (;;) {
      try {
        mkdirSync(lock);
        break;
      } catch {
        if (Date.now() > deadline) throw new Error("журнал зайнятий іншим процесом довше 15 с");
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
      }
    }
    try {
      return action();
    } finally {
      rmdirSync(lock);
    }
  }

  function append(fields) {
    return locked(() => appendUnlocked(fields));
  }

  function appendUnlocked(fields) {
    for (const key of Object.keys(fields)) {
      if (!ALLOWED.has(key)) throw new Error(`Поле "${key}" не дозволене в журналі`);
    }
    for (const key of REQUIRED) {
      if (!fields[key]) throw new Error(`Подія без обов'язкового поля "${key}"`);
    }
    const state = verify();
    if (!state.ok) {
      throw new Error(`Журнал пошкоджено на записі ${state.brokenAt}, запис заборонено`);
    }
    const record = {
      seq: state.count + 1,
      ts: new Date().toISOString(),
      ...fields,
      prev: state.head,
    };
    if (record.note) record.note = redact(record.note).slice(0, NOTE_LIMIT);
    if (record.actor) record.actor = redact(record.actor).slice(0, 80);
    const event = { ...record, hash: digest(record) };
    appendFileSync(file, JSON.stringify(event) + "\n");
    return event;
  }

  return { file, read, verify, append };
}
