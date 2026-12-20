<script lang="ts">
	import { page } from '$app/state';
	import { invalidate } from '$app/navigation';
	import type { PageData } from './$types';
	import type { RecipeNode } from '$lib/obj/RecipeNode.svelte';
	import { projectNodeYaml } from '$lib/obj/yamlProjection';
	import { parseAndValidateEditorYaml } from '$lib/obj/yamlEditorSave';
	import YamlEditor from '$lib/components/editor/YamlEditor.svelte';
	import Spinner from '$lib/component/Spinner.svelte';

	let { data }: { data: PageData } = $props();

	let node = $state<RecipeNode | null>(data.currentNode);

	// Server data is authoritative: after a save invalidates the load, pick
	// up the fresh node (demo mode's node comes from the demo store instead).
	$effect(() => {
		if (data.demoMode) return;
		node = data.currentNode;
	});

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

	// --- Editor buffer state -------------------------------------------------
	// `bufferText` is what the editor displays; it only changes when the
	// projection changes (initial load, draft restore, discard, successful
	// save). `editorText` mirrors the live buffer for dirty tracking, draft
	// autosave and save — feeding it back into the editor would recreate
	// the CodeMirror view on every keystroke.
	let bufferText = $state('');
	let editorText = $state('');
	let syncFromProjection = $state(true);
	let draftRestored = $state(false);
	let saving = $state(false);
	let saveErrors = $state<string[] | null>(null);
	let savedFlash = $state(false);
	let flashTimer: ReturnType<typeof setTimeout> | null = null;

	const draftKey = $derived('yaml-draft:' + (page.params.slug ?? ''));

	$effect(() => {
		const text = projected?.yamlText;
		if (text === undefined || !syncFromProjection) return;
		const draft = data.demoMode ? null : localStorage.getItem(draftKey);
		if (draft && draft !== text) {
			// Unsaved work from a previous visit wins over the projection.
			bufferText = draft;
			editorText = draft;
			draftRestored = true;
		} else {
			bufferText = text;
			editorText = text;
		}
		syncFromProjection = false;
	});

	// Draft autosave: every 5s while the buffer differs from the projection.
	$effect(() => {
		if (data.demoMode) return;
		const interval = setInterval(() => {
			if (!syncFromProjection && editorText !== '' && editorText !== (projected?.yamlText ?? '')) {
				localStorage.setItem(draftKey, editorText);
			}
		}, 5000);
		return () => clearInterval(interval);
	});

	function discardDraft(): void {
		localStorage.removeItem(draftKey);
		draftRestored = false;
		syncFromProjection = true;
	}

	async function saveEditor(): Promise<void> {
		if (!node || saving || data.demoMode) return;
		saving = true;
		saveErrors = null;
		savedFlash = false;

		const result = parseAndValidateEditorYaml(editorText, {
			node,
			ingredientRowIds: new Set(Object.keys(data.ingredients)),
			directionRowIds: new Set(data.directionIds)
		});
		if (!result.ok) {
			saveErrors = result.errors;
			saving = false;
			return;
		}

		try {
			const res = await fetch(`/mise/api/recipe-node/${node.id}`, {
				method: 'PUT',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					nodeId: node.id,
					ingredientChanges: result.ingredientChanges,
					directionChanges: result.directionChanges
				})
			});
			if (!res.ok) {
				saveErrors = [(await res.text()) || `Save failed (${res.status})`];
				saving = false;
				return;
			}
			localStorage.removeItem(draftKey);
			await invalidate('app:recipe');
			// Flag AFTER the invalidate: setting it earlier lets the sync
			// effect consume it against the stale projection.
			syncFromProjection = true;
			savedFlash = true;
			if (flashTimer) clearTimeout(flashTimer);
			flashTimer = setTimeout(() => (savedFlash = false), 2500);
		} catch {
			saveErrors = ['Network error — is the server running?'];
		}
		saving = false;
	}
</script>

<svelte:head>
	<title>YAML · {node?.name ?? 'Recipe'} · Grain of Salt</title>
</svelte:head>

<div class="mx-auto max-w-3xl px-4 py-6">
	<div class="mb-3 flex flex-wrap items-center justify-between gap-2">
		<h2 class="text-sm font-semibold text-stone-700">{node?.name ?? 'Recipe'} — YAML</h2>
		<p class="text-xs text-stone-400">Shaded values are stable IDs (read-only).</p>
	</div>

	{#if !data.demoMode}
		<div class="mb-3 flex flex-wrap items-center gap-3">
			<button
				type="button"
				class="flex items-center gap-2 rounded bg-sky-700 px-4 py-2 text-sm text-white hover:bg-sky-600 disabled:cursor-not-allowed disabled:opacity-60"
				onclick={saveEditor}
				disabled={saving || !projected || editorText === '' || (!draftRestored && editorText === (projected?.yamlText ?? ''))}
			>
				{#if saving}
					<Spinner />
					Saving…
				{:else}
					Save changes
				{/if}
			</button>
			{#if draftRestored}
				<span class="text-xs text-stone-500">
					Restored an unsaved draft from this browser.
					<button type="button" class="underline hover:text-stone-700" onclick={discardDraft}>
						Discard
					</button>
				</span>
			{/if}
			{#if savedFlash}
				<span class="text-xs text-green-600">Saved.</span>
			{/if}
		</div>
	{/if}

	{#if saveErrors}
		<div class="mb-3 rounded border border-red-300 bg-red-50 p-3">
			<p class="mb-1 text-sm font-semibold text-red-700">Not saved — fix these:</p>
			<ul class="list-disc pl-5 text-sm text-red-700">
				{#each saveErrors as error}
					<li>{error}</li>
				{/each}
			</ul>
		</div>
	{/if}

	{#if projected}
		<YamlEditor
			yamlText={bufferText}
			protectedRanges={projected.protectedRanges}
			ingredients={data.ingredients}
			onDocChange={(text) => (editorText = text)}
		/>
	{:else}
		<p class="text-sm text-stone-400">Loading…</p>
	{/if}
</div>
