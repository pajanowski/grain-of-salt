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
			const [{ basicSetup }, { yaml }, { RangeSet }, { Decoration, EditorView: EV }, { protectIdRanges }] =
				await Promise.all([
					import('codemirror'),
					import('@codemirror/lang-yaml'),
					import('@codemirror/state'),
					import('@codemirror/view'),
					import('./protectIds')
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
