-- Milestone 1 — core identity, access control and master data (PRD 10.1).
-- Every table created here has RLS enabled in 0004_rls.sql.

create extension if not exists "pgcrypto";

-- Application profile for an auth.users row. A user without a profile row, or
-- with is_active = false, must not reach any application data (AUTH-05).
create table profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  is_active   boolean     not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table roles (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique,
  name        text not null,
  description text
);

create table permissions (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique,
  description text
);

create table user_roles (
  user_id uuid not null references profiles (id) on delete cascade,
  role_id uuid not null references roles (id) on delete cascade,
  granted_at timestamptz not null default now(),
  granted_by uuid references profiles (id),
  primary key (user_id, role_id)
);

create table role_permissions (
  role_id       uuid not null references roles (id) on delete cascade,
  permission_id uuid not null references permissions (id) on delete cascade,
  primary key (role_id, permission_id)
);

-- Canonical employee, deliberately separate from any source record (EMP-01).
create table employees (
  id                      uuid primary key default gen_random_uuid(),
  canonical_employee_code text not null unique,
  display_name            text,
  is_active               boolean     not null default true,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);

-- Source identifiers are stored as text. Employee codes and card numbers carry
-- significant leading zeros and must never be coerced to a numeric type.
create table employee_source_identifiers (
  id              uuid primary key default gen_random_uuid(),
  employee_id     uuid references employees (id) on delete set null,
  source_sheet    text not null check (source_sheet in ('CONTRACT', 'EXECUTIVE')),
  identifier_type text not null check (
    identifier_type in ('EMPLOYEE_CODE', 'CUSTOM_EMPLOYEE_NO', 'CARD_NUMBER', 'EMPLOYEE_NO', 'OLD_EMPLOYEE_NO', 'CLOCK_NO')
  ),
  identifier_value text not null,
  mapping_status  text not null default 'UNMAPPED' check (
    mapping_status in ('UNMAPPED', 'MAPPED', 'AMBIGUOUS', 'REJECTED')
  ),
  reviewed_by     uuid references profiles (id),
  reviewed_at     timestamptz,
  created_at      timestamptz not null default now(),
  unique (source_sheet, identifier_type, identifier_value)
);

-- A mapped row must point at an employee; an unmapped row must not pretend to.
alter table employee_source_identifiers
  add constraint employee_source_identifiers_mapping_consistent
  check (
    (mapping_status = 'MAPPED' and employee_id is not null)
    or (mapping_status <> 'MAPPED')
  );

create index employee_source_identifiers_employee_idx
  on employee_source_identifiers (employee_id);
create index employee_source_identifiers_review_idx
  on employee_source_identifiers (mapping_status)
  where mapping_status <> 'MAPPED';

-- Department code and department name are not interchangeable: CONTRACT LIST
-- supplies a name, the EXECUTIVES sheet supplies a code (PRD 5.6).
create table departments (
  id            uuid primary key default gen_random_uuid(),
  source_code   text,
  name          text not null,
  source_system text not null check (source_system in ('CONTRACT', 'EXECUTIVE', 'MANUAL')),
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  unique (source_system, name)
);

create table contractors (
  id         uuid primary key default gen_random_uuid(),
  name       text not null unique,
  is_active  boolean not null default true,
  created_at timestamptz not null default now()
);

-- A Door value is only a canteen once an administrator has approved the mapping
-- (PRD 5.6). Unapproved rows must stay out of canteen analytics.
create table canteen_locations (
  id                uuid primary key default gen_random_uuid(),
  source_door_value text not null unique,
  display_name      text not null,
  is_approved       boolean not null default false,
  is_active         boolean not null default true,
  approved_by       uuid references profiles (id),
  approved_at       timestamptz,
  created_at        timestamptz not null default now()
);
