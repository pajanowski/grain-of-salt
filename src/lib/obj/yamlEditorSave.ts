import { parse } from 'yaml';
import { v4 as uuidv4 } from 'uuid';
import { parseAmount } from '../parseAmount';
import type { Ingredient, Direction } from './Recipe.svelte';
import type {
	IngredientChange,
	DirectionChange,
	Change,
	ChangeType
} from './RecipeNode.svelte';
import type { RecipeNode } from './RecipeNode.svelte';

/**
 * Text-editor save pipeline: parse the buffer YAML, validate it against
 * the node's real shape, and reconcile it into fresh change arrays for
 * PUT /api/recipe-node/[nodeId] (which re-validates shape server-side —
 * the client here adds the semantic checks the server cannot do:
 * locked-field integrity, duplicate row ids, and unknown targets).
 *
 * Buffer-is-source-of-truth rules:
 * - Array order is the new replay order.
 * - Entries whose `change_id` matches one of the node's current ops are
 *   edits of those ops. Locked fields (change_id, target_id, body.id)
 *   are taken from the original whenever the buffer shows the unset ''
 *   or the same value; changing them in the buffer is a validation error.
 * - Entries with an empty `change_id` are NEW ops: ids are generated; an
 *   `add` whose body.id names a materialized row becomes a reposition
 *   (targetId = that row), mirroring the change model.
 * - Ops missing from the buffer are removed (the row falls back to its
 *   ancestor's state, per the replay contract).
 * - `''` means "unset": note '' → null, imagePaths '' → null, target_id
 *   '' → null.
 */

const CHANGE_TYPES: Record<string, true> = { add: true, edit: true, remove: true, substitute: true };

function isChangeType(value: unknown): value is ChangeType {
	return typeof value === 'string' && CHANGE_TYPES[value];
}

export type EditorSaveResult =
	| { ok: true; ingredientChanges: IngredientChange[]; directionChanges: DirectionChange[] }
	| { ok: false; errors: string[] };

export interface ValidationContext {
	node: RecipeNode;
	/** Materialized ingredient row ids of the whole chain (edit/reposition targets). */
	ingredientRowIds: Set<string>;
	/** Materialized direction row ids of the whole chain. */
	directionRowIds: Set<string>;
}

export function parseAndValidateEditorYaml(
	yamlText: string,
	ctx: ValidationContext
): EditorSaveResult {
	const errors: string[] = [];

	let doc: unknown;
	try {
		doc = parse(yamlText);
	} catch (err) {
		return { ok: false, errors: ['YAML parse error: ' + (err as Error).message] };
	}
	if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
		return { ok: false, errors: ['The document must be a YAML mapping.'] };
	}
	const root = doc as Record<string, unknown>;

	checkLockedScalars(root, ctx.node, errors);

	if (!('ingredient_changes' in root)) errors.push('`ingredient_changes` is missing — it is required.');
	if (!('direction_changes' in root)) errors.push('`direction_changes` is missing — it is required.');
	if (errors.length > 0) return { ok: false, errors };

	const ingredientChanges = validateChangeArray<Ingredient>(
		root.ingredient_changes,
		'ingredient_changes',
		ctx.node.ingredientChanges,
		ctx,
		errors,
		projectIngredientBody
	);
	const directionChanges = validateChangeArray<Direction>(
		root.direction_changes,
		'direction_changes',
		ctx.node.directionChanges,
		ctx,
		errors,
		projectDirectionBody
	);

	if (errors.length > 0) return { ok: false, errors };
	return { ok: true, ingredientChanges, directionChanges };
}

/** name/description/note are editable through the recipe UI; ids are locked. */
function checkLockedScalars(root: Record<string, unknown>, node: RecipeNode, errors: string[]): void {
	const expect = (key: string, current: string | null): void => {
		const shown = root[key];
		const value = shown === '' ? null : shown;
		if (value !== current) {
			errors.push(
				`\`${key}\` cannot be changed in the text editor — revert it to its original value (edit it on the recipe page instead).`
			);
		}
	};
	expect('name', node.name);
	expect('description', node.description);
	expect('note', node.note);
	expect('node_id', node.id);
	expect('parent_id', node.parentId);
	expect('author', node.author);
	expect('source', node.source);
}

