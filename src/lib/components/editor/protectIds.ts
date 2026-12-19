import { EditorState, StateField, type Extension } from '@codemirror/state';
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
