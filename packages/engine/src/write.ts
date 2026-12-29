import type { CellObject } from "xlsx";
import { type Cell, type Table, text } from "./table.ts";

export type Format = "xlsx" | "csv" | "json";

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
export const formatFor = ({ size, cols }: Table): "xlsx" | "csv" =>
	size <= EXCEL_ROWS && size * cols.length <= EXCEL_CELLS ? "xlsx" : "csv";

type Sheets = typeof import("xlsx");

function toSheet(XLSX: Sheets, table: Table) {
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
	return {
		// Empty cells are left out, which the library allows and its types don’t.
		"!data": data as CellObject[][],
		"!ref": XLSX.utils.encode_range(
			{ r: 0, c: 0 },
			{ r: table.size, c: table.cols.length - 1 },
		),
		"!cols": widths.map((width) => ({ wch: Math.min(width + 2, 50) })),
	};
}

/** Makes names that can stand side by side: no banned characters, not too long, never the same twice. */
export function distinct(names: string[], max: number): string[] {
	const used = new Set<string>();
	return names.map((name) => {
		const base =
			name
				.replace(/[\\/:*?"<>|[\]]/g, " ")
				.replace(/\s+/g, " ")
				.replace(/^[\s'.]+|[\s'.]+$/g, "") || "Blank";
		let next = base.slice(0, max).trim();
		for (let n = 2; used.has(next.toLowerCase()); n++)
			next = `${base.slice(0, max - 5).trim()} (${n})`;
		used.add(next.toLowerCase());
		return next;
	});
}

export async function toExcel(table: Table): Promise<Blob> {
	const XLSX = await import("xlsx");
	const book = XLSX.utils.book_new();
	if (!table.more)
		XLSX.utils.book_append_sheet(book, toSheet(XLSX, table), "Data");
	else {
		const all = [table, ...table.more];
		// 31 letters is Excel's own limit for the name of a sheet.
		const names = distinct(
			all.map(({ name }) => name),
			31,
		);
		all.forEach((one, i) => {
			XLSX.utils.book_append_sheet(book, toSheet(XLSX, one), names[i]);
		});
	}
	return new Blob(
		[XLSX.write(book, { type: "array", bookType: "xlsx", compression: true })],
		{
			type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
		},
	);
}

/** Joins lines into pieces of about a megabyte, because one giant string can be too long. */
function pieces(count: number, line: (index: number) => string): string[] {
	const parts: string[] = [];
	let part = "";
	for (let i = 0; i < count; i++) {
		part += line(i);
		if (part.length > 1_000_000) {
			parts.push(part);
			part = "";
		}
	}
	return [...parts, part];
}

/** A list of records. Numbers and yes/no values keep their type; blank cells are null. */
export function toJson(table: Table, limit = table.size): Blob {
	const formats = table.cols.map((_, col) => numberFormat(table, col));
	// Two columns with one name would overwrite each other.
	const seen = new Map<string, number>();
	const names = table.cols.map((col) => {
		const n = (seen.get(col) ?? 0) + 1;
		seen.set(col, n);
		return n > 1 ? `${col} (${n})` : col;
	});
	const value = (cell: Cell, col: number) => {
		if (cell == null || cell === "") return null;
		if (typeof cell === "string") return formats[col] ? Number(cell) : cell;
		return (cell.t === "n" && !cell.date) || cell.t === "b"
			? cell.v
			: text(cell);
	};
	const parts = pieces(limit, (i) => {
		const cells = table.row(i);
		const record = Object.fromEntries(
			names.map((name, col) => [name, value(cells[col], col)]),
		);
		return `${i ? ",\n" : ""}  ${JSON.stringify(record)}`;
	});
	return new Blob(["[\n", ...parts, "\n]\n"], { type: "application/json" });
}

export function toCsv(table: Table): Blob {
	const line = (cells: string[]) =>
		`${cells
			.map((cell) =>
				/[",\r\n]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell,
			)
			.join(",")}\r\n`;
	// The mark at the start tells Excel the file is UTF-8, so ₹ and Hindi show properly.
	const rows = pieces(table.size, (i) => {
		const cells = table.row(i);
		// By column, so a row that is shorter than the headings still gets all its commas.
		return line(table.cols.map((_, col) => text(cells[col])));
	});
	return new Blob([`\uFEFF${line(table.cols)}`, ...rows], {
		type: "text/csv",
	});
}
