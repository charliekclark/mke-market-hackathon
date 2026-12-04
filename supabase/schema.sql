-- MKE Market Map: full schema. Run once in a new Supabase project (SQL editor), then copy
-- `select value from private.app_secrets where name = 'mke_ingest'` into INGEST_SECRET.

create extension if not exists pgcrypto;
create schema if not exists private;
create schema if not exists mke;
create table if not exists private.app_secrets (name text primary key, value text not null);
insert into private.app_secrets(name, value) values ('mke_ingest', encode(gen_random_bytes(24), 'hex')) on conflict do nothing;

create table mke.markets (
  id text primary key,
  name text not null,
  state_fips text not null,
  county_fips text[] not null,
  cbsa_code text,
  zillow_metro text,
  center_lng double precision not null,
  center_lat double precision not null,
  zoom double precision not null default 9,
  sort int not null default 0
);

create table mke.sites (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  brand text,
  segment text,
  address text,
  lat double precision not null,
  lng double precision not null,
  market_id text references mke.markets(id) on delete set null,
  notes text,
  created_at timestamptz not null default now()
);

-- ACS 5-year metrics + boundaries: tracts, counties and municipalities (county subdivisions)
create table mke.acs_geo (
  geoid text not null,
  level text not null check (level in ('tract','county','cousub')),
  market_id text not null references mke.markets(id) on delete cascade,
  year int not null,
  name text,
  county_fips text,
  lat double precision, lng double precision,       -- centroid, for radius queries
  population numeric, population_prior numeric,
  households numeric,
  median_age numeric,
  median_hh_income numeric,
  per_capita_income numeric,
  median_gross_rent numeric,
  median_home_value numeric,
  total_units numeric,
  vacancy_rate numeric,
  renter_share numeric,
  multifamily_share numeric,
  built_2010_plus_share numeric,
  bachelors_plus_share numeric,
  unemployment_rate numeric,
  poverty_rate numeric,
  rent_burden_share numeric,
  mean_commute_min numeric,
  geometry jsonb,
  primary key (geoid, level)
);
create index on mke.acs_geo (market_id, level);

create table mke.hud_fmr (
  market_id text not null references mke.markets(id) on delete cascade,
  county_fips text not null,
  area_name text,
  year int not null,
  efficiency numeric, br1 numeric, br2 numeric, br3 numeric, br4 numeric,
  primary key (county_fips, year)
);

-- Zillow ZORI (rent) and ZHVI (home value) by metro, city and ZIP
create table mke.zillow (
  market_id text not null references mke.markets(id) on delete cascade,
  index text not null check (index in ('zori','zhvi')),
  region_type text not null check (region_type in ('zip','city','metro')),
  region text not null,            -- ZIP, Zillow RegionID (city) or metro name
  area_geoid text,                 -- matched municipality (cities only)
  city text,
  county text,
  month date not null,
  value numeric,
  primary key (index, region_type, region, month)
);
create index on mke.zillow (market_id, index, region_type);
create index on mke.zillow (area_geoid);

create table mke.zcta_geo (
  zcta text primary key,
  market_id text not null references mke.markets(id) on delete cascade,
  geometry jsonb not null
);

-- BLS LAUS: counties and cities of 25k+
create table mke.laus (
  market_id text not null references mke.markets(id) on delete cascade,
  geoid text not null,
  level text not null check (level in ('county','cousub')),
  month date not null,
  unemployment_rate numeric,
  labor_force numeric,
  primary key (geoid, level, month)
);

-- Census Building Permits Survey: counties and municipalities, annual
create table mke.permits (
  market_id text not null references mke.markets(id) on delete cascade,
  geoid text not null,
  level text not null check (level in ('county','cousub')),
  name text,
  year int not null,
  units_total numeric, units_1 numeric, units_2_4 numeric, units_5_plus numeric,
  primary key (geoid, level, year)
);

create table mke.ingest_runs (
  id bigserial primary key,
  source text not null,
  market_id text,
  status text not null,
  rows int,
  message text,
  created_at timestamptz not null default now()
);