type BodyProjector<T extends { id: string }> = (
	body: Record<string, unknown>,
	label: string,
	errors: string[]
) => Omit<T, 'id'> | null;

function validateChangeArray<T extends { id: string }>(
	raw: unknown,
	field: string,
	source: Change<T>[],
	ctx: ValidationContext,
	errors: string[],
	projectBody: BodyProjector<T>
): Change<T>[] {
	if (!Array.isArray(raw)) {
		errors.push(`\`${field}\` must be a list.`);
		return [];
	}

	const originalById = new Map(source.map((c) => [c.id, c]));
	const rowIdsInScope = field === 'ingredient_changes' ? ctx.ingredientRowIds : ctx.directionRowIds;

	const seenChangeIds = new Set<string>();
	const seenRowIds = new Set<string>();
	const built: Change<T>[] = [];

	raw.forEach((entry, index) => {
		const label = `${field}[${index}]`;
		if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
			errors.push(`${label} must be a mapping.`);
			return;
		}
		const op = entry as Record<string, unknown>;

		// change_id: matches an existing op → edit of that op; empty → new op.
		const changeId = normalizeId(op.change_id);
		if (changeId) {
			if (seenChangeIds.has(changeId)) {
				errors.push(`${label}.change_id is duplicated — every change needs its own id.`);
				return;
			}
			if (!originalById.has(changeId)) {
				errors.push(
					`${label}.change_id does not belong to this node — revert it to the original id, or empty it to create a new change.`
				);
				return;
			}
			seenChangeIds.add(changeId);
		}
		const original = changeId ? originalById.get(changeId) : undefined;

		const changeType = op.change_type;
		if (!isChangeType(changeType)) {
			errors.push(`${label}.change_type must be one of: add, edit, remove, substitute.`);
			return;
		}

		const note = readOptionalText(op.note, `${label}.note`, errors);
		if (note === undefined) return;

		// target_id is locked on existing ops — the original value wins (the
		// buffer can only show it or the unset ''). New ops may specify one,
		// which must reference a real row of this recipe.
		let targetId: string | null = original ? (original.targetId ?? null) : normalizeId(op.target_id);
		if (!original && op.target_id !== undefined && op.target_id !== '') {
			const typed = String(op.target_id);
			if (!rowIdsInScope.has(typed)) {
				errors.push(`${label}.target_id "${typed}" does not match any row of this recipe.`);
				return;
			}
			targetId = typed;
		}

		const opBody = asRecord(op.body);
		let body: Omit<T, 'id'> | null = null;
		if (changeType !== 'remove') {
			if (!opBody) {
				errors.push(`${label} (${changeType}) needs a body.`);
				return;
			}
			body = projectBody(opBody, label, errors);
			if (body === null) return;
		} else if (op.body !== undefined && op.body !== null && op.body !== '') {
			errors.push(`${label} (remove) must not carry a body.`);
			return;
		}

		// Row id: locked on existing ops; new ops may name an existing row
		// (reposition) or leave it empty for a fresh id.
		let rowId: string;
		if (original) {
			rowId = original.body ? original.body.id : (original.targetId ?? '');
			const bufferRowId = readBodyId(op.body);
			if (bufferRowId !== null && bufferRowId !== rowId) {
				errors.push(`${label}: row ids are locked — \`${bufferRowId}\` cannot replace \`${rowId}\`.`);
				return;
			}
		} else {
			rowId = readBodyId(op.body) ?? uuidv4();
		}
		if (changeType !== 'remove') {
			if (seenRowIds.has(rowId)) {
				errors.push(`${label}: row \`${rowId}\` is used by more than one change in this list.`);
				return;
			}
			seenRowIds.add(rowId);
		}

		if (original === undefined && changeType === 'add' && rowIdsInScope.has(rowId)) {
			// Adding a row that already exists in the materialized recipe =
			// claiming/repositioning it (the change model's add-with-targetId).
			targetId = rowId;
		}
		if (changeType !== 'add' && !targetId) {
			errors.push(
				`${label} (${changeType}) must target an existing row — set \`target_id\` to the row's id.`
			);
			return;
		}

		if (changeType === 'remove') {
			built.push({ id: original ? original.id : uuidv4(), changeType, targetId, note, body: null });
			return;
		}
		// projectBody validated the shape above; only the row id is attached here.
		const fullBody = { id: rowId, ...body } as T;
		built.push({ id: original ? original.id : uuidv4(), changeType, targetId, note, body: fullBody });
	});

	return built;
}

