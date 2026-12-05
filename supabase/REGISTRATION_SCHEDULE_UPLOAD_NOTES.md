# Registration schedule upload patch

This patch changes the student registration page to submit multipart FormData and includes the selected schedule file when present.
The register-account Edge Function accepts both multipart form data (student registration) and JSON (driver/supervisor registration), validates supported file types and a 10 MB limit, uploads to the private `student-schedules` bucket, and stores the path in `students.schedule_storage_path`.

Deployment sequence:
1. In the Test Project Edge Functions editor, open `register-account`.
2. Replace its complete source with `functions/register-account/index.ts` from this project.
3. Deploy updates.
4. Replace the local website files with this patched project copy.
5. Test with a throwaway student account and a small test schedule file before any real user registration.

This patch does not change the registration form fields or add a phone field.
Do not deploy to the production project.
