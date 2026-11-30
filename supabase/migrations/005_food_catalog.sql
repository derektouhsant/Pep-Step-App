-- Food catalog search.
-- Paste this whole file into the Supabase SQL editor and run it once.
-- Safe to run again: it creates anything missing and replaces the search functions.
--
-- usda_foods is USDA FoodData Central (U.S. government work, public domain):
--   Foundation Foods, SR Legacy, FNDDS, and Branded Foods.
-- off_foods is Open Food Facts (Open Database License). It stays in its own
-- table so that share-alike data is not mixed into the USDA table.
--
-- The app uses the anon key only. These policies allow read-only select.
-- Nothing here grants the service role key to the app.

create extension if not exists pg_trgm with schema extensions;

create table if not exists public.usda_foods (
  id text primary key,
  fdc_id bigint not null,
  data_type text not null,
  name text not null,
  brand text not null default '',
  barcode text not null default '',
  serving text not null,
  grams double precision,
  calories double precision not null,
  protein double precision not null,
  carbs double precision not null,
  fat double precision not null,
  fiber double precision,
  sugar double precision,
  servings jsonb not null default '[]'::jsonb,
  search_text text not null,
  constraint usda_foods_fdc_id_key unique (fdc_id)
);

create table if not exists public.off_foods (
  id text primary key,
  barcode text not null,
  name text not null,
  brand text not null default '',
  serving text not null,
  grams double precision,
  calories double precision not null,
  protein double precision not null,
  carbs double precision not null,
  fat double precision not null,
  fiber double precision,
  sugar double precision,
  servings jsonb not null default '[]'::jsonb,
  search_text text not null,
  constraint off_foods_barcode_key unique (barcode)
);

create index if not exists usda_foods_search_trgm
  on public.usda_foods using gin (search_text extensions.gin_trgm_ops);

create index if not exists off_foods_search_trgm
  on public.off_foods using gin (search_text extensions.gin_trgm_ops);

create index if not exists usda_foods_barcode_idx
  on public.usda_foods (barcode)
  where barcode <> '';

create index if not exists off_foods_barcode_idx
  on public.off_foods (barcode);

alter table public.usda_foods enable row level security;
alter table public.off_foods enable row level security;

drop policy if exists "usda_foods_select" on public.usda_foods;
create policy "usda_foods_select" on public.usda_foods
  for select to anon, authenticated
  using (true);

drop policy if exists "off_foods_select" on public.off_foods;
create policy "off_foods_select" on public.off_foods
  for select to anon, authenticated
  using (true);

revoke all on table public.usda_foods from anon, authenticated;
revoke all on table public.off_foods from anon, authenticated;
grant select on table public.usda_foods to anon, authenticated;
grant select on table public.off_foods to anon, authenticated;

comment on table public.usda_foods is
  'USDA FoodData Central (public domain). Foundation, SR Legacy, FNDDS, and branded foods.';
comment on table public.off_foods is
  'Open Food Facts (ODbL). Kept separate from usda_foods.';

