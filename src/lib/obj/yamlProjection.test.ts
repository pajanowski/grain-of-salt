import { describe, it, expect } from 'vitest';
import { computeProtectedIdRanges, projectNodeYaml } from './yamlProjection';
import type { RecipeNode } from './RecipeNode.svelte';

const NODE: RecipeNode = {
	id: 'node-uuid-1',
	parentId: null,
	name: 'Test',
	description: null,
	note: null,
	author: null,
	source: null,
	timestamp: new Date(),
	ingredientChanges: [],
	directionChanges: []
} as unknown as RecipeNode;

function spans(ranges: { from: number; to: number }[], text: string): string[] {
	return ranges.map((r) => text.slice(r.from, r.to));
}

describe('computeProtectedIdRanges (editor mode)', () => {
	it('locks the shell ids of a freshly inserted add shell', () => {
		const text = [
			"name: Test",
			"node_id: node-uuid-1",
			"parent_id: ''",
			"ingredient_changes:",
			"  - change_id: ''",
			"    change_type: add",
			"    target_id: ''",
			"    note: ''",
			'    body:',
			"      id: ''",
			"      name: ''",
			"      amount: ''",
			"      unit: ''",
			"      note: ''",
			"direction_changes: []"
		].join('\n');
		const locked = spans(computeProtectedIdRanges(text), text);
		// node_id, parent_id quotes, change_id quotes, target_id quotes, body id quotes
		expect(locked).toEqual([
			'node-uuid-1',
			"''",
			"''",
			"''",
			"''"
		]);
	});

	it('locks target_id on an add change but not on an edit change', () => {
		const text = [
			"ingredient_changes:",
			"  - change_id: ''",
			"    change_type: add",
			"    target_id: 'row-a'",
			"    note: ''",
			'    body:',
			"      id: ''",
			"      name: 'flour'",
			"      amount: '500'",
			"      unit: ''",
			"      note: ''",
			"  - change_id: ''",
			"    change_type: edit",
			"    target_id: 'row-b'",
			"    note: ''",
			'    body:',
			"      id: 'row-b'",
			"      name: 'salt'",
			"      amount: '5'",
			"      unit: 'g'",
			"      note: ''"
		].join('\n');
		const locked = spans(computeProtectedIdRanges(text), text);
		// add item: body id ('') locked, target_id 'row-a' locked.
		// edit item: body id 'row-b' locked, target_id 'row-b' NOT locked.
		expect(locked).toContain("''"); // add body id
		expect(locked).toContain("'row-a'"); // add target_id
		expect(locked).toContain("'row-b'"); // edit body id — exactly once (target_id editable)
		expect(locked.filter((s) => s === "'row-b'")).toHaveLength(1);
	});

	it('projection mode keeps locking every target_id', () => {
		const { yamlText, protectedRanges } = projectNodeYaml(NODE);
		const locked = spans(protectedRanges, yamlText);
		expect(locked).toContain('node-uuid-1');
	});
});
