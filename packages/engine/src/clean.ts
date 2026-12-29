import { amounts } from "./amount.ts";
import { dates } from "./date.ts";
import { gstins } from "./gstin.ts";
import type { Fixed, Kind } from "./kind.ts";
import { phones } from "./phone.ts";
import { pins } from "./pin.ts";
import { type Cell, type Table, text } from "./table.ts";
import { texts } from "./words.ts";

const kinds = {
	phone: phones,
	date: dates,
	text: texts,
	gstin: gstins,
	pin: pins,
	amount: amounts,
} satisfies Record<string, Kind>;
export type KindName = keyof typeof kinds;

/** The columns a clean-up fits, judged by what is in them. */
export function findColumns(table: Table, kind: KindName): number[] {
	const rows = Array.from({ length: Math.min(table.size, 500) }, (_, i) =>
		table.row(i),
	);
	return table.cols.flatMap((heading, c) => {
		const values = rows.map((row) => text(row[c])).filter((v) => v.trim());
		return values.length > 0 && kinds[kind].find(values, heading) ? [c] : [];
	});
}

export interface Cleaned extends Table {
	fixed: number;
	problems: number;
	note?: string;
	/** Rows worth showing: some that need a look, then some that changed. */
	examples: number[];
	/** What a cell said before, if it changed. */
	was(row: number, col: number): string | null;
	/** Why a cell was left alone. */
	problem(row: number, col: number): string | null;
}

const EXAMPLES = 10;

/** Fixes the chosen columns. Anything unclear is left as it was and named in an extra column. */
export async function clean(
	table: Table,
	name: KindName,
	cols: number[],
	style: string,
): Promise<Cleaned> {
	const kind: Kind = kinds[name];
	const { fix, note } = await kind.prepare(table, cols, style);
	const extras = cols.length ? (kind.extra?.(style) ?? []) : [];
	const chosen = new Set(cols);
	const run = (cell: Cell, col: number): Fixed & { before: string } => {
		const before = text(cell);
		return before.trim()
			? { ...fix(cell, before.trim(), col), before }
			: { before };
	};
	const changed = ({ after, before }: { after?: Cell; before: string }) =>
		after !== undefined && text(after) !== before;

	let fixed = 0;
	let problems = 0;
	const bad: number[] = [];
	const good: number[] = [];
	const plain: number[] = [];
	for (let i = 0; i < table.size; i++) {
		const cells = table.row(i);
		let isBad = false;
		let isChanged = false;
		for (const col of cols) {
			const result = run(cells[col], col);
			if (result.problem) {
				problems++;
				isBad = true;
			} else if (changed(result)) {
				fixed++;
				isChanged = true;
			}
		}
		if (isBad && bad.length < 4) bad.push(i);
		else if (isChanged && good.length < EXAMPLES) good.push(i);
		else if (plain.length < EXAMPLES) plain.push(i);
	}
	// Extra columns are worth seeing even where nothing changed, and a short file is shown whole.
	const examples = [
		...bad,
		...good,
		...(extras.length || table.size <= EXAMPLES ? plain : []),
	]
		.slice(0, EXAMPLES)
		.sort((a, b) => a - b);
	const at = (row: number, col: number) => run(table.row(row)[col], col);
	return {
		name: `${table.name} fixed`,
		cols: [...table.cols, ...extras, ...(problems ? [kind.check] : [])],
		size: table.size,
		row(index) {
			const cells = table.row(index);
			const results = cols.map((col) => run(cells[col], col));
			const row = table.cols.map((_, col) => cells[col]);
			cols.forEach((col, n) => {
				if (results[n].after !== undefined) row[col] = results[n].after;
			});
			const extra = results.find((r) => r.extra)?.extra;
			for (let n = 0; n < extras.length; n++) row.push(extra?.[n] ?? "");
			if (problems) row.push(results.find((r) => r.problem)?.problem ?? "");
			return row;
		},
		fixed,
		problems,
		note,
		examples,
		was(row, col) {
			if (!chosen.has(col)) return null;
			const result = at(row, col);
			return !result.problem && changed(result) ? result.before : null;
		},
		problem: (row, col) =>
			chosen.has(col) ? (at(row, col).problem ?? null) : null,
	};
}
