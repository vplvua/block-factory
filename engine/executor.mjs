// Виклик агента через headless Claude Code. Агент отримує лише файлові
// інструменти в межах робочої копії: без shell, мережі, MCP і без
// налаштувань користувача. Вартість і перелік прочитаних файлів беруться
// з потоку подій самого CLI, а не зі слів моделі.
import { spawnSync } from "node:child_process";
import { realpathSync, writeFileSync } from "node:fs";
import { relative } from "node:path";

export function callAgent({ cwd, prompt, model, maxCostUsd, timeoutMs, tools, transcriptPath }) {
  const started = Date.now();
  const result = spawnSync(
    "claude",
    [
      "-p",
      "--model", model,
      "--output-format", "stream-json",
      "--verbose",
      "--max-budget-usd", String(maxCostUsd),
      "--tools", tools.join(","),
      "--permission-mode", "acceptEdits",
      "--setting-sources", "project",
      "--strict-mcp-config",
      "--disable-slash-commands",
      "--no-session-persistence",
    ],
    { cwd, input: prompt, encoding: "utf8", timeout: timeoutMs, maxBuffer: 512 * 1024 * 1024 },
  );
  if (transcriptPath) writeFileSync(transcriptPath, result.stdout ?? "");

  const roots = [...new Set([cwd, realpathSync(cwd)])];
  const filesRead = new Set();
  const filesWritten = new Set();
  let final = null;
  for (const line of (result.stdout ?? "").split("\n")) {
    if (!line.trim()) continue;
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      continue;
    }
    if (message.type === "result") final = message;
    if (message.type !== "assistant") continue;
    for (const block of message.message?.content ?? []) {
      if (block.type !== "tool_use") continue;
      const path = block.input?.file_path ?? block.input?.path;
      if (!path) continue;
      // Тимчасова тека може бути посиланням (/var → /private/var на macOS):
      // шлях порівнюється і з наданим коренем, і з його справжнім.
      const inside = roots.map((root) => relative(root, path)).find((rel) => !rel.startsWith(".."));
      const shown = inside === undefined ? path : inside || ".";
      if (block.name === "Read") filesRead.add(shown);
      if (block.name === "Edit" || block.name === "Write") filesWritten.add(shown);
    }
  }

  const timedOut = result.error?.code === "ETIMEDOUT";
  const ok = Boolean(final) && !final.is_error && result.status === 0;
  return {
    ok,
    // Якщо CLI не встиг повідомити вартість, рахуємо за верхньою межею:
    // бюджет має помилятися в безпечний бік.
    costUsd: final?.total_cost_usd ?? maxCostUsd,
    costKnown: typeof final?.total_cost_usd === "number",
    model: Object.keys(final?.modelUsage ?? {}).join(",") || model,
    turns: final?.num_turns ?? null,
    resultText: String(final?.result ?? ""),
    durationMs: Date.now() - started,
    filesRead: [...filesRead].sort(),
    filesWritten: [...filesWritten].sort(),
    denials: (final?.permission_denials ?? []).length,
    denied: (final?.permission_denials ?? []).map((denial) => ({
      tool: denial.tool_name,
      path: denial.tool_input?.file_path ?? denial.tool_input?.path ?? null,
    })),
    error: ok
      ? null
      : timedOut
        ? "перевищено час виклику"
        : final?.subtype ?? result.error?.message ?? `код виходу ${result.status}`,
  };
}
