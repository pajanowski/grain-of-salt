/**
 * Tests for the `protectIdRanges` CodeMirror extension.
 *
 * Regression context: the first implementation held the locked ranges in
 * a plain closure. Any edit elsewhere in the document shifted the ids'
 * offsets, the lock went stale, and the next insert landed *inside* the
 * supposedly immutable id (found by hand-testing the YAML tab: an id
 * became `c08b14a3-44X79-…`). The ranges now live in a StateField that
 * maps them through every transaction.
 *
 * Runs in the `client` (browser / playwright) project so real
 * `EditorView.dispatch` pipelines — including the transactionFilter —
 * are exercised on a real DOM.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { EditorView } from '@codemirror/view';
import { protectIdRanges } from './protectIds';

const NODE_ID = 'c08b14a3-4479-4c10-b49f-fad721b058ea';
const DOC = `name: Test Omelette\nnode_id: ${NODE_ID}\namount: 2\nnote: keep me`;

// The projection reports the exact span of every stable id value; here
// we hand-compute the node_id's span the same way.
const ID_FROM = DOC.indexOf(NODE_ID);
const RANGES = [{ from: ID_FROM, to: ID_FROM + NODE_ID.length }];

let host: HTMLDivElement;
let view: EditorView;

function docText(): string {
	return view.state.doc.toString();
}

beforeEach(() => {
	host = document.createElement('div');
	document.body.append(host);
	view = new EditorView({ doc: DOC, extensions: [protectIdRanges(RANGES)], parent: host });
});

afterEach(() => {
	view.destroy();
	host.remove();
});

describe('protectIdRanges', () => {
	it('cancels an insert strictly inside a locked range', () => {
		const inside = ID_FROM + 5;
		view.dispatch({ changes: { from: inside, insert: 'X' } });
		expect(docText()).toBe(DOC);
	});

	it('cancels a delete overlapping a locked range', () => {
		view.dispatch({ changes: { from: ID_FROM - 1, to: ID_FROM + 3, insert: '' } });
		expect(docText()).toBe(DOC);
	});

	it('cancels a replace spanning the whole locked range', () => {
		// Replace `node_id: <id>` wholesale — the locked value sits inside.
		view.dispatch({ changes: { from: 0, to: DOC.length, insert: 'HACKED' } });
		expect(docText()).toBe(DOC);
	});

	// The stale-offset regression: once ANY earlier edit has been applied,
	// the lock must still track the id's shifted position.
	it('stays locked after an earlier edit shifts the document', () => {
		const shift = 'junk '.length;
		view.dispatch({ changes: { from: 0, insert: 'junk ' } });
		expect(docText()).toBe(`junk ${DOC}`);

		// Insert "inside the id" using offsets valid in the NEW document —
		// with stale ranges this insert passes and corrupts the id.
		const insideShifted = ID_FROM + shift + 5;
		view.dispatch({ changes: { from: insideShifted, insert: 'X' } });
		expect(docText()).toBe(`junk ${DOC}`);
		expect(docText()).toContain(NODE_ID);
	});

	it('cancels a whole-line replace after the document shifted', () => {
		view.dispatch({ changes: { from: 0, insert: 'junk ' } });
		const idLine = `node_id: ${NODE_ID}`;
		const lineStart = 'junk '.length + DOC.indexOf(idLine);
		view.dispatch({ changes: { from: lineStart, to: lineStart + idLine.length, insert: 'HACKED' } });
		expect(docText()).toContain(NODE_ID);
	});

	it('allows editing outside locked ranges', () => {
		const amountFrom = DOC.indexOf('amount: 2');
		view.dispatch({ changes: { from: amountFrom + 'amount: 2'.length, insert: '5' } });
		expect(docText()).toBe(DOC.replace('amount: 2', 'amount: 25'));
		expect(docText()).toContain(NODE_ID);
	});

	it('keeps protecting after an allowed edit grew the document', () => {
		const amountFrom = DOC.indexOf('amount: 2');
		view.dispatch({ changes: { from: amountFrom + 'amount: 2'.length, insert: '5' } });
		const idAfter = docText().indexOf(NODE_ID);
		view.dispatch({ changes: { from: idAfter + 7, insert: 'Y' } });
		expect(docText()).toContain(NODE_ID);
	});
});
