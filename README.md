# Milwaukee market map

A Marquette University **AI in Real Estate Lab** prototype for apartment and residential market research in the Milwaukee metro
(Milwaukee, Waukesha, Ozaukee and Washington counties), broken down by **municipality**: Shorewood, Wauwatosa, Whitefish Bay and the rest.

- **Submarkets** (`/`): a map of every city, village and town. Pick municipalities on the map, in the list, or from presets
  (North Shore, South Shore, Waukesha County – east, …). The selection is highlighted, and the panel shows its combined profile
  and a side-by-side comparison against the metro. Shade the map by any metric, switch to tracts or ZIP rents, toggle FEMA flood zones,
  or summarize a 1/2/3/5-mile radius around an address.
- **Metro dashboard** (`/dashboard`): county KPIs, Zillow rent and home value trends, permits, unemployment, HUD FMRs.
- **Chat** (`/chat`): Claude answers questions with tools over the same tables (municipality profiles, rankings, radius, tracts, Zillow trends) and cites sources.
- **Data** (`/data`): run the loaders.

Started from the Zilber market map prototype and restyled with the AI in Real Estate Lab design system (`design-system/`, `app/styles/tokens.css`, `bundle.css`).

| Piece | Stack |
|---|---|
| App | Next.js 15 (App Router), deployable on Vercel |
| Storage | Supabase (Postgres; schema in `supabase/schema.sql`) |
| Map | Mapbox GL JS |
| Chat | Claude API with tools that query Supabase |

## Data (all free and public)

| Source | Grain | Loader |
|---|---|---|
| Census ACS 5-year (36 variables → 15 metrics) | county, municipality (county subdivision), tract | `acs` |
| Census TIGERweb boundaries | municipality, tract polygons | `boundaries` |
| Zillow ZORI (rent) and ZHVI (home value) | metro, city, ZIP · monthly | `zillow` |
| Census Building Permits Survey | county, municipality · annual | `permits` |
| BLS LAUS unemployment | county, cities 25k+ · monthly | `laus` |
| HUD Fair Market Rents | county | `fmr` (needs `HUD_API_TOKEN`) |

Run them from the **Data** page in order (ACS → boundaries → the rest), or call `/api/ingest?source=…&market=mke` with header `x-ingest-secret`.
A monthly cron (`vercel.json`) refreshes Zillow, LAUS and FMR when `CRON_SECRET` is set.

Zillow cities are matched to municipalities by name; small places Zillow doesn't track show "—". Combined figures for several
municipalities use sums for counts and household-weighted averages for medians and shares (labelled in the UI).

## Setup

1. Create a Supabase project and run `supabase/schema.sql` in its SQL editor.
2. Copy `.env.example` to `.env.local` and fill it in (`INGEST_SECRET` = `select value from private.app_secrets where name = 'ingest'`).
3. `npm install && npm run dev`, open `/data`, and load the sources.

## Changing the region

- The market is a row in `markets` (state FIPS, county FIPS list, Zillow metro name, map center).
- Submarket presets, GIS overlays and report publishers live in `config/region.ts`.

## Security model

The browser uses the Supabase anon key, which can only read (RLS select policies). All writes go through `security definer`
functions that check a secret in `private.app_secrets`; the server holds it as `INGEST_SECRET`.

## Next

- Broker reports (Cushman & Wakefield, CBRE, Colliers PDFs) read by Claude into vacancy, asking rent and absorption by submarket — tables are already in the schema (`broker_reports`, `broker_metrics`).
- Listing-level asking rents and availability from the RentCast API, plus CSV upload of your own comp surveys (`rent_comps`). Apartments.com's terms don't allow scraping.
- County and city zoning/parcel GIS layers (add MapServer URLs to `GIS_OVERLAYS`).
