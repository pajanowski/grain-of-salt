import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { requireUser } from '$lib/server/auth-guard';
import { getRecipeNodesByRecipeIdV2, applyNodes } from '$lib/server/bo/recipenodesbo';

/**
 * /mise/recipes/[slug]/yaml — text view of the current recipe node.
 *
 * Loads the node's own data (the chain tip matching `slug`) plus the
 * materialized ingredient names of its chain, so `#<ingredient-id>`
 * refs inside direction bodies can be denoted with the ingredient's
 * name. Demo mode reads its nodes client-side from the demo store, so
 * the server only reports the flag (refs render raw there).
 */
export const load: PageServerLoad = async (event) => {
	await requireUser(event);
	const demoMode = event.locals.demoMode === true;
	if (demoMode) return { demoMode, currentNode: null, ingredientNames: {} };

	const chain = await getRecipeNodesByRecipeIdV2(event.params.slug);
	if (chain.length === 0) throw error(404, 'Recipe not found');

	// The chain comes back tip → root; replay root → tip to materialize.
	const history = [...chain].reverse();
	const state = applyNodes(history);
	const ingredientNames = Object.fromEntries(
		state.ingredients.map((i) => [i.id, i.name])
	);

	// The current node is the tip of the chain.
	return { demoMode, currentNode: history[history.length - 1], ingredientNames };
};
