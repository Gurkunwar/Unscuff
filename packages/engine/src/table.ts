/** A cell from an Excel file. Kept whole, so dates, currency and decimals survive the trip. */
export interface ExcelCell {
	t: string;
	v?: string | number | boolean | Date;
	/** The text Excel shows, and the number format behind it. */
	w?: string;
	z?: string | number;
	/** Set by `read` when a number is really a date. */
	date?: boolean;
}
/** CSV cells are plain text. `null` marks a cell that a join had nothing to put in. */
export type Cell = string | ExcelCell | null | undefined;

/** Rows are asked for one at a time, so a join can point at its files instead of copying them. */
export interface Table {
	name: string;
	cols: string[];
	size: number;
	row(index: number): Cell[];
	/** The row number the person sees in Excel. Only tables that come straight from a file have it. */
	line?(index: number): number;
	/** More tables to save beside this one, each on its own sheet of the workbook. */
	more?: Table[];
}

/** A problem the person can act on. `code` goes into events, `message` onto the page. */
export class EngineError extends Error {
	code: string;
	constructor(code: string, message: string) {
		super(message);
		this.code = code;
	}
}

/** What the person sees in a cell. */
export function text(cell: Cell): string {
	if (cell == null) return "";
	if (typeof cell === "string") return cell;
	if (cell.t === "n" && (!cell.z || cell.z === "General"))
		return String(cell.v);
	return cell.w ?? String(cell.v ?? "");
}

/** Rows the page gets at a time when it shows a long table. */
export const PAGE = 50;
/** Some rows as text, for the page. `null` stays null. */
export const textRows = (table: Table, from = 0, count = PAGE) =>
	Array.from(
		{ length: Math.min(count, Math.max(table.size - from, 0)) },
		(_, i) =>
			table.row(from + i).map((cell) => (cell === null ? null : text(cell))),
	);

/** The form used to compare cells: no stray spaces, capitals, number formatting or +91. Blank never matches. */
export function key(cell: Cell): string {
	if (cell == null) return "";
	const number = typeof cell !== "string" && cell.t === "n" && !cell.date;
	if (typeof cell !== "string" && cell.t === "e") return "";
	const value = number
		? String(cell.v)
		: text(cell).trim().replace(/\s+/g, " ").toLowerCase();
	// +91 98765-43210, 98765 43210, 09876543210 and 9876543210 are one phone.
	if (value.length > 10 && value.length < 18 && /^[+\d][\d -]+$/.test(value))
		return (
			value.replace(/[ -]/g, "").match(/^(?:\+?91|0)?([6-9]\d{9})$/)?.[1] ??
			value
		);
	return value;
}
