import type { EditorView } from '@codemirror/view';
import { v4 as uuidv4 } from 'uuid';
import type { DirectionOption, IngredientOption } from './ingredientRefs';
import {
	startCompletion,
	type Completion,
	type CompletionContext,
	type CompletionResult,
	type CompletionSource
} from '@codemirror/autocomplete';

/**
 * Shell autocomplete for the `ingredient_changes` /
 * `direction_changes` lists: a blank line inside either list suggests
 * an `add`-change skeleton the user fills in and saves, plus — on a
 * fork — Edit/Remove ops targeting inherited rows (target_id +
 * change_type prefilled; the edit body carries the row's current
 * values).
 *
 * The shells mirror `projectChange`'s output shape exactly (same field
 * order, same `''`-for-unset convention as `mapNulls`), so saving the
 * shell parses: empty `change_id` → a new change id, empty `body.id` →
 * a new row id, empty `change_type: add` + empty `target_id` → a fresh
 * add op (see yamlEditorSave.ts). `name` / `amount` must still be
 * filled before the save validator accepts them — the shell is a
 * skeleton, not a valid op on its own.
 */

const INGREDIENT_SHELL = [
	"  - change_id: ''",
	"    change_type: add",
	"    target_id: ''",
	"    note: ''",
	'    body:',
	"      id: ''",
	"      name: ''",
	"      amount: ''",
	"      unit: ''",
	"      note: ''"
].join('\n');

const DIRECTION_SHELL = [
	"  - change_id: ''",
	"    change_type: add",
	"    target_id: ''",
	"    note: ''",
	'    body:',
	"      id: ''",
	"      body: ''"
].join('\n');

/** Offset into the shell text where the caret should land (inside the quotes of the first field to fill). */
const caretOffset = (text: string): number =>
	text.indexOf("      name: '") >= 0
		? text.indexOf("      name: '") + "      name: '".length
		: text.indexOf("      body: '") + "      body: '".length;

/**
 * The shell with fresh uuids in `change_id` and in the body's `id`
 * (distinct values — one identifies the change op, the other the row).
 * The save path treats a non-empty change_id with no matching original
 * as a new op, and keeps a non-empty body id as the new row's id — so
 * direction-body refs (`#<uuid>`) can target it immediately.
 */
function shellText(key: string): string {
	// `crypto.randomUUID` needs a secure context (https/localhost) and
	// the editor is served over plain http on the LAN — use the `uuid`
	// package like the rest of the app.
	// Only the body id gets a uuid: refs in direction bodies target it.
	// `change_id` stays empty — the save path treats an empty change_id
	// as a new change op (yamlEditorSave.ts).
	const rowId = uuidv4();
	const template = key === 'ingredient_changes' ? INGREDIENT_SHELL : DIRECTION_SHELL;
	// The 6-space indent anchors the body id — "id: ''" alone would
	// match inside "target_id: ''".
	return template.replace("\n      id: ''", `\n      id: '${rowId}'`);
}

/** A top-level mapping key at column 0. */
const isTopLevelKey = (text: string): boolean => /^[A-Za-z_][A-Za-z0-9_]*:/.test(text);

interface EnclosingList {
	key: string;
	keyLineText: string;
	keyLineFrom: number;
	keyLineTo: number;
}

/**
 * Walk up from the caret line to the nearest top-level key. If it is
 * one of the change lists, return it; any other top-level key (or
 * start of document) means the caret is not inside a changes list.
 */
function enclosingList(doc: EditorView['state']['doc'], line: { number: number }): EnclosingList | null {
	for (let n = line.number; n >= 1; n--) {
		const text = doc.line(n).text;
		if (isTopLevelKey(text)) {
			const key = text.slice(0, text.indexOf(':'));
			if (key === 'ingredient_changes' || key === 'direction_changes') {
				const lineObj = doc.line(n);
				return { key, keyLineText: text, keyLineFrom: lineObj.from, keyLineTo: lineObj.to };
			}
			return null;
		}
	}
	return null;
}

