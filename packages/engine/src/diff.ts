import { full } from "./combine.ts";
import { type Cell, key, type Table, text } from "./table.ts";

export type Change = "added" | "removed" | "changed";
export interface Diffed extends Table {
	added: number;
	removed: number;
	changed: number;
	same: number;
	/** Columns that only one of the files has. */
	onlyOld: string[];
	onlyNew: string[];
	kind(row: number): Change;
	/** What a cell said in the old file, if it changed. */
	was(row: number, col: number): string | null;
}

const LABEL: Record<Change, string> = {
	added: "Added",
	removed: "Removed",
	changed: "Changed",
};

/**
 * What changed from an old file to a new one. `on` says which column names a row, by its
 * place in each file. Without it, rows are the same only when everything in them is.
 */
export function diff(
	old: Table,
	now: Table,
	on: { left: number; right: number } | null,
	only?: Change,
): Diffed {
	const oldIds = old.cols.map(full);
	const pairs = now.cols.map((col, c) =>
		on?.right === c ? on.left : oldIds.indexOf(full(col)),
	);
	const shared = pairs.flatMap((from, to) => (from < 0 ? [] : [{ from, to }]));
	const oldKey = (cells: Cell[]) =>
		on
			? key(cells[on.left])
			: shared.map(({ from }) => key(cells[from])).join("\u0001");
	const newKey = (cells: Cell[]) =>
		on
			? key(cells[on.right])
			: shared.map(({ to }) => key(cells[to])).join("\u0001");

	// A value that is there more than once is paired in order: first with first, second with second.
	const waiting = new Map<string, number[]>();
	for (let i = old.size - 1; i >= 0; i--) {
		const id = oldKey(old.row(i));
		const list = waiting.get(id);
		if (list) list.push(i);
		else waiting.set(id, [i]);
	}
	/** Pairs of row numbers, old and new. -1 means there is none. */
	const rows: [number, number][] = [];
	const count = { added: 0, removed: 0, changed: 0, same: 0 };
	const add = (kind: Change, before: number, after: number) => {
		count[kind]++;
		if (!only || only === kind) rows.push([before, after]);
	};
	for (let i = 0; i < now.size; i++) {
		const cells = now.row(i);
		const match = waiting.get(newKey(cells))?.pop();
		if (match === undefined) {
			add("added", -1, i);
			continue;
		}
		const before = old.row(match);
		if (shared.some(({ from, to }) => key(before[from]) !== key(cells[to])))
			add("changed", match, i);
		else count.same++;
	}
	const left = [...waiting.values()].flat().sort((a, b) => a - b);
	for (const i of left) add("removed", i, -1);

	const kind = (row: number): Change =>
		rows[row][0] < 0 ? "added" : rows[row][1] < 0 ? "removed" : "changed";
	const was = (row: number, col: number) => {
		const [before, after] = rows[row];
		const from = pairs[col - 1];
		if (before < 0 || after < 0 || col === 0 || from === undefined || from < 0)
			return null;
		const a = old.row(before)[from];
		return key(a) === key(now.row(after)[col - 1]) ? null : text(a) || "blank";
	};
	return {
		name: `${now.name} changes`,
		cols: ["Change", ...now.cols, "What changed"],
		size: rows.length,
		row(index) {
			const [before, after] = rows[index];
			const cells =
				after < 0
					? pairs.map((from) => (from < 0 ? null : old.row(before)[from]))
					: now.cols.map((_, col) => now.row(after)[col]);
			const notes = now.cols.flatMap((col, c) => {
				const value = was(index, c + 1);
				return value === null
					? []
					: [`${col}: ${value} → ${text(cells[c]) || "blank"}`];
			});
			return [LABEL[kind(index)], ...cells, notes.join("; ")];
		},
		...count,
		onlyOld: old.cols.filter((_, c) => !pairs.includes(c)),
		onlyNew: now.cols.filter((_, c) => pairs[c] < 0),
		kind,
		was,
	};
}
