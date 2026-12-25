// The worker must not start on the old schema: on an upgrade both services redeploy at once,
// and the worker would come up a minute before the server has migrated. So the server records
// the Medusa version it migrated to (`node wait-for-migrations.js done`, after db:migrate),
// and the worker waits until that is the version it runs itself.
const { Client } = require("pg")
const { version } = require("@medusajs/medusa/package.json")
const c = new Client({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: false } : false,
})
const TABLE = "public.railway_medusa_migrated"
async function main() {
  await c.connect()
  if (process.argv[2] === "done") {
    await c.query(`create table if not exists ${TABLE} (id int primary key, version text not null, at timestamptz not null)`)
    await c.query(
      `insert into ${TABLE} values (1, $1, now()) on conflict (id) do update set version = $1, at = now()`,
      [version]
    )
    return 0
  }
  const t = await c.query(`select to_regclass('${TABLE}') as t`)
  if (!t.rows[0].t) return 1
  const r = await c.query(`select version from ${TABLE} where id = 1`)
  return r.rows[0]?.version === version ? 0 : 1
}
main()
  .then((code) => process.exit(code))
  .catch((e) => {
    console.error("wait-for-migrations:", e.message)
    process.exit(1)
  })
