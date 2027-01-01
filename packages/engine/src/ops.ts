import type { SqlTable } from "./ask.ts";
import { clean, findColumns, type KindName } from "./clean.ts";
import { type Column, combine } from "./combine.ts";
import { dedupe, type Keep, suggestCompare } from "./dedupe.ts";
import { type Change, diff } from "./diff.ts";
import { type How, join, match, type Pair } from "./join.ts";
import { type ColumnKind, kindOf } from "./kinds.ts";
import { applyLayout, matchLayout } from "./layout.ts";
import { type Finding, profile } from "./profile.ts";
import { common, load, part, query, unload } from "./query.ts";
import { read } from "./read.ts";
import { findRoles, type Report, type Roles, report } from "./report.ts";
import { type Split, type SplitBy, split, writeParts } from "./split.ts";
import { readStatement, type Statement, toTally } from "./statement.ts";
import {
	type Cell,
	EngineError,
	key,
	PAGE,
	type Table,
	text,
	textRows,
} from "./table.ts";
import {
	type Problem,
	type Rules,
	suggestRules,
	validate,
} from "./validate.ts";
import { type Format, formatFor, toCsv, toExcel, toJson } from "./write.ts";

export { EngineError };

/** What the page gets to see of a table. The rows themselves stay in the worker. */
export interface TableInfo {
	id: number;
	name: string;
	cols: string[];
	size: number;
	/** The first few rows, as text. `null` is a cell a join had nothing for. */
	rows: (string | null)[][];
	/** What `write` will make: Excel, or CSV when there is too much for Excel. */
	format: "xlsx" | "csv";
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

export interface DedupeInfo extends TableInfo {
	removed: number;
	/** `rows` shows sets of copies; this says which of them go. */
	gone: boolean[];
}
export interface CleanInfo extends TableInfo {
	fixed: number;
	problems: number;
	note?: string;
	/** For every cell shown: what it said before, or why it was left alone. */
	was: (string | null)[][];
	problem: (string | null)[][];
}
export interface CombineInfo extends TableInfo {
	columns: Column[];
}

export interface SplitInfo extends TableInfo {
	/** The biggest parts, and how many there are in all. */
	parts: { name: string; size: number }[];
	count: number;
	/** Whether all of it fits in one workbook. */
	sheets: boolean;
}
export interface DiffInfo extends TableInfo {
	added: number;
	removed: number;
	changed: number;
	same: number;
	onlyOld: string[];
	onlyNew: string[];
	/** For every row shown, what happened to it. */
	kinds: Change[];
	was: (string | null)[][];
}
export interface ProfileInfo extends TableInfo {
	findings: Finding[];
}
export interface ReportInfo extends TableInfo {
	figures: Report["figures"];
	groups: Report["groups"];
}
export interface StatementInfo extends TableInfo {
	checked: number;
	wrong: number;
	moneyIn: string;
	moneyOut: string;
	/** Rows shown whose balance doesn’t add up. */
	bad: boolean[];
}

const PREVIEW_ROWS = 6;
const PARTS_SHOWN = 12;
/** More sheets than this in one workbook is hard to find your way in. */
const MAX_SHEETS = 100;
const RESULT_ROWS = 10;

const tables = new Map<number, Table>();
let last = 0;

function get(id: number): Table {
	const table = tables.get(id);
	if (!table) throw new EngineError("gone", "Add the file again.");
	return table;
}

/** Keeps a table and describes it, showing its first rows or the ones asked for. */
function show(
	table: Table,
	limit: number,
	chosen?: number[],
	from: Table = table,
): TableInfo {
	const id = ++last;
	tables.set(id, table);
	const { name, cols, size } = table;
	const display = (cell: Cell) => (cell === null ? null : text(cell));
	const picked =
		chosen ?? Array.from({ length: Math.min(size, limit) }, (_, i) => i);
	const rows = picked.map((i) => {
		const cells = from.row(i);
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
	/** The columns to compare first. An empty list means whole rows. */
	async suggestCompare(id: number): Promise<number[]> {
		return suggestCompare(get(id));
	},
	async dedupe(id: number, cols: number[], keep: Keep): Promise<DedupeInfo> {
		const table = dedupe(get(id), cols, keep);
		const rows = table.examples.map(({ row }) => row);
		return {
			...show(table, RESULT_ROWS, rows, get(id)),
			removed: table.removed,
			gone: table.examples.map(({ gone }) => gone),
		};
	},
	async findColumns(id: number, kind: KindName): Promise<number[]> {
		return findColumns(get(id), kind);
	},
	async clean(
		id: number,
		kind: KindName,
		cols: number[],
		style = "",
	): Promise<CleanInfo> {
		const table = await clean(get(id), kind, cols, style);
		const each = (of: (row: number, col: number) => string | null) =>
			table.examples.map((row) => table.cols.map((_, col) => of(row, col)));
		return {
			...show(table, RESULT_ROWS, table.examples),
			fixed: table.fixed,
			problems: table.problems,
			note: table.note,
			was: each(table.was),
			problem: each(table.problem),
		};
	},
	async combine(
		ids: number[],
		same: Record<string, string>,
		labels?: string[],
	): Promise<CombineInfo> {
		const table = combine(ids.map(get), same, labels);
		return {
			...show(table, RESULT_ROWS, table.examples),
			columns: table.columns,
		};
	},
	/** A column that would make a sensible number of parts, or null. */
	async suggestSplit(id: number): Promise<number | null> {
		const table = get(id);
		let best: number | null = null;
		let fewest = 31;
		table.cols.forEach((_, col) => {
			const seen = new Set<string>();
			let blank = 0;
			for (let i = 0; i < table.size && seen.size < fewest; i++) {
				const value = key(table.row(i)[col]);
				if (value) seen.add(value);
				else blank++;
			}
			if (
				seen.size > 1 &&
				seen.size < fewest &&
				blank < table.size / 5 &&
				seen.size <= table.size / 2
			) {
				fewest = seen.size;
				best = col;
			}
		});
		return best;
	},
	async split(id: number, by: SplitBy): Promise<SplitInfo> {
		const table = split(get(id), by);
		const fits =
			formatFor(table) === "xlsx" && table.parts.length <= MAX_SHEETS;
		return {
			...show(table, 0),
			parts: table.parts
				.slice(0, PARTS_SHOWN)
				.map(({ name, size }) => ({ name, size })),
			count: table.parts.length,
			sheets: fits,
		};
	},
	async writeParts(id: number, as: "sheets" | "files"): Promise<Blob> {
		return writeParts(get(id) as Split, as);
	},
	/** The columns that name a row in both files, or null when whole rows must be compared. */
	async suggestKey(old: number, now: number): Promise<Pair | null> {
		const pair = match(get(old), get(now));
		if (!pair) return null;
		const table = get(now);
		const seen = new Set<string>();
		for (let i = 0; i < table.size; i++)
			seen.add(key(table.row(i)[pair.right]));
		return seen.size >= table.size * 0.95 ? pair : null;
	},
	async diff(
		old: number,
		now: number,
		on: Pair | null,
		only?: Change,
	): Promise<DiffInfo> {
		const table = diff(get(old), get(now), on, only);
		const { added, removed, changed, same, onlyOld, onlyNew } = table;
		const info = show(table, RESULT_ROWS);
		const each = info.rows.map((_, row) => row);
		return {
			...info,
			added,
			removed,
			changed,
			same,
			onlyOld,
			onlyNew,
			kinds: each.map(table.kind),
			was: each.map((row) => table.cols.map((_, col) => table.was(row, col))),
		};
	},
	async profile(id: number): Promise<ProfileInfo> {
		const table = profile(get(id));
		return { ...show(table, 100), findings: table.findings };
	},
	async findRoles(id: number): Promise<Roles> {
		return findRoles(get(id));
	},
	async report(id: number, roles: Roles): Promise<ReportInfo> {
		const table = report(get(id), roles);
		const { figures, groups } = table;
		return { ...show(table, RESULT_ROWS), figures, groups };
	},
	/** What each column holds. */
	async kinds(id: number): Promise<ColumnKind[]> {
		const table = get(id);
		return table.cols.map((_, col) => kindOf(table, col));
	},
	async matchLayout(
		id: number,
		headings: string[],
		kinds?: ColumnKind[],
	): Promise<(number | null)[]> {
		return matchLayout(get(id), headings, kinds);
	},
	async applyLayout(
		id: number,
		headings: string[],
		from: (number | null)[],
	): Promise<TableInfo> {
		return show(applyLayout(get(id), headings, from), RESULT_ROWS);
	},
	async suggestRules(id: number): Promise<Rules> {
		return suggestRules(get(id));
	},
	async validate(id: number, rules: Rules): Promise<Problem[]> {
		return validate(get(id), rules);
	},
	async readStatement(file: File, password?: string): Promise<StatementInfo> {
		const table = await readStatement(file, password);
		const money = (n: number) =>
			n.toLocaleString("en-IN", {
				minimumFractionDigits: 2,
				maximumFractionDigits: 2,
			});
		const { checked, wrong, moneyIn, moneyOut, entries } = table;
		const info = show(table, RESULT_ROWS);
		return {
			...info,
			checked,
			wrong,
			moneyIn: money(moneyIn),
			moneyOut: money(moneyOut),
			bad: info.rows.map((_, i) => entries[i].wrong),
		};
	},
	async writeTally(id: number, bank: string, other: string): Promise<Blob> {
		return toTally(get(id) as Statement, bank, other);
	},
	/** Moves a file into the SQL engine, which then holds the only copy. */
	async openSql(id: number, name?: string): Promise<SqlTable> {
		try {
			const table = get(id);
			return await load({ ...table, name: name ?? table.name });
		} finally {
			tables.delete(id);
		}
	},
	async closeSql(name: string): Promise<void> {
		return unload(name);
	},
	async query(sql: string): Promise<TableInfo> {
		return show(await query(sql), PAGE);
	},
	/** More rows of an answer, by its id, or of a SQL table, by its name. */
	async rows(of: number | string, from: number): Promise<(string | null)[][]> {
		return typeof of === "number"
			? textRows(get(of), from)
			: textRows(await part(of, from));
	},
	async common(table: string, col: string): Promise<string[]> {
		return common(table, col);
	},
	/** The first rows exactly as they will be written. */
	async peek(id: number, format: "csv" | "json"): Promise<string> {
		const table = get(id);
		const size = Math.min(table.size, PREVIEW_ROWS);
		// The whole table decides which columns are numbers, so JSON gets all of it.
		const blob =
			format === "json" ? toJson(table, size) : toCsv({ ...table, size });
		return blob.text();
	},
	async write(id: number, format?: Format): Promise<Blob> {
		const table = get(id);
		const kind = format ?? formatFor(table);
		if (kind === "json") return toJson(table);
		return kind === "csv" ? toCsv(table) : toExcel(table);
	},
	/** Frees the memory of a table that is no longer shown. */
	async drop(id: number): Promise<void> {
		tables.delete(id);
	},
};
export type Ops = typeof ops;
