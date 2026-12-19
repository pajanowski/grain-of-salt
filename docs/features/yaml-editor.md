# YAML editor (scaffold)

Text view of a recipe node as a projected, user-facing YAML surface — the
foundation for text-based editing. Preview-only: edits are not parsed back
into `add`/`edit`/`remove` changes yet.

- The node's data (name, description, note, node/parent ids, both change
  arrays) is serialized to snake_case YAML (`src/lib/obj/yamlProjection.ts`).
- Stable identity values (`id`, `node_id`, `parent_id`, `target_id`,
  `change_id`) are locked: a CodeMirror `transactionFilter` cancels any
  transaction touching them, including inserts, deletes and whole-line
  replaces. Range positions live in a `StateField` so they stay correct as
  the document shifts.
- Demo mode reads its nodes client-side via the demo store; the normal path
  loads the chain tip server-side.

Files:

- `src/lib/obj/yamlProjection.ts` — projection + protected-range detection
- `src/lib/components/editor/YamlEditor.svelte` — CodeMirror 6 editor, lazy-loaded
- `src/routes/mise/recipes/[slug]/yaml/` — tab page (server loader + view)
- `src/routes/mise/recipes/[slug]/+layout.svelte` — YAML tab in the recipe tab bar
