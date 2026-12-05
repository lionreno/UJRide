-- UJRide / Supabase initial schema
-- Creates a CLEAN cloud data model. Does not import localStorage records.
-- Run only in the NEW, empty UJRide-Database project after reviewing this file.

create extension if not exists pgcrypto;

create type public.app_role as enum ('student', 'driver', 'supervisor');
create type public.approval_state as enum ('pending', 'approved', 'rejected');
create type public.booking_state as enum ('confirmed', 'cancelled', 'completed');
create type public.trip_state as enum ('scheduled', 'in_progress', 'completed', 'cancelled');
create type public.boarding_state as enum ('waiting', 'boarded', 'no_show');

create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end;
$$;

-- Auth identity is owned by Supabase Auth. login_identifier is the university/employee ID.
-- Passwords must NEVER be stored in these application tables.
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  login_identifier text not null unique,
  full_name text not null,
  role public.app_role not null,
  approval_status public.approval_state not null default 'pending',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint login_identifier_not_blank check (length(trim(login_identifier)) > 0)
);

create table public.students (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  phone text,
  campus_branch text,
  district text,
  home_address text,
  latitude double precision,
  longitude double precision,
  schedule_storage_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (latitude is null or latitude between -90 and 90),
  check (longitude is null or longitude between -180 and 180)
);

