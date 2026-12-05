-- UJRide private student schedule storage
-- Run in TEST project after 001_initial_schema.sql and 002_security_policies.sql.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'student-schedules', 'student-schedules', false, 10485760,
  array['image/jpeg','image/png','image/webp','application/pdf',
        'application/vnd.ms-excel',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'text/csv']
)
on conflict (id) do update
set public = false, file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Students upload own schedule files" on storage.objects;
create policy "Students upload own schedule files"
on storage.objects for insert to authenticated
with check (bucket_id = 'student-schedules'
  and (storage.foldername(name))[1] = auth.uid()::text
  and public.current_app_role() = 'student'
  and public.is_approved_app_user());

drop policy if exists "Students read own schedule files" on storage.objects;
create policy "Students read own schedule files"
on storage.objects for select to authenticated
using (bucket_id = 'student-schedules'
  and (storage.foldername(name))[1] = auth.uid()::text
  and public.current_app_role() = 'student'
  and public.is_approved_app_user());

drop policy if exists "Students update own schedule files" on storage.objects;
create policy "Students update own schedule files"
on storage.objects for update to authenticated
using (bucket_id = 'student-schedules'
  and (storage.foldername(name))[1] = auth.uid()::text
  and public.current_app_role() = 'student'
  and public.is_approved_app_user())
with check (bucket_id = 'student-schedules'
  and (storage.foldername(name))[1] = auth.uid()::text
  and public.current_app_role() = 'student'
  and public.is_approved_app_user());

drop policy if exists "Students delete own schedule files" on storage.objects;
create policy "Students delete own schedule files"
on storage.objects for delete to authenticated
using (bucket_id = 'student-schedules'
  and (storage.foldername(name))[1] = auth.uid()::text
  and public.current_app_role() = 'student'
  and public.is_approved_app_user());
