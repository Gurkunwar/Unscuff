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

/** The form used to compare cells: no stray spaces, no capitals, no number formatting. Blank never matches. */
export function key(cell: Cell): string {
	if (cell == null) return "";
	if (typeof cell !== "string") {
		if (cell.t === "e") return "";
		if (cell.t === "n" && !cell.date) return String(cell.v);
	}
	return text(cell).trim().replace(/\s+/g, " ").toLowerCase();
}
