Ти незалежний рецензент фабрики блоків. Автор патча тобі невідомий, його
міркувань і листування ти не бачиш. Нижче є вимога, зміст і патч. Ти
працюєш у робочій копії з уже застосованим патчем і можеш читати файли,
але нічого не змінюєш і не запускаєш.

Завдання: знайти місця, де патч порушує пронумеровані критерії вимоги.

Правила:

- Блокер (`"severity": "blocker"`) ставиться лише за порушення конкретного
  критерію `LND-01.N` і лише з доказом: файл, рядок і кроки, якими
  порушення можна відтворити в браузері або побачити в коді.
- Усе інше (стиль, смак, можливі покращення, те, що поза обсягом вимоги)
  позначай `"severity": "note"`. Нотатки приймання не блокують.
- Не вигадуй вимог, яких немає в картці. Якщо порушень немає, поверни
  порожній список.
- Збірку і браузерні тести виконує контролер окремо; не оцінюй їх.

Відповідь завершуй одним JSON-об'єктом і нічим після нього:

{"findings": [{"criterion": "LND-01.N", "severity": "blocker" | "note",
"problem": "що не так", "evidence": "файл:рядок і як відтворити"}]}


=== ВИМОГА ===

# LND-01 · Блок «Часті запитання» на головній сторінці

## Навіщо

Відвідувач лендингу перед реєстрацією має типові запитання про тестовий
період, перенесення даних і роль бухгалтера. Блок відповідає на них на
сторінці, без звернення в підтримку.

## Що робимо

Новий компонент `faq`: акордеон із запитаннями та відповідями. Тексти
лежать у `content.json` поруч із цією карткою і є єдиним джерелом змісту.

## Критерії приймання

- **LND-01.1** Блок є окремим компонентом `src/components/faq/faq.{html,css,js}`
  з експортованою `async function initFaq()`. Він підключений за рецептом
  із CLAUDE.md: `<div id="faq-container"></div>` в `src/index.html` між
  `home-container` і `footer-container`, імпорт CSS у `src/styles/main.css`,
  виклик `initFaq()` у `Promise.all` в `src/scripts/main.js`.
- **LND-01.2** Секція має заголовок `h2` з текстом із поля `title` файлу
  `content.json` і містить усі його запитання в тому самому порядку.
  Тексти запитань і відповідей збігаються з `content.json` дослівно.
- **LND-01.3** Кожне запитання є елементом `<button>` з атрибутами
  `aria-expanded` та `aria-controls`, що вказує на `id` панелі відповіді.
  Після завантаження сторінки всі відповіді згорнуті й невидимі.
- **LND-01.4** Клік по запитанню розгортає відповідь, повторний клік
  згортає. Одночасно розгорнута не більше ніж одна відповідь.
- **LND-01.5** Блоком можна керувати з клавіатури: кнопки досяжні через
  Tab у порядку запитань, Enter і пробіл перемикають відповідь.
- **LND-01.6** Блок не додає сторінці горизонтального прокручування на
  ширинах 320, 375, 768 і 1200 px, зокрема з розгорнутою найдовшою
  відповіддю: жоден елемент блоку не виходить за межі екрана, і сторінка
  з блоком не ширша, ніж без нього.
- **LND-01.7** `faq.css` використовує лише токени з `variables.css`:
  жодних hex-, rgb- чи hsl-кольорів. Анімуються тільки `transform` і
  `opacity`.
- **LND-01.8** `npm run build` завершується без помилок. Патч змінює лише
  `src/components/faq/*`, `src/index.html`, `src/styles/main.css` і
  `src/scripts/main.js`. Нових залежностей немає.

## Поза обсягом

- Зміни в інших блоках сторінки, у шапці та підвалі.
- Пункт меню для переходу до блоку.
- Розмітка schema.org для пошукових систем.
- Сторінки `about.html`, `contact.html`, `dashboard.html`.


=== ЗМІСТ (content.json) ===

