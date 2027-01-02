-- The Nosebleeds: tables for player grades, play reactions and game alerts.
-- Run once in Supabase → SQL Editor → New query → paste → Run.
-- Safe to re-run: everything is "if not exists" / "or replace".

-- ⭐ Player grades (1–10) on finished games
create table if not exists public.player_ratings (
  user_id     uuid not null references auth.users(id) on delete cascade,
  game_id     text not null,
  sport       text,
  player_name text not null,
  team        text,
  rating      numeric not null check (rating between 1 and 10),
  updated_at  timestamptz not null default now(),
  primary key (user_id, game_id, player_name)
);
alter table public.player_ratings enable row level security;
drop policy if exists "player_ratings readable" on public.player_ratings;
create policy "player_ratings readable" on public.player_ratings for select using (true);
drop policy if exists "player_ratings own insert" on public.player_ratings;
create policy "player_ratings own insert" on public.player_ratings for insert with check (auth.uid() = user_id);
drop policy if exists "player_ratings own update" on public.player_ratings;
create policy "player_ratings own update" on public.player_ratings for update using (auth.uid() = user_id);
drop policy if exists "player_ratings own delete" on public.player_ratings;
create policy "player_ratings own delete" on public.player_ratings for delete using (auth.uid() = user_id);

-- ⚡ Reactions on individual plays (one per person per play)
create table if not exists public.play_reactions (
  user_id    uuid not null references auth.users(id) on delete cascade,
  game_id    text not null,
  play_id    text not null,
  emoji      text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, game_id, play_id)
);
create index if not exists play_reactions_game on public.play_reactions (game_id);
alter table public.play_reactions enable row level security;
drop policy if exists "play_reactions readable" on public.play_reactions;
create policy "play_reactions readable" on public.play_reactions for select using (true);
drop policy if exists "play_reactions own insert" on public.play_reactions;
create policy "play_reactions own insert" on public.play_reactions for insert with check (auth.uid() = user_id);
drop policy if exists "play_reactions own update" on public.play_reactions;
create policy "play_reactions own update" on public.play_reactions for update using (auth.uid() = user_id);
drop policy if exists "play_reactions own delete" on public.play_reactions;
create policy "play_reactions own delete" on public.play_reactions for delete using (auth.uid() = user_id);

-- 🔔 Game alerts: each phone/browser that turned alerts on (private to its owner)
create table if not exists public.push_subscriptions (
  endpoint   text primary key,
  user_id    uuid not null references auth.users(id) on delete cascade,
  p256dh     text not null,
  auth       text not null,
  created_at timestamptz not null default now()
);
alter table public.push_subscriptions enable row level security;
drop policy if exists "push_subscriptions own" on public.push_subscriptions;
create policy "push_subscriptions own" on public.push_subscriptions for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 🔔 Which alerts each person already got (written only by the server's cron job)
create table if not exists public.push_log (
  user_id uuid not null,
  key     text not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, key)
);
alter table public.push_log enable row level security; -- no policies: server (service role) only

-- 👥 Friend groups: private groups with a chat, a group rating on every game,
-- and a weekly leaderboard. Joining only works through an invite code.
create table if not exists public.groups (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 1 and 40),
  emoji       text not null default '🩸',
  invite_code text not null unique default substr(md5(random()::text), 1, 8),
  created_by  uuid not null references auth.users(id) on delete cascade,
  created_at  timestamptz not null default now()
);
create table if not exists public.group_members (
  group_id  uuid not null references public.groups(id) on delete cascade,
  user_id   uuid not null references auth.users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);