create or replace function public.search_foods(q text, lim integer default 30)
returns table (
  id text,
  source text,
  name text,
  brand text,
  serving text,
  grams double precision,
  calories double precision,
  protein double precision,
  carbs double precision,
  fat double precision,
  fiber double precision,
  sugar double precision,
  servings jsonb
)
language sql
stable
security invoker
set search_path = public, extensions
as $$
  with input as (
    select left(lower(btrim(coalesce(q, ''))), 80) as query,
           least(greatest(coalesce(lim, 30), 1), 40) as n
  ),
  tokens as (
    select token
    from input
    cross join lateral regexp_split_to_table(input.query, '[^a-z0-9]+') as token
    where char_length(token) >= 2
  ),
  usable as (
    select query, n
    from input
    where char_length(query) >= 2
      and exists (select 1 from tokens)
  ),
  usda_raw as (
    select
      u.id,
      'usda'::text as source,
      u.name,
      u.brand,
      u.serving,
      u.grams,
      u.calories,
      u.protein,
      u.carbs,
      u.fat,
      u.fiber,
      u.sugar,
      u.servings,
      u.search_text
    from public.usda_foods u
    cross join usable
    where u.search_text like all (select '%' || token || '%' from tokens)
  ),
  usda as (
    select distinct on (lower(name), lower(brand))
      id, source, name, brand, serving, grams, calories, protein, carbs, fat, fiber, sugar, servings, search_text
    from usda_raw
    order by
      lower(name),
      lower(brand),
      (search_text like (select query from usable) || '%') desc,
      (serving is distinct from '100 g') desc,
      similarity(search_text, (select query from usable)) desc,
      char_length(name)
  ),
  off_raw as (
    select
      o.id,
      'off'::text as source,
      o.name,
      o.brand,
      o.serving,
      o.grams,
      o.calories,
      o.protein,
      o.carbs,
      o.fat,
      o.fiber,
      o.sugar,
      o.servings,
      o.search_text
    from public.off_foods o
    cross join usable
    where o.search_text like all (select '%' || token || '%' from tokens)
  ),
  off_hits as (
    select distinct on (lower(name), lower(brand))
      id, source, name, brand, serving, grams, calories, protein, carbs, fat, fiber, sugar, servings, search_text
    from off_raw
    order by
      lower(name),
      lower(brand),
      (search_text like (select query from usable) || '%') desc,
      (serving is distinct from '100 g') desc,
      similarity(search_text, (select query from usable)) desc,
      char_length(name)
  )
  select
    hits.id,
    hits.source,
    hits.name,
    hits.brand,
    hits.serving,
    hits.grams,
    hits.calories,
    hits.protein,
    hits.carbs,
    hits.fat,
    hits.fiber,
    hits.sugar,
    hits.servings
  from (
    select * from usda
    union all
    select * from off_hits
  ) hits
  order by
    (lower(hits.name) = (select query from usable)) desc,
    (hits.search_text like (select query from usable) || '%') desc,
    (strpos(hits.search_text, (select query from usable)) > 0) desc,
    similarity(hits.search_text, (select query from usable)) desc,
    char_length(hits.name),
    hits.name
  limit (select n from usable);
$$;

create or replace function public.lookup_food_barcode(code text)
returns table (
  id text,
  source text,
  name text,
  brand text,
  serving text,
  grams double precision,
  calories double precision,
  protein double precision,
  carbs double precision,
  fat double precision,
  fiber double precision,
  sugar double precision,
  servings jsonb
)
language sql
stable
security invoker
set search_path = public
as $$
  with norm as (
    select nullif(regexp_replace(coalesce(code, ''), '[^0-9]', '', 'g'), '') as barcode
  ),
  hits as (
    select
      o.id,
      'off'::text as source,
      o.name,
      o.brand,
      o.serving,
      o.grams,
      o.calories,
      o.protein,
      o.carbs,
      o.fat,
      o.fiber,
      o.sugar,
      o.servings,
      0 as ord
    from public.off_foods o
    cross join norm
    where char_length(norm.barcode) between 8 and 14
      and o.barcode = norm.barcode
    union all
    select
      u.id,
      'usda'::text as source,
      u.name,
      u.brand,
      u.serving,
      u.grams,
      u.calories,
      u.protein,
      u.carbs,
      u.fat,
      u.fiber,
      u.sugar,
      u.servings,
      1 as ord
    from public.usda_foods u
    cross join norm
    where char_length(norm.barcode) between 8 and 14
      and u.barcode = norm.barcode
  )
  select id, source, name, brand, serving, grams, calories, protein, carbs, fat, fiber, sugar, servings
  from hits
  order by ord
  limit 1;
$$;

revoke all on function public.search_foods(text, integer) from public;
revoke all on function public.lookup_food_barcode(text) from public;
grant execute on function public.search_foods(text, integer) to anon, authenticated;
grant execute on function public.lookup_food_barcode(text) to anon, authenticated;
