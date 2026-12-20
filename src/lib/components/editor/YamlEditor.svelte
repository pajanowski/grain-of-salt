<script lang="ts">
	import type { EditorView } from '@codemirror/view';
	import type { ProtectedRange } from '$lib/obj/yamlProjection';
	import type { IngredientOption } from './ingredientRefs';

	interface Props {
		yamlText: string;
		protectedRanges: ProtectedRange[];
		/** All ingredients of the materialized recipe, by row id — drives the ref mask and autocomplete. */
		ingredients: Record<string, IngredientOption>;
		/** Fired whenever the buffer text changes (used for draft autosave + dirty tracking). */
		onDocChange?: (text: string) => void;
	}

	let { yamlText, protectedRanges, ingredients, onDocChange }: Props = $props();

	let host = $state<HTMLDivElement>();

	$effect(() => {
		const text = yamlText;
		const ranges = protectedRanges;
		const ingredientMap = ingredients;
		let view: EditorView | undefined;
		let cancelled = false;

		void (async () => {
			const [{ basicSetup }, { yaml }, { RangeSet }, { Decoration, EditorView: EV }, { protectIdRanges }, { ingredientRefs }] =
				await Promise.all([
					import('codemirror'),
					import('@codemirror/lang-yaml'),
					import('@codemirror/state'),
					import('@codemirror/view'),
					import('./protectIds'),
					import('./ingredientRefs')
				]);
			if (cancelled || !host) return;

			const decorations = ranges.map((r) =>
				Decoration.mark({
					class: 'cm-protected-id',
					attributes: { title: 'Stable identifier — read-only' }
				}).range(r.from, r.to)
			);

			view = new EV({
				doc: text,
				parent: host,
				extensions: [
					basicSetup,
					yaml(),
					EV.lineWrapping,
					protectIdRanges(ranges),
					ingredientRefs(ingredientMap),
					// Read onDocChange after the awaits: it stays untracked, so a
					// new handler identity from the parent never recreates the view.
					EV.updateListener.of((u) => {
						if (u.docChanged) onDocChange?.(u.state.doc.toString());
					}),
					EV.decorations.of(RangeSet.of(decorations, true)),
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
		})();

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
