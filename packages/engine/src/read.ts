import Papa from "papaparse";
import { type Cell, EngineError, type Table, text } from "./table.ts";

export interface Opened extends Table {
	/** The sheet that was read, and the others in the same workbook. Empty for CSV. */
	sheet: string;
	sheets: string[];
}

const MB = 1024 * 1024;
// ponytail: the whole file is read into memory. Stream it in chunks if files above this size are ever needed.
const MAX_MB = 200;
/** How far down to look for the headings, past titles and dates at the top of a report. */
const HEADER_ROWS = 20;

const starts = (bytes: Uint8Array, ...magic: number[]) =>
	magic.every((byte, i) => bytes[i] === byte);

export async function read(file: File, sheet?: string): Promise<Opened> {
	if (file.size > MAX_MB * MB)
		throw new EngineError(
			"too_big",
			`“${file.name}” is ${Math.round(file.size / MB)} MB. The most this page can open is ${MAX_MB} MB.`,
		);
	const bytes = new Uint8Array(await file.arrayBuffer());
	const name = file.name.replace(/\.[^.]+$/, "");
	const zip = starts(bytes, 0x50, 0x4b);
	const oldExcel = starts(bytes, 0xd0, 0xcf, 0x11, 0xe0);
	if (zip || oldExcel) return readExcel(bytes, file.name, name, sheet);

	const content = decode(bytes, file.name);
	if (/^\s*[[{]/.test(content)) {
		const table = readJson(content, name, file.name);
		if (table) return { ...table, sheet: "", sheets: [] };
	}
	// Many portals export a web page or XML and call it .xls.
	if (content.trimStart().startsWith("<"))
		return readExcel(bytes, file.name, name, sheet);
	return {
		...shape(name, file.name, parse(content)),
		sheet: "",
		sheets: [],
	};
}

function decode(bytes: Uint8Array, file: string): string {
	if (starts(bytes, 0xff, 0xfe))
		return new TextDecoder("utf-16le").decode(bytes);
	if (starts(bytes, 0xfe, 0xff))
		return new TextDecoder("utf-16be").decode(bytes);
	if (
		starts(bytes, 0x25, 0x50, 0x44, 0x46) ||
		bytes.subarray(0, 4096).includes(0)
	)
		throw notASheet(file);
	try {
		return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
	} catch {
		// Excel on Windows saves plain CSV in this encoding.
		return new TextDecoder("windows-1252").decode(bytes);
	}
}

function parse(content: string): string[][] {
	// Excel's own hint about the separator, not data.
	const hint = content.match(/^sep=(.)\r?\n/i);
	const body = hint ? content.slice(hint[0].length) : content;
	// Blank lines are kept, so row numbers match Excel, but they must not sway the guess of the separator.
	const delimiter =
		hint?.[1] ??
		Papa.parse(body.slice(0, 200_000), {
			preview: 50,
			skipEmptyLines: "greedy",
		}).meta.delimiter;
	const options = { delimiter };
	const result = Papa.parse<string[]>(body, options);
	// One stray quote mark would swallow every row after it, so read quotes as plain text instead.
	if (result.errors.some((error) => error.code === "MissingQuotes"))
		return Papa.parse<string[]>(body, { ...options, quoteChar: "\0" }).data;
	return result.data;
}

/** Reads a list of records. Returns null if this isn't JSON, because a CSV may start with a bracket too. */
function readJson(content: string, name: string, file: string): Table | null {
	let data: unknown;
	try {
		data = JSON.parse(content);
	} catch {
		try {
			// One record per line.
			data = content
				.split("\n")
				.filter((line) => line.trim())
				.map((line) => JSON.parse(line));
		} catch {
			if (/\.json$/i.test(file)) throw notASheet(file);
			return null;
		}
	}
	// APIs often wrap the list: { "data": [ … ] }.
	const list = Array.isArray(data)
		? data
		: (Object.values(data as object).find(
				(value) => Array.isArray(value) && typeof value[0] === "object",
			) ?? [data]);
	const places = new Map<string, number>();
	const rows = (list as unknown[]).map((record) => {
		const row: Cell[] = [];
		const put = (path: string, value: unknown) => {
			if (value && typeof value === "object" && !Array.isArray(value)) {
				for (const [name, inner] of Object.entries(value))
					put(path ? `${path}.${name}` : name, inner);
				return;
			}
			const heading = path || "Value";
			const place = places.get(heading) ?? places.size;
			places.set(heading, place);
			row[place] = jsonCell(value);
		};
		put("", record);
		return row;
	});
	if (rows.length === 0 || places.size === 0) throw empty(file);
	return {
		name,
		cols: [...places.keys()],
		size: rows.length,
		row: (index) => rows[index],
	};
}

function jsonCell(value: unknown): Cell {
	if (value == null) return "";
	if (typeof value === "number") return { t: "n", v: value };
	if (typeof value === "boolean")
		return { t: "b", v: value, w: value ? "TRUE" : "FALSE" };
	if (Array.isArray(value))
		return value.some((item) => item && typeof item === "object")
			? JSON.stringify(value)
			: value.join(", ");
	return String(value);
}

async function readExcel(
	bytes: Uint8Array,
	file: string,
	name: string,
	wanted?: string,
): Promise<Opened> {
	const XLSX = await import("xlsx");
	let book: import("xlsx").WorkBook;
	try {
		book = XLSX.read(bytes, {
			dense: true,
			cellNF: true,
			cellFormula: false,
			cellHTML: false,
			dateNF: "dd/mm/yyyy",
		});
	} catch (error) {
		if (/password/i.test(String(error)))
			throw new EngineError(
				"locked",
				`“${file}” has a password. Remove it in Excel, then add the file again.`,
			);
		throw notASheet(file);
	}
	const data = (sheet: string) =>
		(book.Sheets[sheet]?.["!data"] ?? []) as Cell[][];
	const sheets = book.SheetNames.filter(
		(sheet, i) =>
			!book.Workbook?.Sheets?.[i]?.Hidden &&
			data(sheet).some((row) => row?.some((cell) => text(cell).trim())),
	);
	const sheet = wanted && sheets.includes(wanted) ? wanted : sheets[0];
	if (!sheet) throw empty(file);

	const isDate = new Map<unknown, boolean>();
	const rows = data(sheet);
	for (const row of rows)
		for (const cell of row ?? []) {
			if (!cell || typeof cell === "string" || cell.t !== "n") continue;
			let date = isDate.get(cell.z);
			if (date === undefined) {
				date = Boolean(cell.z && XLSX.SSF.is_date(String(cell.z)));
				isDate.set(cell.z, date);
			}
			if (date) cell.date = true;
		}
	return { ...shape(name, file, rows), sheet, sheets };
}

/** Finds the headings, drops empty rows and names columns that have no heading. */
function shape(name: string, file: string, all: Cell[][]): Table {
	const filled = (row: Cell[] | undefined) =>
		row?.reduce((n: number, cell) => n + (text(cell).trim() ? 1 : 0), 0) ?? 0;
	const rows: Cell[][] = [];
	const lines: number[] = [];
	for (let i = 0; i < all.length; i++)
		if (all[i]?.some((cell) => text(cell).trim())) {
			rows.push(all[i]);
			lines.push(i + 1);
		}
	if (rows.length === 0) throw empty(file);

	const top = rows.slice(0, HEADER_ROWS).map(filled);
	const widest = Math.max(...top);
	const head = top.findIndex((n) => n >= widest * 0.6);
	const body = rows.slice(head + 1);
	if (body.length === 0)
		throw new EngineError(
			"no_rows",
			`“${file}” has headings but no rows under them.`,
		);

	let width = 0;
	for (const row of rows.slice(head))
		for (let i = row.length - 1; i >= width; i--)
			if (text(row[i]).trim()) {
				width = i + 1;
				break;
			}
	return {
		name,
		cols: Array.from(
			{ length: width },
			(_, i) =>
				text(rows[head][i]).trim().replace(/\s+/g, " ") || `Column ${i + 1}`,
		),
		size: body.length,
		row: (index) => body[index],
		line: (index) => lines[head + 1 + index],
	};
}

const empty = (file: string) => new EngineError("empty", `“${file}” is empty.`);
const notASheet = (file: string) =>
	new EngineError(
		"not_a_sheet",
		`We couldn’t read “${file}”. Add an Excel, CSV or JSON file.`,
	);
