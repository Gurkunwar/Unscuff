import { full, loose } from "./combine.ts";
import { type ColumnKind, kindOf } from "./kinds.ts";
import type { Table } from "./table.ts";

/** Different words for one thing. */
const SAME = [
	"phone mobile contact whatsapp cell telephone",
	"customer client party buyer name account",
	"supplier vendor seller",
	"amount total value amt price net",
	"quantity qty units pcs pieces nos",
	"invoice bill voucher receipt inv",
	"date dt dated day",
	"item product goods particulars description material sku",
	"email mail",
	"address addr location",
	"city town place",
	"gstin gst gstno",
	"pin pincode postal zip",
	"employee staff worker emp",
	"birth dob born",
	"reference ref utr transaction txn",
].map((line) => line.split(" "));

const words = (heading: string) =>
	heading
		.toLowerCase()
		.split(/[^\p{L}\p{N}]+/u)
		.filter(
			(word) => word && !/^(no|number|num|the|of|rs|inr|id|code)$/.test(word),
		)
		.map((word) => {
			const group = SAME.findIndex((list) => list.includes(word));
			return group < 0 ? word : `#${group}`;
		});

/** How much two headings sound like the same thing, from 0 to 1. */
function alike(a: string, b: string) {
	if (full(a) === full(b)) return 1;
	if (loose(a) === loose(b)) return 0.95;
	const [x, y] = [words(a), words(b)];
	const both = x.filter((word) => y.includes(word)).length;
	return both ? 0.9 * (both / Math.max(x.length, y.length)) : 0;
}

/**
 * For every heading of your layout, the column of this file that belongs there, or null.
 * `wanted` says what each of your columns holds, which settles close calls.
 */
export function matchLayout(
	table: Table,
	headings: string[],
	wanted: ColumnKind[] = [],
): (number | null)[] {
	const kinds = table.cols.map((_, col) => kindOf(table, col));
	const scores = headings.flatMap((heading, to) =>
		table.cols.map((col, from) => {
			let score = alike(heading, col);
			const kind = wanted[to];
			if (kind) {
				// Only one phone column on each side: that is the one, whatever it is called.
				const lone =
					kind !== "text" &&
					kind !== "number" &&
					kinds.filter((k) => k === kind).length === 1 &&
					wanted.filter((k) => k === kind).length === 1;
				if (kinds[from] === kind) score += lone ? 0.6 : score && 0.05;
				else if (score < 0.95) score -= 0.3;
			}
			return { to, from, score };
		}),
	);
	const result: (number | null)[] = headings.map(() => null);
	const used = new Set<number>();
	for (const { to, from, score } of scores.sort((a, b) => b.score - a.score)) {
		if (score < 0.4) break;
		if (result[to] !== null || used.has(from)) continue;
		result[to] = from;
		used.add(from);
	}
	return result;
}

/** The file with your headings, in your order. */
export function applyLayout(
	table: Table,
	headings: string[],
	from: (number | null)[],
): Table {
	return {
		name: `${table.name} in your layout`,
		cols: headings,
		size: table.size,
		row(index) {
			const cells = table.row(index);
			return from.map((col) => (col === null ? null : cells[col]));
		},
	};
}
