// LND-01.4: клік розгортає відповідь, повторний клік згортає.
import { BUTTONS, openFaq, settle, snapshot } from "../faq-lib.mjs";

export default async function check(ctx) {
  const page = await openFaq(ctx, 1200);
  const first = page.locator(BUTTONS).first();
  await first.click();
  await settle(page);
  const opened = (await snapshot(page))[0];
  await first.click();
  await settle(page);
  const closed = (await snapshot(page))[0];
  const problems = [];
  if (opened.expanded !== "true" || !opened.visible) problems.push("після кліку відповідь не розгорнулась");
  if (closed.expanded !== "false" || closed.visible) problems.push("після повторного кліку відповідь не згорнулась");

  // Знімки для людини: вигляд блоку на телефоні та на десктопі.
  for (const width of [375, 1200]) {
    const shot = await openFaq(ctx, width);
    await shot.locator(BUTTONS).first().click();
    await settle(shot);
    await ctx.saveScreenshot(shot, "#faq-container", `faq-${ctx.attempt}-${width}.png`);
  }
  return { pass: problems.length === 0, message: problems.join("; ") };
}
