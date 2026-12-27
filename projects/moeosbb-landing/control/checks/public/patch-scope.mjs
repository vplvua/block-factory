// LND-01.8: патч змінює лише дозволені файли.
const ALLOWED = [
  /^src\/components\/faq\/faq\.(html|css|js)$/,
  /^src\/index\.html$/,
  /^src\/styles\/main\.css$/,
  /^src\/scripts\/main\.js$/,
];

export default async function check(ctx) {
  const files = ctx.git("diff", "--name-only", `${ctx.base}..${ctx.sha}`).stdout.split("\n").filter(Boolean);
  const extra = files.filter((file) => !ALLOWED.some((pattern) => pattern.test(file)));
  return {
    pass: files.length > 0 && extra.length === 0,
    message: files.length ? `патч зачіпає недозволені файли: ${extra.join(", ")}` : "патч порожній",
  };
}
