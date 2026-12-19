# Features

User-facing capabilities of Grain of Salt, plus one dev-tooling doc
([demo data](./demo-data.md)). Each page describes the UI and the wiring
under it. The [project overview](../overview.md) explains the underlying
DAG model; recipe semantics are pinned by [ADR 0001](../adr/0001-per-node-in-place-edits.md)
and [ADR 0002](../adr/0002-fork-as-chain-extension.md).

## User-facing

- [Authentication](./authentication.md) — OTP email sign-in, account page, sign-out
- [Recipe dashboard](./recipe-dashboard.md) — Recently changed recipes shown on the home page when no recipe is selected
- [Recipe tree](./recipe-tree.md) — Nested list of all recipes on the home page
- [Recipe creation](./recipe-creation.md) — Inline form on the home page
- [Recipe import](./recipe-import.md) — Import a recipe from a URL via JSON-LD parsing
- [Recipe view](./recipe-view.md) — `/recipes/[slug]` with materialized state and parent breadcrumbs
- [Recipe editing](./recipe-editing.md) — Add/edit/remove/reorder ingredients and directions, per-change notes, in-place save
- [Substitute change & descendant substitutes panel](./substitute-change.md) — `substitute` is syntactic sugar over `edit` (blue SUB badge); descendants' substitutes surface on the parent with a link back
- [Direction ingredient refs](./direction-ingredient-refs.md) — `#ingredient-id` references inside directions, rendered as inline chips with amount/unit
- [Autocomplete dropdown keyboard & insertion behavior](./autocomplete-dropdown-keyboard.md) — Tab/Shift+Tab navigate-only, Enter selects, picker splices `#<filter>` on select
- [Recipe history](./recipe-history.md) — Chain of nodes with color-coded diffs
- [Recipe log](./recipe-log.md) — Git-style magit-like log with SVG lane rail (no graph library) for the whole recipe tree
- [YAML editor (scaffold)](./yaml-editor.md) — Text view of the current node with stable identity fields locked; text round-trip comes later
- [Recipe node details](./recipe-node-details.md) — Per-node description and note: editable on the private page for owners, displayed (note via popout) on the public page
- [Forking](./forking.md) — Append a new node to a recipe's chain (ADR 0002)
- [Recipe management](./recipe-management.md) — Rename and delete a recipe
- [Public recipe](./public-recipe.md) — Mark a node public; read-only view at `/recipe/[id]` without auth
- [Recipe favorites](./recipe-favorites.md) — Multi-user favorites via junction table; star toggle in recipe header; dashboard favorites feed with author attribution
- [Recipe images](./recipe-images.md) — Per-version final-dish photo and per-change ingredient/direction images with fall-through replay; inline thumbnails + lightbox; edit-form Images tab with Inherit affordance
- [Demo mode](./demo-mode.md) — Client-side localStorage sandbox on demo subdomain (demo.grainofsalt.app) with zero backend dependencies and reset controls

## Development

- [Demo data](./demo-data.md) — Sample recipes populated by `scripts/seed.ts`
- [Single-user mode](./single-user-mode.md) — Zero-login local development setup using synthetic demo user session
