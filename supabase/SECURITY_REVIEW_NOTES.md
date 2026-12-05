# UJRide security review notes

## Applied in this revision
- `login-by-id` now authenticates the synthetic Auth identity and password before looking up the application profile's approval state.
- Incorrect passwords and unknown IDs return the same generic error, reducing account-enumeration disclosure.
- A valid but pending/rejected staff account receives its approval status only after successful password authentication.
- No browser-side service-role key was added.

## Still required before deployment
- Deploy both Edge Functions and set `SUPABASE_URL`, `SUPABASE_ANON_KEY` (or the currently supported publishable-key secret), and `SUPABASE_SERVICE_ROLE_KEY` as server-side secrets.
- Test registration, duplicate IDs, wrong passwords, pending staff, approved staff, rejected staff, and student login in the actual Supabase project.
- Add abuse protection/rate limiting/CAPTCHA for public staff registration and login endpoints.
- Implement and test private Storage bucket policies for schedule files.
- Complete app integration for bookings, trips, boarding, bus positions, alerts, and profile edits.
- Review `002_security_policies.sql` against every query/update made by the final client pages before applying migrations.

This ZIP is a development draft, not a production-ready deployment.

## Modern Supabase API key compatibility update
- Edge Functions now read `SUPABASE_PUBLISHABLE_KEYS` and `SUPABASE_SECRET_KEYS` as JSON dictionaries and use their `default` entries.
- The login function uses the publishable key for password sign-in; admin/profile operations use the secret key server-side.
- `supabase/config.toml` sets `verify_jwt = false` for the two public login/registration endpoints. This is required for requests authenticated at the function layer with the newer publishable key rather than a legacy JWT anon key.
- Supabase provides these reserved environment variables automatically; do not add or expose secret keys manually.
- Because these endpoints are public, production hardening still requires rate limiting and abuse protection, plus live testing before use.
