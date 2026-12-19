import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { requireUser } from '$lib/server/auth-guard';
import { getRecipeNodesByRecipeIdV2 } from '$lib/server/bo/recipenodesbo';

/**
 * /mise/recipes/[slug]/yaml — text view of the current recipe node.
 *
 * Loads the node's own data (the chain tip matching `slug`). Demo mode
 * reads its nodes client-side from the demo store, so the server only
 * reports the flag.
 */
export const load: PageServerLoad = async (event) => {
	await requireUser(event);
	const demoMode = event.locals.demoMode === true;
	if (demoMode) return { demoMode, currentNode: null };

	const chain = await getRecipeNodesByRecipeIdV2(event.params.slug);
	if (chain.length === 0) throw error(404, 'Recipe not found');

	// The current node is the tip of the chain.
	return { demoMode, currentNode: chain[chain.length - 1] };
};