-- Broker / research reports (Cushman & Wakefield, CBRE, Colliers, ...) read by Claude
create table mke.broker_reports (
  id uuid primary key default gen_random_uuid(),
  publisher text not null,
  title text not null,
  market_id text references mke.markets(id) on delete set null,
  geography text,
  property_type text not null default 'multifamily',
  period text,
  period_end date,
  source_url text,
  file_name text,
  summary text,
  key_points jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create table mke.broker_metrics (
  id bigint generated always as identity primary key,
  report_id uuid not null references mke.broker_reports(id) on delete cascade,
  market_id text references mke.markets(id) on delete set null,
  submarket text,                  -- as the report names it; null = whole market
  area_geoids text[],              -- municipalities the submarket maps to
  metric text not null,
  value numeric not null,
  unit text,
  bedrooms text,
  property_class text,
  period text,
  page int,
  quote text
);
create index on mke.broker_metrics (market_id, metric);

-- Listing-level asking rents (RentCast API) and your own comp surveys (CSV)
create table mke.rent_comps (
  id bigint generated always as identity primary key,
  market_id text not null references mke.markets(id) on delete cascade,
  source text not null,            -- 'rentcast' | 'survey'
  external_id text,
  area_geoid text,
  name text,
  address text,
  city text,
  zip text,
  lat float8,
  lng float8,
  property_type text,
  bedrooms numeric,
  bathrooms numeric,
  sqft numeric,
  rent numeric,
  year_built int,
  units int,
  concessions text,
  listed_date date,
  days_on_market int,
  observed_at date not null default current_date,
  url text,
  notes text,
  unique (source, external_id)
);
create index on mke.rent_comps (market_id, area_geoid);

-- Read-only for the browser
do $$ declare t text; begin
  foreach t in array array['markets','sites','acs_geo','hud_fmr','zillow','zcta_geo','laus','permits','ingest_runs','broker_reports','broker_metrics','rent_comps'] loop
    execute format('alter table mke.%I enable row level security', t);
    execute format('create policy "read %1$s" on mke.%1$I for select using (true)', t);
  end loop;
end $$;

create or replace view mke.zillow_latest with (security_invoker = true) as
select z.market_id, z.index, z.region_type, z.region, z.area_geoid, z.city, z.county, z.month, z.value,
       (select y.value from mke.zillow y where y.index = z.index and y.region_type = z.region_type and y.region = z.region
          and y.month = (z.month - interval '12 months')::date) as value_12m_ago
from mke.zillow z
join (select index, region_type, region, max(month) m from mke.zillow group by 1,2,3) l
  on l.index = z.index and l.region_type = z.region_type and l.region = z.region and l.m = z.month;

-- Secret-gated write path (the server holds INGEST_SECRET; no service key needed)
create or replace function mke.check_secret(p_secret text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from private.app_secrets where name = 'mke_ingest' and value = p_secret) then
    raise exception 'unauthorized';
  end if;
end $$;

create or replace function mke.ingest_rows(p_secret text, p_table text, p_market text, p_rows jsonb, p_replace boolean default false, p_where text default null)
returns int language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  perform mke.check_secret(p_secret);
  if p_table not in ('hud_fmr','zillow','zcta_geo','laus','permits','rent_comps') then
    raise exception 'table not allowed';
  end if;
  if p_replace then
    if p_where is not null and p_where !~ '^[a-z_]+ = ''[a-z_]+''$' then raise exception 'bad filter'; end if;
    execute format('delete from mke.%I where market_id = $1 %s', p_table, coalesce('and ' || p_where, '')) using p_market;
  end if;
  if p_table = 'rent_comps' then
    insert into mke.rent_comps (market_id, source, external_id, area_geoid, name, address, city, zip, lat, lng, property_type, bedrooms,
      bathrooms, sqft, rent, year_built, units, concessions, listed_date, days_on_market, observed_at, url, notes)
    select market_id, source, external_id, area_geoid, name, address, city, zip, lat, lng, property_type, bedrooms,
      bathrooms, sqft, rent, year_built, units, concessions, listed_date, days_on_market, coalesce(observed_at, current_date), url, notes
    from jsonb_populate_recordset(null::mke.rent_comps, p_rows)
    on conflict (source, external_id) do update set rent = excluded.rent, observed_at = excluded.observed_at,
      concessions = excluded.concessions, days_on_market = excluded.days_on_market, area_geoid = excluded.area_geoid;
  else
    execute format('insert into mke.%1$I select * from jsonb_populate_recordset(null::mke.%1$I, $1) on conflict do nothing', p_table)
      using p_rows;
  end if;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function mke.upsert_acs(p_secret text, p_market text, p_rows jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  perform mke.check_secret(p_secret);
  insert into mke.acs_geo as a (geoid, level, market_id, year, name, county_fips, population, population_prior, households, median_age,
    median_hh_income, per_capita_income, median_gross_rent, median_home_value, total_units, vacancy_rate, renter_share, multifamily_share,
    built_2010_plus_share, bachelors_plus_share, unemployment_rate, poverty_rate, rent_burden_share, mean_commute_min)
  select geoid, level, market_id, year, name, county_fips, population, population_prior, households, median_age,
    median_hh_income, per_capita_income, median_gross_rent, median_home_value, total_units, vacancy_rate, renter_share, multifamily_share,
    built_2010_plus_share, bachelors_plus_share, unemployment_rate, poverty_rate, rent_burden_share, mean_commute_min
  from jsonb_populate_recordset(null::mke.acs_geo, p_rows)
  on conflict (geoid, level) do update set
    market_id = excluded.market_id, year = excluded.year, name = excluded.name, county_fips = excluded.county_fips,
    population = excluded.population, population_prior = coalesce(excluded.population_prior, a.population_prior),
    households = excluded.households, median_age = excluded.median_age, median_hh_income = excluded.median_hh_income,
    per_capita_income = excluded.per_capita_income, median_gross_rent = excluded.median_gross_rent,
    median_home_value = excluded.median_home_value, total_units = excluded.total_units, vacancy_rate = excluded.vacancy_rate,
    renter_share = excluded.renter_share, multifamily_share = excluded.multifamily_share,
    built_2010_plus_share = excluded.built_2010_plus_share, bachelors_plus_share = excluded.bachelors_plus_share,
    unemployment_rate = excluded.unemployment_rate, poverty_rate = excluded.poverty_rate,
    rent_burden_share = excluded.rent_burden_share, mean_commute_min = excluded.mean_commute_min;
  get diagnostics n = row_count;
  return n;
end $$;

-- Boundaries for tracts or municipalities, with centroid
create or replace function mke.set_geometry(p_secret text, p_market text, p_level text, p_year int, p_rows jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  perform mke.check_secret(p_secret);
  if p_level not in ('tract','cousub') then raise exception 'bad level'; end if;
  insert into mke.acs_geo as a (geoid, level, market_id, year, name, geometry, lat, lng)
  select r->>'geoid', p_level, p_market, p_year, r->>'name', r->'geometry', (r->>'lat')::float8, (r->>'lng')::float8
  from jsonb_array_elements(p_rows) r
  on conflict (geoid, level) do update set geometry = excluded.geometry, lat = excluded.lat, lng = excluded.lng,
    name = coalesce(a.name, excluded.name);
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function mke.log_ingest(p_secret text, p_source text, p_market text, p_status text, p_rows int, p_message text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform mke.check_secret(p_secret);
  insert into mke.ingest_runs(source, market_id, status, rows, message) values (p_source, p_market, p_status, p_rows, left(p_message, 2000));
end $$;

create or replace function mke.add_site(p_secret text, p_site jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  perform mke.check_secret(p_secret);
  insert into mke.sites(name, brand, segment, address, lat, lng, market_id, notes)
  values (p_site->>'name', p_site->>'brand', p_site->>'segment', p_site->>'address',
          (p_site->>'lat')::float8, (p_site->>'lng')::float8, nullif(p_site->>'market_id',''), p_site->>'notes')
  returning id into v;
  return v;
end $$;

create or replace function mke.delete_site(p_secret text, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform mke.check_secret(p_secret);
  delete from mke.sites where id = p_id;
end $$;

create or replace function mke.add_broker_report(p_secret text, p_report jsonb, p_metrics jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  perform mke.check_secret(p_secret);
  insert into mke.broker_reports (publisher, title, market_id, geography, property_type, period, period_end, source_url, file_name, summary, key_points)
  values (p_report->>'publisher', p_report->>'title', nullif(p_report->>'market_id',''), p_report->>'geography',
          coalesce(nullif(p_report->>'property_type',''), 'multifamily'), p_report->>'period', nullif(p_report->>'period_end','')::date,
          p_report->>'source_url', p_report->>'file_name', p_report->>'summary', coalesce(p_report->'key_points', '[]'::jsonb))
  returning id into v;
  insert into mke.broker_metrics (report_id, market_id, submarket, area_geoids, metric, value, unit, bedrooms, property_class, period, page, quote)
  select v, nullif(p_report->>'market_id',''), m.submarket, m.area_geoids, m.metric, m.value, m.unit, m.bedrooms, m.property_class,
         coalesce(m.period, p_report->>'period'), m.page, m.quote
  from jsonb_to_recordset(coalesce(p_metrics, '[]'::jsonb))
    as m(submarket text, area_geoids text[], metric text, value numeric, unit text, bedrooms text, property_class text, period text, page int, quote text)
  where m.metric is not null and m.value is not null;
  return v;
end $$;

create or replace function mke.delete_broker_report(p_secret text, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform mke.check_secret(p_secret);
  delete from mke.broker_reports where id = p_id;
end $$;

revoke all on function mke.check_secret(text) from public, anon, authenticated;

-- Seed: Milwaukee metro (Milwaukee, Waukesha, Ozaukee, Washington counties)
insert into mke.markets (id, name, state_fips, county_fips, cbsa_code, zillow_metro, center_lng, center_lat, zoom, sort) values
 ('mke', 'Milwaukee metro', '55', array['079','133','089','131'], '33340', 'Milwaukee, WI', -88.0, 43.05, 9.6, 1);

-- Access for the API roles (a custom schema gets no default grants)
grant usage on schema mke to anon, authenticated, service_role;
grant select on all tables in schema mke to anon, authenticated;
grant all on all tables in schema mke to service_role;
grant usage, select on all sequences in schema mke to service_role;
grant execute on all functions in schema mke to anon, authenticated, service_role;
revoke execute on function mke.check_secret(text) from anon, authenticated;
alter default privileges in schema mke grant select on tables to anon, authenticated;

-- Expose the schema through the Data API (same as adding "mke" under Settings → API → Exposed schemas)
alter role authenticator set pgrst.db_schemas = 'public, graphql_public, mke';
notify pgrst, 'reload config';
