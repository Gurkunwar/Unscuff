/** Files as tables, and SQL over them. DuckDB does the work, inside the engine's worker. */
import type {
	DuckDBBindingsBase,
	DuckDBConnection,
} from "@duckdb/duckdb-wasm/blocking";
import { readAmount, usesDrCr } from "./amount.ts";
import { plainName, reserved, type SqlTable, type SqlType } from "./ask.ts";
import { dateCell, dateOrder, fromSerial, readDate } from "./date.ts";
import { kindOf } from "./kinds.ts";
import {
	type Cell,
	EngineError,
	PAGE,
	type Table,
	text,
	textRows,
} from "./table.ts";

interface Duck {
	db: DuckDBBindingsBase;
	conn: DuckDBConnection;
}
let duck: Promise<Duck> | undefined;
const loaded = new Set<string>();

/** The one path DuckDB may open. Everything else, the internet included, is shut. */
const DOOR = "load.csv";

/**
 * DuckDB is 36 MB, more than our host allows in one file, so the site keeps it zipped (8 MB) and the
 * browser unzips it. `apps/web/scripts/duckdb.mjs` makes the file.
 */
async function unzipped(version: string) {
	const reply = await fetch(`/duckdb-${version}.bin`);
	if (!reply.ok || !reply.body) throw new Error(`DuckDB: ${reply.status}`);
	const wasm = await new Response(
		reply.body.pipeThrough(new DecompressionStream("gzip")),
		{ headers: { "Content-Type": "application/wasm" } },
	).blob();
	return URL.createObjectURL(wasm);
}

async function start(): Promise<Duck> {
	const module = await import("@duckdb/duckdb-wasm/blocking");
	// Node, where the tests run, wraps the library once more.
	const lib =
		"createDuckDB" in module
			? module
			: (module as { default: typeof module }).default;
	const {
		createDuckDB,
		VoidLogger,
		PACKAGE_VERSION,
		DEFAULT_RUNTIME,
		NODE_RUNTIME,
	} = lib as typeof module;
	const mainModule = NODE_RUNTIME
		? decodeURIComponent(
				new URL(import.meta.resolve("@duckdb/duckdb-wasm/dist/duckdb-eh.wasm"))
					.pathname,
			)
		: await unzipped(PACKAGE_VERSION);
	const files = { mainModule, mainWorker: "" };
	const runtime =
		NODE_RUNTIME ??
		(lib as { BROWSER_RUNTIME?: typeof DEFAULT_RUNTIME }).BROWSER_RUNTIME;
	const db = await createDuckDB(
		{ mvp: files, eh: files },
		new VoidLogger(),
		runtime,
	);
	await db.instantiate(() => {});
	if (!NODE_RUNTIME) URL.revokeObjectURL(mainModule);
	db.open({ query: { castBigIntToDouble: true, castDecimalToDouble: true } });
	const conn = db.connect();
	// Today where the person is. DuckDB's own current_date needs an extra download.
	const now = new Date();
	const today = `DATE '${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}'`;
	for (const sql of [
		`CREATE MACRO today() AS ${today}`,
		`CREATE MACRO "current_date"() AS ${today}`,
		"SET autoinstall_known_extensions = false",
		"SET autoload_known_extensions = false",
		`SET allowed_paths = ['${DOOR}']`,
		"SET enable_external_access = false",
		"SET lock_configuration = true",
	])
		conn.query(sql);
	return { db, conn };
}
async function ready(): Promise<Duck> {
	duck ??= start();
	try {
		return await duck;
	} catch (error) {
		// The next try starts over, in case only the connection was down.
		duck = undefined;
		console.error(error);
		throw new EngineError(
			"sql_start",
			"The SQL engine didn’t load. Check your connection and add the file again.",
		);
	}
}

/** A name nobody has yet, whatever the capitals. */
function unused(name: string, taken: Set<string>, gap: string) {
	let next = name;
	for (let n = 2; taken.has(next.toLowerCase()); n++)
		next = `${name}${gap}${n}`;
	taken.add(next.toLowerCase());
	return next;
}

const TYPES = {
	text: "VARCHAR",
	number: "DOUBLE",
	whole: "BIGINT",
	date: "DATE",
	time: "TIMESTAMP",
};
/** Above this share of odd cells a column is kept as it was written. */
const MAX_LOST = 0.1;
const pad = (n: number, size = 2) => String(n).padStart(size, "0");
const filled = (cell: Cell) =>
	cell && (typeof cell === "string" || cell.t !== "e") ? text(cell).trim() : "";

/** Whether a person typed this as text, in a CSV or in an Excel cell. */
const typed = (cell: Cell) => typeof cell === "string" || cell?.t === "s";

