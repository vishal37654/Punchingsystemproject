-- Branding that the sign-in screen needs before anyone has signed in.
--
-- The logo and the sign-in photograph live in apps/web/public/brand/, which is
-- gitignored: the artwork belongs to the customer, not to this repository. That
-- works on a machine where someone has placed the files, and silently does not
-- work on a deploy built from a clean checkout. This table carries the image
-- instead, so a deploy has it the moment the database does.
--
-- The image is stored as a data URL (data:image/jpeg;base64,...) in one text
-- column of one row. Not Storage: a Storage upload needs the service-role key,
-- which must never be anywhere near this repository's tooling, and the whole
-- point is that `node automation/db-apply.mjs --set-login-image <file>` can put
-- it there over the same Postgres connection every other migration uses.
--
-- DELIBERATE EXCEPTION TO "anon is refused every table".
-- This one row is readable by anon, because the screen that needs it is the
-- screen you see before you have an identity. What it holds is a picture of a
-- building and nothing else - no employee data, no counts, no identifiers. anon
-- may read it and may not write it; writing needs settings.manage.

create table if not exists public.app_branding (
  -- One row, enforced by the type: `true` is the only value the key accepts.
  id           boolean primary key default true check (id),
  login_image  text,
  updated_at   timestamptz not null default now(),
  updated_by   uuid references auth.users (id)
);

comment on table public.app_branding is
  'Brand artwork needed before sign-in. One row. Readable by anon by design; '
  'writable only with settings.manage. Holds no personal data.';
comment on column public.app_branding.login_image is
  'A data URL for the sign-in panel photograph, or null for the gradient alone.';

alter table public.app_branding enable row level security;

drop policy if exists app_branding_read on public.app_branding;
create policy app_branding_read on public.app_branding
  for select to anon, authenticated
  using (true);

drop policy if exists app_branding_update on public.app_branding;
create policy app_branding_update on public.app_branding
  for update to authenticated
  using (app.has_permission('settings.manage'))
  with check (app.has_permission('settings.manage'));

-- No insert and no delete policy at all: the single row is created here, and
-- nothing in the browser may add a second one or remove this one.
revoke all on public.app_branding from public, anon, authenticated;
grant select on public.app_branding to anon, authenticated;
grant update (login_image, updated_at, updated_by) on public.app_branding to authenticated;

insert into public.app_branding (id) values (true) on conflict (id) do nothing;
