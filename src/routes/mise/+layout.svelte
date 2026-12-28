<script lang="ts">
	import '../../app.css';
	import favicon from '$lib/assets/favicon.svg';
	import MobileFloatingButtons from '$lib/component/MobileFloatingButtons.svelte';
	import Home from '@lucide/svelte/icons/home';
	import { api, createRecipe as apiCreateRecipe, errorMessage } from '$lib/api';
	import { enhance } from '$app/forms';
	import { afterNavigate, goto, invalidateAll } from '$app/navigation';
	import { browser } from '$app/environment';
	import { isDemoMode } from '$lib/demo-init';
	import { resetDemoState } from '$lib/recipe-store.demo';

	let { data, children } = $props();
	let sidebarCollapsed = $state(false);
	let createRecipe = $state(false);
	let newRecipeName = $state('');
	let inputEl = $state<HTMLInputElement | null>(null);
	let importRecipe = $state(false);
	let importUrl = $state('');
	let importUrlInputEl = $state<HTMLInputElement | null>(null);
	let importLoading = $state(false);
	let importError = $state<string | null>(null);

	$effect(() => {
		if (createRecipe && inputEl) {
			inputEl.focus();
		}
	});

	$effect(() => {
		if (importRecipe && importUrlInputEl) {
			importUrlInputEl.focus();
		}
	});

	// On mobile, start with the sidebar collapsed so the user lands on the recipe
	// they're navigating to (not the recipe list covering it). On desktop the
	// push layout keeps the sidebar visible.
	$effect(() => {
		if (!browser) return;
		if (window.matchMedia('(max-width: 767px)').matches) {
			sidebarCollapsed = true;
		}
	});

	// On mobile, the sidebar is an overlay covering the main content. Close it
	// whenever the user navigates so the destination page (recipe, profile, etc.)
	// becomes visible without a second tap on the menu button.
	afterNavigate(({ from, to }) => {
		if (!browser) return;
		if (!from || !to) return;
		if (from.route.id === to.route.id) return;
		if (window.innerWidth < 768) {
			sidebarCollapsed = true;
		}
	});

	async function handleCreate() {
		if (!newRecipeName.trim()) return;
		try {
			const { id } = await apiCreateRecipe(newRecipeName.trim());
			newRecipeName = '';
			createRecipe = false;
			await invalidateAll();
			// Land on the new recipe's editor page.
			await goto(`/mise/recipes/${id}`);
		} catch (e) {
			alert(`Create failed: ${errorMessage(e)}`);
		}
	}

	async function handleResetDemo() {
		resetDemoState();
		await invalidateAll();
	}

	function handleKeydown(e: KeyboardEvent) {
		if (e.key === 'Enter') handleCreate();
		if (e.key === 'Escape') {
			newRecipeName = '';
			createRecipe = false;
		}
	}

	function importKeydown(e: KeyboardEvent) {
		if (e.key === 'Enter') handleImport();
		if (e.key === 'Escape') {
			importUrl = '';
			importRecipe = false;
		}
	}

	function handleImport() {
		if (!importUrl.trim()) return;
		importLoading = true;
		importError = null;

		// Step 1: client fetches the URL directly (bypasses server-side bot detection)
		// Step 2: send HTML + URL to server for parsing
		fetch(importUrl, {
			signal: AbortSignal.timeout(10_000),
			headers: {
				'User-Agent':
					'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
			}
		})
			.then((res) => {
				if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
				return res.text();
			})
			.then((html) => api.post('/mise/api/import', { url: importUrl, html }))
			.catch(() => {
				// CORS or fetch failed — fall back to server-side fetch
				return api.post('/mise/api/import', { url: importUrl });
			})
			.then(() => {
				importUrl = '';
				importError = null;
				importRecipe = false;
				invalidateAll();
			})
			.catch((e) => {
				importError = errorMessage(e);
			})
			.finally(() => {
				importLoading = false;
			});
	}
	function handleFloatingSearch() {
		if (window.location.pathname !== '/mise') {
			window.location.href = '/mise';
		} else {
			const searchInput = document.querySelector<HTMLInputElement>('.rl-search');
			searchInput?.focus();
			searchInput?.select();
		}
	}

	function handleFloatingToggleSidebar() {
		sidebarCollapsed = !sidebarCollapsed;
	}
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
</svelte:head>

