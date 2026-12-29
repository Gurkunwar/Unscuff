import { isCounter } from "./join.ts";
import { key, type Table } from "./table.ts";

export type Keep = "first" | "last";
export interface Deduped extends Table {
	removed: number;
	/** The first few sets of copies, in file order: each row, and whether it goes. */
	examples: { row: number; gone: boolean }[];
}

const SAMPLE = 100_000;
const EXAMPLE_ROWS = 10;
const COPIES = 3;

/** Row numbers differ on every row, so they never count when whole rows are compared. */
function wholeRow(table: Table): number[] {
	const rows = Array.from({ length: Math.min(table.size, 2000) }, (_, i) =>
		table.row(i),
	);
	const cols = table.cols.map((_, col) => col);
	const real = cols.filter((col) => !isCounter(rows.map((r) => key(r[col]))));
	return real.length ? real : cols;
}

/**
 * Keeps one row of every set of copies. `cols` are the columns to compare; none means the whole row.
 * Rows that are blank in all of those columns are kept, because nothing says they are the same.
 */
export function dedupe(table: Table, cols: number[], keep: Keep): Deduped {
	const compare = cols.length ? cols : wholeRow(table);
	/** The row that stays, for every value seen. */
	const stays = new Map<string, number>();
	const copies = new Map<number, number[]>();
	const gone = new Uint8Array(table.size);
	let removed = 0;
	for (let n = 0; n < table.size; n++) {
		const i = keep === "first" ? n : table.size - 1 - n;
		const cells = table.row(i);
		const values = compare.map((col) => key(cells[col]));
		if (!values.some(Boolean)) continue;
		const id = values.join("\u0001");
		const kept = stays.get(id);
		if (kept === undefined) {
			stays.set(id, i);
			continue;
		}
		gone[i] = 1;
		removed++;
		const list = copies.get(kept);
		if (list) list.push(i);
		else copies.set(kept, [i]);
	}

	const examples: Deduped["examples"] = [];
	for (const kept of [...copies.keys()].sort((a, b) => a - b)) {
		if (examples.length >= EXAMPLE_ROWS - 1) break;
		const rows = [kept, ...(copies.get(kept) ?? []).slice(0, COPIES)];
		for (const row of rows.sort((a, b) => a - b))
			examples.push({ row, gone: row !== kept });
	}
	const left = new Int32Array(table.size - removed);
	for (let i = 0, n = 0; i < table.size; i++) if (!gone[i]) left[n++] = i;
	return {
		name: `${table.name} without duplicates`,
		cols: table.cols,
		size: left.length,
		row: (index) => table.row(left[index]),
		removed,
		examples: examples.slice(0, EXAMPLE_ROWS),
	};
}

/** Things that name one person or one bill: an email, a long number, or a code such as INV-2041. */
const ID = /^(\S+@\S+|\+?\d{6,}|(?=\S*\d)(?=\S*[a-z])[\w/-]+)$/;

/**
 * The columns to compare first: none (the whole row) if there are exact copies,
 * otherwise the ID-like column with the fewest repeats. Names, dates and amounts repeat
 * honestly, so they are never picked.
 */
export function suggestCompare(table: Table): number[] {
	if (dedupe(table, [], "first").removed > 0) return [];
	const size = Math.min(table.size, SAMPLE);
	let best: number[] = [];
	let top = 0.5;
	for (let col = 0; col < table.cols.length; col++) {
		const seen = new Set<string>();
		let filled = 0;
		let ids = 0;
		for (let i = 0; i < size; i++) {
			const value = key(table.row(i)[col]);
			if (!value) continue;
			filled++;
			if (ID.test(value)) ids++;
			seen.add(value);
		}
		const unique = seen.size / filled;
		if (filled < size / 2 || ids < filled * 0.8 || unique === 1) continue;
		if (unique > top) {
			top = unique;
			best = [col];
		}
	}
	return best;
}
