// LND-01.6: блок не додає горизонтального прокручування у згорнутому стані.
import { openFaq, overflow } from "../faq-lib.mjs";

export default async function check(ctx) {
  const problems = [];
  for (const width of [320, 375, 768, 1200]) {
    const page = await openFaq(ctx, width);
    const state = await overflow(page);
    if (state.added > 1) problems.push(`${width}px: блок розширює сторінку на ${state.added}px`);
    if (state.outside) problems.push(`${width}px: елементів блоку за межами екрана: ${state.outside}`);
  }
  return { pass: problems.length === 0, message: problems.join("; ") };
}
