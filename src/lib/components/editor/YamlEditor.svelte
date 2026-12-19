<script lang="ts">
	import type { EditorView } from '@codemirror/view';
	import type { ProtectedRange } from '$lib/obj/yamlProjection';

	interface Props {
		yamlText: string;
		protectedRanges: ProtectedRange[];
	}

	let { yamlText, protectedRanges }: Props = $props();

	let host = $state<HTMLDivElement>();

	$effect(() => {
		const text = yamlText;
		const ranges = protectedRanges;
		let view: EditorView | undefined;
		let cancelled = false;

		void (async () => {
			const [{ basicSetup }, { yaml }, { EditorState, RangeSet, StateField }, { Decoration, EditorView: EV }] =
				await Promise.all([
					import('codemirror'),
					import('@codemirror/lang-yaml'),
					import('@codemirror/state'),
					import('@codemirror/view')
				]);
			if (cancelled || !host) return;

			// Id positions must survive document edits: every keystroke elsewhere
			// shifts them. Keeping them in a StateField lets each transaction map
			// the ranges through its own changes, so the lock never goes stale.
			const idRangesField = StateField.define<readonly { from: number; to: number }[]>({
				create: () => ranges,
				update(value, tr) {
					if (!tr.docChanged) return value;
					return value.map((r) => ({ from: tr.changes.mapPos(r.from, -1), to: tr.changes.mapPos(r.to, 1) }));
				}
			});

			// Any transaction touching a locked range is canceled outright
			// (ChangeSet.filter cannot suppress zero-width inserts inside a
			// range, so partial clipping is not expressible there). The
			// straddle case keeps the protected text at the cost of dropping
			// the surrounding edit — acceptable while the surface is
			// preview-only.
			const lockIds = EditorState.transactionFilter.of((tr) => {
				const locked = tr.startState.field(idRangesField, false) ?? [];
				if (!tr.docChanged || locked.length === 0) return tr;
				let touches = false;
				tr.changes.iterChangedRanges(
					(fromA, toA) => {
						for (const r of locked) {
							if (fromA < r.to && toA > r.from) touches = true;
						}
					},
					true
				);
				return touches ? [] : tr;
			});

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
					idRangesField,
					lockIds,
					EV.decorations.of(RangeSet.of(decorations, true)),
					EV.theme({
						'&': { fontSize: '13px', background: 'transparent' },
						'.cm-protected-id': {
							color: '#a8a29e',
							background: 'rgba(120, 113, 108, 0.1)',
							borderRadius: '3px'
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