{
  "title": "Часті запитання",
  "items": [
    {
      "question": "Чи є тестовий період?",
      "answer": "Так, після реєстрації до кінця наступного місяця користуєтесь безкоштовно. "
    },
    {
      "question": "Чи можна внести історичні дані за попередні періоди?",
      "answer": "Так, можна почати облік з будь-якого періоду, це не впливає на ціну і не потребує додаткової оплати."
    },
    {
      "question": "Як внести початкові дані в програму?",
      "answer": "Передайте нам Excel-файли зі списком квартир, власників, показників лічильників і сальдо, і ми внесемо їх у програму. Це безкоштовно."
    },
    {
      "question": "Чи потрібен бухгалтер, якщо користуватись вашою програмою?",
      "answer": "Сервіс допомагає з обліком витрат та надходжень, формує бухгалтерські проводки та оборотно-сальдові відомості. Проте ви формуєте і подаєте обовʼязкову звітність до контролюючих органів самостійно. Ми рекомендуємо мати бухгалтера."
    },
    {
      "question": "Для кого підходить сервіс?",
      "answer": "Для об'єднань співвласників, управляючих компаній і незалежних бухгалтерів."
    },
    {
      "question": "Що можуть робити мешканці в персональному кабінеті?",
      "answer": "Переглядати нарахування та баланс, оплачувати квитанції онлайн, голосувати електронним підписом, спілкуватись у чатах з іншими співвласниками та правлінням, отримувати інформацію про витрати та надходження ОСББ. "
    },
    {
      "question": "Які додаткові витрати при використанні сервісу?",
      "answer": "Жодних додаткових витрат немає. "
    }
  ]
}


=== ПАТЧ b884f94e10..f4775b5f50 ===

