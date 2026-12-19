import { parseDocument, stringify, isMap, isSeq, isScalar } from 'yaml';
import type { IngredientChange, DirectionChange } from './RecipeNode.svelte';
import type { RecipeNode } from './RecipeNode.svelte';

/**
 * Project a RecipeNode as user-facing YAML.
 *
 * The projection is the *display surface* for the upcoming text-based
 * editor: what the user sees is what the editor parses, so the shape
 * here defines the text editing contract. Field names are snake_case
 * YAML style; row/chain identity is carried by `id` fields whose exact
 * text positions are reported so the editor can lock them (stable ids
 * must not change — see the change model in RecipeNode.svelte.ts).
 *
 * Deliberately projection-only plumbing: `change.id` is stored under
 * `change_id` (visible, informational); `targetId`/`body.id`/node ids
 * are the identity fields protected by the editor.
 *
 * Unset values are rendered as `''`, never `null` — a `null` in the
 * buffer reads as "broken" to users. The text → changes reconciler must
 * treat `''` as "unset" for these fields (notably `parent_id` and
 * `target_id`, whose real value is null, and `imagePaths`, whose real
 * unset value is null per the replay contract).
 */

/** Keys whose values are stable identifiers. Their values get locked in the editor. */
const ID_KEYS: Record<string, true> = { id: true, node_id: true, parent_id: true, target_id: true, change_id: true };

export interface ProtectedRange {
	from: number;
	to: number;
}

export interface NodeProjection {
	yamlText: string;
	protectedRanges: ProtectedRange[];
}

export function projectNodeYaml(node: RecipeNode, ingredientNames?: Record<string, string>): NodeProjection {
	const text = toProjection(node);
	if (ingredientNames) resolveRefs(text, ingredientNames);
	const yamlText = stringify(text, { indent: 2, lineWidth: 0, singleQuote: true });
	return { yamlText, protectedRanges: findIdRanges(yamlText) };
}

const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/**
 * Direction bodies reference ingredients as `#<uuid>`. Denote the target
 * with a Scala-style interpolated name — `` #`Eggs` `` — so the ref stays
 * readable; unknown ids keep their raw form.
 */
function resolveRefs(node: Record<string, unknown>, ingredientNames: Record<string, string>): void {
	const rename = (body: unknown): unknown => {
		if (typeof body !== 'string') return body;
		return body.replace(new RegExp('#(' + UUID_RE.source + ')', 'gi'), (m, id) => {
			const name = ingredientNames[id.toLowerCase()];
			return name ? `#\`${name}\`` : m;
		});
	};
	const changes = node.direction_changes as Array<{ body?: Record<string, unknown> }> | undefined;
	if (Array.isArray(changes)) {
		for (const change of changes) {
			if (change.body) change.body.body = rename(change.body.body);
		}
	}
}

function toProjection(node: RecipeNode) {
	return {
		name: node.name,
		description: node.description ?? '',
		note: node.note ?? '',
		node_id: node.id,
		parent_id: node.parentId ?? '',
		author: node.author ?? '',
		source: node.source ?? '',
		ingredient_changes: node.ingredientChanges.map(projectChange),
		direction_changes: node.directionChanges.map(projectChange)
	};
}

function projectChange(change: IngredientChange | DirectionChange) {
	return {
		change_id: change.id,
		change_type: change.changeType,
		target_id: change.targetId ?? '',
		note: change.note ?? '',
		...(change.body ? { body: { id: change.body.id, ...stripId(change.body) } } : {})
	};
}

function stripId<T extends { id: string }>(body: T): Omit<T, 'id'> {
	const { id: _id, ...rest } = body;
	return mapNulls(rest);
}

function mapNulls<T extends Record<string, unknown>>(body: T): T {
	// Body fields are optional (note, imagePaths) — show '' instead of null.
	return Object.fromEntries(
		Object.entries(body).map(([k, v]) => [k, v ?? ''])
	) as T;
}

/**
 * Locate the exact text spans of every protected id value by parsing the
 * projected YAML. Offsets are byte-identical to the buffer offsets as
 * long as the document uses "\n" line separators (YAML.stringify does).
 *
 * Empty id values (`key: ''`) are locked across their full quoted span:
 * a zero-width span could not block inserts, but the two quote
 * characters give the lock real width, so the user can neither type
 * between the quotes nor delete them.
 */
function findIdRanges(text: string): ProtectedRange[] {
	const doc = parseDocument(text);
	const ranges: ProtectedRange[] = [];

	const walk = (node: unknown): void => {
		if (isMap(node)) {
			for (const pair of node.items) {
				if (
					isScalar(pair.key) &&
					ID_KEYS[String(pair.key.value)] &&
					isScalar(pair.value) &&
					typeof pair.value.value === 'string'
				) {
					const [from, to] = pair.value.range ?? [];
					if (from !== undefined && to !== undefined) ranges.push({ from, to });
				}
				walk(pair.value);
			}
		} else if (isSeq(node)) {
			for (const item of node.items) walk(item);
		}
	};

	walk(doc.contents);
	return ranges.sort((a, b) => a.from - b.from);
}
