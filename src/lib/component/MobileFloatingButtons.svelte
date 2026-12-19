<script lang="ts">
	import Search from '@lucide/svelte/icons/search';
	import Menu from '@lucide/svelte/icons/menu';
	import X from '@lucide/svelte/icons/x';
	import Home from '@lucide/svelte/icons/home';

	let {
		sidebarCollapsed,
		onSearch,
		onToggleSidebar
	}: {
		sidebarCollapsed: boolean;
		onSearch: () => void;
		onToggleSidebar: () => void;
	} = $props();
</script>

<!--
	Mobile floating action bar. Fixed to the bottom center of the viewport,
	solid amber background (matches the app's .btn-amber theme), square-pill
	shape: Home | Search | menu toggle, split by dividers.
-->
<div class="fixed bottom-4 left-1/2 z-50 -translate-x-1/2 md:hidden">
	<div
		role="group"
		aria-label="Mobile actions"
		class="flex overflow-hidden rounded-xl border border-amber-600 bg-amber-300 shadow-[0_10px_15px_-3px_rgba(0,0,0,0.25),0_4px_6px_-4px_rgba(0,0,0,0.25)]"
	>
		<a
			href="/mise"
			class="flex h-12 w-14 items-center justify-center text-amber-950 transition-colors duration-150 hover:bg-amber-400 active:bg-amber-500"
			aria-label="Home"
		>
			<Home class="h-5 w-5" aria-hidden="true" />
		</a>

		<button
			type="button"
			class="flex h-12 w-14 items-center justify-center border-l border-amber-600 text-amber-950 transition-colors duration-150 hover:bg-amber-400 active:bg-amber-500"
			aria-label="Search recipes"
			onclick={onSearch}
		>
			<Search class="h-5 w-5" aria-hidden="true" />
		</button>

		<button
			type="button"
			class="flex h-12 w-14 items-center justify-center border-l border-amber-600 text-amber-950 transition-colors duration-150 hover:bg-amber-400 active:bg-amber-500"
			aria-label={sidebarCollapsed ? 'Open menu' : 'Close menu'}
			aria-expanded={!sidebarCollapsed}
			onclick={onToggleSidebar}
		>
			{#if sidebarCollapsed}
				<!-- Menu closed — show hamburger to open it -->
				<Menu class="h-5 w-5" aria-hidden="true" />
			{:else}
				<!-- Menu open — show X to close it -->
				<X class="h-5 w-5" aria-hidden="true" />
			{/if}
		</button>
	</div>
</div>
