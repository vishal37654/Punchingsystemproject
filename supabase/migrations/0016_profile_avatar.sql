-- A profile picture, and a safe way for someone to set their own.
--
-- Two separate problems, solved separately:
--
-- 1. WHERE the image lives. A Storage bucket, with the owner's user id as the
--    first path segment. Reads are public because the file is only ever a
--    profile picture and a signed URL per render would be a lot of ceremony
--    for one; writes are restricted to the folder named after the writer, so
--    nobody can replace anyone else's.
--
-- 2. WHO may change the pointer. profiles already has exactly two policies:
--    read your own row, and full control with users.manage. Letting people
--    update their own row would also let them set is_active, and RLS cannot
--    restrict a policy to one column. Column grants could, but they apply to
--    the `authenticated` role as a whole, which administrators also use, so
--    they would break administration.
--
--    Hence a function instead: set_my_avatar writes exactly one column of
--    exactly one row - the caller's own. That is the whole of the new
--    authority, and it is readable in ten lines.

alter table profiles add column if not exists avatar_url text;

comment on column profiles.avatar_url is
  'Public URL of the profile picture in the avatars bucket, or null. Set only '
  'through set_my_avatar(), which writes the caller''s own row and nothing else.';

create or replace function public.set_my_avatar(p_url text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  -- Only a path inside this project's avatars bucket, or a clearing null. A
  -- free-text URL column that anything may write is an open redirect and an
  -- invitation to point an <img> at someone else's server.
  if p_url is not null and p_url !~ '^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/avatars/' then
    raise exception 'avatar must be a file in the avatars bucket' using errcode = '22023';
  end if;

  update public.profiles
     set avatar_url = p_url
   where id = auth.uid();
end;
$$;

revoke all on function public.set_my_avatar(text) from public, anon;
grant execute on function public.set_my_avatar(text) to authenticated;

-- ---------------------------------------------------------------------------
-- The bucket. Created here so a fresh project is complete after one apply.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'avatars',
  'avatars',
  true,
  2097152,                                              -- 2 MB is a face, not a photograph
  array['image/png', 'image/jpeg', 'image/webp']        -- no SVG: it can carry script
)
on conflict (id) do update
  set public             = excluded.public,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists avatars_read on storage.objects;
drop policy if exists avatars_insert_own on storage.objects;
drop policy if exists avatars_update_own on storage.objects;
drop policy if exists avatars_delete_own on storage.objects;

create policy avatars_read on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'avatars');

-- The first path segment must be the writer's own user id, so one person can
-- never overwrite another's picture.
create policy avatars_insert_own on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy avatars_update_own on storage.objects
  for update to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy avatars_delete_own on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
