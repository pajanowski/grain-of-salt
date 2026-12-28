<script lang="ts">
	import { StateField, RangeSet } from '@codemirror/state';
	import type { EditorView } from '@codemirror/view';
	import type { ProtectedRange } from '$lib/obj/yamlProjection';
	import type { DirectionOption, IngredientOption } from './ingredientRefs';

	interface Props {
		yamlText: string;
		/** All ingredients of the materialized recipe, by row id — drives the ref mask and autocomplete. */
		ingredients: Record<string, IngredientOption>;
		/** All directions of the materialized recipe, by row id — drives fork-targeting suggestions. */
		directions: Record<string, DirectionOption>;
		/** Fired whenever the buffer text changes (used for draft autosave + dirty tracking). */
		onDocChange?: (text: string) => void;
	}

	let { yamlText, ingredients, directions, onDocChange }: Props = $props();

	let host = $state<HTMLDivElement>();

	$effect(() => {
		const text = yamlText;
		const ingredientMap = ingredients;
		const directionMap = directions;
		let view: EditorView | undefined;
		let cancelled = false;
		// Live buffer text for query-time deps (fork-targeting suggestions
		// exclude rows this buffer already claims).
		let liveText = text;

		void (async () => {
			const [{ basicSetup }, { yaml }, { EditorView: EV }, { dynamicProtectIdRanges }, { ingredientRefs, parseBufferIngredientOptions, parseBufferRowUsage }, { changesShellSource, shellCompletionHint }, { computeProtectedIdRanges }] =
				await Promise.all([
					import('codemirror'),
					import('@codemirror/lang-yaml'),
					import('@codemirror/view'),
					import('./protectIds'),
					import('./ingredientRefs'),
					import('./changesListEnter'),
					import('$lib/obj/yamlProjection')
				]);
			if (cancelled || !host) return;

			// Id protection + the shaded mask recompute from the buffer on
			// every transaction, so ids created by edits (the shell
			// autocomplete inserts `change_id: ''`, `body.id: ''`…) lock
			// and mask the moment they exist, and `target_id` locks only
			// on `change_type: add` — the rule lives in
			// computeProtectedIdRanges.

			view = new EV({
				doc: text,
				parent: host,
				extensions: [
					basicSetup,
					yaml(),
					EV.lineWrapping,
					dynamicProtectIdRanges((text) => computeProtectedIdRanges(text)),
					// The ingredient source and the changes-list shell source
					// share ingredientRefs' single autocompletion override —
					// a second autocompletion() config would throw a merge
					// conflict.
					// Buffer options: rows declared by unsaved add changes, so
					// `#` refs work on a brand-new node whose materialized
					// recipe has no rows yet.
					ingredientRefs(ingredientMap, [changesShellSource({
						ingredients: () => ({ ...ingredientMap, ...parseBufferIngredientOptions(liveText) }),
						directions: () => directionMap,
						used: () => parseBufferRowUsage(liveText)
					})], parseBufferIngredientOptions),
					// Auto-open the shell suggestion when the caret lands on a
					// blank line inside a change list or on a `key: []` line.
					EV.updateListener.of((u) => {
						if (!u.selectionSet) return;
						shellCompletionHint(u.view);
					}),
					// Read onDocChange after the awaits: it stays untracked, so a
					// new handler identity from the parent never recreates the view.
					EV.updateListener.of((u) => {
						if (u.docChanged) {
							liveText = u.state.doc.toString();
							onDocChange?.(liveText);
						}
					}),
					EV.theme({
						'&': { fontSize: '13px', background: 'transparent' },
						'.cm-protected-id': {
							color: '#a8a29e',
							background: 'rgba(120, 113, 108, 0.1)',
							borderRadius: '3px'
						},
						'.cm-ingredient-ref': {
							color: '#92400e',
							background: 'rgba(245, 158, 11, 0.14)',
							borderRadius: '3px',
							padding: '0 1px'
						}
					})
				]
			});
		})().catch((err: unknown) =>
			console.error('YAML editor failed to initialize', err instanceof Error ? err.message : JSON.stringify(err))
		);

		return () => {
			cancelled = true;
			view?.destroy();
			view = undefined;
		};
	});
</script>

<div bind:this={host} class="overflow-hidden rounded-lg border border-stone-200 bg-white"></div>

<style>
	:global(.cm-editor.cm-focused) {
		outline: none;
	}
</style>