create table public.drivers (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  employee_notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.supervisors (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  zone text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.buses (
  bus_number text primary key,
  operator text not null,
  license_plate text not null unique,
  bus_model text,
  assigned_branch text,
  district text,
  district_short text,
  departure_time text,
  capacity integer not null check (capacity > 0),
  initial_latitude double precision,
  initial_longitude double precision,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.bus_assignments (
  id uuid primary key default gen_random_uuid(),
  bus_number text not null references public.buses(bus_number),
  driver_id uuid references public.drivers(profile_id),
  supervisor_id uuid references public.supervisors(profile_id),
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  created_at timestamptz not null default now(),
  check (driver_id is not null or supervisor_id is not null),
  check (ends_at is null or ends_at > starts_at)
);

create table public.trips (
  id uuid primary key default gen_random_uuid(),
  bus_number text not null references public.buses(bus_number),
  trip_type text not null,
  service_date date not null,
  departure_time text,
  status public.trip_state not null default 'scheduled',
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(profile_id),
  trip_id uuid references public.trips(id),
  bus_number text not null references public.buses(bus_number),
  trip_type text not null,
  service_date date not null,
  departure_time text,
  seat_number text not null,
  district text,
  destination text,
  home_address text,
  home_latitude double precision,
  home_longitude double precision,
  shortest_path jsonb,
  estimated_minutes integer,
  status public.booking_state not null default 'confirmed',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (home_latitude is null or home_latitude between -90 and 90),
  check (home_longitude is null or home_longitude between -180 and 180)
);

-- Prevent two active bookings from occupying the same seat on the same bus/date/trip direction.
create unique index bookings_unique_active_seat
on public.bookings (bus_number, service_date, trip_type, seat_number)
where status = 'confirmed';
create index bookings_student_date_idx on public.bookings(student_id, service_date desc);

create table public.boarding_records (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null unique references public.bookings(id) on delete cascade,
  status public.boarding_state not null default 'waiting',
  updated_by uuid references public.profiles(id),
  updated_at timestamptz not null default now()
);

create table public.bus_positions (
  bus_number text primary key references public.buses(bus_number) on delete cascade,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  heading double precision,
  speed_kmh double precision,
  updated_by uuid references public.profiles(id),
  recorded_at timestamptz not null default now()
);

create table public.alerts (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid references public.profiles(id) on delete cascade,
  bus_number text references public.buses(bus_number) on delete set null,
  booking_id uuid references public.bookings(id) on delete cascade,
  alert_type text not null,
  message text not null,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

-- Enable RLS everywhere. Policies are deliberately restrictive at this stage.
-- Role-specific access will be added with the authenticated app integration migration.
alter table public.profiles enable row level security;
alter table public.students enable row level security;
alter table public.drivers enable row level security;
alter table public.supervisors enable row level security;
alter table public.buses enable row level security;
alter table public.bus_assignments enable row level security;
alter table public.trips enable row level security;
alter table public.bookings enable row level security;
alter table public.boarding_records enable row level security;
alter table public.bus_positions enable row level security;
alter table public.alerts enable row level security;

create policy "Users can read own profile" on public.profiles
for select to authenticated using (id = auth.uid());
create policy "Users can read own student record" on public.students
for select to authenticated using (profile_id = auth.uid());
create policy "Users can update own student record" on public.students
for update to authenticated using (profile_id = auth.uid()) with check (profile_id = auth.uid());
create policy "Authenticated users can read active buses" on public.buses
for select to authenticated using (is_active = true);
create policy "Users can read own bookings" on public.bookings
for select to authenticated using (student_id = auth.uid());
create policy "Users can read own alerts" on public.alerts
for select to authenticated using (recipient_id = auth.uid());
create policy "Users can mark own alerts read" on public.alerts
for update to authenticated using (recipient_id = auth.uid()) with check (recipient_id = auth.uid());

-- Seed fleet metadata from js/buses-data.js. baseBooked is intentionally excluded.
insert into public.buses
(bus_number, operator, license_plate, bus_model, assigned_branch, district, district_short, departure_time, capacity, initial_latitude, initial_longitude)
values
('BUS-201', 'شركة مسارات الخير للنقل', 'ABJ 1234', 'Toyota Coaster', 'فرع الفيصلية', 'حي الصفا - جدة', 'حي الصفا', '07:00 ص', 30, 21.5645, 39.1895),
('BUS-202', 'شركة مسارات الخير للنقل', 'HKD 5678', 'Toyota Coaster', 'فرع الفيصلية', 'حي المروة - جدة', 'حي المروة', '07:15 ص', 30, 21.581, 39.188),
('BUS-203', 'شركة مسارات الخير للنقل', 'RZS 9012', 'Mitsubishi Fuso', 'فرع الفيصلية', 'حي الصفا - جدة', 'حي الصفا', '08:30 ص', 25, 21.555, 39.181),
('BUS-150', 'شركة التميّز للنقل', 'SDT 3456', 'Toyota Coaster', 'فرع الفيصلية', 'حي المروة - جدة', 'حي المروة', '09:00 ص', 25, 21.592, 39.195),
('BUS-49', 'شركة الرواد للنقل الحافلات', 'EGF 7890', 'Hyundai County', 'فرع الفيصلية', 'حي الصفا - جدة', 'حي الصفا', '07:00 ص', 20, 21.5645, 39.1895),
('BUS-50', 'شركة الرواد للنقل الحافلات', 'QKL 2345', 'Hyundai County', 'فرع الفيصلية', 'حي المروة - جدة', 'حي المروة', '07:15 ص', 20, 21.581, 39.188),
('BUS-07', 'شركة الفرسان للنقل', 'MNH 6789', 'Toyota Coaster', 'فرع الفيصلية', 'حي الصفا - جدة', 'حي الصفا', '08:30 ص', 30, 21.555, 39.181),
('BUS-08', 'شركة الفرسان للنقل', 'WYA 1122', 'Mitsubishi Fuso', 'فرع الفيصلية', 'حي المروة - جدة', 'حي المروة', '09:00 ص', 25, 21.592, 39.195),
('BUS-115', 'شركة الأفق للنقل', 'BTT 3344', 'Hyundai County', 'فرع الفيصلية', 'حي الصفا - جدة', 'حي الصفا', '07:00 ص', 22, 21.5645, 39.1895),
('BUS-120', 'شركة الإنجاز للنقل الجامعي', 'JHK 5566', 'Toyota Coaster', 'فرع الفيصلية', 'حي المروة - جدة', 'حي المروة', '07:15 ص', 30, 21.581, 39.188)
on conflict (bus_number) do nothing;

-- No student, driver, supervisor, booking, password, or localStorage data is imported.
