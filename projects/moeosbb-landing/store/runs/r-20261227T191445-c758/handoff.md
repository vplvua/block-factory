# Передача: LND-01, запуск r-20261227T191445-c758

- Статус: **ACCEPTED**
- Кандидат: 51abed94e4ccec53584ba8c351e0734811e57de0 (створений виконавцем)
- Версія вимоги: 87b920289a43c275d733dd740bf0f244e0a2e69af0cb3d44c198e297dec38add
- Відбиток правил: 233f99c4f3de99a5dc396db72d6827189f286f2441b73a5c031115167cc798dc
- Витрачено: $0.3488

## Що перевірено

- boundary: PASS
- classify: PASS, клас патча "ui-block" (заявлено "ui-block"), режим light
- holdout: PASS 3/3, кожну перевірку виконано 2 рази, розбіжностей немає
- preflight: PASS
- public: PASS 8/8, кожну перевірку виконано 2 рази, розбіжностей немає
- review: PASS
- rollback: PASS, відкат: git revert --no-edit b884f94e10..51abed94e4
- spec: PASS

## Зауваження рецензента

- [note] LND-01.1 Власні відступи секції не діють: `.container` перекриває `padding` класу `.faq`. Обидва класи стоять на одному елементі й мають однакову специфічність, але `.container` оголошено пізніше. Замість відступу `--section-padding` зверху і 16px з боків секція отримує 0 зверху і 4px з боків, тому на вузьких екранах картки майже торкаються країв. Жоден критерій прямо не вимагає цих відступів.
- [note] LND-01.7 Товщину ліній стрілки й контуру фокуса (2px), відступ контуру (2px) та насиченість шрифту (600) задано літералами, а не токенами. Відповідних токенів у variables.css немає, а конкретні заборони критерію стосуються кольорів і анімацій, тож це не порушення.

## Що змінено

```
 src/components/faq/faq.css  | 92 +++++++++++++++++++++++++++++++++++++++++++++
 src/components/faq/faq.html | 68 +++++++++++++++++++++++++++++++++
 src/components/faq/faq.js   | 27 +++++++++++++
 src/index.html              |  2 +
 src/scripts/main.js         |  3 +-
 src/styles/main.css         |  3 ++
 6 files changed, 194 insertions(+), 1 deletion(-)
```

## Що робити далі

1. Подивитись знімки faq-1-1200.png, faq-1-375.png і диф: `git -C /Users/Pro/Projects/MoeOSBB/moeosbb-landing diff main...51abed94e4ccec53584ba8c351e0734811e57de0`.
2. Дозволити саме цей коміт: `node engine/factory.mjs promote moeosbb-landing --run r-20261227T191445-c758 --by <імʼя>`, або відхилити: `node engine/factory.mjs dismiss moeosbb-landing --run r-20261227T191445-c758 --by <імʼя> --why <причина>`.
3. Злити: `git -C /Users/Pro/Projects/MoeOSBB/moeosbb-landing merge --ff-only 51abed94e4ccec53584ba8c351e0734811e57de0`. Відкат відрепетирувано, команда є у звіті rollback.
