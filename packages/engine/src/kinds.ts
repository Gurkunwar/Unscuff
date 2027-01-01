import { readAmount } from "./amount.ts";
import { readDate } from "./date.ts";
import { readGstin } from "./gstin.ts";
import { mostly } from "./kind.ts";
import { readPhone } from "./phone.ts";
import { type Cell, type Table, text } from "./table.ts";

export type ColumnKind =
	| "text"
	| "number"
	| "date"
	| "phone"
	| "email"
	| "gstin"
	| "pin";

export const isEmail = (value: string) =>
	/^[^\s@,;]+@[^\s@,;]+\.[a-z]{2,}$/i.test(value);

/** Whether one filled cell is what its column promises. */
export function fits(cell: Cell, kind: ColumnKind): boolean {
	const value = text(cell).trim();
	switch (kind) {
		case "number":
			return readAmount(cell) !== null;
		case "date":
			return !("problem" in readDate(cell));
		case "phone":
			return "digits" in readPhone(value);
		case "email":
			return isEmail(value);
		case "gstin":
			return "gstin" in readGstin(value);
		case "pin":
			return /^[1-9]\d{2}[\s-]?\d{3}$/.test(value);
		default:
			return true;
	}
}

/** What a column holds, judged by its first rows. The strictest kind that fits wins. */
export function kindOf(table: Table, col: number): ColumnKind {
	const cells = Array.from(
		{ length: Math.min(table.size, 1000) },
		(_, i) => table.row(i)[col],
	).filter((cell) => text(cell).trim());
	if (cells.length === 0) return "text";
	const share = (kind: ColumnKind) =>
		cells.filter((cell) => fits(cell, kind)).length / cells.length;
	if (share("email") >= 0.6) return "email";
	const looks = cells.map((cell) => text(cell).trim());
	if (mostly(looks, (v) => /^\d{2}[A-Z]{5}\d{4}[A-Z0-9]{4}$/i.test(v)))
		return "gstin";
	if (share("phone") >= 0.6) return "phone";
	if (/\bpin|postal|\bzip/i.test(table.cols[col]) && share("pin") >= 0.6)
		return "pin";
	// A plain five-digit number, like a salary, is only a date when Excel says so.
	const days = cells.filter(
		(cell, i) => !/^\d+$/.test(looks[i]) && fits(cell, "date"),
	);
	if (days.length >= cells.length * 0.6) return "date";
	return share("number") >= 0.8 ? "number" : "text";
}
