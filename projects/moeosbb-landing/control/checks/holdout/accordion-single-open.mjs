// LND-01.4: одночасно розгорнута не більше ніж одна відповідь.
import { BUTTONS, expandedCount, openFaq, settle, snapshot } from "../faq-lib.mjs";

export const errorClass = "single-open";

export default async function check(ctx) {
  const page = await openFaq(ctx, 1200);
  const buttons = page.locator(BUTTONS);
  const total = await buttons.count();
  for (const index of [0, 2, total - 1, 1]) {
    await buttons.nth(index).click();
    await settle(page);
    const items = await snapshot(page);
    const visible = items.filter((item) => item.visible).length;
    if (expandedCount(items) !== 1 || visible !== 1 || items[index].expanded !== "true") {
      return { pass: false, message: `після кліку на ${index + 1} розгорнуто ${expandedCount(items)}` };
    }
  }
  return { pass: true };
}
