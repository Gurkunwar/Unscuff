/** Filter, group and total, written out as SQL. The page's buttons are this and nothing more. */
import { readAmount } from "./amount.ts";

export type SqlType = "text" | "number" | "date" | "time";
export interface SqlColumn {
	name: string;
	type: SqlType;
	/** Cells that could not be read as a number or a date, and are blank in the table. */
	lost: number;
	/** Roughly how many different values it has. */
	distinct: number;
}
export interface SqlTable {
	/** Never needs quotes. */
	name: string;
	size: number;
	cols: SqlColumn[];
	/** The first rows as SQL sees them, to look at while writing a query. */
	rows: (string | null)[][];
}

export type Test = "is" | "not" | "has" | "more" | "less" | "blank" | "filled";
export type Fn = "count" | "sum" | "avg" | "min" | "max";
export type Part = "day" | "month" | "year";
export interface Filter {
	col: string;
	test: Test;
	value: string;
}
export interface Group {
	col: string;
	/** For dates only. */
	part: Part;
}
export interface Total {
	fn: Fn;
	col: string;
}
export interface Ask {
	filters: Filter[];
	groups: Group[];
	totals: Total[];
}

export const testsFor = (type: SqlType): Test[] =>
	type === "text"
		? ["is", "not", "has", "blank", "filled"]
		: ["is", "not", "more", "less", "blank", "filled"];
export const isDate = (type?: SqlType) => type === "date" || type === "time";

const RESERVED = new Set(
	"all analyse analyze and anti any array as asc asof asymmetric at authorization binary both by case cast check collate collation column columns concurrently constraint create cross default deferrable desc describe distinct do else end except false fetch for foreign freeze from full generated glob group having ilike in initially inner intersect into is isnull join lambda lateral leading left like limit map natural not notnull null offset on only or order outer overlaps pivot pivot_longer pivot_wider placing positional primary qualify references returning right select semi show similar some struct summarize symmetric table tablesample then to trailing true try_cast union unique unpack unpivot using variadic verbose when where window with".split(
		" ",
	),
);
export const reserved = (name: string) => RESERVED.has(name.toLowerCase());
/** A name as SQL wants it: quoted only when it has to be. */
export const quote = (name: string) =>
	/^[a-z_]\w*$/i.test(name) && !reserved(name)
		? name
		: `"${name.replaceAll('"', '""')}"`;
const literal = (value: string) => `'${value.replaceAll("'", "''")}'`;
/** "Bill no." as bill_no. */
export const plainName = (name: string) =>
	name
		.toLowerCase()
		.replace(/[^\p{L}\p{M}\p{N}]+/gu, "_")
		.replace(/^_+|_+$/g, "");

/** One line of WHERE, or null while the filter is not filled in yet. */
export function condition(
	{ col, test, value }: Filter,
	type: SqlType,
): string | null {
	const name = quote(col);
	if (test === "blank") return `${name} IS NULL`;
	if (test === "filled") return `${name} IS NOT NULL`;
	const wanted = value.trim();
	if (!wanted) return null;
	let left = name;
	let right: string;
	if (type === "text") {
		left = `lower(${name})`;
		right = literal(wanted.toLowerCase());
		if (test === "has") return `contains(${left}, ${right})`;
	} else if (isDate(type)) {
		if (!/^\d{4}-\d\d-\d\d$/.test(wanted)) return null;
		if (type === "time") left = `CAST(${name} AS DATE)`;
		right = `DATE '${wanted}'`;
	} else {
		const number = readAmount(wanted);
		if (number === null) return null;
		right = String(number);
	}
	// A blank is not “paid” either, and plain <> would drop it.
	const signs = { is: "=", not: "IS DISTINCT FROM", more: ">", less: "<" };
	return `${left} ${signs[test as keyof typeof signs]} ${right}`;
}

const WORDS = { sum: "total", avg: "average", min: "smallest", max: "largest" };
const FORMATS = { day: "%Y-%m-%d", month: "%Y-%m", year: "%Y" };

export function toSql(ask: Ask, table: SqlTable): string {
	const type = (col: string) =>
		table.cols.find(({ name }) => name === col)?.type ?? "text";
	const where = ask.filters.flatMap((f) => condition(f, type(f.col)) ?? []);

	const groups = new Map<string, string>();
	for (const { col, part } of ask.groups)
		if (isDate(type(col)))
			groups.set(
				`strftime(${quote(col)}, '${FORMATS[part]}')`,
				`${plainName(col)}_${part}`,
			);
		else groups.set(quote(col), "");
	const totals = new Map<string, string>();
	for (const { fn, col } of ask.totals)
		if (fn === "count") totals.set("count(*)", "row_count");
		else totals.set(`${fn}(${quote(col)})`, `${WORDS[fn]}_${plainName(col)}`);
	if (groups.size && !totals.size) totals.set("count(*)", "row_count");

	const lines = [...groups, ...totals].map(([sql, as]) =>
		as ? `${sql} AS ${quote(as)}` : sql,
	);
	const parts = [
		lines.length > 1
			? `SELECT\n  ${lines.join(",\n  ")}`
			: `SELECT ${lines[0] ?? "*"}`,
		`FROM ${table.name}`,
	];
	if (where.length) parts.push(`WHERE ${where.join("\n  AND ")}`);
	if (groups.size) {
		parts.push(`GROUP BY ${[...groups.keys()].join(", ")}`);
		// Months read in order; everything else is best with the biggest first.
		const [first] = groups.values();
		const [total] = totals.values();
		parts.push(`ORDER BY ${first ? quote(first) : `${quote(total)} DESC`}`);
	}
	return parts.join("\n");
}
