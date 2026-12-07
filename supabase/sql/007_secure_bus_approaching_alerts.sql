-- UJRide Staging: secure cross-account bus-approaching notifications.
-- No table policies are weakened and no existing rows are changed.

CREATE OR REPLACE FUNCTION public.send_bus_approaching_alert(p_booking_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_student_id uuid;
  v_bus_number text;
  v_supervisor_id uuid;
  v_message text;
begin
  if auth.uid() is null
     or public.current_app_role() <> 'driver'::public.app_role
     or not public.is_approved_app_user() then
    raise exception 'غير مصرح بإرسال التنبيه.' using errcode = '42501';
  end if;

  select b.student_id, b.bus_number, a.supervisor_id
    into v_student_id, v_bus_number, v_supervisor_id
  from public.bookings b
  join public.bus_assignments a
    on a.bus_number = b.bus_number
   and a.driver_id = auth.uid()
   and a.ends_at is null
  where b.id = p_booking_id
    and b.status::text = 'confirmed'
  order by a.starts_at desc
  limit 1;

  if v_student_id is null or v_bus_number is null then
    raise exception 'الحجز غير موجود أو لا يتبع الحافلة المسندة لك.' using errcode = 'P0002';
  end if;

  v_message := 'حافلة ' || v_bus_number || ' تقترب الآن من موقع صعودك.';

  insert into public.alerts (id, recipient_id, bus_number, booking_id, alert_type, message, is_read, created_at)
  values (gen_random_uuid(), v_student_id, v_bus_number, p_booking_id, 'bus_approaching', v_message, false, now());

  if v_supervisor_id is not null and v_supervisor_id <> v_student_id then
    insert into public.alerts (id, recipient_id, bus_number, booking_id, alert_type, message, is_read, created_at)
    values (gen_random_uuid(), v_supervisor_id, v_bus_number, p_booking_id, 'bus_approaching', v_message, false, now());
  end if;

  return true;
end;
$function$;

REVOKE ALL ON FUNCTION public.send_bus_approaching_alert(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.send_bus_approaching_alert(uuid) TO authenticated;


-- Allows an approved assigned driver to send a road note only to the active bus supervisor.
CREATE OR REPLACE FUNCTION public.send_driver_road_alert(p_message text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_bus_number text;
  v_supervisor_id uuid;
  v_message text;
begin
  if auth.uid() is null
     or public.current_app_role() <> 'driver'::public.app_role
     or not public.is_approved_app_user() then
    raise exception 'غير مصرح بإرسال الملاحظة.' using errcode = '42501';
  end if;

  if p_message is null or length(btrim(p_message)) = 0 or length(btrim(p_message)) > 500 then
    raise exception 'الملاحظة مطلوبة ويجب ألا تتجاوز 500 حرف.' using errcode = '22023';
  end if;

  select a.bus_number, a.supervisor_id
    into v_bus_number, v_supervisor_id
  from public.bus_assignments a
  where a.driver_id = auth.uid() and a.ends_at is null
  order by a.starts_at desc
  limit 1;

  if v_bus_number is null or v_supervisor_id is null then
    raise exception 'لا توجد حافلة ومشرفة مسندة لهذا السائق حالياً.' using errcode = 'P0002';
  end if;

  v_message := 'ملاحظة سائق (' || v_bus_number || '): ' || btrim(p_message);
  insert into public.alerts (id, recipient_id, bus_number, booking_id, alert_type, message, is_read, created_at)
  values (gen_random_uuid(), v_supervisor_id, v_bus_number, null, 'driver_road_note', v_message, false, now());

  return true;
end;
$function$;

REVOKE ALL ON FUNCTION public.send_driver_road_alert(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.send_driver_road_alert(text) TO authenticated;
