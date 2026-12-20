import {
	autocompletion,
	startCompletion,
	type Completion,
	type CompletionContext,
	type CompletionResult
} from '@codemirror/autocomplete';
import { keymap, Decoration, WidgetType, EditorView, type DecorationSet } from '@codemirror/view';
import { RangeSetBuilder, StateField, type Extension } from '@codemirror/state';

/**
 * Ingredient references inside direction bodies.
 *
 * Direction bodies store raw `#<ingredient-uuid>` refs. In the editor the
 * buffer text stays that canonical `#id` form — nothing rewrites it — but
 * each known ref is masked by a replace decoration rendering the target's
 * name in backticks (`` `Eggs` ``), Scala-interpolation style, without the
 * `#`. The widget is atomic, so the caret can never sit inside the hidden
 * id.
 *
 * Typing `#` opens an autocomplete over every ingredient of the
 * *materialized* recipe — including rows the current node merely
 * inherits, not just rows its own changes mention. Options are labeled
 * with the ingredient's name, amount and unit (never the id). `#` beats
 * a backtick trigger for mobile keyboards. Accepting a completion
 * replaces the typed `#<filter>` with the backing `#<id>`, which the
 * mask immediately renders as `` `Name` ``. The filter matches leading
 * letters only — ingredient names are short, and letter-only filters
 * cannot re-trigger on the uuid text of an already-inserted ref.
 */

export interface IngredientOption {
	name: string;
	amount: number;
	unit: string;
}

const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

class IngredientRefWidget extends WidgetType {
	constructor(readonly name: string) {
		super();
	}

	override eq(other: IngredientRefWidget): boolean {
		return other.name === this.name;
	}

	override toDOM(): HTMLElement {
		const span = document.createElement('span');
		span.className = 'cm-ingredient-ref';
		span.textContent = '`' + this.name + '`';
		span.title = 'Ingredient reference';
		return span;
	}
}

function refDecorations(docText: string, ingredients: Record<string, IngredientOption>): DecorationSet {
	const builder = new RangeSetBuilder<Decoration>();
	for (const match of docText.matchAll(UUID_RE)) {
		const ingredient = ingredients[match[0].toLowerCase()];
		if (!ingredient) continue; // unknown id: keep the raw form visible
		const name = ingredient.name;
		const start = match.index;
		builder.add(start, start + match[0].length, Decoration.replace({ widget: new IngredientRefWidget(name) }));
	}
	return builder.finish();
}

function ingredientCompletionSource(ingredients: Record<string, IngredientOption>) {
	const options: Completion[] = Object.entries(ingredients).map(([id, ingredient]) => ({
		label: optionLabel(ingredient),
		type: 'variable',
		apply: (view: EditorView, _completion: Completion, from: number, to: number) => {
			// The completion range starts just after the typed `#`; replace
			// the whole `#<filter>` with the canonical `#<id>`.
			view.dispatch({ changes: { from: from - 1, to, insert: '#' + id } });
		}
	}));

	return (context: CompletionContext): CompletionResult | null => {
		const before = context.matchBefore(/#[a-zA-Z]*/);
		if (!before || before.from === before.to) return null;
		return { from: before.from + 1, options, validFor: /^[a-zA-Z]*$/ };
	};
}

/** `Eggs (3)` / `Butter (1 tbsp)` — the id never appears in the popup. */
function optionLabel(ingredient: IngredientOption): string {
	const quantity = ingredient.unit ? `${ingredient.amount} ${ingredient.unit}` : `${ingredient.amount}`;
	return `${ingredient.name} (${quantity})`;
}

export function ingredientRefs(ingredients: Record<string, IngredientOption>): Extension {
	if (Object.keys(ingredients).length === 0) return [];

	const refDecorationField = StateField.define<DecorationSet>({
		create: (state) => refDecorations(state.doc.toString(), ingredients),
		update: (value, tr) => (tr.docChanged ? refDecorations(tr.state.doc.toString(), ingredients) : value)
	});

	const openRefCompletion = keymap.of([
		{
			key: '#',
			run: (view) => {
				const { from, to } = view.state.selection.main;
				// Insert the hash normally, then pop the suggestion list open.
				view.dispatch({ changes: { from, to, insert: '#' }, selection: { anchor: from + 1 } });
				startCompletion(view);
				return true;
			}
		}
	]);

	return [
		refDecorationField,
		EditorView.decorations.from(refDecorationField),
		EditorView.atomicRanges.of((view) => view.state.field(refDecorationField)),
		openRefCompletion,
		autocompletion({ override: [ingredientCompletionSource(ingredients)], activateOnTyping: true })
	];
}
