/**
 * Tests for the text-editor save pipeline (parse → validate → reconcile).
 *
 * The reconciler turns the YAML buffer back into the node's change
 * arrays. Locked fields (change_id / target_id / body.id) must survive,
 * deleted entries must drop their ops, new entries get generated ids,
 * and '' means "unset" (note/imagePaths → null).
 *
 * Runs in the `server` (node) project — pure module, no DOM needed.
 */
import { describe, it, expect } from 'vitest';
import { parseAndValidateEditorYaml, type ValidationContext } from './yamlEditorSave';
import type { RecipeNode, IngredientChange, DirectionChange } from './RecipeNode.svelte';

const EGGS_ROW = 'dfaad6a4-1695-4656-894d-95df58291a01';
const BUTTER_ROW = 'd1544b55-0258-4f54-a89a-a7de8cfab8b0';
const NODE_ID = 'db146bcb-8324-410d-8390-a1ac1081f033';

function makeNode(overrides: Partial<RecipeNode> = {}): RecipeNode {
	return {
		id: NODE_ID,
		name: 'Simple Omelette',
		parentId: null,
		timestamp: new Date(),
		ingredientChanges: [
			{
				id: 'chg-eggs',
				changeType: 'add',
				targetId: null,
				note: null,
				body: { id: EGGS_ROW, name: 'Eggs', amount: 3, unit: '', note: null, imagePaths: null }
			},
			{
				id: 'chg-butter',
				changeType: 'add',
				targetId: null,
				note: null,
				body: { id: BUTTER_ROW, name: 'Butter', amount: 1, unit: 'tbsp', note: null, imagePaths: null }
			}
		],
		directionChanges: [],
		author: null,
		source: null,
		isPublic: false,
		isFavorite: false,
		imagePath: null,
		description: null,
		note: null,
		...overrides
	};
}

function ctx(node: RecipeNode): ValidationContext {
	return {
		node,
		ingredientRowIds: new Set([EGGS_ROW, BUTTER_ROW]),
		directionRowIds: new Set<string>()
	};
}

const BASE_DOC = (amount: string | number): string => `name: Simple Omelette
description: ''
note: ''
node_id: ${NODE_ID}
parent_id: ''
author: ''
source: ''
ingredient_changes:
  - change_id: chg-eggs
    change_type: add
    target_id: ''
    note: ''
    body:
      id: ${EGGS_ROW}
      name: Eggs
      unit: ''
      amount: ${amount}
  - change_id: chg-butter
    change_type: add
    target_id: ''
    note: ''
    body:
      id: ${BUTTER_ROW}
      name: Butter
      unit: tbsp
      amount: 1
direction_changes: []
`;

