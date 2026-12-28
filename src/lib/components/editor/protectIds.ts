import { EditorState, RangeSet, StateField, type Extension } from '@codemirror/state';
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view';
import type { ProtectedRange } from '$lib/obj/yamlProjection';

/**
 * Locks the given document ranges against every transaction.
 *
 * Range positions must survive document edits: each keystroke elsewhere
 * shifts them, so they live in a StateField that maps them through each
 * transaction's own changes. Storing the ranges outside a StateField
 * (a plain closure) makes the lock go stale after the first edit —
 * inserts then land inside supposedly immutable ids.
 *
 * Any transaction touching a locked range is canceled outright, not
 * clipped: ChangeSet.filter cannot express "drop a zero-width insert
 * landing strictly inside a range" (its suppressed sections are
 * original-document spans, so a [pos, pos] pair is a no-op). The
 * straddle case therefore keeps the protected text at the cost of
 * dropping the surrounding edit.
 */
/**
 * Live variant of `protectIdRanges`: recomputes the protected ranges
 * from the buffer text after every transaction instead of mapping a
 * fixed initial set. Used by the YAML editor, where edits CREATE new
 * ids (the Enter/autocomplete shell inserts `change_id: ''`,
 * `target_id: ''`, `body.id: ''` — each fresh `''` span must lock as
 * soon as it exists) and where locking is conditional
 * (`target_id` locks only on `change_type: add` — the caller's
 * compute function encodes that rule).
 *
 * Recomputing re-parses the buffer per keystroke; change lists are
 * tens of lines, so this is cheap next to YAML syntax highlighting.
 *
 * When the buffer is temporarily invalid YAML the compute returns
 * fewer/no ranges — protection and mask lapse until it parses again.
 * An invalid buffer cannot be saved, so nothing protected is lost.
 */
export function dynamicProtectIdRanges(
	compute: (text: string) => ProtectedRange[]
): Extension {
	const rangesField = StateField.define<readonly ProtectedRange[]>({
		create: (state) => compute(state.doc.toString()),
		update(value, tr) {
			if (!tr.docChanged) return value;
			return compute(tr.newDoc.toString());
		}
	});

	const cancelOnLockedTouch = EditorState.transactionFilter.of((tr) => {
		const locked = tr.startState.field(rangesField, false) ?? [];
		if (!tr.docChanged || locked.length === 0) return tr;
		let touches = false;
		tr.changes.iterChangedRanges(
			(fromA, toA) => {
				for (const r of locked) {
					const overlaps = fromA < r.to && toA > r.from;
					if (!overlaps) continue;
					// Deleting (or replacing) a range that FULLY contains a
					// locked id is allowed — that is how a whole change
					// (id included) gets deleted. Interior caret edits and
					// partial deletions of an id stay blocked.
					if (fromA <= r.from && r.to <= toA) continue;
					if (fromA === toA) {
						// Insertion: allowed at the id's boundaries.
						if (fromA > r.from && fromA < r.to) touches = true;
					} else {
						touches = true;
					}
				}
			},
			true
		);
		return touches ? [] : tr;
	});

	const decorations = EditorView.decorations.compute([rangesField], (state) =>
		rangesToDecorations(state.field(rangesField))
	);

	return [rangesField, cancelOnLockedTouch, decorations];
}

function rangesToDecorations(ranges: readonly ProtectedRange[]): DecorationSet {
	return RangeSet.of(
		ranges.map((r) =>
			Decoration.mark({
				class: 'cm-protected-id',
				attributes: { title: 'Stable identifier — read-only' }
			}).range(r.from, r.to)
		),
		true
	);
}

export function protectIdRanges(initialRanges: ProtectedRange[]): Extension {
	const idRangesField = StateField.define<readonly ProtectedRange[]>({
		create: () => initialRanges,
		update(value, tr) {
			if (!tr.docChanged) return value;
			return value.map((r) => ({
				from: tr.changes.mapPos(r.from, -1),
				to: tr.changes.mapPos(r.to, 1)
			}));
		}
	});

	const cancelOnLockedTouch = EditorState.transactionFilter.of((tr) => {
		const locked = tr.startState.field(idRangesField, false) ?? [];
		if (!tr.docChanged || locked.length === 0) return tr;
		let touches = false;
		tr.changes.iterChangedRanges(
			(fromA, toA) => {
				for (const r of locked) {
					// Holds for edits overlapping the range and for zero-width
					// inserts strictly inside it.
					if (fromA < r.to && toA > r.from) touches = true;
				}
			},
			true
		);
		return touches ? [] : tr;
	});

	return [idRangesField, cancelOnLockedTouch];
}
