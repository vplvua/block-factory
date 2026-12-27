// LND-01.7: у faq.css лише токени кольорів; анімуються тільки transform і opacity.
export default async function check(ctx) {
  const css = (ctx.readFile("src/components/faq/faq.css") ?? "").replace(/\/\*[\s\S]*?\*\//g, "");
  const problems = [];
  const colors = css.match(/#[0-9a-fA-F]{3,8}\b|\b(?:rgb|rgba|hsl|hsla)\(/g);
  if (colors) problems.push(`кольори не з токенів: ${[...new Set(colors)].slice(0, 5).join(", ")}`);

  const allowed = new Set(["transform", "opacity", "none"]);
  for (const [, value] of css.matchAll(/transition-property\s*:\s*([^;}]+)/g)) {
    for (const property of value.split(",").map((part) => part.trim())) {
      if (!allowed.has(property)) problems.push(`transition-property: ${property}`);
    }
  }
  for (const [, value] of css.matchAll(/transition\s*:\s*([^;}]+)/g)) {
    for (const part of value.split(",")) {
      const property = part.trim().split(/\s+/)[0];
      if (!allowed.has(property)) problems.push(`transition анімує "${property}"`);
    }
  }
  for (const [, body] of css.matchAll(/@keyframes\s+[\w-]+\s*\{((?:[^{}]*\{[^{}]*\})*)[^{}]*\}/g)) {
    for (const [, property] of body.matchAll(/([\w-]+)\s*:/g)) {
      if (!allowed.has(property)) problems.push(`@keyframes анімує "${property}"`);
    }
  }
  return { pass: problems.length === 0, message: [...new Set(problems)].join("; ") };
}
