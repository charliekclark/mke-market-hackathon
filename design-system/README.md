# AI in Real Estate Lab

The design system of the Marquette University AI in Real Estate Lab site (muvieth-ai-in-re-lab.lovable.app), run by the Vieth Institute for Real Estate Leadership. Built from the live site's computed styles: a Tailwind + shadcn/ui token set re-skinned in Marquette navy and gold.

## Character

Institutional, quiet and confident — a university research collaborative, not a startup. Navy carries the brand; gold is a signal used sparingly (one CTA, one rule, one eyebrow). A serif display face over a plain humanist sans reads as editorial and academic. Flat surfaces, hairline borders, small radii, and only one soft shadow.

## Voice

- Plain, formal, third person: "A research and industry collaborative advancing the responsible use of artificial intelligence across real estate development, investment and asset management."
- Headings are sentence case ("Partner organizations", "Portal access is by invitation"). Eyebrows are the only all-caps text.
- CTAs are short verb phrases in sentence case: "Enter the member portal", "Member sign in".
- No exclamation marks, no emoji, no hype words.

## Color

- `primary` (Marquette navy) is the brand ground: the header bar and the hero band. Text on it is `primary-foreground`.
- `gold` is for: the primary CTA (`gold` fill, `gold-foreground` label), the 3px gold rule, and eyebrow text on navy. Never gold text on the light `background`.
- Page ground is `background` (warm off-white); raised tiles are `card` with a 1px `border` and `shadow-tile`.
- Secondary copy is `muted-foreground`. Headings and body are `foreground`; tile titles and the access heading use `primary`.
- `destructive` and `success` are states only.
- Dark theme: `primary` flips to gold and grounds go deep navy. The public landing page renders light; dark tokens come from the same stylesheet (member portal).

## Type

- Display: **Libre Baskerville** 400 (Google Fonts) — H1 48px/60 (36px on mobile), H2 24px/32, tile titles 14px. Tracking −0.01em on H1/H2. Never bold.
- Text: **Source Sans 3** (Google Fonts) — body 16/24, lead 18/28 at 90% opacity on navy, buttons 600 weight at 14px (12px small), footer caption 12px.
- Eyebrow: Source Sans 3, 11px, 600, uppercase, 0.16em tracking — `muted-foreground` by default, `gold` on navy.

## Layout

- One centered column, `container-max` (1152px) with `space-5` (20px) gutters.
- Header: navy bar, `space-4` vertical padding; eyebrow "MARQUETTE UNIVERSITY" left, small gold button right.
- Hero: navy band, `space-24` (96px) vertical padding; eyebrow → H1 → `gold-rule` (96px wide, 3px gold) → lead (max ~672px) → gold CTA, stacked with `space-6`/`space-8` gaps. A skyline photo sits behind at 25% opacity.
- Sections: H2 + gold rule, a one-line muted intro, then content. Partner tiles in a 3-column grid (1 on mobile), `space-4` gaps.
- Footer: 12px `muted-foreground` caption, `space-8` vertical padding: "Marquette University Vieth Institute for Real Estate Leadership · Milwaukee, Wisconsin".

## Signature details

- **Gold rule**: `border-bottom: 3px solid var(--gold)`, 96px wide, under every H1/H2. It is the system's one ornament.
- **Tiles**: `radius-md` (4px), 1px `border`, `card` fill, `shadow-tile`; hover adds `shadow-tile-hover` (1px navy outline). Title on top in the display face, preview image below, full-bleed.
- **Buttons**: `radius-md`, 600 weight, no shadow; focus-visible shows a 1px `ring`.

## Imagery

- Hero: Milwaukee downtown office towers at dusk, cover-cropped, 25% opacity over `primary` so the band reads as navy.
- Partner tiles: screenshots of each partner's website as the preview.
- No icons are used on the landing page; no logo mark — the brand is set in type ("MARQUETTE UNIVERSITY" eyebrow + serif title).

## Not captured

The hero photo and partner screenshots were not copied into this system (they could not be downloaded here); no logo file exists on the site. Fonts are hosted Google faces, named in `type.families` only.

## Using this system

Tokens are shadcn-style semantic names (`background`, `primary`, `gold`, …) in light and dark. Components are plain HTML + CSS: link `components/bundle.css` (it imports the two Google Fonts) and use the `lab-` classes shown in each component's preview.
