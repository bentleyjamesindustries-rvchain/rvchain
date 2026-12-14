-- rv-chain.com marketplace schema: profiles, listings, contact form, listing photos.
-- Safe to re-run: creates what is missing, never drops tables or data.
-- Replaces the older, looser policies on these three tables and on the
-- listing-images bucket.

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to anon, authenticated;

-- Tables -------------------------------------------------------------------

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text,
  avatar_url text,
  display_name text,
  contact_email text,
  contact_phone text,
  seller_pro boolean not null default false,
  ai_pro boolean not null default false,
  is_admin boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.marketplace_listings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('gear', 'parts')),
  title text not null check (char_length(title) between 1 and 200),
  description text not null default '' check (char_length(description) <= 10000),
  price numeric(12, 2) not null check (price >= 0),
  condition text not null default 'good'
    check (condition in ('new', 'like-new', 'good', 'fair', 'for-parts')),
  city text not null default '',
  state text not null default '',
  category text not null default 'other',
  images text[] not null default '{}',
  contact_email text,
  contact_phone text,
  featured boolean not null default false,
  status text not null default 'active' check (status in ('active', 'sold', 'deleted')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles add column if not exists ai_pro boolean not null default false;

create index if not exists marketplace_listings_status_idx
  on public.marketplace_listings (status, featured desc, created_at desc);
create index if not exists marketplace_listings_user_idx
  on public.marketplace_listings (user_id);
create index if not exists marketplace_listings_kind_idx
  on public.marketplace_listings (kind);

create table if not exists public.contact_messages (
  id uuid primary key default gen_random_uuid(),
  name text check (name is null or char_length(name) <= 200),
  email text not null check (char_length(email) between 3 and 320),
  message text not null check (char_length(message) between 3 and 5000),
  created_at timestamptz not null default now()
);

-- Helpers ------------------------------------------------------------------

create or replace function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select p.is_admin from public.profiles p where p.id = (select auth.uid())),
    false
  );
$$;
revoke all on function private.is_admin() from public;
grant execute on function private.is_admin() to anon, authenticated;

-- Profile row for every new account.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  handle text := coalesce(
    nullif(new.raw_user_meta_data ->> 'username', ''),
    nullif(new.raw_user_meta_data ->> 'user_name', ''),
    nullif(new.raw_user_meta_data ->> 'name', ''),
    split_part(coalesce(new.email, ''), '@', 1)
  );
