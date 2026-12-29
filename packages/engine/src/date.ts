import { type Kind, mostly } from "./kind.ts";
import { type Cell, type ExcelCell, type Table, text } from "./table.ts";

export interface Day {
	y: number;
	m: number;
	d: number;
	/** " 14:30", or nothing. */
	time: string;
}
type Read = Day | { problem: string } | { first: number; second: number };

const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
const DAY = 86_400_000;
/** Excel counts days from here. */
const EPOCH = 25_569;

export const serial = ({ y, m, d }: Day) => Date.UTC(y, m - 1, d) / DAY + EPOCH;
export function fromSerial(value: number): Day {
	const date = new Date(Math.round((value - EPOCH) * DAY));
	const pad = (n: number) => String(n).padStart(2, "0");
	const h = date.getUTCHours();
	const min = date.getUTCMinutes();
	return {
		y: date.getUTCFullYear(),
		m: date.getUTCMonth() + 1,
		d: date.getUTCDate(),
		time: h || min ? ` ${pad(h)}:${pad(min)}` : "",
	};
}

/** Two-digit years the way Excel reads them: 29 is 2029, 30 is 1930. */
const year = (value: string) =>
	value.length > 2
		? Number(value)
		: Number(value) + (Number(value) < 30 ? 2000 : 1900);

function check(y: number, m: number, d: number, time: string): Read {
	const date = new Date(Date.UTC(y, m - 1, d));
	return date.getUTCMonth() === m - 1 && date.getUTCDate() === d && y > 1899
		? { y, m, d, time }
		: { problem: "Not a real date" };
}