/** How to put one column into SQL, after reading all of it once. */
function plan(table: Table, col: number) {
	const asText = {
		type: "text" as SqlType,
		sql: TYPES.text,
		lost: 0,
		write: (cell: Cell) => {
			const value = filled(cell);
			return value && `"${value.replaceAll('"', '""')}"`;
		},
	};
	const kind = kindOf(table, col);
	if (kind !== "number" && kind !== "date") return asText;

	const credit = kind === "number" && usesDrCr(table, col);
	const order =
		kind === "date" ? (dateOrder(table, col) ?? "day") : ("day" as const);
	let whole = true;
	let time = false;
	const parse = (cell: Cell): string => {
		if (kind === "number") {
			const value = readAmount(cell, credit);
			if (value === null) return "";
			if (!Number.isSafeInteger(value)) whole = false;
			return String(value);
		}
		const day = readDate(cell, order === "both" ? undefined : order);
		if (!("y" in day)) return "";
		if (day.time) time = true;
		return `${pad(day.y, 4)}-${pad(day.m)}-${pad(day.d)}${day.time}`;
	};
	// Dates and amounts repeat a lot, and every cell is read twice.
	const known = new Map<string, string>();
	const read = (cell: Cell): string => {
		if (typeof cell !== "string") return parse(cell);
		let value = known.get(cell);
		if (value === undefined) {
			value = parse(cell);
			if (known.size < 100_000) known.set(cell, value);
		}
		return value;
	};
	let seen = 0;
	let lost = 0;
	for (let i = 0; i < table.size; i++) {
		const cell = table.row(i)[col];
		const value = filled(cell);
		if (!value) continue;
		// 007 and a 16-digit card number are names, not amounts.
		if (
			kind === "number" &&
			typed(cell) &&
			(/^0\d/.test(value) || /^\d{16,}$/.test(value))
		)
			return asText;
		seen++;
		if (!read(cell)) lost++;
	}
	if (lost > seen * MAX_LOST) return asText;
	const type: SqlType = kind === "number" ? "number" : time ? "time" : "date";
	return {
		type,
		sql: TYPES[type === "number" && whole ? "whole" : type],
		lost,
		write: (cell: Cell) => (filled(cell) ? read(cell) : ""),
	};
}

