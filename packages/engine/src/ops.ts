import { type How, join, match, type Pair } from "./join.ts";
import { read } from "./read.ts";
import { type Cell, EngineError, type Table, text } from "./table.ts";
import { type Format, formatFor, toCsv, toExcel } from "./write.ts";

/** What the page gets to see of a table. The rows themselves stay in the worker. */
export interface TableInfo {
	id: number;
	name: string;
	cols: string[];
	size: number;
	/** The first few rows, as text. `null` is a cell a join had nothing for. */
	rows: (string | null)[][];
	/** What `write` will make: Excel, or CSV when there is too much for Excel. */
	format: Format;
}
export interface FileInfo extends TableInfo {
	file: string;
	sheet: string;
	sheets: string[];
}
export interface JoinInfo extends TableInfo {
	/** Where the second file's columns start. */
	split: number;
	found: number;
	repeated: number;
	leftAlone: number;
	rightAlone: number;
	/** The matched value of each row shown, or "": in the result, and in the two files. */
	keys: { result: string[]; left: string[]; right: string[] };
}

const PREVIEW_ROWS = 6;
const RESULT_ROWS = 10;

const tables = new Map<number, Table>();
let last = 0;

function get(id: number): Table {
	const table = tables.get(id);
	if (!table) throw new EngineError("gone", "Add the file again.");
	return table;
}

function show(table: Table, limit: number): TableInfo {
	const id = ++last;
	tables.set(id, table);
	const { name, cols, size } = table;
	const display = (cell: Cell) => (cell === null ? null : text(cell));
	const rows = Array.from({ length: Math.min(size, limit) }, (_, i) => {
		const cells = table.row(i);
		return cols.map((_, col) => display(cells[col]));
	});
	return { id, name, cols, size, rows, format: formatFor(table) };
}

/** Everything a page can ask of the engine. Runs in the worker; tests call it directly. */
export const ops = {
	async read(file: File, sheet?: string): Promise<FileInfo> {
		const table = await read(file, sheet);
		return {
			...show(table, PREVIEW_ROWS),
			file: file.name,
			sheet: table.sheet,
			sheets: table.sheets,
		};
	},
	async match(left: number, right: number): Promise<Pair | null> {
		return match(get(left), get(right));
	},
	async join(
		left: number,
		right: number,
		on: Pair,
		how: How,
	): Promise<JoinInfo> {
		const table = join(get(left), get(right), on, how);
		const { split, found, repeated, leftAlone, rightAlone } = table;
		const keys = (of: (row: number) => string, size: number, limit: number) =>
			Array.from({ length: Math.min(size, limit) }, (_, i) => of(i));
		return {
			...show(table, RESULT_ROWS),
			split,
			found,
			repeated,
			leftAlone,
			rightAlone,
			keys: {
				result: keys(table.keyOf, table.size, RESULT_ROWS),
				left: keys(table.leftKey, get(left).size, PREVIEW_ROWS),
				right: keys(table.rightKey, get(right).size, PREVIEW_ROWS),
			},
		};
	},
	async write(id: number, format?: Format): Promise<Blob> {
		const table = get(id);
		return (format ?? formatFor(table)) === "csv"
			? toCsv(table)
			: toExcel(table);
	},
	/** Frees the memory of a table that is no longer shown. */
	async drop(id: number): Promise<void> {
		tables.delete(id);
	},
};
export type Ops = typeof ops;
