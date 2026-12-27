// LND-01.2: заголовок, запитання і відповіді збігаються з content.json
// дослівно і в тому самому порядку. Порівнюємо повні масиви значень.
import { ROOT, norm, openFaq, snapshot } from "../faq-lib.mjs";

export default async function check(ctx) {
  const page = await openFaq(ctx, 1200);
  const title = norm(await page.locator(`${ROOT} h2`).first().textContent());
  const items = await snapshot(page);
  const actual = [title, ...items.flatMap((item) => [item.question, item.answer])];
  const expected = [
    norm(ctx.content.title),
    ...ctx.content.items.flatMap((item) => [norm(item.question), norm(item.answer)]),
  ];
  const index = expected.findIndex((value, position) => value !== actual[position]);
  const pass = index === -1 && actual.length === expected.length;
  return {
    pass,
    message: pass
      ? ""
      : index === -1
        ? `очікувалось ${ctx.content.items.length} запитань, знайдено ${items.length}`
        : `розбіжність у значенні ${index}: очікувалось «${expected[index]}», отримано «${actual[index] ?? "нічого"}»`,
  };
}