begin
  insert into public.profiles (id, username, display_name, contact_email, avatar_url)
  values (
    new.id,
    handle,
    handle,
    lower(new.email),
    coalesce(new.raw_user_meta_data ->> 'avatar_url', new.raw_user_meta_data ->> 'picture')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Only admins may change seller_pro, ai_pro or is_admin.
create or replace function private.guard_profile_flags()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated') and not private.is_admin() then
    if tg_op = 'INSERT' then
      new.seller_pro := false;
      new.ai_pro := false;
      new.is_admin := false;
    else
      new.seller_pro := old.seller_pro;
      new.ai_pro := old.ai_pro;
      new.is_admin := old.is_admin;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists guard_profile_flags on public.profiles;
create trigger guard_profile_flags
  before insert or update on public.profiles
  for each row execute function private.guard_profile_flags();

-- Featured listings: Seller Pro owners or admins only.
create or replace function private.guard_listing_featured()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated')
     and new.featured
     and (tg_op = 'INSERT' or not old.featured)
     and not private.is_admin()
     and not coalesce(
       (select p.seller_pro from public.profiles p where p.id = new.user_id), false
     ) then
    new.featured := false;
  end if;
  return new;
end;
$$;

drop trigger if exists guard_listing_featured on public.marketplace_listings;
create trigger guard_listing_featured
  before insert or update on public.marketplace_listings
  for each row execute function private.guard_listing_featured();

-- Row level security ---------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.marketplace_listings enable row level security;
alter table public.contact_messages enable row level security;

revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- Older policies from the first setup scripts (one of them let any user make
-- themselves an admin, and the admin check recursed on profiles).
drop policy if exists "Public profiles are viewable by everyone." on public.profiles;
drop policy if exists "Users can insert their own profile." on public.profiles;
drop policy if exists "Users can update their own profile." on public.profiles;
drop policy if exists profiles_admin_update on public.profiles;
drop policy if exists profiles_select_all on public.profiles;
drop policy if exists profiles_update_own on public.profiles;
drop policy if exists listings_delete_own on public.marketplace_listings;
drop policy if exists listings_select_active on public.marketplace_listings;
drop policy if exists listings_update_own on public.marketplace_listings;
drop policy if exists contact_insert_any on public.contact_messages;
drop policy if exists listing_images_public_read on storage.objects;
drop policy if exists listing_images_auth_upload on storage.objects;
drop policy if exists listing_images_auth_update on storage.objects;
drop policy if exists listing_images_auth_delete on storage.objects;

grant select on public.profiles to anon, authenticated;
grant insert, update on public.profiles to authenticated;
grant select on public.marketplace_listings to anon, authenticated;
grant insert, update, delete on public.marketplace_listings to authenticated;
grant insert on public.contact_messages to anon, authenticated;
grant select on public.contact_messages to authenticated;

-- Profiles: you see your own; everyone sees sellers with an active listing; admins see all.
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles
  for select to anon, authenticated
  using (
    id = (select auth.uid())
    or (select private.is_admin())
    or exists (
      select 1 from public.marketplace_listings l
      where l.user_id = profiles.id and l.status = 'active'
    )
  );

drop policy if exists profiles_insert_own on public.profiles;
create policy profiles_insert_own on public.profiles
  for insert to authenticated
  with check (id = (select auth.uid()));

drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles
  for update to authenticated
  using (id = (select auth.uid()) or (select private.is_admin()))
  with check (id = (select auth.uid()) or (select private.is_admin()));

-- Listings: active ones are public; owners manage their own; admins moderate.
drop policy if exists listings_select on public.marketplace_listings;
create policy listings_select on public.marketplace_listings
  for select to anon, authenticated
  using (
    status = 'active'
    or user_id = (select auth.uid())
    or (select private.is_admin())
  );

drop policy if exists listings_insert_own on public.marketplace_listings;
create policy listings_insert_own on public.marketplace_listings
  for insert to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists listings_update on public.marketplace_listings;
create policy listings_update on public.marketplace_listings
  for update to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()))
  with check (user_id = (select auth.uid()) or (select private.is_admin()));

drop policy if exists listings_delete on public.marketplace_listings;
create policy listings_delete on public.marketplace_listings
  for delete to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));

-- Contact form: anyone can send; only admins can read.
drop policy if exists contact_insert on public.contact_messages;
create policy contact_insert on public.contact_messages
  for insert to anon, authenticated
  with check (char_length(message) between 3 and 5000);

drop policy if exists contact_select_admin on public.contact_messages;
create policy contact_select_admin on public.contact_messages
  for select to authenticated
  using ((select private.is_admin()));

-- Listing photos -----------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'listing-images', 'listing-images', true, 10485760,
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif']
)
on conflict (id) do update
  set public = true,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Public bucket: photos load by URL without a read policy. Owners can see,
-- add, replace and delete files inside their own folder (<user id>/...).
drop policy if exists listing_images_owner_select on storage.objects;
create policy listing_images_owner_select on storage.objects
  for select to authenticated
  using (bucket_id = 'listing-images' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists listing_images_owner_insert on storage.objects;
create policy listing_images_owner_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'listing-images' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists listing_images_owner_update on storage.objects;
create policy listing_images_owner_update on storage.objects
  for update to authenticated
  using (bucket_id = 'listing-images' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'listing-images' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists listing_images_owner_delete on storage.objects;
create policy listing_images_owner_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'listing-images' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- Accounts created before the profile trigger existed get a profile row.
insert into public.profiles (id, username, display_name, contact_email)
select u.id,
       split_part(coalesce(u.email, ''), '@', 1),
       split_part(coalesce(u.email, ''), '@', 1),
       lower(u.email)
from auth.users u
where not exists (select 1 from public.profiles p where p.id = u.id);
