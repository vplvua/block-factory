# block-factory

Проста фабрика для блоків лендингу. Людина пише й погоджує вимогу з
критеріями. Виконавець (headless Claude Code) робить зміну в одноразовій
робочій копії. Контролер запускає перевірки й сам вирішує статус за їхнім
кодом виходу. Усе, що сталось, записано в журнал поруч із кодом і видно
на панелі.

Самооцінка за 35 принципами курсу: [`factory-assessment.md`](factory-assessment.md).

## Три зони

| Зона | Де | Хто пише |
|---|---|---|
| Control | `projects/<проєкт>/control/` | людина: вимоги, погодження, перевірки, ліміти, межі |
| Target | окремий git-репозиторій сайту | виконавець, лише в тимчасовій робочій копії та власній гілці |
| Store | `projects/<проєкт>/store/` | лише контролер: журнал `events.jsonl`, звіти, знімки |

Рушій (`engine/`) не знає про стек сайту. Протокол кроків описано в
[`CONTRACT.md`](CONTRACT.md).

## Шлях одного запуску

Порядок задає `control/pipeline.json`:

1. `preflight`: репозиторій сайту чистий, базова гілка існує.
2. `spec`: вимогу погоджено саме в цій версії, кожен критерій має
   перевірку, кожне правило має власника.
3. `implement`: виконавець (Sonnet, на другій спробі Opus) без shell,
   мережі й MCP. Замість нього можна подати готовий коміт: `--candidate`.
4. `boundary`: виконавець не виходив за робочу копію і не чіпав
   захищених файлів.
5. `classify`: клас ризику патча не вищий за заявлений у вимозі.
6. `public`: відкриті перевірки (збірка, розмітка, тексти, токени, клік).
7. `holdout`: закриті перевірки. Виконавець їх не бачить і на повторну
   спробу отримує лише клас помилки.
8. `rollback`: відкат відрепетирувано в тимчасовій копії.
9. `review`: незалежний рецензент (Opus, окрема сесія). Платний, тому
   останній.

Вердикти: `ACCEPTED`, `REJECTED`, `ERROR` (збій середовища, не відмова),
`AWAITING_HUMAN`. Після `ACCEPTED` коміт чекає дозволу людини
(`promote`), злиття в `main` людина робить сама.

## Команди

```
node engine/factory.mjs run <проєкт> --task <ID> [--candidate <git-ref>]
node engine/factory.mjs resume <проєкт> --run <ID запуску>
node engine/factory.mjs approve <проєкт> --task <ID> --by <імʼя>
node engine/factory.mjs promote <проєкт> --run <ID запуску> --by <імʼя>
node engine/factory.mjs dismiss <проєкт> --run <ID запуску> --by <імʼя> --why <причина>
node engine/factory.mjs probe <проєкт>      # перевірка ізоляції виконавця
node engine/factory.mjs regress <проєкт> --task <ID>   # еталон і відомі дефекти
node engine/factory.mjs verify <проєкт>     # журнал, докази й панель узгоджені
node engine/factory.mjs serve <проєкт>      # жива панель із кнопками дій
node engine/factory.mjs status <проєкт>
```

Статична панель: `dashboard/moeosbb-landing.html` (відкривається у
браузері без сервера).

## Як повторити перевірку

Потрібні Node.js 20+ і публічний репозиторій лендингу на коміті
`b884f94` (гілка `main`). Коміти блоку фабрика тримає в локальних
гілках і в `main` не зливає, тому їх відтворюють із патчів (крок 3). Модель для кроків 1–3 не потрібна, вони
безплатні.

```bash
git clone https://github.com/vplvua/block-factory.git
git clone https://github.com/vplvua/moeosbb-landing.git
(cd moeosbb-landing && npm ci)
cd block-factory && npm ci && npx playwright install chromium
export FACTORY_TARGET="$PWD/../moeosbb-landing"
```

1. Журнал і докази цілі:

   ```bash
   node engine/factory.mjs verify moeosbb-landing
   ```

   Очікувано: «звірка пройдена: журнал, докази й панель узгоджені».

2. Еталон проходить, кожен із 9 відомих дефектів відхилено очікуваною
   перевіркою (близько 5 хвилин):

   ```bash
   node engine/factory.mjs regress moeosbb-landing --task LND-01
   ```

   Очікувано: `REGRESSION_PASSED`. Дефект `multi-open` (відповіді не
   згортають одна одну) ловить лише `holdout/accordion-single-open`.

3. Та сама пара, що в ДЗ, через повний шлях контролера. Коміти
   відтворюються з патчів у `control/regression/LND-01/`:

   ```bash
   R=projects/moeosbb-landing/control/regression/LND-01
   git -C "$FACTORY_TARGET" checkout -q -b check/fixed main
   git -C "$FACTORY_TARGET" apply --index "$PWD/$R/golden.patch"
   git -C "$FACTORY_TARGET" commit -q -m "fixed"
   git -C "$FACTORY_TARGET" checkout -q -b check/defect
   git -C "$FACTORY_TARGET" apply --index "$PWD/$R/multi-open.patch"
   git -C "$FACTORY_TARGET" commit -q -m "known defect"
   git -C "$FACTORY_TARGET" checkout -q main

   node engine/factory.mjs run moeosbb-landing --task LND-01 --candidate check/defect
   node engine/factory.mjs run moeosbb-landing --task LND-01 --candidate check/fixed
   ```

   Ті самі коміти опубліковано в лендингу: дефект у гілці
   `defect/LND-01-multi-open` (`218318e8`), прийнятий блок у гілці
   `factory/LND-01/r-20261227T091011-332c` (`f4775b5f`). Замість патчів
   можна подати їх: `--candidate origin/defect/LND-01-multi-open`.

   Очікувано: перший запуск `REJECTED` («наданого кандидата відхилив
   "holdout"»), модель не викликається. Другий доходить до рецензента;
   для цього кроку потрібен встановлений Claude Code з входом в акаунт
   (близько $0.20 за цінами API). Якщо черга на рішення людини повна,
   запуск зупиниться зі статусом `AWAITING_HUMAN`: спершу `dismiss`
   одного з комітів, що чекають.

Записані результати тієї самої пари: запуски `r-20261227T191114-b38b`
(відмова) і `r-20261227T191206-d36e` (приймання) у
`projects/moeosbb-landing/store/runs/`.

## Підключити інший проєкт

Створити `projects/<назва>/project.json` (шлях до репозиторію, базова
гілка, команда збірки) і теку `control/` за зразком `moeosbb-landing`.
Рушій міняти не потрібно. Інший стек поки не перевірено.
