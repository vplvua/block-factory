# Передача: LND-01, запуск r-20261227T191206-d36e

- Статус: **ACCEPTED**
- Кандидат: f4775b5f502186cd8369cba742154b5d372d9f3b (наданий людиною)
- Версія вимоги: 87b920289a43c275d733dd740bf0f244e0a2e69af0cb3d44c198e297dec38add
- Відбиток правил: f0ad2cda0620b8e7740fa3dadcdbdcd44efd1cb7fe94c2be78dd617db5c1e65a
- Витрачено: $0.2052

## Що перевірено

- boundary: PASS
- classify: PASS, клас патча "ui-block" (заявлено "ui-block"), режим light
- holdout: PASS 3/3, кожну перевірку виконано 2 рази, розбіжностей немає
- preflight: PASS
- public: PASS 8/8, кожну перевірку виконано 2 рази, розбіжностей немає
- review: PASS
- rollback: PASS, відкат: git revert --no-edit b884f94e10..f4775b5f50
- spec: PASS

## Зауваження рецензента

- [note] LND-01.7 Товщину ліній стрілки, контур фокуса та його відступ задано літералом 2px, а не через токен чи --spacing-unit. Явну заборону критерію (hex-, rgb-, hsl-кольори) це не порушує: кольори взято з var(--primary-color), а відповідного токена товщини 2px у variables.css немає.

## Що змінено

```
 src/components/faq/faq.css  | 105 ++++++++++++++++++++++++++++++++++++++++++++
 src/components/faq/faq.html |  63 ++++++++++++++++++++++++++
 src/components/faq/faq.js   |  26 +++++++++++
 src/index.html              |   2 +
 src/scripts/main.js         |   3 +-
 src/styles/main.css         |   3 ++
 6 files changed, 201 insertions(+), 1 deletion(-)
```

## Що робити далі

1. Подивитись знімки faq-1-1200.png, faq-1-375.png і диф: `git -C /Users/Pro/Projects/MoeOSBB/moeosbb-landing diff main...f4775b5f502186cd8369cba742154b5d372d9f3b`.
2. Дозволити саме цей коміт: `node engine/factory.mjs promote moeosbb-landing --run r-20261227T191206-d36e --by <імʼя>`, або відхилити: `node engine/factory.mjs dismiss moeosbb-landing --run r-20261227T191206-d36e --by <імʼя> --why <причина>`.
3. Злити: `git -C /Users/Pro/Projects/MoeOSBB/moeosbb-landing merge --ff-only f4775b5f502186cd8369cba742154b5d372d9f3b`. Відкат відрепетирувано, команда є у звіті rollback.
