// Докази запуску. Маніфест evidence.json перелічує всі звіти й знімки
// запуску з їхніми SHA-256 і привʼязує їх до коміту кандидата, версії
// вимоги та відбитка правил. Хеш маніфесту записується в журнал разом
// із вердиктом, тому підмінити звіт після вердикту непомітно не можна.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const sha256 = (data) => createHash("sha256").update(data).digest("hex");
// Транскрипти сесій лишаються локально (вони великі й не комітяться).
const listed = (name) => name !== "evidence.json" && !name.endsWith(".transcript.jsonl");

export function writeEvidence(runDir, summary) {
  const files = readdirSync(runDir)
    .filter(listed)
    .sort()
    .map((name) => {
      const data = readFileSync(join(runDir, name));
      return { name, sha256: sha256(data), bytes: data.length };
    });
  const text = JSON.stringify({ ...summary, files }, null, 2) + "\n";
  writeFileSync(join(runDir, "evidence.json"), text);
  return sha256(text);
}

// Читає докази запуску і звіряє їх із маніфестом та з хешем у журналі.
export function readEvidence(runDir, expectedHash) {
  const out = { manifest: false, ok: null, problems: [], gates: [], calls: [], images: [], findings: [] };
  if (!existsSync(runDir)) return out;
  const names = readdirSync(runDir).filter(listed).sort();
  const manifestPath = join(runDir, "evidence.json");
  if (existsSync(manifestPath)) {
    out.manifest = true;
    const text = readFileSync(manifestPath, "utf8");
    out.hash = sha256(text);
    if (expectedHash && expectedHash !== out.hash) out.problems.push("маніфест не збігається з хешем у журналі");
    if (!expectedHash) out.problems.push("у журналі немає хешу цього маніфесту");
    const manifest = JSON.parse(text);
    for (const file of manifest.files) {
      const path = join(runDir, file.name);
      if (!existsSync(path)) out.problems.push(`немає файла ${file.name}`);
      else if (sha256(readFileSync(path)) !== file.sha256) out.problems.push(`файл ${file.name} змінено після вердикту`);
    }
    const known = new Set(manifest.files.map((file) => file.name));
    for (const name of names) if (!known.has(name)) out.problems.push(`файл ${name} зʼявився після вердикту`);
    out.ok = out.problems.length === 0;
  }
  for (const name of names) {
    if (name.endsWith(".png")) out.images.push(name);
    if (name === "handoff.md") out.handoff = name;
    if (!name.endsWith(".json")) continue;
    let report;
    try {
      report = JSON.parse(readFileSync(join(runDir, name), "utf8"));
    } catch {
      continue;
    }
    if (report.stage === "implement") {
      out.calls.push({
        file: name,
        attempt: report.attempt,
        model: report.model,
        cost_usd: report.costUsd,
        turns: report.turns,
        files_read: report.filesRead ?? [],
        files_written: report.filesWritten ?? [],
        denials: report.denials ?? 0,
        error: report.error ?? null,
      });
    }
    if (report.gate) {
      out.gates.push({
        file: name,
        gate: report.gate,
        verdict: report.verdict,
        passed: report.passed,
        total: report.total,
        checks_hash: report.checks_hash,
        reason: report.reason ?? null,
        info:
          report.gate === "classify" && report.patch_class
            ? `клас патча "${report.patch_class}" (заявлено "${report.declared_class}"), режим ${report.mode}`
            : report.gate === "rollback" && report.rollback_command
              ? `відкат: ${report.rollback_command}`
              : report.repeats > 1
                ? `кожну перевірку виконано ${report.repeats} рази, розбіжностей немає`
                : null,
        checks: report.checks ?? [],
        findings: report.gate === "review" ? report.findings ?? [] : [],
        files: report.files ?? [],
        violations: report.violations ?? [],
        failures: report.failures ?? [],
      });
      if (report.gate === "review") out.findings.push(...(report.findings ?? []));
    }
  }
  return out;
}
