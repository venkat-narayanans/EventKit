// Puts the records of a daily backup back. Everything of today is copied first, so it can be undone.
//
//   npm run backup:restore                      lists the backups of the live site
//   npm run backup:restore -- 42                shows what would happen
//   npm run backup:restore -- 42 live yes       does it
//
// It reads NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY from .env.local.
import { createClient } from "@supabase/supabase-js";

const [id = "", space = "live", answer = ""] = process.argv.slice(2);
const { NEXT_PUBLIC_SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: key } = process.env;
const stop = (message) => {
  console.error(message);
  process.exit(1);
};
if (!url || !key) stop("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be in .env.local.");
if (!["live", "preview", "local"].includes(space) || (id && !/^[0-9]+$/.test(id))) {
  stop("Usage: npm run backup:restore -- [number] [live|preview] [yes]");
}

const client = createClient(url, key, { auth: { persistSession: false } });
const call = async (name, args) => {
  const { data, error } = await client.rpc(name, { p_space: space, ...args });
  if (error) stop(`The database refused: ${error.message}`);
  return data;
};

const list = await call("app_backups", {});
const rows = list || [];
if (!id) {
  for (const b of rows) console.log(`${b.id}  ${b.at}  ${b.rows} rows  ${b.reason || ""}`);
  if (rows.length === 0) console.log(`The ${space} site has no backups yet.`);
  process.exit(0);
}
if (!rows.some((b) => String(b.id) === id)) stop(`The ${space} site has no backup with number ${id}.`);
if (answer !== "yes") {
  console.log(`This puts every record of the ${space} site back to backup ${id}.`);
  console.log("Anything changed or added after that backup is lost from the site. A copy of today is made first.");
  console.log(`To go on: npm run backup:restore -- ${id} ${space} yes`);
  process.exit(0);
}
const result = await call("app_backup_restore", { p_backup: Number(id) });
if (!result.ok) stop(result.reason === "damaged" ? "This backup is damaged. Nothing was changed." : "Nothing was changed.");
console.log(`Done: ${result.rows} rows are back. To undo this, restore backup ${result.undo}.`);