function readTime(value: string): string | null {
	if (!value.trim()) return "";
	const found = value.match(
		/^[T,\s]+(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?\s*(am|pm)?\s*(?:Z|[+-]\d{2}:?\d{2})?$/i,
	);
	if (!found) return null;
	let hour = Number(found[1]);
	if (found[3]) hour = (hour % 12) + (/pm/i.test(found[3]) ? 12 : 0);
	if (hour > 23 || Number(found[2]) > 59) return null;
	return hour || Number(found[2])
		? ` ${String(hour).padStart(2, "0")}:${found[2]}`
		: "";
}

/** Reads a date however it was typed. 03/04/2027 comes back as two numbers until we know the order. */
export function readDate(cell: Cell, order?: "day" | "month"): Read {
	if (cell && typeof cell !== "string" && cell.t === "n" && cell.date)
		return fromSerial(Number(cell.v));
	const value = text(cell)
		.trim()
		.replace(/^(mon|tue|wed|thu|fri|sat|sun)[a-z]*[,\s]+/i, "");
	const none = { problem: "Not a date" };
	// A bare 46027 is a date that lost its format in a CSV.
	if (/^[2-6]\d{4}$/.test(value)) return fromSerial(Number(value));

	let m = value.match(/^(\d{4})[-/.\s](\d{1,2})[-/.\s](\d{1,2})(?!\d)(.*)$/);
	if (m) {
		const time = readTime(m[4]);
		return time === null
			? none
			: check(Number(m[1]), Number(m[2]), Number(m[3]), time);
	}
	m = value.match(
		/^(\d{1,2})(?:st|nd|rd|th)?[-/.\s,]*([a-z]{3,9})\.?[-/.\s,']*(\d{4}|\d{2})(?!\d)(.*)$/i,
	);
	const us = value.match(
		/^([a-z]{3,9})\.?[-/.\s]*(\d{1,2})(?:st|nd|rd|th)?[-/.\s,]+(\d{4}|\d{2})(?!\d)(.*)$/i,
	);
	const named = m
		? { d: m[1], month: m[2], y: m[3], rest: m[4] }
		: us && { d: us[2], month: us[1], y: us[3], rest: us[4] };
	if (named) {
		const month = MONTHS.indexOf(named.month.slice(0, 3).toLowerCase()) + 1;
		const time = readTime(named.rest);
		return month === 0 || time === null
			? none
			: check(year(named.y), month, Number(named.d), time);
	}
	m = value.match(/^(\d{1,2})[-/.\s](\d{1,2})[-/.\s](\d{4}|\d{2})(?!\d)(.*)$/);
	if (!m) return none;
	const time = readTime(m[4]);
	if (time === null) return none;
	const [first, second] = [Number(m[1]), Number(m[2])];
	const day = order ?? (first > 12 ? "day" : second > 12 ? "month" : null);
	if (!day) return { first, second };
	// A value that can only be read one way is read that way, whatever the rest of the column does.
	const dayFirst = first > 12 || (second <= 12 && day === "day");
	return dayFirst
		? check(year(m[3]), second, first, time)
		: check(year(m[3]), first, second, time);
}

/** Whether a column writes the day or the month first. Null means nothing in it tells. */
export function dateOrder(
	table: Table,
	col: number,
): "day" | "month" | "both" | null {
	let day = 0;
	let month = 0;
	for (let i = 0; i < table.size; i++) {
		const cell = table.row(i)[col];
		if (typeof cell !== "string" && cell?.date) continue;
		const m = text(cell)
			.trim()
			.match(/^(\d{1,2})[-/.\s](\d{1,2})[-/.\s]\d/);
		if (!m) continue;
		if (Number(m[1]) > 12) day++;
		else if (Number(m[2]) > 12) month++;
	}
	return day && month ? "both" : day ? "day" : month ? "month" : null;
}

const pad = (n: number) => String(n).padStart(2, "0");
const title = (m: number) =>
	MONTHS[m - 1].replace(/^./, (c) => c.toUpperCase());
const styles: Record<string, { z: string; show(day: Day): string }> = {
	slash: {
		z: "dd/mm/yyyy",
		show: ({ y, m, d }) => `${pad(d)}/${pad(m)}/${y}`,
	},
	iso: { z: "yyyy-mm-dd", show: ({ y, m, d }) => `${y}-${pad(m)}-${pad(d)}` },
	name: { z: "d mmm yyyy", show: ({ y, m, d }) => `${d} ${title(m)} ${y}` },
};
/** A real Excel date, so it sorts and filters, that shows the chosen way. */
export function dateCell(day: Day, style = "slash"): ExcelCell {
	const { z, show } = styles[style];
	const [h, min] = day.time.trim().split(":").map(Number);
	return {
		t: "n",
		v: serial(day) + (day.time ? (h * 60 + min) / 1440 : 0),
		z: day.time ? `${z} hh:mm` : z,
		w: show(day) + day.time,
		date: true,
	};
}

export const dates: Kind = {
	check: "Date check",
	find: (values, heading) =>
		mostly(
			values,
			(value) => !/^\d+$/.test(value) && !("problem" in readDate(value)),
			/date|\bdob\b|birth|joined|\bday\b/i.test(heading),
		),
	/** `style` is how to write dates, plus "+month" if unclear ones start with the month. */
	prepare(table, cols, style) {
		const [look, forced] = style.split("+");
		const orders = new Map(cols.map((col) => [col, dateOrder(table, col)]));
		const all = [...orders.values()];
		const note = all.includes("both")
			? "both"
			: all.includes("day")
				? "day"
				: all.includes("month")
					? "month"
					: "unknown";
		return {
			note,
			fix(cell, _before, col) {
				const order = orders.get(col);
				let read = readDate(
					cell,
					order === "both" ? undefined : (order ?? undefined),
				);
				if ("first" in read) {
					// The column mixes both orders, so only the person can say.
					if (order === "both" && !forced)
						return { problem: "Day or month first?" };
					read = readDate(cell, forced === "month" ? "month" : "day");
				}
				if ("problem" in read) return { problem: read.problem };
				return "y" in read ? { after: dateCell(read, look) } : {};
			},
		};
	},
};
