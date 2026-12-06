/* Replace both placeholders with values from Supabase > Project Settings > API.
   Use the publishable (or legacy anon) key only. NEVER put a service_role/secret key here. */
const SUPABASE_URL = "https://pgsqnjtqquuzvyveqhvu.supabase.co";
const SUPABASE_PUBLISHABLE_KEY =
  "sb_publishable_wODH-Qu259cEWx6L3VgKSQ_fvFopY86";
if (!window.supabase)
  throw new Error(
    "Supabase library did not load. Check your internet connection.",
  );
const supabaseClient = window.supabase.createClient(
  SUPABASE_URL,
  SUPABASE_PUBLISHABLE_KEY,
);
