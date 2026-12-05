# UJRide Supabase setup notes

## Edge Function API keys
The functions use Supabase's current injected environment variables:
- `SUPABASE_URL`
- `SUPABASE_PUBLISHABLE_KEYS` (JSON object; uses `default` for password sign-in)
- `SUPABASE_SECRET_KEYS` (JSON object; uses `default` only inside server-side Edge Functions)

Do not add `SUPABASE_SECRET_KEYS` to browser code, Netlify environment variables, or any client-visible file. Do not send secret key values in chat.

## Function gateway setting
`supabase/config.toml` sets `verify_jwt = false` for `register-account` and `login-by-id`, because these are public pre-authentication endpoints and the functions use the current publishable key. The functions must enforce their own input validation and account checks. Add rate limiting/abuse protection before production release.

## Deploy
From the project root with Supabase CLI installed and linked to the correct project:
1. `supabase login`
2. `supabase link --project-ref apcxbnnnsfdunzvebhnd`
3. `supabase functions deploy register-account`
4. `supabase functions deploy login-by-id`

Deploy only after the database schema and RLS migrations have been reviewed and applied. Test using non-production test accounts first.
