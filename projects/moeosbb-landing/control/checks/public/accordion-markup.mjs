// LND-01.3: кнопки з aria-expanded та aria-controls; спочатку все згорнуто.
import { openFaq, snapshot } from "../faq-lib.mjs";

export default async function check(ctx) {
  const page = await openFaq(ctx, 1200);
  const items = await snapshot(page);
  const problems = [];
  items.forEach((item, index) => {
    const label = `запитання ${index + 1}`;
    if (!item.controls || !item.hasPanel) problems.push(`${label}: aria-controls не вказує на наявний елемент`);
    if (item.expanded !== "false") problems.push(`${label}: початкове aria-expanded має бути "false"`);
    if (item.visible) problems.push(`${label}: відповідь видно одразу після завантаження`);
  });
  if (!items.length) problems.push("не знайдено жодної кнопки button[aria-expanded]");
  const ids = items.map((item) => item.controls);
  if (new Set(ids).size !== ids.length) problems.push("id панелей відповідей повторюються");
  return { pass: problems.length === 0, message: problems.slice(0, 5).join("; ") };
}
