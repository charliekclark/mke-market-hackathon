-- CoStar (licensed) market data: submarket snapshots, market trend tables, construction pipeline.
-- These tables are NOT readable with the public anon key: no select policy, and reads go through
-- mke.costar_data(secret), which only the server (INGEST_SECRET) can call. Do not commit CoStar figures to git.

create table if not exists mke.costar_submarkets (
  id bigint generated always as identity primary key,
  market_id text not null references mke.markets(id) on delete cascade,
  as_of date not null,
  costar_market text not null,          -- "Milwaukee - WI USA"
  submarket text not null,
  map_no int,
  buildings int,
  inventory_units numeric,
  asset_value numeric,
  vacancy_rate numeric,
  vacancy_units numeric,
  stabilized_vacancy numeric,
  asking_rent numeric,
  asking_rent_sf numeric,
  rent_growth numeric,
  effective_rent numeric,
  effective_rent_sf numeric,
  effective_rent_growth numeric,
  concession numeric,
  delivered_12mo numeric,
  under_constr_units numeric,
  under_constr_pct numeric,
  absorption_12mo numeric,
  sale_price_unit numeric,
  sales_vol_12mo numeric,
  sales_vol_growth numeric,
  cap_rate numeric,
  opex_sf_45 numeric, opex_sf_3 numeric, opex_sf_12 numeric,
  source text not null default 'CoStar',
  unique (costar_market, submarket, as_of)
);

-- Annual market tables (history + forecast) by quality slice: all | 4-5 | 3 | 1-2
create table if not exists mke.costar_trends (
  market_id text not null references mke.markets(id) on delete cascade,
  as_of date not null,
  slice text not null check (slice in ('all','4-5','3','1-2')),
  period text not null,                 -- '2014'..'2030' or 'YTD'
  year int,
  forecast boolean not null default false,
  inventory_units numeric, inventory_growth numeric, absorption numeric,
  vacancy_units numeric, vacancy_rate numeric,
  market_rent numeric, market_rent_sf numeric, rent_growth numeric,
  effective_rent numeric, effective_rent_sf numeric,
  deals numeric, sales_volume numeric, turnover numeric, avg_price_unit numeric, avg_cap_rate numeric,
  market_price_unit numeric, price_index numeric, market_cap_rate numeric,
  deliveries numeric, under_constr_units numeric,
  primary key (market_id, as_of, slice, period)
);

create table if not exists mke.costar_pipeline (
  id bigint generated always as identity primary key,
  market_id text not null references mke.markets(id) on delete cascade,
  as_of date not null,
  name text not null,
  address text,
  rating numeric,
  units int,
  stories int,
  start_date text,
  completion text,
  developer text,
  owner text,
  lat float8, lng float8,
  geocode_note text
);

alter table mke.costar_submarkets enable row level security;
alter table mke.costar_trends enable row level security;
alter table mke.costar_pipeline enable row level security;
revoke all on mke.costar_submarkets, mke.costar_trends, mke.costar_pipeline from anon, authenticated;

