# YAML editor

Text view of a recipe node as a projected, user-facing YAML surface, with
explicit save.

- The node's data (name, description, note, node/parent ids, and both change
  arrays) is serialized to snake_case YAML (`src/lib/obj/yamlProjection.ts`).
- Stable identity values (`id`, `node_id`, `parent_id`, `target_id`,
  `change_id`) are locked: a CodeMirror `transactionFilter` cancels any
  transaction touching them, including inserts, deletes and whole-line
  replaces. Range positions live in a `StateField` so they stay correct as
  the document shifts.
- Direction bodies keep raw `#<ingredient-uuid>` refs; known refs are masked
  as `` `Name` `` by an atomic replace widget. Typing `#` opens an
  autocomplete over every ingredient of the materialized recipe (inherited
  rows included), labeled with name/amount/unit; accepting inserts the
  backing `#<id>`.
- Saving (`src/lib/obj/yamlEditorSave.ts`): the buffer is parsed, validated
  (locked scalars, change ids, per-type body rules with `parseAmount`
  fraction coercion, duplicate row ids, unknown targets) and reconciled into
  fresh change arrays — buffer order is the new replay order, deleted
  entries drop their ops, new entries get generated ids, and an add naming
  a materialized row becomes a reposition. `''` means "unset". The PUT
  endpoint re-validates shape server-side.
- Unsaved work is drafted to localStorage every 5s while dirty, restored on
  reload with a Discard affordance, and cleared on successful save.
- Top-level scalars (name/description/note) and ids are not editable in the
  text editor; the validator rejects edits and points at the recipe page.
- Demo mode reads its nodes client-side via the demo store; saving is
  hidden there.

Files:

- `src/lib/obj/yamlProjection.ts` — projection + protected-range detection
- `src/lib/obj/yamlEditorSave.ts` — parse/validate/reconcile pipeline
- `src/lib/components/editor/YamlEditor.svelte` — CodeMirror 6 editor, lazy-loaded
- `src/lib/components/editor/protectIds.ts` — locked-range extension
- `src/lib/components/editor/ingredientRefs.ts` — ref mask + autocomplete
- `src/routes/mise/recipes/[slug]/yaml/` — tab page (server loader + view)
- `src/routes/mise/recipes/[slug]/+layout.svelte` — YAML tab in the recipe tab bar