/** Copies a table into DuckDB, with real numbers and dates, and says what each column became. */
export async function load(table: Table): Promise<SqlTable> {
	const { db, conn } = await ready();
	const columns = new Set<string>();
	const cols = table.cols.map((name, col) => ({
		name: unused(name, columns, " "),
		...plan(table, col),
	}));
	const chunks: BlobPart[] = [];
	let lines = "";
	for (let i = 0; i < table.size; i++) {
		const row = table.row(i);
		// A blank is written as \N, so a row of blanks is still a row.
		lines += `${cols.map(({ write }, col) => write(row[col]) || "\\N").join()}\n`;
		if (lines.length > 4e6 || i === table.size - 1) {
			chunks.push(lines);
			lines = "";
		}
	}
	let name = plainName(table.name) || "sheet";
	if (/^\p{N}/u.test(name)) name = `t_${name}`;
	if (reserved(name)) name += "_table";
	name = unused(name, loaded, "_");
	const string = (value: string) => `'${value.replaceAll("'", "''")}'`;
	const shape = cols.map((c) => `${string(c.name)}: '${c.sql}'`).join();
	db.registerFileBuffer(
		DOOR,
		new Uint8Array(await new Blob(chunks).arrayBuffer()),
	);
	try {
		conn.query(
			`CREATE TABLE ${name} AS SELECT * FROM read_csv('${DOOR}', auto_detect = false, header = false, delim = ',', quote = '"', escape = '"', nullstr = '\\N', allow_quoted_nulls = false, columns = {${shape}})`,
		);
	} catch (error) {
		loaded.delete(name);
		console.error(error);
		throw new EngineError(
			"sql_load",
			`“${table.name}” is too big or too unusual to query here. Try a smaller part of it.`,
		);
	} finally {
		db.dropFile(DOOR);
	}
	const counts = conn
		.query(
			`SELECT ${cols.map((c) => `approx_count_distinct("${c.name.replaceAll('"', '""')}")`).join()} FROM ${name}`,
		)
		.get(0);
	const distinct: number[] = Object.values(counts?.toJSON() ?? {});
	return {
		name,
		size: table.size,
		rows: textRows(await part(name, 0)),
		cols: cols.map(({ name, type, lost }, i) => ({
			name,
			type,
			lost,
			distinct: distinct[i] ?? 0,
		})),
	};
}

/** The next rows of a table, in the order of the file. */
export const part = (name: string, from: number) =>
	query(`SELECT * FROM ${name} LIMIT ${PAGE} OFFSET ${from}`);

export async function unload(name: string) {
	const { conn } = await ready();
	if (loaded.delete(name)) conn.query(`DROP TABLE IF EXISTS ${name}`);
}

/** The values people are most likely to filter a column by. */
export async function common(table: string, col: string): Promise<string[]> {
	const { conn } = await ready();
	const name = `"${col.replaceAll('"', '""')}"`;
	const found = conn.query(
		`SELECT ${name} FROM ${table} WHERE ${name} IS NOT NULL GROUP BY 1 ORDER BY count(*) DESC, 1 LIMIT 100`,
	);
	return Array.from({ length: found.numRows }, (_, i) =>
		String(found.getChildAt(0)?.get(i)),
	);
}

/** DuckDB explains itself well, but to programmers. */
function explain(error: unknown): string {
	const message = error instanceof Error ? error.message : String(error);
	const find = (pattern: RegExp) => message.match(pattern)?.[1];
	const column = find(/Referenced column "(.+?)" not found/);
	if (column) {
		const near = find(/Candidate bindings: "(.+?)"/);
		return `There’s no column called “${column}”.${near ? ` Did you mean “${near}”?` : ""} Put text in single quotes, like 'paid'.`;
	}
	const table = find(/Table with name (.+?) does not exist/);
	if (table)
		return `There’s no table called “${table}”. You have ${[...loaded].join(", ")}.`;
	if (/syntax error at end of input/.test(message))
		return "The SQL stops too early. Something is missing at the end.";
	const near = find(/syntax error at or near "(.*?)"/);
	if (near) return `Something is wrong near “${near}”.`;
	const call = message.match(
		/No function matches the given name and argument types '(\w+)\((.*?)\)'/,
	);
	if (call)
		return `${call[1]}() can’t be used on ${call[2].replace(/VARCHAR/g, "text").replace(/DOUBLE|BIGINT/g, "a number")}.`;
	if (/Out of Memory|memory access|allocat/i.test(message))
		return "That needs more memory than the browser gives a page. Narrow it down with WHERE or LIMIT.";
	return message.split("\n")[0].replace(/^[\w -]+ Error: /, "");
}

/** Where a second query starts, if there is one. */
function second(db: DuckDBBindingsBase, sql: string) {
	const { offsets } = db.tokenize(sql);
	const end = [...offsets].findIndex((at) => sql[at] === ";");
	return end >= 0 && [...offsets].slice(end).some((at) => sql[at] !== ";");
}

// Arrow's numbers for types: whole, decimal, text, yes or no, day, day and time.
const NUMBER = [2, 3];
const DATES = [8, 10];
const PLAIN = [1, 5, 6, ...NUMBER, ...DATES];

/** Runs what the person wrote and gives back the answer as a table like any other. */
export async function query(sql: string): Promise<Table> {
	const { db, conn } = await ready();
	if (!sql.trim()) throw new EngineError("sql", "Write a query first.");
	try {
		if (second(db, sql))
			throw new Error("Run one query at a time. Remove the others.");
		let answer = conn.query(sql);
		const odd = answer.schema.fields.filter(
			({ type }) => !PLAIN.includes(type.typeId),
		);
		// Lists, times and gaps between dates are shown as DuckDB writes them.
		if (odd.length)
			answer = conn.query(
				`SELECT * REPLACE (${odd.map(({ name }) => `CAST("${name.replaceAll('"', '""')}" AS VARCHAR) AS "${name.replaceAll('"', '""')}"`).join()}) FROM (${sql.replace(/;\s*$/, "")}\n)`,
			);
		const cols = answer.schema.fields.map(({ name, type }, i) => ({
			name,
			type: type.typeId,
			values: answer.getChildAt(i),
		}));
		return {
			name: "query result",
			cols: cols.map(({ name }) => name),
			size: answer.numRows,
			row: (index) =>
				cols.map(({ type, values }): Cell => {
					const value = values?.get(index);
					if (value == null) return null;
					if (NUMBER.includes(type)) {
						// 0.1 + 0.2 is 0.30000000000000004 to a computer.
						const v = Number(Number(value).toPrecision(15));
						return Number.isFinite(v) ? { t: "n", v } : null;
					}
					if (DATES.includes(type))
						return dateCell(
							fromSerial(Number(value) / 86_400_000 + 25_569),
							"iso",
						);
					return String(value);
				}),
		};
	} catch (error) {
		throw new EngineError("sql", explain(error));
	}
}
