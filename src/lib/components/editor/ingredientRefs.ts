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
 * id; hovering the widget reveals nothing else — the id is one keystroke
 * away via the completion source below.
 *
 * Typing a backtick auto-closes the pair, drops the caret between the
 * ticks, and opens an autocomplete over every ingredient of the
 * *materialized* recipe — including rows the current node merely
 * inherits, not just rows its own changes mention. Accepting a completion
 * replaces the typed pair with the backing `#<id>` text, which the mask
 * immediately renders as `` `Name` ``.
 */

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

function refDecorations(docText: string, names: Record<string, string>): DecorationSet {
	const builder = new RangeSetBuilder<Decoration>();
	for (const match of docText.matchAll(UUID_RE)) {
		const name = names[match[0].toLowerCase()];
		if (!name) continue; // unknown id: keep the raw form visible
		const start = match.index;
		builder.add(start, start + match[0].length, Decoration.replace({ widget: new IngredientRefWidget(name) }));
	}
	return builder.finish();
}

function ingredientCompletionSource(names: Record<string, string>) {
	const options: Completion[] = Object.entries(names).map(([id, name]) => ({
		label: name,
		detail: '#' + id,
		type: 'variable',
		apply: (view: EditorView, _completion: Completion, from: number, to: number) => {
			// The completion range starts just after the typed backtick; the
			// auto-closed partner may sit right after the cursor.
			let end = to;
			if (view.state.doc.sliceString(to, to + 1) === '`') end = to + 1;
			view.dispatch({ changes: { from: from - 1, to: end, insert: '#' + id } });
		}
	}));

	return (context: CompletionContext): CompletionResult | null => {
		const before = context.matchBefore(/`[^`\s]*/);
		if (!before) return null;
		return { from: before.from + 1, options, validFor: /^[^`\s]*$/ };
	};
}

export function ingredientRefs(names: Record<string, string>): Extension {
	if (Object.keys(names).length === 0) return [];

	const refDecorationField = StateField.define<DecorationSet>({
		create: (state) => refDecorations(state.doc.toString(), names),
		update: (value, tr) => (tr.docChanged ? refDecorations(tr.state.doc.toString(), names) : value)
	});

	const openRefCompletion = keymap.of([
		{
			key: '`',
			run: (view) => {
				const { from, to } = view.state.selection.main;
				// Auto-close: insert the pair and park the cursor between the ticks.
				view.dispatch({ changes: { from, to, insert: '``' }, selection: { anchor: from + 1 } });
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
		autocompletion({ override: [ingredientCompletionSource(names)], activateOnTyping: true })
	];
}
