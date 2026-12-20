<script lang="ts">
	import { page } from '$app/state';
	import type { PageData } from './$types';
	import type { RecipeNode } from '$lib/obj/RecipeNode.svelte';
	import { projectNodeYaml } from '$lib/obj/yamlProjection';
	import YamlEditor from '$lib/components/editor/YamlEditor.svelte';

	let { data }: { data: PageData } = $props();

	let node = $state<RecipeNode | null>(data.currentNode);

	$effect(() => {
		if (!data.demoMode) return;
		const slug = page.params.slug;
		if (!slug) return;
		let cancelled = false;
		void import('$lib/recipe-store.demo').then(async ({ demoStore }) => {
			const fetched = await demoStore.getNode(slug);
			if (!cancelled) node = fetched;
		});
		return () => {
			cancelled = true;
		};
	});

	const projected = $derived(node ? projectNodeYaml(node) : null);
</script>

<svelte:head>
	<title>YAML · {node?.name ?? 'Recipe'} · Grain of Salt</title>
</svelte:head>

<div class="mx-auto max-w-3xl px-4 py-6">
	<div class="mb-3 flex flex-wrap items-baseline justify-between gap-2">
		<h2 class="text-sm font-semibold text-stone-700">{node?.name ?? 'Recipe'} — YAML</h2>
		<p class="text-xs text-stone-400">
			Shaded values are stable IDs (read-only). Text editing is not saved yet — preview only.
		</p>
	</div>

	{#if projected}
		<YamlEditor
			yamlText={projected.yamlText}
			protectedRanges={projected.protectedRanges}
			ingredientNames={data.ingredientNames}
		/>
	{:else}
		<p class="text-sm text-stone-400">Loading…</p>
	{/if}
</div>