describe('parseAndValidateEditorYaml', () => {
	it('accepts an unchanged document and preserves locked ids', () => {
		const result = parseAndValidateEditorYaml(BASE_DOC(3), ctx(makeNode()));
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.ingredientChanges).toHaveLength(2);
		expect(result.ingredientChanges[0].id).toBe('chg-eggs');
		expect((result.ingredientChanges[0].body as { id: string }).id).toBe(EGGS_ROW);
		expect((result.ingredientChanges[0].body as { amount: number }).amount).toBe(3);
	});

	it('applies an edited amount', () => {
		const result = parseAndValidateEditorYaml(BASE_DOC(4), ctx(makeNode()));
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect((result.ingredientChanges[0].body as { amount: number }).amount).toBe(4);
	});

	it('coerces fraction amount strings through parseAmount', () => {
		const result = parseAndValidateEditorYaml(BASE_DOC('1 1/2'), ctx(makeNode()));
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect((result.ingredientChanges[0].body as { amount: number }).amount).toBe(1.5);
	});

	it('rejects an invalid amount with a clear error', () => {
		const result = parseAndValidateEditorYaml(BASE_DOC('a lot'), ctx(makeNode()));
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.errors.join(' ')).toContain('amount');
	});

	it('rejects edited locked scalars (name, node_id)', () => {
		const doc = BASE_DOC(3).replace('name: Simple Omelette', 'name: Renamed');
		const result = parseAndValidateEditorYaml(doc, ctx(makeNode()));
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.errors.some((e) => e.includes('`name`'))).toBe(true);
	});

	it('drops ops removed from the buffer', () => {
		const doc = BASE_DOC(3).replace(/  - change_id: chg-butter[\s\S]*?direction_changes:/, 'direction_changes:');
		const result = parseAndValidateEditorYaml(doc, ctx(makeNode()));
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.ingredientChanges).toHaveLength(1);
		expect(result.ingredientChanges[0].id).toBe('chg-eggs');
	});

	it('generates ids for new ops with a fresh row id', () => {
		const newOp = `  - change_id: ''
    change_type: add
    target_id: ''
    note: ''
    body:
      id: new-row-1
      name: Chives
      unit: tbsp
      amount: 1
`;
		const spliced = BASE_DOC(3).replace('direction_changes: []', `${newOp}direction_changes: []`);
		const result = parseAndValidateEditorYaml(spliced, ctx(makeNode()));
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		const third = result.ingredientChanges[2];
		expect(third.changeType).toBe('add');
		expect(third.targetId).toBeNull(); // brand-new row: no reposition
		expect(third.id).not.toBe('');
		expect((third.body as { id: string }).id).toBe('new-row-1');
	});

	it('turns a new add naming a materialized row into a reposition', () => {
		const newOp = `  - change_id: ''
    change_type: add
    target_id: ''
    note: ''
    body:
      id: salt-row
      name: Salt
      unit: pinch
      amount: 1
`;
		const spliced = BASE_DOC(3).replace('direction_changes: []', `${newOp}direction_changes: []`);
		// salt-row exists in the materialized recipe but has no op in the buffer
		const testCtx = { ...ctx(makeNode()), ingredientRowIds: new Set([EGGS_ROW, BUTTER_ROW, 'salt-row']) };
		const result = parseAndValidateEditorYaml(spliced, testCtx);
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		const third = result.ingredientChanges[2];
		expect(third.targetId).toBe('salt-row'); // reposition claim
		expect((third.body as { id: string }).id).toBe('salt-row');
	});

	it('rejects duplicate row ids within one array', () => {
		const doc = BASE_DOC(3).replace(
			'direction_changes: []',
			`  - change_id: ''
    change_type: add
    target_id: ''
    body:
      id: ${EGGS_ROW}
      name: Egg copy
      amount: 1
direction_changes: []`
		);
		const result = parseAndValidateEditorYaml(doc, ctx(makeNode()));
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.errors.join(' ')).toContain('more than one change');
	});

	it('rejects remove ops without a target', () => {
		const doc = BASE_DOC(3).replace(
			'direction_changes: []',
			`  - change_id: ''
    change_type: remove
    target_id: ''
direction_changes: []`
		);
		const result = parseAndValidateEditorYaml(doc, ctx(makeNode()));
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.errors.join(' ')).toContain('target');
	});

	it('normalizes imagePaths and note empty strings to null', () => {
		const doc = BASE_DOC(3).replace(
			'      name: Eggs',
			"      name: Eggs\n      note: ''\n      imagePaths: ''"
		);
		const result = parseAndValidateEditorYaml(doc, ctx(makeNode()));
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		const body = result.ingredientChanges[0].body as { note: string | null; imagePaths: string[] | null };
		expect(body.note).toBeNull();
		expect(body.imagePaths).toBeNull();
	});

	it('rejects an unknown change_id', () => {
		const doc = BASE_DOC(3).replace('change_id: chg-eggs', 'change_id: chg-fake');
		const result = parseAndValidateEditorYaml(doc, ctx(makeNode()));
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.errors.join(' ')).toContain('does not belong');
	});

	it('reports YAML syntax errors', () => {
		const result = parseAndValidateEditorYaml('name: [unclosed', ctx(makeNode()));
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.errors[0]).toContain('YAML parse error');
	});

	it('keeps direction refs in their raw #id form', () => {
		const node = makeNode({
			directionChanges: [
				{
					id: 'dir-1',
					changeType: 'add',
					targetId: null,
					note: null,
					body: { id: 'drow-1', body: `Beat #${EGGS_ROW} well.` }
				} as DirectionChange
			]
		});
		const doc = `name: Simple Omelette
description: ''
note: ''
node_id: ${NODE_ID}
parent_id: ''
author: ''
source: ''
ingredient_changes: []
direction_changes:
  - change_id: dir-1
    change_type: add
    target_id: ''
    note: ''
    body:
      id: drow-1
      body: 'Beat #${EGGS_ROW} well.'
`;
		const result = parseAndValidateEditorYaml(doc, ctx(node));
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect((result.directionChanges[0].body as { body: string }).body).toBe(`Beat #${EGGS_ROW} well.`);
	});
});