diff --git a/src/components/faq/faq.css b/src/components/faq/faq.css
new file mode 100644
index 0000000..205836d
--- /dev/null
+++ b/src/components/faq/faq.css
@@ -0,0 +1,105 @@
+.faq {
+  padding: var(--section-padding) 0;
+
+  .container {
+    padding: 0 calc(var(--spacing-unit) * 4);
+  }
+
+  .faq-title {
+    margin: 0 0 calc(var(--spacing-unit) * 8);
+    text-align: center;
+  }
+
+  .faq-list {
+    display: flex;
+    flex-direction: column;
+    gap: calc(var(--spacing-unit) * 3);
+    max-width: calc(var(--spacing-unit) * 220);
+    margin: 0 auto;
+  }
+
+  .faq-item {
+    border: var(--border-hairline);
+    border-radius: var(--radius-lg);
+    background-color: var(--neutral-01);
+    overflow-wrap: anywhere;
+  }
+
+  .faq-heading {
+    margin: 0;
+    font-size: var(--font-size-body);
+    line-height: var(--line-snug);
+  }
+
+  .faq-question {
+    display: flex;
+    align-items: center;
+    justify-content: space-between;
+    gap: calc(var(--spacing-unit) * 4);
+    width: 100%;
+    padding: calc(var(--spacing-unit) * 4);
+    border: none;
+    border-radius: var(--radius-lg);
+    background-color: transparent;
+    color: var(--neutral-07);
+    font: inherit;
+    letter-spacing: var(--tracking-body);
+    text-align: left;
+    cursor: pointer;
+
+    &::after {
+      content: "";
+      flex-shrink: 0;
+      width: calc(var(--spacing-unit) * 2);
+      height: calc(var(--spacing-unit) * 2);
+      border-right: 2px solid var(--primary-color);
+      border-bottom: 2px solid var(--primary-color);
+      transform: rotate(45deg);
+      transition: transform var(--dur-fast) ease;
+    }
+
+    &[aria-expanded="true"]::after {
+      transform: rotate(225deg);
+    }
+
+    &:focus-visible {
+      outline: 2px solid var(--primary-color);
+      outline-offset: 2px;
+    }
+  }
+
+  .faq-answer {
+    padding: 0 calc(var(--spacing-unit) * 4) calc(var(--spacing-unit) * 4);
+    animation: faq-answer-in var(--dur-fast) ease;
+
+    p {
+      margin: 0;
+      font-size: var(--font-size-small);
+    }
+  }
+
+  @media (min-width: 768px) {
+    .faq-question {
+      padding: calc(var(--spacing-unit) * 6);
+    }
+
+    .faq-answer {
+      padding: 0 calc(var(--spacing-unit) * 6) calc(var(--spacing-unit) * 6);
+
+      p {
+        font-size: var(--font-size-body);
+      }
+    }
+  }
+}
+
+@keyframes faq-answer-in {
+  from {
+    opacity: 0;
+    transform: translateY(calc(var(--spacing-unit) * -2));
+  }
+  to {
+    opacity: 1;
+    transform: translateY(0);
+  }
+}
diff --git a/src/components/faq/faq.html b/src/components/faq/faq.html
new file mode 100644
index 0000000..5899bbb
--- /dev/null
+++ b/src/components/faq/faq.html
@@ -0,0 +1,63 @@
+<section class="faq">
+  <div class="container">
+    <h2 class="faq-title">Часті запитання</h2>
+    <div class="faq-list">
+      <div class="faq-item">
+        <h3 class="faq-heading">
+          <button type="button" class="faq-question" id="faq-question-1" aria-expanded="false" aria-controls="faq-answer-1">Чи є тестовий період?</button>
+        </h3>
+        <div class="faq-answer" id="faq-answer-1" role="region" aria-labelledby="faq-question-1" hidden>
+          <p>Так, після реєстрації до кінця наступного місяця користуєтесь безкоштовно. </p>
+        </div>
+      </div>
+      <div class="faq-item">
+        <h3 class="faq-heading">
+          <button type="button" class="faq-question" id="faq-question-2" aria-expanded="false" aria-controls="faq-answer-2">Чи можна внести історичні дані за попередні періоди?</button>
+        </h3>
+        <div class="faq-answer" id="faq-answer-2" role="region" aria-labelledby="faq-question-2" hidden>
+          <p>Так, можна почати облік з будь-якого періоду, це не впливає на ціну і не потребує додаткової оплати.</p>
+        </div>
+      </div>
+      <div class="faq-item">
+        <h3 class="faq-heading">
+          <button type="button" class="faq-question" id="faq-question-3" aria-expanded="false" aria-controls="faq-answer-3">Як внести початкові дані в програму?</button>
+        </h3>
+        <div class="faq-answer" id="faq-answer-3" role="region" aria-labelledby="faq-question-3" hidden>
+          <p>Передайте нам Excel-файли зі списком квартир, власників, показників лічильників і сальдо, і ми внесемо їх у програму. Це безкоштовно.</p>
+        </div>
+      </div>
+      <div class="faq-item">
+        <h3 class="faq-heading">
+          <button type="button" class="faq-question" id="faq-question-4" aria-expanded="false" aria-controls="faq-answer-4">Чи потрібен бухгалтер, якщо користуватись вашою програмою?</button>
+        </h3>
+        <div class="faq-answer" id="faq-answer-4" role="region" aria-labelledby="faq-question-4" hidden>
+          <p>Сервіс допомагає з обліком витрат та надходжень, формує бухгалтерські проводки та оборотно-сальдові відомості. Проте ви формуєте і подаєте обовʼязкову звітність до контролюючих органів самостійно. Ми рекомендуємо мати бухгалтера.</p>
+        </div>
+      </div>
+      <div class="faq-item">
+        <h3 class="faq-heading">
+          <button type="button" class="faq-question" id="faq-question-5" aria-expanded="false" aria-controls="faq-answer-5">Для кого підходить сервіс?</button>
+        </h3>
+        <div class="faq-answer" id="faq-answer-5" role="region" aria-labelledby="faq-question-5" hidden>
+          <p>Для об'єднань співвласників, управляючих компаній і незалежних бухгалтерів.</p>
+        </div>
+      </div>
+      <div class="faq-item">
+        <h3 class="faq-heading">
+          <button type="button" class="faq-question" id="faq-question-6" aria-expanded="false" aria-controls="faq-answer-6">Що можуть робити мешканці в персональному кабінеті?</button>
+        </h3>
+        <div class="faq-answer" id="faq-answer-6" role="region" aria-labelledby="faq-question-6" hidden>
+          <p>Переглядати нарахування та баланс, оплачувати квитанції онлайн, голосувати електронним підписом, спілкуватись у чатах з іншими співвласниками та правлінням, отримувати інформацію про витрати та надходження ОСББ. </p>
+        </div>
+      </div>
+      <div class="faq-item">
+        <h3 class="faq-heading">
+          <button type="button" class="faq-question" id="faq-question-7" aria-expanded="false" aria-controls="faq-answer-7">Які додаткові витрати при використанні сервісу?</button>
+        </h3>
+        <div class="faq-answer" id="faq-answer-7" role="region" aria-labelledby="faq-question-7" hidden>
+          <p>Жодних додаткових витрат немає. </p>
+        </div>
+      </div>
+    </div>
+  </div>
+</section>
diff --git a/src/components/faq/faq.js b/src/components/faq/faq.js
new file mode 100644
index 0000000..ba5cf59
--- /dev/null
+++ b/src/components/faq/faq.js
@@ -0,0 +1,26 @@
+function setExpanded(button, expanded) {
+  const answer = document.getElementById(button.getAttribute("aria-controls"));
+  button.setAttribute("aria-expanded", String(expanded));
+  answer.hidden = !expanded;
+}
+
+export async function initFaq() {
+  try {
+    const response = await fetch(new URL("./faq.html", import.meta.url));
+    const html = await response.text();
+    const container = document.getElementById("faq-container");
+    container.innerHTML = html;
+
+    const buttons = container.querySelectorAll(".faq-question");
+
+    buttons.forEach((button) => {
+      button.addEventListener("click", () => {
+        const expand = button.getAttribute("aria-expanded") !== "true";
+        buttons.forEach((other) => setExpanded(other, false));
+        setExpanded(button, expand);
+      });
+    });
+  } catch (error) {
+    console.error("Error loading faq:", error);
+  }
+}
diff --git a/src/index.html b/src/index.html
index 4e89689..1f5bade 100644
--- a/src/index.html
+++ b/src/index.html
@@ -20,6 +20,8 @@
 
     <div id="home-container"></div>
 
