-- UJRide Staging: role-safe booking manifests.
-- Driver RPC returns student names and trip/boarding details, but NEVER university identifiers.
-- Supervisor RPC returns the same manifest plus university identifiers.
-- Both RPCs are restricted to approved users with an active assignment for the bus.

CREATE OR REPLACE FUNCTION public.get_driver_passenger_manifest()
RETURNS TABLE (
  booking_id uuid,
  student_name text,
  bus_number text,
  trip_type text,
  service_date date,
  departure_time text,
  seat_number text,
  district text,
  home_address text,
  home_latitude double precision,
  home_longitude double precision,
  boarding_status text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT
    b.id AS booking_id,
    COALESCE(NULLIF(p.full_name, ''), 'اسم الطالبة غير متاح') AS student_name,
    b.bus_number,
    b.trip_type,
    b.service_date,
    b.departure_time,
    b.seat_number,
    COALESCE(b.district, s.district) AS district,
    COALESCE(b.home_address, s.home_address) AS home_address,
    COALESCE(b.home_latitude, s.latitude) AS home_latitude,
    COALESCE(b.home_longitude, s.longitude) AS home_longitude,
    COALESCE(br.status::text, 'waiting') AS boarding_status
  FROM public.bookings b
  JOIN public.bus_assignments a
    ON a.bus_number = b.bus_number
   AND a.driver_id = auth.uid()
   AND a.ends_at IS NULL
  LEFT JOIN public.profiles p ON p.id = b.student_id
  LEFT JOIN public.students s ON s.profile_id = b.student_id
  LEFT JOIN public.boarding_records br ON br.booking_id = b.id
  WHERE public.is_approved_app_user()
    AND public.current_app_role() = 'driver'::public.app_role
    AND b.status::text = 'confirmed'
  ORDER BY b.service_date, b.departure_time, b.seat_number;
$function$;

CREATE OR REPLACE FUNCTION public.get_supervisor_booking_manifest()
RETURNS TABLE (
  booking_id uuid,
  student_name text,
  student_identifier text,
  bus_number text,
  trip_type text,
  service_date date,
  departure_time text,
  seat_number text,
  booking_status text,
  boarding_status text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT
    b.id AS booking_id,
    COALESCE(NULLIF(p.full_name, ''), 'اسم الطالبة غير متاح') AS student_name,
    COALESCE(p.login_identifier, '—') AS student_identifier,
    b.bus_number,
    b.trip_type,
    b.service_date,
    b.departure_time,
    b.seat_number,
    b.status::text AS booking_status,
    COALESCE(br.status::text, 'waiting') AS boarding_status
  FROM public.bookings b
  JOIN public.bus_assignments a
    ON a.bus_number = b.bus_number
   AND a.supervisor_id = auth.uid()
   AND a.ends_at IS NULL
  LEFT JOIN public.profiles p ON p.id = b.student_id
  LEFT JOIN public.boarding_records br ON br.booking_id = b.id
  WHERE public.is_approved_app_user()
    AND public.current_app_role() = 'supervisor'::public.app_role
    AND b.status::text = 'confirmed'
  ORDER BY b.service_date, b.departure_time, b.seat_number;
$function$;

REVOKE ALL ON FUNCTION public.get_driver_passenger_manifest() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_supervisor_booking_manifest() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_driver_passenger_manifest() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_supervisor_booking_manifest() TO authenticated;
