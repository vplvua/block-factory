// LND-01.5: Tab проходить кнопки по порядку, Enter і пробіл перемикають.
import { BUTTONS, openFaq, settle, snapshot } from "../faq-lib.mjs";

export const errorClass = "keyboard";

export default async function check(ctx) {
  const page = await openFaq(ctx, 1200);
  const buttons = page.locator(BUTTONS);
  await buttons.first().focus();
  await page.keyboard.press("Enter");
  await settle(page);
  if ((await snapshot(page))[0].expanded !== "true") return { pass: false, message: "Enter не розгортає" };
  await page.keyboard.press("Space");
  await settle(page);
  if ((await snapshot(page))[0].expanded !== "false") return { pass: false, message: "пробіл не згортає" };

  const total = await buttons.count();
  for (let index = 1; index < total; index += 1) {
    await page.keyboard.press("Tab");
    const focused = await buttons.nth(index).evaluate((button) => button === document.activeElement);
    if (!focused) return { pass: false, message: `Tab не переходить до запитання ${index + 1}` };
  }
  await page.keyboard.press("Space");
  await settle(page);
  const last = (await snapshot(page))[total - 1];
  return { pass: last.expanded === "true" && last.visible, message: "пробіл на останньому запитанні не розгортає" };
}
