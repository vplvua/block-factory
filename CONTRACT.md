# Контракт фабрики

Цей файл описує те, що у фабриці не залежить від стека проєкту. Рушій
(`engine/`) знає лише контракт. Усе, що стосується конкретного сайту,
лежить у `projects/<назва>/`: команда збірки, правила, перевірки, вимоги.
Щоб підключити інший проєкт, рушій міняти не потрібно.

## Три зони

| Зона | Де лежить | Хто пише |
|---|---|---|
| Control | `projects/<назва>/control/` | людина (правила, вимоги, погодження) |
| Target | окремий git-репозиторій, шлях у `project.json` | виконавець, лише в тимчасовій робочій копії |
| Store | `projects/<назва>/store/` | лише контролер |

## Проєкт

`projects/<назва>/project.json`:

```json
{
  "name": "moeosbb-landing",
  "target": "../../MoeOSBB/moeosbb-landing",
  "baseRef": "main",
  "stack": { "build": ["npm", "run", "build"], "outDir": "dist", "entry": "index.html", "deps": "node_modules" }
}
```

Поле `stack` є єдиним місцем, де названо збирач. Для іншого стека
змінюється воно і файли перевірок у `control/checks/`.

Файли `control/`:

| Файл | Що задає |
|---|---|
| `pipeline.json` | порядок кроків: `pre` (один раз) і `attempt` (на кожну спробу) |
| `limits.json` | спроби, бюджет, час, повтори перевірок, розмір черги на рішення людини |
| `routing.json` | яка модель на якому кроці |
| `risk-classes.json` | класи ризику патча і режим автономії для кожного |
| `boundary.json` | файли, яких виконавець не може торкатись |
| `build-policy.json` | які зміни дозволено збирати |
| `owners.json` | власник кожного файла правил |
| `brief.md`, `review-brief.md` | інструкції виконавцю й рецензенту |
| `requirements/<ID>/` | вимога: `requirement.md`, `content.json`, `requirement.json` |
| `approvals/<ID>.json` | погодження людиною конкретної версії вимоги |
| `checks/public/`, `checks/holdout/` | перевірки; закриті виконавцю не показуються |
| `regression/<ID>/` | еталон і відомі дефекти у вигляді патчів |

## Gate

Gate є окремим процесом. Контролер не читає його вивід і не питає модель,
а дивиться лише на код виходу і наявність звіту.

Вхід (змінні середовища): `FACTORY_TARGET`, `FACTORY_BASE_REF`,
`FACTORY_CONTROL`, `FACTORY_TASK`, `FACTORY_REPORT`, `FACTORY_RUN_DIR`,
`FACTORY_WORKTREE`, `FACTORY_CANDIDATE`, `FACTORY_ATTEMPT`, `FACTORY_STACK`.

Вихід:

| Код | Значення | Що робить контролер |
|---|---|---|
| 0 і є звіт | пройдено | наступний крок |
| 0 без звіту | приймання не заслужене | `NOT_EARNED` |
| 1 | відхилено за правилом | нова спроба або `REJECTED` |
| 2 і більше | збій середовища | `ERROR`, це не оцінка кандидата |

Звіт є JSON-файлом за шляхом `FACTORY_REPORT` з полями `gate`, `sha`,
`verdict` (`PASS`, `FAIL`, `ERROR`), `reason`. Необовʼязкові поля:
`feedback` (те, що можна показати виконавцю), `fatal` (відхилити без нової
спроби), `checks` (результати окремих перевірок).

## Перевірка

Файл `control/checks/<public|holdout>/<назва>.mjs`:

```js
export const errorClass = "single-open"; // лише для holdout
export default async (ctx) => ({ pass: true, message: "" });
```

`ctx` дає `sha`, `base`, `build`, `content`, `git(...)`, `readFile(path)`,
`open(width, selector)`, `saveScreenshot(page, selector, name)`. Для
публічної перевірки виконавець отримує `message`. Для закритої лише
`errorClass`.

## Журнал

`store/events.jsonl`: один JSON-запис на рядок, лише дописується. Кожен
запис містить `seq`, `ts`, `prev` (хеш попереднього) і `hash` (SHA-256
запису). Дозволені поля перелічено в `engine/store.mjs`; інше поле
відхиляється, а значення, схожі на ключі, приховуються.

Основні події: `run.started`, `gate.passed`, `gate.failed`,
`call.started`, `call.finished`, `call.failed`, `candidate.provided`,
`run.paused`, `run.finished`, `requirement.edited`,
`requirement.approved`, `change.approved`, `change.dismissed`,
`probe.finished`, `regression.finished`.

Статуси запуску: `ACCEPTED`, `REJECTED`, `NOT_EARNED`, `ERROR`,
`AWAITING_HUMAN` (можна продовжити командою `resume`).

## Докази

`store/runs/<запуск>/evidence.json` перелічує всі файли запуску з їхніми
SHA-256 і привʼязує їх до коміту кандидата, версії вимоги та відбитка
правил. Хеш маніфесту записано в події `run.finished`. Команда `verify`
звіряє журнал, маніфести й панель.

## Що залежить від стека

- `project.json` → `stack`;
- файли в `control/checks/` (вони знають про розмітку блоку);
- `brief.md` (карта репозиторію для виконавця);
- шаблони шляхів у `risk-classes.json`, `boundary.json`,
  `build-policy.json`.

Рушій при цьому припускає дві речі: target є git-репозиторієм, а
перевірки інтерфейсу виконуються в Chromium через Playwright проти
статичної збірки. Проєкт із серверною частиною потребував би іншого
`engine/checklib.mjs`; решта рушія лишилась би без змін.
