import { amountCell, readAmount } from "./amount.ts";
import { dateCell, dateOrder, readDate, serial } from "./date.ts";
import { dedupe } from "./dedupe.ts";
import { type ColumnKind, fits, kindOf } from "./kinds.ts";
import { type Cell, key, type Table, text } from "./table.ts";

export interface Finding {
	title: string;
	detail: string;
	count: number;
	column: string;
	/** The tool that fixes it, if we have one. */
	tool?: string;
}
export interface Profile extends Table {
	findings: Finding[];
}

const NAMES: Record<ColumnKind, string> = {
	text: "Text",
	number: "Numbers",
	date: "Dates",
	phone: "Phone numbers",
	email: "Email addresses",
	gstin: "GSTINs",
	pin: "PIN codes",
};
const FIXES: Partial<Record<ColumnKind, string>> = {
	number: "convert-amounts",
	date: "fix-dates",
	phone: "fix-phone-numbers",
	gstin: "check-gstin",
	pin: "find-pin-codes",
};
/** Above this many different values we stop counting, to spare memory. */
const MANY = 200_000;

const rowsWord = (n: number) =>
	`${n.toLocaleString("en-IN")} ${n === 1 ? "row" : "rows"}`;
const quote = (values: string[]) => values.map((v) => `“${v}”`).join(", ");

