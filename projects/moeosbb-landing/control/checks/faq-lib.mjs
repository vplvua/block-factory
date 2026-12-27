// Спільні помічники перевірок блоку FAQ. Блок шукаємо за контрактом із
// вимоги (контейнер, button[aria-expanded], aria-controls), а не за
// назвами класів, які виконавець обирає сам.
export const ROOT = "#faq-container";
export const BUTTONS = `${ROOT} button[aria-expanded]`;

export const norm = (text) => String(text ?? "").replace(/\s+/g, " ").trim();
export const settle = (page) => page.waitForTimeout(450);

// Відкриває сторінку і прокручує до блоку, щоб відпрацювали анімації появи.
export async function openFaq(ctx, width) {
  const page = await ctx.open(width, BUTTONS);
  await page.locator(ROOT).scrollIntoViewIfNeeded();
  await page.waitForTimeout(700);
  return page;
}

// Стан усіх запитань: текст, aria-атрибути, чи видно панель відповіді.
export function snapshot(page) {
  return page.evaluate((selector) => {
    const clean = (text) => String(text ?? "").replace(/\s+/g, " ").trim();
    const visible = (element) =>
      Boolean(element) &&
      element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
      element.getBoundingClientRect().height > 1;
    return [...document.querySelectorAll(selector)].map((button) => {
      const controls = button.getAttribute("aria-controls");
      const panel = controls ? document.getElementById(controls) : null;
      return {
        question: clean(button.textContent),
        expanded: button.getAttribute("aria-expanded"),
        controls,
        hasPanel: Boolean(panel),
        visible: visible(panel),
        answer: panel ? clean(panel.textContent) : null,
      };
    });
  }, BUTTONS);
}

// Горизонтальне переповнення, яке вносить саме блок: наскільки ширшою
// стає сторінка з блоком порівняно зі сторінкою без нього, і скільки
// елементів блоку виходить за межі екрана. Так перевірка не залежить від
// інших секцій сторінки.
export function overflow(page) {
  return page.evaluate((root) => {
    const width = window.innerWidth;
    const container = document.querySelector(root);
    const withBlock = document.documentElement.scrollWidth;
    const display = container.style.display;
    container.style.display = "none";
    const withoutBlock = document.documentElement.scrollWidth;
    container.style.display = display;
    const outside = [...container.querySelectorAll("*")].filter((element) => {
      const rect = element.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 && (rect.right > width + 1 || rect.left < -1);
    });
    return { width, added: withBlock - withoutBlock, outside: outside.length };
  }, ROOT);
}

export const expandedCount = (items) => items.filter((item) => item.expanded === "true").length;
