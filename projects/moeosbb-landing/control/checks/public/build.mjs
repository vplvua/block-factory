// LND-01.8: кандидат збирається командою npm run build.
export default async function check(ctx) {
  return { pass: ctx.build.ok, message: `збірка не вдалась: ${ctx.build.log.slice(-600)}` };
}
