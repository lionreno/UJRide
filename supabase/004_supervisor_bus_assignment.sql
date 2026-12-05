-- UJRide: supervisor-managed driver/bus assignments
-- Run this once in Supabase SQL Editor after migrations 001 and 002.
begin;

create or replace function public.assign_driver_to_bus(
  p_driver_login_identifier text,
  p_bus_number text
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_driver_id uuid;
  v_driver_name text;
  v_bus text;
begin
  if auth.uid() is null
     or public.current_app_role() <> 'supervisor'
     or not public.is_approved_app_user() then
    raise exception 'غير مصرح: يجب الدخول بحساب مشرف معتمد.' using errcode = '42501';
  end if;

  select p.id, p.full_name into v_driver_id, v_driver_name
  from public.profiles p
  join public.drivers d on d.profile_id = p.id
  where p.login_identifier = trim(p_driver_login_identifier)
    and p.role = 'driver'
    and p.approval_status = 'approved';
  if v_driver_id is null then
    raise exception 'السائق غير موجود أو حسابه غير معتمد.' using errcode = 'P0002';
  end if;

  select b.bus_number into v_bus
  from public.buses b
  where b.bus_number = trim(p_bus_number) and b.is_active = true;
  if v_bus is null then
    raise exception 'الحافلة غير موجودة أو غير نشطة.' using errcode = 'P0002';
  end if;

  -- Close any current assignment for this driver or this bus, preventing
  -- one driver from having multiple buses and one bus having multiple drivers.
  update public.bus_assignments
  set ends_at = now()
  where ends_at is null
    and (driver_id = v_driver_id or bus_number = v_bus);

  insert into public.bus_assignments (bus_number, driver_id, supervisor_id)
  values (v_bus, v_driver_id, auth.uid());

  return jsonb_build_object('ok', true, 'driver_id', p_driver_login_identifier,
                            'driver_name', v_driver_name, 'bus_number', v_bus);
end;
$$;

create or replace function public.get_supervisor_bus_assignments()
returns table(driver_login_identifier text, driver_name text, bus_number text)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null
     or public.current_app_role() <> 'supervisor'
     or not public.is_approved_app_user() then
    raise exception 'غير مصرح.' using errcode = '42501';
  end if;

  return query
  select p.login_identifier, p.full_name, a.bus_number
  from public.bus_assignments a
  join public.profiles p on p.id = a.driver_id
  where a.supervisor_id = auth.uid()
    and a.ends_at is null
  order by p.full_name;
end;
$$;

create or replace function public.get_my_assigned_bus()
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_bus text;
begin
  if auth.uid() is null
     or public.current_app_role() <> 'driver'
     or not public.is_approved_app_user() then
    raise exception 'غير مصرح.' using errcode = '42501';
  end if;
  select a.bus_number into v_bus
  from public.bus_assignments a
  where a.driver_id = auth.uid() and a.ends_at is null
  order by a.starts_at desc limit 1;
  return v_bus;
end;
$$;

revoke all on function public.assign_driver_to_bus(text,text) from public, anon;
revoke all on function public.get_supervisor_bus_assignments() from public, anon;
revoke all on function public.get_my_assigned_bus() from public, anon;
grant execute on function public.assign_driver_to_bus(text,text) to authenticated;
grant execute on function public.get_supervisor_bus_assignments() to authenticated;
grant execute on function public.get_my_assigned_bus() to authenticated;
commit;
