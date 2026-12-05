-- UJRide security policies (migration 002)
-- Apply AFTER 001_initial_schema.sql in the new, empty Supabase project.
-- This migration intentionally grants only the minimum app-facing access.
-- Team approvals are performed from the Supabase Dashboard by trusted project members.

begin;

-- Helper predicates run with the function owner's privileges so policies can
-- inspect profiles/assignments without creating recursive RLS policy chains.
create or replace function public.current_app_role()
returns public.app_role
language sql stable security definer
set search_path = public, pg_temp
as $$
  select p.role from public.profiles p where p.id = auth.uid()
$$;

create or replace function public.is_approved_app_user()
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.approval_status = 'approved'
  )
$$;

create or replace function public.has_active_bus_assignment(p_bus_number text)
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.bus_assignments a
    where a.bus_number = p_bus_number
      and a.ends_at is null
      and (a.driver_id = auth.uid() or a.supervisor_id = auth.uid())
  )
$$;

create or replace function public.can_access_booking(p_booking_id uuid)
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.bookings b
    where b.id = p_booking_id
      and (
        b.student_id = auth.uid()
        or public.has_active_bus_assignment(b.bus_number)
      )
  )
$$;

revoke all on function public.current_app_role() from public;
revoke all on function public.is_approved_app_user() from public;
revoke all on function public.has_active_bus_assignment(text) from public;
revoke all on function public.can_access_booking(uuid) from public;
grant execute on function public.current_app_role() to authenticated;
grant execute on function public.is_approved_app_user() to authenticated;
grant execute on function public.has_active_bus_assignment(text) to authenticated;
grant execute on function public.can_access_booking(uuid) to authenticated;

-- Remove the deliberately limited starter policies from migration 001.
drop policy if exists "Users can read own profile" on public.profiles;
drop policy if exists "Users can read own student record" on public.students;
drop policy if exists "Users can update own student record" on public.students;
drop policy if exists "Authenticated users can read active buses" on public.buses;
drop policy if exists "Users can read own bookings" on public.bookings;
drop policy if exists "Users can read own alerts" on public.alerts;
drop policy if exists "Users can mark own alerts read" on public.alerts;

-- Profiles: users can only read their own profile. No client-side role or
-- approval changes; trusted project members approve through the Dashboard.
create policy profiles_select_own on public.profiles
for select to authenticated using (id = auth.uid());

-- Role-specific profile rows.
create policy students_select_own on public.students
for select to authenticated using (profile_id = auth.uid() and public.is_approved_app_user());
create policy students_update_own on public.students
for update to authenticated using (profile_id = auth.uid() and public.current_app_role() = 'student' and public.is_approved_app_user())
with check (profile_id = auth.uid() and public.current_app_role() = 'student' and public.is_approved_app_user());

create policy drivers_select_own on public.drivers
for select to authenticated using (profile_id = auth.uid() and public.current_app_role() = 'driver' and public.is_approved_app_user());
create policy supervisors_select_own on public.supervisors
for select to authenticated using (profile_id = auth.uid() and public.current_app_role() = 'supervisor' and public.is_approved_app_user());

-- Buses are visible to approved signed-in users; inactive buses stay hidden.
create policy buses_select_approved on public.buses
for select to authenticated using (is_active = true and public.is_approved_app_user());

-- Assignments are visible only to the assigned driver/supervisor. No app-side
-- insert/update/delete: the project team manages assignments in the Dashboard.
create policy bus_assignments_select_assigned on public.bus_assignments
for select to authenticated using (
  public.is_approved_app_user()
  and (driver_id = auth.uid() or supervisor_id = auth.uid())
);

-- Trips: students can read trips for buses on which they have a booking;
-- assigned staff can read trips for their currently assigned buses.
create policy trips_select_relevant on public.trips
for select to authenticated using (
  public.is_approved_app_user()
  and (
    public.has_active_bus_assignment(bus_number)
    or exists (
      select 1 from public.bookings b
      where b.trip_id = trips.id and b.student_id = auth.uid()
    )
  )
);

-- Bookings: students create/read their own bookings. Assigned staff can read
-- bookings for their bus. Client-side booking edits/cancellations are not
-- granted here; implement controlled RPC/Edge Function actions for them.
create policy bookings_select_relevant on public.bookings
for select to authenticated using (
  public.is_approved_app_user()
  and (student_id = auth.uid() or public.has_active_bus_assignment(bus_number))
);
create policy bookings_insert_student_own on public.bookings
for insert to authenticated with check (
  student_id = auth.uid()
  and public.current_app_role() = 'student'
  and public.is_approved_app_user()
);
create policy bookings_cancel_student_own on public.bookings
for update to authenticated using (
  student_id = auth.uid() and public.current_app_role() = 'student'
  and public.is_approved_app_user() and status = 'confirmed'
) with check (
  student_id = auth.uid() and public.current_app_role() = 'student'
  and public.is_approved_app_user() and status = 'cancelled'
);