-- Replace one kind of CoStar data for a market + as-of date.
create or replace function mke.costar_load(p_secret text, p_kind text, p_market text, p_as_of date, p_rows jsonb)
returns int language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  perform mke.check_secret(p_secret);
  if p_kind = 'submarkets' then
    -- Upsert so a CSV export and a PDF report for the same date can each fill their columns.
    insert into mke.costar_submarkets as s (market_id, as_of, costar_market, submarket, map_no, buildings, inventory_units, asset_value, vacancy_rate,
      vacancy_units, stabilized_vacancy, asking_rent, asking_rent_sf, rent_growth, effective_rent, effective_rent_sf, effective_rent_growth, concession,
      delivered_12mo, under_constr_units, under_constr_pct, absorption_12mo, sale_price_unit, sales_vol_12mo, sales_vol_growth, cap_rate,
      opex_sf_45, opex_sf_3, opex_sf_12)
    select p_market, p_as_of, r.costar_market, r.submarket, r.map_no, r.buildings, r.inventory_units, r.asset_value, r.vacancy_rate,
      r.vacancy_units, r.stabilized_vacancy, r.asking_rent, r.asking_rent_sf, r.rent_growth, r.effective_rent, r.effective_rent_sf, r.effective_rent_growth, r.concession,
      r.delivered_12mo, r.under_constr_units, r.under_constr_pct, r.absorption_12mo, r.sale_price_unit, r.sales_vol_12mo, r.sales_vol_growth, r.cap_rate,
      r.opex_sf_45, r.opex_sf_3, r.opex_sf_12
    from jsonb_populate_recordset(null::mke.costar_submarkets, p_rows) r
    on conflict (costar_market, submarket, as_of) do update set
      map_no = coalesce(excluded.map_no, s.map_no), buildings = coalesce(excluded.buildings, s.buildings),
      inventory_units = coalesce(excluded.inventory_units, s.inventory_units), asset_value = coalesce(excluded.asset_value, s.asset_value),
      vacancy_rate = coalesce(excluded.vacancy_rate, s.vacancy_rate), vacancy_units = coalesce(excluded.vacancy_units, s.vacancy_units),
      stabilized_vacancy = coalesce(excluded.stabilized_vacancy, s.stabilized_vacancy), asking_rent = coalesce(excluded.asking_rent, s.asking_rent),
      asking_rent_sf = coalesce(excluded.asking_rent_sf, s.asking_rent_sf), rent_growth = coalesce(excluded.rent_growth, s.rent_growth),
      effective_rent = coalesce(excluded.effective_rent, s.effective_rent), effective_rent_sf = coalesce(excluded.effective_rent_sf, s.effective_rent_sf),
      effective_rent_growth = coalesce(excluded.effective_rent_growth, s.effective_rent_growth), concession = coalesce(excluded.concession, s.concession),
      delivered_12mo = coalesce(excluded.delivered_12mo, s.delivered_12mo), under_constr_units = coalesce(excluded.under_constr_units, s.under_constr_units),
      under_constr_pct = coalesce(excluded.under_constr_pct, s.under_constr_pct), absorption_12mo = coalesce(excluded.absorption_12mo, s.absorption_12mo),
      sale_price_unit = coalesce(excluded.sale_price_unit, s.sale_price_unit), sales_vol_12mo = coalesce(excluded.sales_vol_12mo, s.sales_vol_12mo),
      sales_vol_growth = coalesce(excluded.sales_vol_growth, s.sales_vol_growth), cap_rate = coalesce(excluded.cap_rate, s.cap_rate),
      opex_sf_45 = coalesce(excluded.opex_sf_45, s.opex_sf_45), opex_sf_3 = coalesce(excluded.opex_sf_3, s.opex_sf_3), opex_sf_12 = coalesce(excluded.opex_sf_12, s.opex_sf_12);
  elsif p_kind = 'trends' then
    delete from mke.costar_trends where market_id = p_market and as_of = p_as_of;
    insert into mke.costar_trends
    select (jsonb_populate_record(null::mke.costar_trends, x || jsonb_build_object('market_id', p_market, 'as_of', p_as_of))).*
    from jsonb_array_elements(p_rows) x
    on conflict do nothing;
  elsif p_kind = 'pipeline' then
    delete from mke.costar_pipeline where market_id = p_market and as_of = p_as_of;
    insert into mke.costar_pipeline (market_id, as_of, name, address, rating, units, stories, start_date, completion, developer, owner, lat, lng)
    select p_market, p_as_of, r.name, r.address, r.rating, r.units, r.stories, r.start_date, r.completion, r.developer, r.owner, r.lat, r.lng
    from jsonb_populate_recordset(null::mke.costar_pipeline, p_rows) r;
  else
    raise exception 'unknown kind %', p_kind;
  end if;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function mke.costar_set_coords(p_secret text, p_rows jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  perform mke.check_secret(p_secret);
  update mke.costar_pipeline p set lat = (r->>'lat')::float8, lng = (r->>'lng')::float8, geocode_note = r->>'note'
  from jsonb_array_elements(p_rows) r where p.id = (r->>'id')::bigint;
  get diagnostics n = row_count;
  return n;
end $$;

-- Everything the app shows, latest as-of per market, for the server only.
create or replace function mke.costar_data(p_secret text, p_market text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare d_sub date; d_tr date; d_pi date;
begin
  perform mke.check_secret(p_secret);
  select max(as_of) into d_sub from mke.costar_submarkets where market_id = p_market;
  select max(as_of) into d_tr from mke.costar_trends where market_id = p_market;
  select max(as_of) into d_pi from mke.costar_pipeline where market_id = p_market;
  return jsonb_build_object(
    'submarkets_as_of', d_sub, 'trends_as_of', d_tr, 'pipeline_as_of', d_pi,
    'submarkets', coalesce((select jsonb_agg(to_jsonb(s) order by s.costar_market, s.inventory_units desc nulls last) from mke.costar_submarkets s where s.market_id = p_market and s.as_of = d_sub), '[]'::jsonb),
    'trends', coalesce((select jsonb_agg(to_jsonb(t) order by t.slice, t.year nulls last, t.period) from mke.costar_trends t where t.market_id = p_market and t.as_of = d_tr), '[]'::jsonb),
    'pipeline', coalesce((select jsonb_agg(to_jsonb(p) order by p.units desc) from mke.costar_pipeline p where p.market_id = p_market and p.as_of = d_pi), '[]'::jsonb)
  );
end $$;

grant execute on function mke.costar_load(text, text, text, date, jsonb), mke.costar_set_coords(text, jsonb), mke.costar_data(text, text) to anon, authenticated;
