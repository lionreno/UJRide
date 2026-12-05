# Edit profile integration notes

`edit-profile.html` now loads the signed-in Supabase user and their `profiles` and `students` rows, updates the existing student row using `profile_id = auth.uid()`, and saves phone, district, address, coordinates, and private schedule-file path. Newly selected schedule files upload to the private `student-schedules` bucket. Sign-out clears the Supabase session.

Run `003_student_schedule_storage.sql` in the TEST project only, after the base schema and security policies.

Still not implemented: schedule upload during initial signup in `profile.html`; propagation of edited address to existing booking rows; live testing against Supabase.