<div class="flex h-screen w-screen overflow-hidden">
	<!-- Collapsed strip -->
	<!-- Collapsed strip — desktop only. On mobile, the sidebar hides entirely so
	     the floating buttons drive the toggle. -->
	{#if sidebarCollapsed}
		<div
			class="hidden md:flex h-full w-12 shrink-0 flex-col items-center border-r border-stone-200 bg-stone-100 py-4 shadow-[2px_0_8px_rgba(0,0,0,0.08)]"
		>
			<button
				class="btn-amber secondary flex h-10 w-10 items-center justify-center rounded-lg"
				onclick={() => {
					sidebarCollapsed = false;
				}}
				aria-label="Expand recipe list"
			>
				<svg
					xmlns="http://www.w3.org/2000/svg"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2"
					stroke-linecap="round"
					stroke-linejoin="round"
					class="h-6 w-6"
					aria-hidden="true"
				>
					<rect width="18" height="18" x="3" y="3" rx="2" />
					<path d="M9 3v18" />
				</svg>
			</button>

			<div class="mt-auto flex flex-col items-center gap-2">
				{#if !data.user}
					<a
						href="/auth"
						class="secondary flex h-10 w-10 items-center justify-center rounded-lg"
						aria-label="Sign in"
					>
						<svg
							xmlns="http://www.w3.org/2000/svg"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="2"
							stroke-linecap="round"
							stroke-linejoin="round"
							class="h-5 w-5"
							aria-hidden="true"
						>
							<path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
							<polyline points="10 17 15 12 10 7" />
							<line x1="15" x2="3" y1="12" y2="12" />
						</svg>
					</a>
				{/if}
			</div>
		</div>
	{/if}

	<!-- Full sidebar — always rendered so create/import forms persist across open/close. CSS handles the
	     mobile overlay vs desktop push-layout split. -->
	<aside
		class="fixed inset-y-0 left-0 z-40 flex w-full shrink-0 flex-col border-r border-stone-200 bg-stone-100 shadow-[2px_0_8px_rgba(0,0,0,0.08)] transition-transform duration-200 ease-out md:static md:z-auto md:w-64 md:translate-x-0 md:shadow-none {sidebarCollapsed
			? '-translate-x-full md:hidden'
			: 'translate-x-0'}"
		inert={sidebarCollapsed}
	>
			<!-- Sidebar header -->
			<div class="flex items-center justify-between border-b border-stone-200 px-4 py-3">
				<div class="flex items-center gap-1.5">
					<!-- Home button — app icon-style shortcut next to the title link -->
					<a
						href="/mise"
						class="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-amber-600 bg-amber-100 text-amber-800 transition-colors duration-150 hover:bg-amber-200 active:bg-amber-300"
						aria-label="Home"
					>
						<Home class="h-5 w-5" aria-hidden="true" />
					</a>
					<a href="/mise" class="font-semibold text-stone-700 hover:text-amber-800">Grain of Salt</a>
				</div>
				<button
					class="btn-amber secondary flex h-10 w-10 items-center justify-center rounded-lg"
					onclick={() => {
						sidebarCollapsed = true;
					}}
					aria-label="Collapse recipe list"
				>
					<svg
						xmlns="http://www.w3.org/2000/svg"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="2"
						stroke-linecap="round"
						stroke-linejoin="round"
						class="h-6 w-6"
						aria-hidden="true"
					>
						<line x1="4" x2="20" y1="12" y2="12" />
						<line x1="4" x2="20" y1="6" y2="6" />
						<line x1="4" x2="20" y1="18" y2="18" />
					</svg>
				</button>
			</div>

				<div class="flex flex-1 flex-col gap-3 overflow-y-auto p-4 pb-[calc(1rem+48px)] md:pb-0">
				{#if createRecipe}
					<div class="rounded-lg border border-stone-300 bg-stone-50 p-4 shadow-sm">
						<p class="mb-3 font-semibold text-stone-800">New Recipe</p>
						<div class="flex flex-col gap-3">
							<input
								bind:this={inputEl}
								bind:value={newRecipeName}
								onkeydown={handleKeydown}
								placeholder="Recipe name"
								class="text-sm"
							/>
							<div class="flex gap-2">
								<button class="btn-amber" onclick={handleCreate}>Create</button>
								<button
									class="btn-amber secondary"
									onclick={() => {
										newRecipeName = '';
										createRecipe = false;
									}}
								>
									Cancel
								</button>
							</div>
						</div>
					</div>
				{:else}
					<button class="btn-amber flex items-center gap-2" onclick={() => (createRecipe = true)}>
						<svg
							xmlns="http://www.w3.org/2000/svg"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="2"
							stroke-linecap="round"
							stroke-linejoin="round"
							class="h-4 w-4"
							aria-hidden="true"
						>
							<line x1="12" x2="12" y1="5" y2="19" />
							<line x1="5" x2="19" y1="12" y2="12" />
						</svg>
						Create Recipe
					</button>
				{/if}

				{#if importRecipe}
					<div class="rounded-lg border border-stone-300 bg-stone-50 p-4 shadow-sm">
						<p class="mb-3 font-semibold text-stone-800">Import from URL</p>
						<div class="flex flex-col gap-3">
							<input
								bind:this={importUrlInputEl}
								bind:value={importUrl}
								onkeydown={importKeydown}
								placeholder="https://example.com/recipe"
								disabled={importLoading}
								class="text-sm"
							/>
							{#if importError}
								<p class="text-xs text-red-600">{importError}</p>
							{/if}
							<div class="flex gap-2">
								<button class="btn-amber" onclick={handleImport} disabled={importLoading}>
									{importLoading ? 'Importing…' : 'Import'}
								</button>
								<button
									class="btn-amber secondary"
									disabled={importLoading}
									onclick={() => {
										importUrl = '';
										importError = null;
										importRecipe = false;
									}}
								>
									Cancel
								</button>
							</div>
						</div>
					</div>
				{:else}
					<button class="btn-amber flex items-center gap-2" onclick={() => (importRecipe = true)}>
						<svg
							xmlns="http://www.w3.org/2000/svg"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="2"
							stroke-linecap="round"
							stroke-linejoin="round"
							class="h-4 w-4"
							aria-hidden="true"
						>
							<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
							<polyline points="7 10 12 15 17 10" />
							<line x1="12" x2="12" y1="15" y2="3" />
						</svg>
						Import from URL
					</button>
				{/if}
			</div>

			<!-- Auth footer -->
			<div class="border-t border-stone-200 p-4 pb-[calc(1rem+48px)] md:pb-4">
				{#if data.demoMode || isDemoMode}
					<div class="flex flex-col gap-2">
						<div class="flex items-center justify-between">
							<span class="text-xs font-semibold text-amber-800">Demo User</span>
							<span class="text-[10px] uppercase font-bold tracking-wider bg-amber-200 text-amber-800 px-1.5 py-0.5 rounded">Demo</span>
						</div>
						<button
							data-testid="sidebar-reset-demo-button"
							class="btn-amber secondary w-full text-xs"
							onclick={handleResetDemo}
						>
							Reset Demo State
						</button>
					</div>
				{:else if data.user}
					<div class="flex flex-col gap-2">
						<span class="text-xs text-stone-500">Signed in as {data.user.email}</span>
						<a
							href="/me"
							class="btn-amber secondary flex items-center gap-2 rounded-lg px-3 py-2 text-sm"
						>
							<svg
								xmlns="http://www.w3.org/2000/svg"
								viewBox="0 0 24 24"
								fill="none"
								stroke="currentColor"
								stroke-width="2"
								stroke-linecap="round"
								stroke-linejoin="round"
								class="h-4 w-4"
								aria-hidden="true"
							>
								<circle cx="12" cy="8" r="4" />
								<path d="M6 20c0-4 2.7-6 6-6s6 2 6 6" />
							</svg>
							Profile
						</a>
						<form method="POST" action="/auth?/logout" use:enhance>
							<button type="submit" class="btn-amber secondary w-full text-sm">Sign out</button>
						</form>
					</div>
				{:else}
					<a
						href="/auth"
						class="btn-amber secondary flex items-center gap-2 rounded-lg px-3 py-2 text-sm"
					>
						<svg
							xmlns="http://www.w3.org/2000/svg"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="2"
							stroke-linecap="round"
							stroke-linejoin="round"
							class="h-4 w-4"
							aria-hidden="true"
						>
							<path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
							<polyline points="10 17 15 12 10 7" />
							<line x1="15" x2="3" y1="12" y2="12" />
						</svg>
						Sign in
					</a>
				{/if}
			</div>
		</aside>

	<!-- Main content -->
	<main class="min-w-0 flex-1 overflow-y-auto bg-white pb-[calc(1rem+48px)] md:pb-0 flex flex-col">
		{#if data.demoMode || isDemoMode}
			<div
				data-testid="demo-mode-banner"
				class="bg-amber-100 border-b border-amber-200 px-4 py-2 flex items-center justify-between text-xs text-amber-900 shrink-0"
			>
				<div class="flex items-center gap-2">
					<span class="inline-block w-2 h-2 rounded-full bg-amber-500 animate-pulse"></span>
					<span class="font-semibold uppercase tracking-wider text-[10px] bg-amber-200 px-1.5 py-0.5 rounded text-amber-800">Demo</span>
					<span class="text-amber-800">Browsing in demo mode. Edits persist in local storage.</span>
				</div>
				<button
					data-testid="reset-demo-button"
					class="btn-amber secondary text-xs px-2.5 py-1 rounded border border-amber-300 bg-white hover:bg-amber-50 font-medium transition-colors"
					onclick={handleResetDemo}
				>
					Reset Demo
				</button>
			</div>
		{/if}
		<div class="flex-1 overflow-y-auto">
			{@render children()}
		</div>
	</main>
	<style>
		/* Override global button { padding: 0.5rem } for expand/collapse — icon fills the button */
		button[aria-label='Expand recipe list'],
		button[aria-label='Collapse recipe list'] {
			padding: 0;
		}
	</style>

	<MobileFloatingButtons
		{sidebarCollapsed}
		onSearch={handleFloatingSearch}
		onToggleSidebar={handleFloatingToggleSidebar}
	/>
</div>
