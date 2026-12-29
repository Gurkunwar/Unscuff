import { type Cell, EngineError, key, type Table } from "./table.ts";

export type How = "left" | "inner" | "full";
export interface Pair {
	left: number;
	right: number;
}
export interface Joined extends Table {
	/** Where the second file's columns start. */
	split: number;
	/** The matched value of a row, or "" when it had no partner. */
	keyOf(index: number): string;
	leftKey(row: number): string;
	rightKey(row: number): string;
	/** Rows of the first file that found a partner, and how many found more than one. */
	found: number;
	repeated: number;
	leftAlone: number;
	rightAlone: number;
}

const SAMPLE = 2000;
const MAX_ROWS = 5_000_000;

function sample({ size, cols, row }: Table) {
	const step = Math.max(1, Math.floor(size / SAMPLE));
	const keys: string[][] = cols.map(() => []);
	for (let i = 0; i < size && keys[0].length < SAMPLE; i += step) {
		const cells = row(i);
		for (let c = 0; c < cols.length; c++) keys[c].push(key(cells[c]));
	}
	return keys.map((values) => ({
		values,
		unique: new Set(values.filter(Boolean)).size / values.length,
		counter: isCounter(values),
	}));
}

/** 1, 2, 3… is a row number. Two files always "share" one, and it means nothing. */
export function isCounter(values: string[]) {
	const step = Number(values[1]) - Number(values[0]);
	return (
		values.length > 2 &&
		step > 0 &&
		values.every(
			(value, i) =>
				value !== "" && Number(value) === Number(values[0]) + i * step,
		)
	);
}

/**
 * Finds the pair of columns that belong together, or null if nothing matches.
 * Score = share of rows that find a partner, times how unique the values are,
 * so a repeated value like "Paid" can't win.
 */
export function match(left: Table, right: Table): Pair | null {
	// Sample the smaller file and look for its values in all of the bigger one. The other way round,
	// a short list could be missed inside a long file.
	const swap = left.size < right.size;
	const [big, small] = swap ? [right, left] : [left, right];
	const from = sample(small);
	const into = sample(big);
	const wanted = new Set(from.flatMap(({ values }) => values).filter(Boolean));
	const seen = big.cols.map(() => new Set<string>());
	for (let i = 0; i < big.size; i++) {
		const cells = big.row(i);
		for (let c = 0; c < seen.length; c++) {
			const value = key(cells[c]);
			if (wanted.has(value)) seen[c].add(value);
		}
	}
	let best: Pair | null = null;
	let top = 0;
	from.forEach((a, s) => {
		into.forEach((b, l) => {
			const hits = a.values.filter((value) => seen[l].has(value)).length;
			let score = (hits / a.values.length) * Math.max(a.unique, b.unique);
			if (a.counter && b.counter) score /= 10;
			if (small.cols[s].toLowerCase() === big.cols[l].toLowerCase())
				score *= 1.01;
			if (score > top) {
				top = score;
				best = swap ? { left: s, right: l } : { left: l, right: s };
			}
		});
	});
	return best;
}

/**
 * A hash join: index the second file by its key, then look each row of the first file up in it.
 * One pass over each file, however many rows there are. The result holds row numbers, not copies.
 */
// ponytail: plain JS because it beats loading a database for one join; move to DuckDB (TR-81) if files outgrow memory.
export function join(left: Table, right: Table, on: Pair, how: How): Joined {
	// `first` holds the first row with a key, `next` chains to the following row with the same key.
	const first = new Map<string, number>();
	const next = new Int32Array(right.size).fill(-1);
	for (let i = right.size - 1; i >= 0; i--) {
		const value = key(right.row(i)[on.right]);
		if (!value) continue;
		next[i] = first.get(value) ?? -1;
		first.set(value, i);
	}

	const used = new Uint8Array(right.size);
	const hit = new Uint8Array(left.size);
	const lefts: number[] = [];
	const rights: number[] = [];
	let found = 0;
	let repeated = 0;
	for (let i = 0; i < left.size; i++) {
		const start = first.get(key(left.row(i)[on.left])) ?? -1;
		if (start < 0) {
			if (how !== "inner") {
				lefts.push(i);
				rights.push(-1);
			}
			continue;
		}
		hit[i] = 1;
		found++;
		if (next[start] >= 0) repeated++;
		for (let j = start; j >= 0; j = next[j]) {
			used[j] = 1;
			lefts.push(i);
			rights.push(j);
		}
		if (lefts.length > MAX_ROWS)
			throw new EngineError(
				"too_many_matches",
				`“${left.cols[on.left]}” and “${right.cols[on.right]}” repeat so often that the result would be over 5 million (50 lakh) rows. Pick a column where each value appears once.`,
			);
	}
	let rightAlone = 0;
	for (let j = 0; j < right.size; j++) {
		if (used[j]) continue;
		rightAlone++;
		if (how === "full") {
			lefts.push(-1);
			rights.push(j);
		}
	}

	const extra = right.cols.map((_, i) => i).filter((i) => i !== on.right);
	const taken = new Set(left.cols.map((col) => col.toLowerCase()));
	const leftKey = (row: number) =>
		hit[row] ? key(left.row(row)[on.left]) : "";
	const rightKey = (row: number) =>
		used[row] ? key(right.row(row)[on.right]) : "";
	return {
		name: `${left.name} merged`,
		cols: [
			...left.cols,
			...extra.map((i) =>
				taken.has(right.cols[i].toLowerCase())
					? `${right.cols[i]} (${right.name === left.name ? "2" : right.name})`
					: right.cols[i],
			),
		],
		split: left.cols.length,
		size: lefts.length,
		row(index) {
			const a = lefts[index] < 0 ? null : left.row(lefts[index]);
			const b = rights[index] < 0 ? null : right.row(rights[index]);
			const cells: Cell[] = left.cols.map((_, i) =>
				a ? (a[i] ?? "") : i === on.left ? (b?.[on.right] ?? "") : null,
			);
			for (const i of extra) cells.push(b ? (b[i] ?? "") : null);
			return cells;
		},
		keyOf: (index) => (lefts[index] < 0 ? "" : leftKey(lefts[index])),
		leftKey,
		rightKey,
		found,
		repeated,
		leftAlone: left.size - found,
		rightAlone,
	};
}