const q = (s: string): string => "'" + s.replace(/'/g, "''") + "'";

/** `edit` op targeting `rowId`, body prefilled with the row's current values. */
function editIngredientOp(rowId: string, ing: IngredientOption): string {
	return [
		"  - change_id: ''",
		'    change_type: edit',
		`    target_id: ${q(rowId)}`,
		"    note: ''",
		'    body:',
		`      id: ${q(rowId)}`,
		`      name: ${q(ing.name)}`,
		`      amount: ${ing.amount}`,
		`      unit: ${q(ing.unit)}`
	].join('\n');
}

/** `edit` op on a direction, body prefilled with its current text. */
function editDirectionOp(rowId: string, dir: DirectionOption): string {
	return [
		"  - change_id: ''",
		'    change_type: edit',
		`    target_id: ${q(rowId)}`,
		"    note: ''",
		'    body:',
		`      id: ${q(rowId)}`,
		`      body: ${q(dir.body)}`
	].join('\n');
}

/** `remove` op — no body (the save validator rejects one). */
function removeOp(rowId: string): string {
	return [
		"  - change_id: ''",
		'    change_type: remove',
		`    target_id: ${q(rowId)}`,
		"    note: ''"
	].join('\n');
}

const truncate = (s: string, max = 32): string => (s.length > max ? s.slice(0, max - 1) + '…' : s);

/**
 * Completion source for blank lines inside the change lists. Offers
 * an add-change shell first, then — on a fork — one Edit/Remove pair
 * per inherited row the buffer doesn't claim yet:
 *
 *   add ingredient change
 *   Edit Yeast          (edit op: target_id + body prefilled)
 *   Remove Yeast        (remove op: target_id only)
 *
 * Installed alongside the ingredient source inside ingredientRefs'
 * single autocompletion override; the YamlEditor also starts it when
 * the caret lands on a blank line inside either list (see
 * `blankLineShellHint`).
 */
export function changesShellSource(deps: {
	ingredients: () => Record<string, IngredientOption>;
	directions: () => Record<string, DirectionOption>;
	/** Row ids already claimed by this buffer's own ops. */
	used: () => Set<string>;
}): CompletionSource {
	const source = (context: CompletionContext): CompletionResult | null => {
		const line = context.state.doc.lineAt(context.pos);
		const enc = enclosingList(context.state.doc, line);
		if (!enc) return null;
		// Two trigger spots: a blank line inside the list, or the
		// list's own `key: []` empty-placeholder line (a shell inserted
		// BELOW the `[]` would be invalid YAML).
		const onEmptyListLine = line.from === enc.keyLineFrom && enc.keyLineText.trimEnd().endsWith('[]');
		if (!onEmptyListLine && line.text.trim().length > 0) return null;

		const isIngredientList = enc.key === 'ingredient_changes';
		// Zero-width result range (no query to filter against), but
		// applying replaces the WHOLE line (blank case) or the `[]`
		// placeholder — stray leading whitespace would corrupt the list
		// indentation otherwise.
		const insertOp = (view: EditorView, from: number, text: string): void => {
			const at = view.state.doc.lineAt(from);
			if (onEmptyListLine) {
				const bracket = at.text.indexOf('[');
				view.dispatch({
					changes: { from: at.from + bracket, to: at.to, insert: '\n' + text },
					selection: { anchor: at.from + bracket + 1 + caretOffset(text) },
					scrollIntoView: true
				});
				return;
			}
			// Blank line below the list's `key: []` placeholder: a block
			// list item after a flow `[]` is invalid YAML, so the op must
			// consume the `[]` as well. (The Enter-on-`[]`-then-suggestion
			// path.)
			const keyLine = view.state.doc.lineAt(enc.keyLineFrom);
			if (keyLine.text.trimEnd().endsWith('[]')) {
				let onlyBlankBetween = true;
				for (let n = keyLine.number + 1; n < at.number; n++) {
					if (view.state.doc.line(n).text.trim().length > 0) {
						onlyBlankBetween = false;
						break;
					}
				}
				if (onlyBlankBetween) {
					const insertAt = keyLine.from + keyLine.text.indexOf('[');
					view.dispatch({
						changes: { from: insertAt, to: at.to, insert: '\n' + text },
						selection: { anchor: insertAt + 1 + caretOffset(text) },
						scrollIntoView: true
					});
					return;
				}
			}
			view.dispatch({
				changes: { from: at.from, to: at.to, insert: text },
				selection: { anchor: at.from + caretOffset(text) },
				scrollIntoView: true
			});
		};

		const options: Completion[] = [];
		let order = 0;
		const nextOrder = (): string => String(order++).padStart(4, '0');
		options.push({
			label: isIngredientList ? 'add ingredient change' : 'add direction change',
			detail: 'insert an add-change shell',
			type: 'keyword',
			sortText: nextOrder(),
			apply: (view: EditorView, _completion: Completion, from: number) => {
				insertOp(view, from, shellText(enc.key));
			}
		});

		// Fork targeting: one Edit/Remove pair per inherited row the
		// buffer doesn't claim yet. Rows are ordered by name, and each
		// option gets a `sortText` holding its insertion index — CM's
		// default compareCompletions sorts by label, which would split
		// every Edit/Remove pair.
		const used = deps.used();
		const rows = isIngredientList
			? Object.entries(deps.ingredients())
			: Object.entries(deps.directions());
		const displayName = (row: unknown): string =>
			isIngredientList ? (row as IngredientOption).name : truncate((row as DirectionOption).body);
		const sorted = rows.sort((a, b) => displayName(a[1]).localeCompare(displayName(b[1])));
		for (const [rowId, row] of sorted) {
			if (used.has(rowId)) continue;
			if (isIngredientList) {
				const ing = row as IngredientOption;
				options.push({
					label: `Edit ${ing.name}`,
					detail: 'edit this inherited ingredient',
					type: 'keyword',
					sortText: nextOrder(),
					apply: (view: EditorView, _completion: Completion, from: number) => {
						insertOp(view, from, editIngredientOp(rowId, ing));
					}
				});
				options.push({
					label: `Remove ${ing.name}`,
					detail: 'remove this inherited ingredient',
					type: 'keyword',
					sortText: nextOrder(),
					apply: (view: EditorView, _completion: Completion, from: number) => {
						insertOp(view, from, removeOp(rowId));
					}
				});
			} else {
				const dir = row as DirectionOption;
				// Direction bodies may carry #<rowId> refs — show the
				// referenced ingredient's name in the label, like the mask.
				const ingNames = deps.ingredients();
				const pretty = dir.body.replace(/#([0-9a-f-]{8}-[0-9a-f-]{4}-[0-9a-f-]{4}-[0-9a-f-]{4}-[0-9a-f-]{12})/g, (m, id: string) =>
					ingNames[id] ? ingNames[id].name : m
				);
				const label = truncate(pretty);
				options.push({
					label: `Edit ${label}`,
					detail: 'edit this inherited direction',
					type: 'keyword',
					sortText: nextOrder(),
					apply: (view: EditorView, _completion: Completion, from: number) => {
						insertOp(view, from, editDirectionOp(rowId, dir));
					}
				});
				options.push({
					label: `Remove ${label}`,
					detail: 'remove this inherited direction',
					type: 'keyword',
					sortText: nextOrder(),
					apply: (view: EditorView, _completion: Completion, from: number) => {
						insertOp(view, from, removeOp(rowId));
					}
				});
			}
		}
		return { from: context.pos, options };
	};
	return source;
}

/**
 * Opens the shell suggestion when the caret lands on a blank line
 * inside a change list, or on a `key: []` empty-placeholder line.
 * Safe to call on every selection change: it no-ops elsewhere.
 */
export function shellCompletionHint(view: EditorView): void {
	const pos = view.state.selection.main.head;
	const line = view.state.doc.lineAt(pos);
	const enc = enclosingList(view.state.doc, line);
	if (!enc) return;
	const onEmptyListLine = line.from === enc.keyLineFrom && enc.keyLineText.trimEnd().endsWith('[]');
	if (!onEmptyListLine && line.text.trim().length > 0) return;
	// Defer: startCompletion inside the update listener that reported the
	// selection change would run mid-update.
	setTimeout(() => startCompletion(view), 50);
}

