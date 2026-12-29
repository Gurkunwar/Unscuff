import { EngineError, key, type Table, text } from "./table.ts";
import { distinct, formatFor, toCsv, toExcel } from "./write.ts";

export type SplitBy = { rows: number } | { col: number };
export interface Split extends Table {
	parts: Table[];
}

const MAX_PARTS = 500;

/** Cuts a table into parts: every so many rows, or one part for each value in a column. */
export function split(table: Table, by: SplitBy): Split {
	const groups: { name: string; rows: ArrayLike<number> }[] = [];
	if ("rows" in by) {
		const count = Math.ceil(table.size / by.rows);
		checkCount(count, "Use more rows in each part.");
		for (let n = 0; n < count; n++) {
			const start = n * by.rows;
			const length = Math.min(by.rows, table.size - start);
			groups.push({
				name: `${table.name} part ${n + 1}`,
				rows: Array.from({ length }, (_, i) => start + i),
			});
		}
	} else {
		const found = new Map<string, { name: string; rows: number[] }>();
		for (let i = 0; i < table.size; i++) {
			const cell = table.row(i)[by.col];
			const group = found.get(key(cell));
			if (group) group.rows.push(i);
			else found.set(key(cell), { name: text(cell).trim(), rows: [i] });
			if (found.size > MAX_PARTS)
				checkCount(found.size, "Pick a column with fewer different values.");
		}
		groups.push(...found.values());
		groups.sort((a, b) => b.rows.length - a.rows.length);
	}
	const names = distinct(
		groups.map(({ name }) => name),
		80,
	);
	return {
		...table,
		parts: groups.map(({ rows }, n) => ({
			name: names[n],
			cols: table.cols,
			size: rows.length,
			row: (index) => table.row(rows[index]),
		})),
	};
}

function checkCount(count: number, hint: string) {
	if (count > MAX_PARTS)
		throw new EngineError(
			"too_many_parts",
			`That would make more than ${MAX_PARTS} parts. ${hint}`,
		);
}

/** One workbook with a sheet for each part, or a ZIP with a file for each. */
export async function writeParts(
	{ parts }: Split,
	as: "sheets" | "files",
): Promise<Blob> {
	if (as === "sheets") {
		const [first, ...more] = parts;
		return toExcel({ ...first, more });
	}
	const { zipSync } = await import("fflate");
	const files: Record<string, [Uint8Array, { level: 0 | 1 }]> = {};
	for (const part of parts) {
		const kind = formatFor(part);
		const blob = kind === "csv" ? toCsv(part) : await toExcel(part);
		// An Excel file is already packed.
		files[`${part.name}.${kind}`] = [
			new Uint8Array(await blob.arrayBuffer()),
			{ level: kind === "csv" ? 1 : 0 },
		];
	}
	return new Blob([zipSync(files) as Uint8Array<ArrayBuffer>], {
		type: "application/zip",
	});
}
