import {
	autocompletion,
	startCompletion,
	type Completion,
	type CompletionContext,
	type CompletionResult,
	type CompletionSource
} from '@codemirror/autocomplete';
import { keymap, Decoration, WidgetType, EditorView, type DecorationSet } from '@codemirror/view';
import { RangeSetBuilder, StateField, type Extension } from '@codemirror/state';
import { parseDocument, isMap, isScalar, isSeq } from 'yaml';
import { parseAmount } from '$lib/parseAmount';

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

export interface DirectionOption {
	body: string;
	note: string | null;
}

/**
 * Row ids this buffer already claims: body ids of add/edit ops and
 * target_ids of edit/remove ops across BOTH change lists. Used to
 * keep fork-targeting suggestions from offering a row twice (the save
 * validator rejects duplicate row ids across non-remove ops).
 */
export function parseBufferRowUsage(text: string): Set<string> {
	const used = new Set<string>();
	try {
		const items = parseDocument(text).contents;
		if (!isMap(items)) return used;
		const collect = (value: unknown): void => {
			if (!isSeq(value)) return;
			for (const item of value.items) {
				if (!isMap(item)) continue;
				const body = item.get('body');
				const targetId = item.get('target_id');
				if (typeof targetId === 'string' && targetId.trim()) used.add(targetId.trim());
				if (isMap(body)) {
					const bodyId = body.get('id');
					if (typeof bodyId === 'string' && bodyId.trim()) used.add(bodyId.trim());
				}
			}
		};
		collect(items.get('ingredient_changes'));
		collect(items.get('direction_changes'));
	} catch {
		return used;
	}
	return used;
}

const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

class IngredientRefWidget extends WidgetType {
	constructor(readonly label: string) {
		super();
	}

	override eq(other: IngredientRefWidget): boolean {
		return other.label === this.label;
	}

	override toDOM(): HTMLElement {
		const span = document.createElement('span');
		span.className = 'cm-ingredient-ref';
		span.textContent = '`' + this.label + '`';
		span.title = 'Ingredient reference';
		return span;
	}
}

function refDecorations(docText: string, ingredients: Record<string, IngredientOption>): DecorationSet {
	const builder = new RangeSetBuilder<Decoration>();
	for (const match of docText.matchAll(UUID_RE)) {
		const ingredient = ingredients[match[0].toLowerCase()];
		if (!ingredient) continue; // unknown id: keep the raw form visible
		const start = match.index;
		builder.add(start, start + match[0].length, Decoration.replace({ widget: new IngredientRefWidget(optionLabel(ingredient)) }));
	}
	return builder.finish();
}

function ingredientCompletionSource(ingredients: () => Record<string, IngredientOption>) {
	return (context: CompletionContext): CompletionResult | null => {
		const before = context.matchBefore(/#[a-zA-Z]*/);
		if (!before || before.from === before.to) return null;
		// Rebuilt per keystroke: options include rows added in the
		// buffer since load (a fresh add-change body is a valid ref
		// target on a new node with no materialized rows yet).
		const options: Completion[] = Object.entries(ingredients()).map(([id, ingredient]) => ({
			label: optionLabel(ingredient),
			type: 'variable',
			apply: (view: EditorView, _completion: Completion, from: number, to: number) => {
				// The completion range starts just after the typed `#`; replace
				// the whole `#<filter>` with the canonical `#<id>`.
				view.dispatch({ changes: { from: from - 1, to, insert: '#' + id } });
			}
		}));
		return { from: before.from + 1, options, validFor: /^[a-zA-Z]*$/ };
	};
}

/**
 * Ingredient rows declared by `add` changes in the buffer itself:
 * `{ body.id -> { name, amount, unit } }`. Lets directions reference
 * ingredients that only exist as unsaved change ops (e.g. on a brand
 * new node, where the materialized recipe has no rows yet). Broken or
 * partial YAML yields an empty map — refs just stay raw.
 */
export function parseBufferIngredientOptions(text: string): Record<string, IngredientOption> {
	const options: Record<string, IngredientOption> = {};
	try {
		const items = parseDocument(text).contents;
		if (!isMap(items)) return options;
		const changes = items.get('ingredient_changes');
		if (!isSeq(changes)) return options;
		for (const item of changes.items) {
			if (!isMap(item)) continue;
			const body = item.get('body');
			if (!isMap(body)) continue;
			// YAMLMap.get resolves scalars to raw values (string | null |
			// undefined), so no Scalar-node checks here — just coerce.
			const raw = (key: string): string => {
				const v = body.get(key);
				return v === null || v === undefined ? '' : String(v);
			};
			const id = raw('id').trim();
			const name = raw('name').trim();
			if (!id || !name) continue;
			const parsed = parseAmount(raw('amount'));
			options[id] = { name, amount: parsed.value ?? 0, unit: raw('unit') };
		}
	} catch {
		return options;
	}
	return options;
}

/** `Eggs (3)` / `Butter (1 tbsp)` — the id never appears in the popup. */
function optionLabel(ingredient: IngredientOption): string {
	const quantity = ingredient.unit ? `${ingredient.amount} ${ingredient.unit}` : `${ingredient.amount}`;
	return `${ingredient.name} (${quantity})`;
}

export function ingredientRefs(
	ingredients: Record<string, IngredientOption>,
	extraSources: CompletionSource[] = [],
	bufferOptions?: (text: string) => Record<string, IngredientOption>
): Extension {
	// The live buffer text, kept current by the decoration field so the
	// completion source can merge in rows declared by unsaved changes.
	let currentText = '';
	const merged = (): Record<string, IngredientOption> =>
		bufferOptions && currentText ? { ...ingredients, ...bufferOptions(currentText) } : ingredients;

	const refDecorationField = StateField.define<DecorationSet>({
		create: (state) => {
			currentText = state.doc.toString();
			return refDecorations(currentText, merged());
		},
		update: (value, tr) => {
			if (!tr.docChanged) return value;
			// tr.state is the PRE-transaction state — reading it here
			// lags one keystroke behind.
			currentText = tr.newDoc.toString();
			return refDecorations(currentText, merged());
		}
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
		// One autocompletion config for the whole editor: a second
		// autocompletion({override}) anywhere else throws a config merge
		// conflict, so extra sources (the changes-list shell suggestion)
		// ride along here.
		autocompletion({
			override: [ingredientCompletionSource(merged), ...extraSources],
			activateOnTyping: true
		})
	];
}