/** Looks a file over: what every column holds, and what is wrong with it. */
export function profile(table: Table): Profile {
	const findings: Finding[] = [];
	const summary: Cell[][] = [];
	const { size } = table;

	const { removed } = dedupe(table, [], "first");
	if (removed)
		findings.push({
			title: `${rowsWord(removed)} ${removed === 1 ? "is a repeat" : "are repeats"}`,
			detail: `Everything in ${removed === 1 ? "it" : "them"} is the same as another row.`,
			count: removed,
			column: "",
			tool: "remove-duplicates",
		});

	table.cols.forEach((column, col) => {
		const kind = kindOf(table, col);
		const add = (
			count: number,
			title: string,
			detail: string,
			tool?: string,
		) => {
			if (count > 0) findings.push({ title, detail, count, column, tool });
		};
		let blank = 0;
		let errors = 0;
		let spaced = 0;
		let odd = 0;
		const oddOnes = new Set<string>();
		const forms = new Set<string>();
		/** Every spelling of a value, to find Ludhiana beside LUDHIANA. */
		const seen = new Map<
			string,
			{ text: string; count: number; other?: string }
		>();
		let recased = 0;
		const numbers: number[] = [];
		const order = kind === "date" ? dateOrder(table, col) : null;

		for (let i = 0; i < size; i++) {
			const cell = table.row(i)[col];
			const raw = text(cell);
			const value = raw.trim();
			if (!value) {
				blank++;
				continue;
			}
			if (cell && typeof cell !== "string" && cell.t === "e") {
				errors++;
				continue;
			}
			if (raw !== value || /\s{2}|\u00a0|\u200b/.test(value)) spaced++;
			if (!fits(cell, kind)) {
				odd++;
				if (oddOnes.size < 3) oddOnes.add(value);
			} else if (kind === "number") numbers.push(readAmount(cell) ?? 0);
			else if (kind === "date") {
				const read = readDate(cell, order === "month" ? "month" : "day");
				if ("y" in read) numbers.push(serial(read));
				if (typeof cell === "string")
					forms.add(value.replace(/\d+/g, "9").replace(/[a-z]+/gi, "a"));
			} else if (kind === "phone") forms.add(value.replace(/\d/g, "9"));
			const id = key(cell);
			const known = seen.get(id);
			if (known) {
				known.count++;
				if (kind === "text" && known.text !== value) {
					recased++;
					known.other ??= value;
				}
			} else if (seen.size < MANY) seen.set(id, { text: value, count: 1 });
		}

		const filled = size - blank;
		add(
			errors,
			`${rowsWord(errors)} with a broken formula in ${column}`,
			"Excel shows an error such as #REF! or #N/A there.",
		);
		if (filled && blank < size * 0.5)
			add(
				blank,
				`${rowsWord(blank)} with nothing in ${column}`,
				`The other ${filled.toLocaleString("en-IN")} have a value.`,
			);
		if (kind !== "text")
			add(
				odd,
				`${rowsWord(odd)} in ${column} ${odd === 1 ? "doesn’t" : "don’t"} fit`,
				`The column holds ${NAMES[kind].replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase())}, but we found ${quote([...oddOnes])}.`,
				FIXES[kind],
			);
		if (forms.size > 1)
			add(
				filled,
				`${column} is written ${forms.size} different ways`,
				kind === "date" && order === "both"
					? "Some start with the day and some with the month."
					: "One way makes sorting and matching work.",
				FIXES[kind],
			);
		add(
			spaced,
			`${rowsWord(spaced)} with stray spaces in ${column}`,
			"They look fine but don’t match the same value without them.",
			"clean-text",
		);
		if (recased) {
			const pair = [...seen.values()].find((v) => v.other);
			add(
				recased,
				`${column} spells the same value differently`,
				`For example ${quote([pair?.text ?? "", pair?.other ?? ""])}.`,
				"clean-text",
			);
		}
		// A column where nearly everything is different is an ID, so a repeat is suspicious.
		const repeats = filled - seen.size;
		if (
			seen.size < MANY &&
			filled > 20 &&
			kind !== "date" &&
			repeats < filled * 0.05 &&
			(kind !== "number" || /\b(no|id|code|number)\b/i.test(column))
		)
			add(
				repeats,
				`${rowsWord(repeats)} ${repeats === 1 ? "repeats" : "repeat"} a value in ${column}`,
				`Nearly every other one is different. For example ${quote([[...seen.values()].find((v) => v.count > 1)?.text ?? ""])}.`,
				"remove-duplicates",
			);

		let low: Cell = "";
		let high: Cell = "";
		if (numbers.length) {
			numbers.sort((a, b) => a - b);
			const at = (share: number) =>
				numbers[Math.floor((numbers.length - 1) * share)];
			const show = (value: number) =>
				kind === "date" ? dateFrom(value) : amountCell(value);
			low = show(numbers[0]);
			high = show(numbers[numbers.length - 1]);
			// Far outside the middle half of the values, on a wide margin.
			const room = (at(0.75) - at(0.25)) * 5;
			if (kind === "number" && numbers.length >= 20 && room > 0) {
				const far = numbers.filter(
					(n) => n < at(0.25) - room || n > at(0.75) + room,
				);
				if (far.length > 0 && far.length <= Math.max(2, numbers.length * 0.02))
					add(
						far.length,
						`${rowsWord(far.length)} in ${column} ${far.length === 1 ? "is" : "are"} far from the rest`,
						`Most are between ${text(amountCell(at(0.25)))} and ${text(amountCell(at(0.75)))}, but one is ${text(amountCell(far[far.length - 1]))}.`,
					);
			}
		}
		const count = (n: number): Cell => ({ t: "n", v: n });
		summary.push([
			column,
			NAMES[kind],
			count(filled),
			count(blank),
			seen.size < MANY ? count(seen.size) : `over ${MANY}`,
			low,
			high,
		]);
	});

	findings.sort((a, b) => b.count - a.count);
	const list = findings.map(({ title, detail, column, count }) => [
		title,
		detail,
		column,
		{ t: "n", v: count },
	]);
	return {
		name: "Columns",
		cols: [
			"Column",
			"Holds",
			"Filled",
			"Blank",
			"Different",
			"Lowest",
			"Highest",
		],
		size: summary.length,
		row: (index) => summary[index],
		more: [
			{
				name: "To fix",
				cols: ["What we found", "Why it matters", "Column", "How many"],
				size: list.length,
				row: (index) => list[index],
			},
		],
		findings,
	};
}

const dateFrom = (value: number) => {
	const read = readDate({ t: "n", v: value, date: true });
	return "y" in read ? dateCell(read) : "";
};