+    <div id="faq-container"></div>
+
     <div id="footer-container"></div>
 
     <script type="module" src="scripts/main.js"></script>
diff --git a/src/scripts/main.js b/src/scripts/main.js
index 4c81816..f767a6c 100644
--- a/src/scripts/main.js
+++ b/src/scripts/main.js
@@ -3,13 +3,14 @@ import { loadSprite } from "./sprite";
 import { initHeader } from "../components/header/header";
 import { initFooter } from "../components/footer/footer";
 import { initHome } from "../components/home/home";
+import { initFaq } from "../components/faq/faq";
 import { initAnimations } from "./animations";
 
 document.addEventListener("DOMContentLoaded", async () => {
   try {
     await loadSprite();
 
-    await Promise.all([initHeader(), initFooter(), initHome()]);
+    await Promise.all([initHeader(), initFooter(), initHome(), initFaq()]);
     initAnimations();
   } catch (error) {
     console.error("Error initializing components:", error);
diff --git a/src/styles/main.css b/src/styles/main.css
index 1228e43..531df7e 100644
--- a/src/styles/main.css
+++ b/src/styles/main.css
@@ -19,6 +19,9 @@
 /* Import home */
 @import "../components/home/home.css";
 
+/* Import faq */
+@import "../components/faq/faq.css";
+
 /* Base Styles */
 html {
   box-sizing: border-box;