-- Automatically create a waiting boarding row for every new booking.
create or replace function public.create_booking_boarding_record()
returns trigger language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.boarding_records (booking_id, status)
  values (new.id, 'waiting')
  on conflict (booking_id) do nothing;
  return new;
end;
$$;
drop trigger if exists trg_create_booking_boarding_record on public.bookings;
create trigger trg_create_booking_boarding_record
after insert on public.bookings
for each row execute function public.create_booking_boarding_record();

-- Boarding: assigned staff can read and update boarding records only for
-- bookings on their currently assigned bus. Students can read their own.
create policy boarding_select_relevant on public.boarding_records
for select to authenticated using (
  public.is_approved_app_user() and public.can_access_booking(booking_id)
);
create policy boarding_update_assigned_staff on public.boarding_records
for update to authenticated using (
  public.is_approved_app_user()
  and public.current_app_role() in ('driver', 'supervisor')
  and exists (
    select 1 from public.bookings b
    where b.id = boarding_records.booking_id
      and public.has_active_bus_assignment(b.bus_number)
  )
) with check (
  public.is_approved_app_user()
  and public.current_app_role() in ('driver', 'supervisor')
  and exists (
    select 1 from public.bookings b
    where b.id = boarding_records.booking_id
      and public.has_active_bus_assignment(b.bus_number)
  )
);

-- Bus positions: approved users can read positions for buses relevant to them;
-- assigned drivers/supervisors can insert/update their assigned bus position.
create policy bus_positions_select_relevant on public.bus_positions
for select to authenticated using (
  public.is_approved_app_user()
  and (
    public.has_active_bus_assignment(bus_number)
    or exists (
      select 1 from public.bookings b
      where b.bus_number = bus_positions.bus_number and b.student_id = auth.uid()
        and b.status = 'confirmed'
    )
  )
);
create policy bus_positions_insert_assigned_staff on public.bus_positions
for insert to authenticated with check (
  public.is_approved_app_user()
  and public.current_app_role() in ('driver', 'supervisor')
  and public.has_active_bus_assignment(bus_number)
  and updated_by = auth.uid()
);
create policy bus_positions_update_assigned_staff on public.bus_positions
for update to authenticated using (
  public.is_approved_app_user()
  and public.current_app_role() in ('driver', 'supervisor')
  and public.has_active_bus_assignment(bus_number)
) with check (
  public.is_approved_app_user()
  and public.current_app_role() in ('driver', 'supervisor')
  and public.has_active_bus_assignment(bus_number)
  and updated_by = auth.uid()
);

-- Alerts are private to their recipient. Users may only mark their own alerts read.
create policy alerts_select_own on public.alerts
for select to authenticated using (recipient_id = auth.uid() and public.is_approved_app_user());
create policy alerts_update_own on public.alerts
for update to authenticated using (recipient_id = auth.uid() and public.is_approved_app_user())
with check (recipient_id = auth.uid() and public.is_approved_app_user());

-- Ensure authenticated users cannot modify account role/approval or fleet
-- assignment records through the public client. Service-role Edge Functions
-- and trusted Dashboard operators bypass RLS as intended.
revoke insert, update, delete on public.profiles from anon, authenticated;
revoke insert, update, delete on public.drivers from anon, authenticated;
revoke insert, update, delete on public.supervisors from anon, authenticated;
revoke insert, update, delete on public.buses from anon, authenticated;
revoke insert, update, delete on public.bus_assignments from anon, authenticated;
revoke insert, update, delete on public.trips from anon, authenticated;
revoke insert, update, delete on public.boarding_records from anon, authenticated;
revoke insert, update, delete on public.alerts from anon, authenticated;

-- Grant only the operations used by the initial client integration.
grant select on public.profiles, public.students, public.drivers, public.supervisors,
  public.buses, public.bus_assignments, public.trips, public.bookings,
  public.boarding_records, public.bus_positions, public.alerts to authenticated;
grant update (phone, campus_branch, district, home_address, latitude, longitude, schedule_storage_path, updated_at)
  on public.students to authenticated;
grant insert on public.bookings to authenticated;
grant update (status, updated_at) on public.bookings to authenticated;
grant update (status, updated_by, updated_at) on public.boarding_records to authenticated;
grant insert, update (latitude, longitude, heading, speed_kmh, updated_by, recorded_at)
  on public.bus_positions to authenticated;
grant update (is_read) on public.alerts to authenticated;

commit;
