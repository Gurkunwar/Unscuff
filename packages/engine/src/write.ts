import type { CellObject } from "xlsx";
import { type Cell, type Table, text } from "./table.ts";

export type Format = "xlsx" | "csv";

/** A number that Excel can hold without changing it: no leading zeros, and short enough to show in full. */
const NUMBER = /^-?(0|[1-9]\d{0,10})(\.\d+)?$/;

/**
 * CSV has no types, so a column becomes numbers only if every value in it is one.
 * Returns the number format, or null to keep the column as text. Codes like 00123 and long phone numbers stay text.
 */
// ponytail: amounts with commas (2,450) stay text until the `infer` op (TR-82) reads number styles.
function numberFormat(table: Table, col: number): string | null {
	let decimals = 0;
	let any = false;
	for (let i = 0; i < table.size; i++) {
		const cell = table.row(i)[col];
		if (typeof cell !== "string" || cell === "") continue;
		if (!NUMBER.test(cell)) return null;
		any = true;
		decimals = Math.max(decimals, cell.split(".")[1]?.length ?? 0);
	}
	if (!any) return null;
	return decimals ? `0.${"0".repeat(decimals)}` : "General";
}

// Building an Excel file needs every cell in memory. Measured: 2 million is comfortable, 9 million runs out.
const EXCEL_CELLS = 2_000_000;
const EXCEL_ROWS = 1_048_575;

/** Excel if the table fits, otherwise CSV, which has no limit. */
export const formatFor = ({ size, cols }: Table): Format =>
	size <= EXCEL_ROWS && size * cols.length <= EXCEL_CELLS ? "xlsx" : "csv";

export async function toExcel(table: Table): Promise<Blob> {
	const XLSX = await import("xlsx");
	const formats = table.cols.map((_, col) => numberFormat(table, col));
	const widths = table.cols.map((col) => col.length);
	const convert = (cell: Cell, col: number): CellObject | undefined => {
		if (cell == null || cell === "") return undefined;
		if (typeof cell !== "string") return cell as CellObject;
		const z = formats[col];
		return z ? { t: "n", v: Number(cell), z } : { t: "s", v: cell };
	};
	const data: (CellObject | undefined)[][] = [
		table.cols.map((col) => ({ t: "s", v: col })),
	];
	for (let i = 0; i < table.size; i++) {
		const cells = table.row(i);
		if (i < 100)
			cells.forEach((cell, col) => {
				widths[col] = Math.max(widths[col], text(cell).length);
			});
		data.push(cells.map(convert));
	}
	const sheet = {
		// Empty cells are left out, which the library allows and its types don’t.
		"!data": data as CellObject[][],
		"!ref": XLSX.utils.encode_range(
			{ r: 0, c: 0 },
			{ r: table.size, c: table.cols.length - 1 },
		),
		"!cols": widths.map((width) => ({ wch: Math.min(width + 2, 50) })),
	};
	const book = XLSX.utils.book_new();
	XLSX.utils.book_append_sheet(book, sheet, "Merged");
	return new Blob(
		[XLSX.write(book, { type: "array", bookType: "xlsx", compression: true })],
		{
			type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
		},
	);
}

export function toCsv(table: Table): Blob {
	const line = (cells: string[]) =>
		`${cells
			.map((cell) =>
				/[",\r\n]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell,
			)
			.join(",")}\r\n`;
	// The mark at the start tells Excel the file is UTF-8, so ₹ and Hindi show properly.
	const parts: string[] = [`\uFEFF${line(table.cols)}`];
	let part = "";
	for (let i = 0; i < table.size; i++) {
		part += line(table.row(i).map(text));
		if (part.length > 1_000_000) {
			parts.push(part);
			part = "";
		}
	}
	return new Blob([...parts, part], { type: "text/csv" });
}
