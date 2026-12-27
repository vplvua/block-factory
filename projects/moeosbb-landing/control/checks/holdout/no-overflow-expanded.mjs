// LND-01.6: без горизонтального прокручування з розгорнутою найдовшою відповіддю.
import { BUTTONS, openFaq, overflow, settle } from "../faq-lib.mjs";

export const errorClass = "overflow-expanded";

export default async function check(ctx) {
  const lengths = ctx.content.items.map((item) => item.answer.length);
  const longest = lengths.indexOf(Math.max(...lengths));
  for (const width of [320, 375, 768, 1200]) {
    const page = await openFaq(ctx, width);
    await page.locator(BUTTONS).nth(longest).click();
    await settle(page);
    const state = await overflow(page);
    if (state.added > 1 || state.outside) {
      return { pass: false, message: `${width}px: переповнення з розгорнутою відповіддю` };
    }
  }
  return { pass: true };
}
