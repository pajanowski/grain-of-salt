import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { requireUser } from '$lib/server/auth-guard';
import { getRecipeNodesByRecipeIdV2, applyNodes } from '$lib/server/bo/recipenodesbo';

/**
 * /mise/recipes/[slug]/yaml — text view of the current recipe node.
 *
 * Loads the node's own data (the chain tip matching `slug`) plus the
 * materialized ingredients of its chain (name, amount, unit), so
 * `#<ingredient-id>` refs inside direction bodies can be denoted with
 * the ingredient's name and the autocomplete can offer labeled rows.
 * Demo mode reads its nodes client-side from the demo store, so
 * the server only reports the flag (refs render raw there).
 */
export const load: PageServerLoad = async (event) => {
	// Same tag the recipe page uses, so saving from the text editor
	// refreshes both views with one invalidate().
	event.depends('app:recipe');
	await requireUser(event);
	const demoMode = event.locals.demoMode === true;
	if (demoMode)
		return { demoMode, currentNode: null, ingredients: {}, directionIds: [], directions: {} };

	const chain = await getRecipeNodesByRecipeIdV2(event.params.slug);
	if (chain.length === 0) throw error(404, 'Recipe not found');

	// The chain comes back tip → root; replay root → tip to materialize.
	const history = [...chain].reverse();
	const state = applyNodes(history);
	const ingredients = Object.fromEntries(
		state.ingredients.map((i) => [i.id, { name: i.name, amount: i.amount, unit: i.unit }])
	);
	const directionIds = state.directions.map((d) => d.id);
	// Full direction rows for the fork-targeting suggestions (Edit/Remove
	// ops prefill the body with the row's current text).
	const directions = Object.fromEntries(
		state.directions.map((d) => [d.id, { body: d.body, note: d.note ?? null }])
	);

	// The current node is the tip of the chain.
	return { demoMode, currentNode: history[history.length - 1], ingredients, directionIds, directions };
};
