// LND-01.1: компонент існує і підключений за рецептом із CLAUDE.md.
export default async function check(ctx) {
  const problems = [];
  for (const ext of ["html", "css", "js"]) {
    if (ctx.readFile(`src/components/faq/faq.${ext}`) === null) problems.push(`немає faq.${ext}`);
  }
  const js = ctx.readFile("src/components/faq/faq.js") ?? "";
  if (!/export\s+async\s+function\s+initFaq\s*\(/.test(js)) problems.push("faq.js не експортує async function initFaq()");

  const index = ctx.readFile("src/index.html") ?? "";
  const home = index.indexOf('id="home-container"');
  const faq = index.indexOf('id="faq-container"');
  const footer = index.indexOf('id="footer-container"');
  if (faq === -1) problems.push("в index.html немає faq-container");
  else if (!(home < faq && faq < footer)) problems.push("faq-container стоїть не між home-container і footer-container");

  const css = ctx.readFile("src/styles/main.css") ?? "";
  if (!/@import\s+["']\.\.\/components\/faq\/faq\.css["']/.test(css)) problems.push("main.css не імпортує faq.css");

  const main = ctx.readFile("src/scripts/main.js") ?? "";
  if (!/Promise\.all\(\s*\[[^\]]*initFaq\(\)[^\]]*\]/s.test(main)) problems.push("main.js не викликає initFaq() у Promise.all");

  return { pass: problems.length === 0, message: problems.join("; ") };
}