/** Returns null for "unset", undefined for "invalid (reported)". */
function asRecord(value: unknown): Record<string, unknown> | null {
	if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
		return value as Record<string, unknown>;
	}
	return null;
}

function readBodyId(value: unknown): string | null {
	if (typeof value === 'object' && value !== null && 'id' in value && typeof value.id === 'string') {
		return value.id;
	}
	return null;
}

/** Returns null for "unset", undefined for "invalid (reported)". */
function readOptionalText(raw: unknown, label: string, errors: string[]): string | null | undefined {
	if (raw === undefined || raw === null || raw === '') return null;
	if (typeof raw !== 'string') {
		errors.push(`${label} must be a string.`);
		return undefined;
	}
	return raw;
}

function normalizeId(raw: unknown): string | null {
	if (raw === undefined || raw === null || raw === '') return null;
	return typeof raw === 'string' ? raw : null;
}

function projectIngredientBody(
	body: Record<string, unknown>,
	label: string,
	errors: string[]
): Omit<Ingredient, 'id'> | null {
	const name = body.name;
	if (typeof name !== 'string' || name.trim().length === 0) {
		errors.push(`${label}.name must be a non-empty string.`);
		return null;
	}
	let amount: number;
	if (typeof body.amount === 'number') {
		amount = body.amount;
	} else if (typeof body.amount === 'string') {
		const parsed = parseAmount(body.amount);
		if (parsed.error || parsed.value === undefined) {
			errors.push(
				`${label}.amount "${body.amount}" is not a valid amount (try 2, 1/3 or 1 1/2).`
			);
			return null;
		}
		amount = parsed.value;
	} else {
		errors.push(`${label}.amount must be a number or an amount string like 1/3.`);
		return null;
	}
	if (body.unit !== undefined && body.unit !== '' && typeof body.unit !== 'string') {
		errors.push(`${label}.unit must be a string.`);
		return null;
	}
	const note = readOptionalText(body.note, `${label}.note`, errors);
	if (note === undefined) return null;
	const imagePaths = readImagePaths(body.imagePaths, `${label}.imagePaths`, errors);
	if (imagePaths === undefined) return null;
	return {
		name: name.trim(),
		amount,
		unit: normalizeId(body.unit) ?? '',
		note,
		imagePaths
	};
}

function projectDirectionBody(
	body: Record<string, unknown>,
	label: string,
	errors: string[]
): Omit<Direction, 'id'> | null {
	if (typeof body.body !== 'string') {
		errors.push(`${label}.body must be a string (the direction text).`);
		return null;
	}
	const note = readOptionalText(body.note, `${label}.note`, errors);
	if (note === undefined) return null;
	const imagePaths = readImagePaths(body.imagePaths, `${label}.imagePaths`, errors);
	if (imagePaths === undefined) return null;
	return { body: body.body, note, imagePaths };
}

/** '' means unset (inherit per the replay contract) → null. */
function readImagePaths(raw: unknown, label: string, errors: string[]): string[] | null | undefined {
	if (raw === undefined || raw === null || raw === '') return null;
	if (!Array.isArray(raw)) {
		errors.push(`${label} must be a list of image paths.`);
		return undefined;
	}
	for (const [i, p] of raw.entries()) {
		if (typeof p !== 'string' || p.length === 0) {
			errors.push(`${label}[${i}] must be a non-empty string.`);
			return undefined;
		}
	}
	return raw as string[];
}
