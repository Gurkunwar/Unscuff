import type { Cell, Table } from "./table.ts";

export interface Column {
	id: string;
	name: string;
	/** Which of the files have it, by position. */
	files: number[];
}
export interface Combined extends Table {
	columns: Column[];
	/** The first few rows of every file. */
	examples: number[];
}

/** "Phone No." and "phone_no" are the same heading. */
export const full = (heading: string) =>
	heading.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "") || heading;
/** So are "Phone", "Phone number" and "Amount (Rs)" and "Amount", unless one file has both. */
export const loose = (heading: string) =>
	full(heading.replace(/\b(no|nos|num|number|rs|inr)\b/gi, "")) ||
	full(heading);

/**
 * Stacks tables on top of each other, lining columns up by heading.
 * `same` says that a column is really another one: { from: to }.
 * `labels` adds a first column that says which file a row came from.
 */
export function combine(
	tables: Table[],
	same: Record<string, string> = {},
	labels?: string[],
): Combined {
	// Give every column of every file an id. A heading used twice in one file stays two columns.
	const ids = tables.map(({ cols }) => {
		const used = new Map<string, number>();
		return cols.map((col) => {
			const id = full(col);
			const n = (used.get(id) ?? 0) + 1;
			used.set(id, n);
			return n > 1 ? `${id} ${n}` : id;
		});
	});
	const groups = new Map<string, Set<string>>();
	tables.forEach(({ cols }, t) => {
		cols.forEach((col, c) => {
			const group = groups.get(loose(col)) ?? new Set();
			groups.set(loose(col), group.add(ids[t][c]));
		});
	});
	const alias = new Map<string, string>();
	for (const group of groups.values()) {
		const clash = ids.some(
			(own) => own.filter((id) => group.has(id)).length > 1,
		);
		const [first, ...rest] = group;
		if (!clash) for (const id of rest) alias.set(id, first);
	}
	const final = ids.map((own) =>
		own.map((id) => {
			const known = alias.get(id) ?? id;
			return same[known] ?? known;
		}),
	);

	const columns = new Map<string, Column>();
	final.forEach((own, t) => {
		own.forEach((id, c) => {
			const column = columns.get(id);
			if (column) column.files.push(t);
			else columns.set(id, { id, name: tables[t].cols[c], files: [t] });
		});
	});
	// A column that was merged into another keeps the other one's heading.
	for (const [id, column] of columns)
		ids.forEach((own, t) => {
			const c = own.indexOf(id);
			if (c >= 0 && Object.values(same).includes(id))
				column.name = tables[t].cols[c];
		});
	const order = [...columns.keys()];
	const from = final.map((own) => order.map((id) => own.indexOf(id)));

	const starts: number[] = [];
	let size = 0;
	for (const table of tables) {
		starts.push(size);
		size += table.size;
	}
	const names = order.map((id) => columns.get(id)?.name ?? "");
	const label = names.some((name) => full(name) === "file")
		? "Source file"
		: "File";
	const share = Math.max(2, Math.floor(10 / tables.length));
	return {
		name: "Combined",
		cols: labels ? [label, ...names] : names,
		size,
		row(index) {
			let t = tables.length - 1;
			while (starts[t] > index) t--;
			const cells = tables[t].row(index - starts[t]);
			const row: Cell[] = from[t].map((c) => (c < 0 ? null : (cells[c] ?? "")));
			return labels ? [labels[t], ...row] : row;
		},
		columns: [...columns.values()],
		examples: tables
			.flatMap(({ size }, t) =>
				Array.from({ length: Math.min(size, share) }, (_, i) => starts[t] + i),
			)
			.slice(0, 12),
	};
}