create table if not exists public.group_messages (
  id         bigserial primary key,
  group_id   uuid not null references public.groups(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  body       text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index if not exists group_messages_recent on public.group_messages (group_id, created_at desc);

-- Membership check that policies can call without recursing into group_members' own policy.
create or replace function public.is_group_member(gid uuid) returns boolean
  language sql security definer stable set search_path = public as $$
  select exists (select 1 from public.group_members where group_id = gid and user_id = auth.uid());
$$;

-- Create a group (you become its first member) / join one by invite code.
create or replace function public.create_group(p_name text, p_emoji text default '🩸') returns uuid
  language plpgsql security definer set search_path = public as $$
declare gid uuid;
begin
  if auth.uid() is null then raise exception 'sign in first'; end if;
  insert into public.groups (name, emoji, created_by) values (trim(p_name), coalesce(nullif(p_emoji, ''), '🩸'), auth.uid()) returning id into gid;
  insert into public.group_members (group_id, user_id) values (gid, auth.uid());
  return gid;
end $$;
create or replace function public.join_group(p_code text) returns uuid
  language plpgsql security definer set search_path = public as $$
declare gid uuid;
begin
  if auth.uid() is null then raise exception 'sign in first'; end if;
  select id into gid from public.groups where invite_code = lower(trim(p_code));
  if gid is null then raise exception 'invite not found'; end if;
  insert into public.group_members (group_id, user_id) values (gid, auth.uid()) on conflict do nothing;
  return gid;
end $$;
grant execute on function public.create_group(text, text), public.join_group(text) to authenticated;

alter table public.groups enable row level security;
drop policy if exists "groups members read" on public.groups;
create policy "groups members read" on public.groups for select using (public.is_group_member(id));
drop policy if exists "groups creator edits" on public.groups;
create policy "groups creator edits" on public.groups for update using (auth.uid() = created_by);
drop policy if exists "groups creator deletes" on public.groups;
create policy "groups creator deletes" on public.groups for delete using (auth.uid() = created_by);

alter table public.group_members enable row level security;
drop policy if exists "group_members members read" on public.group_members;
create policy "group_members members read" on public.group_members for select using (public.is_group_member(group_id));
drop policy if exists "group_members leave" on public.group_members;
create policy "group_members leave" on public.group_members for delete using (auth.uid() = user_id);

alter table public.group_messages enable row level security;
drop policy if exists "group_messages members read" on public.group_messages;
create policy "group_messages members read" on public.group_messages for select using (public.is_group_member(group_id));
drop policy if exists "group_messages members post" on public.group_messages;
create policy "group_messages members post" on public.group_messages for insert with check (auth.uid() = user_id and public.is_group_member(group_id));
drop policy if exists "group_messages own delete" on public.group_messages;
create policy "group_messages own delete" on public.group_messages for delete using (auth.uid() = user_id);

-- Only signed-in users may create or join groups (the functions also check this themselves).
revoke execute on function public.create_group(text, text), public.join_group(text) from public, anon;
grant execute on function public.create_group(text, text), public.join_group(text) to authenticated;

-- 🎯 Picks: browsers may place or change a pick only while it is pending and
-- before its game locks, and can never write a result. Results (status, units,
-- settled_at, result_*) are written only by the server job (/api/settle).
-- created_at is refreshed on every change so the server can void a pick that
-- was made after its game really started.
create or replace function public.predictions_guard() returns trigger
  language plpgsql set search_path = public as $$
begin
  if coalesce(auth.role(), '') not in ('authenticated', 'anon') then
    return new; -- server (service role) and database admins
  end if;
  if tg_op = 'UPDATE' then
    if old.status is distinct from 'pending' then raise exception 'this pick is already settled'; end if;
    if old.locks_at is not null and now() >= old.locks_at then raise exception 'this pick is locked'; end if;
    new.user_id := old.user_id;
  end if;
  new.status := 'pending';
  new.units := null;
  new.settled_at := null;
  new.result_away := null;
  new.result_home := null;
  new.created_at := now();
  return new;
end $$;
drop trigger if exists predictions_guard on public.predictions;
create trigger predictions_guard before insert or update on public.predictions
  for each row execute function public.predictions_guard();

-- ⭐ Ratings: one row per person per game. The site looks a row up and then
-- updates or inserts it; this index makes a double insert (two tabs open, a
-- retried request) fail instead of leaving two ratings for the same game.
-- Rows with no user (old imports) are left alone.
create unique index if not exists ratings_one_per_user_game
  on public.ratings (user_id, game_id) where user_id is not null;

-- 📋 Lists: private (owner only), link (anyone with the address), public (also
-- on the owner's profile, and possibly in Discover). Every existing list stays
-- private. Run as one script, before the site version that uses it.
alter table public.lists add column if not exists visibility text not null default 'private';
alter table public.lists drop constraint if exists lists_visibility_check;
alter table public.lists add constraint lists_visibility_check check (visibility in ('private', 'link', 'public'));

-- The tables stay readable by the owner only. Everyone else sees shared lists
-- through the two functions below, so they can never be searched or counted.
drop policy if exists "view public lists" on public.lists;
drop policy if exists "view games of public lists" on public.list_games;

-- Games can only be added to your own list. Before, the row only had to carry
-- your own user id, so it could be filed under somebody else's list.
drop policy if exists "insert own list_games" on public.list_games;
create policy "insert own list_games" on public.list_games for insert with check (
  auth.uid() = user_id
  and exists (select 1 from public.lists l where l.id = list_games.list_id and l.user_id = auth.uid()));

-- One list by its exact id, for the list page. Null for a private list that is
-- not yours, the same answer as for an id that does not exist.
create or replace function public.shared_list(p_list uuid) returns json
language sql stable security definer set search_path = '' as $$
  select json_build_object(
    'list', json_build_object('id', l.id, 'user_id', l.user_id, 'name', l.name, 'icon', l.icon, 'created_at', l.created_at, 'visibility', l.visibility),
    'games', coalesce((
      select json_agg(json_build_object('id', g.id, 'game_id', g.game_id, 'away_team', g.away_team, 'home_team', g.home_team,
        'away_score', g.away_score, 'home_score', g.home_score, 'week', g.week, 'season', g.season) order by g.created_at)
      from public.list_games g where g.list_id = l.id and g.user_id = l.user_id), '[]'::json))
  from public.lists l
  where l.id = p_list and (l.visibility in ('link', 'public') or l.user_id = auth.uid());
$$;
revoke all on function public.shared_list(uuid) from public;
grant execute on function public.shared_list(uuid) to anon, authenticated;

-- Public lists with at least one game: one person's (their profile), or the
-- fullest ones from everybody, two per person at most (Discover).
create or replace function public.public_lists(p_user uuid default null)
returns table (id uuid, name text, icon text, user_id uuid, game_count bigint)
language sql stable security definer set search_path = '' as $$
  select x.id, x.name, x.icon, x.user_id, x.n from (
    select l.id, left(l.name, 80) as name, left(l.icon, 16) as icon, l.user_id, c.n, l.created_at,
      row_number() over (partition by l.user_id order by l.created_at desc) as nth
    from public.lists l
    cross join lateral (select count(*) as n from public.list_games g where g.list_id = l.id and g.user_id = l.user_id) c
    where l.visibility = 'public' and c.n > 0 and (p_user is null or l.user_id = p_user)
  ) x
  where p_user is not null or x.nth <= 2
  order by case when p_user is null then x.n end desc nulls last, x.created_at desc
  limit 20;
$$;
revoke all on function public.public_lists(uuid) from public;
grant execute on function public.public_lists(uuid) to anon, authenticated;
notify pgrst, 'reload schema';
