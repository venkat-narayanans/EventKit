// Makes the first platform admin. It works once: it refuses as soon as there has been one.
//
//   npm run admin:create -- you@gmail.com            for the live site
//   npm run admin:create -- you@gmail.com preview    for the preview site
//
// It reads NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY from .env.local.
// The person then opens /admin and signs in with that Google account.
import { createClient } from "@supabase/supabase-js";

const [email = "", space = "live"] = process.argv.slice(2);
const { NEXT_PUBLIC_SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: key } = process.env;

if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !["live", "preview"].includes(space)) {
  console.error("Usage: npm run admin:create -- <Google email> [live|preview]");
  process.exit(1);
}
if (!url || !key) {
  console.error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be in .env.local.");
  process.exit(1);
}
const client = createClient(url, key, { auth: { persistSession: false } });
const { data, error } = await client.rpc("app_first_admin", { p_space: space, p_email: email });
if (error) {
  console.error("The database refused:", error.message);
  process.exit(1);
}
if (!data.ok) {
  console.error(`The ${space} site already has, or had, an admin. Add people in the admin panel instead.`);
  process.exit(1);
}
console.log(`${email} is now the first admin of the ${space} site. Open /admin and continue with Google.`);
