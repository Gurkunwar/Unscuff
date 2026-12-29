import { amountCell, readAmount } from "./amount.ts";
import { dateOrder, readDate } from "./date.ts";
import { kindOf } from "./kinds.ts";
import { type Cell, EngineError, key, type Table, text } from "./table.ts";

/** The columns a sales report is made from, by place. */
export interface Roles {
	amount: number | null;
	date: number | null;
	order: number | null;
	product: number | null;
	quantity: number | null;
	customer: number | null;
	place: number | null;
	status: number | null;
}
export type Role = keyof Roles;

/** Headings to look for, best first. The first words are what Shopify, Amazon, Flipkart and Meesho use. */
const LOOK: Record<Role, RegExp[]> = {
	amount: [
		/^total$/i,
		/^item[- ]price$/i,
		/final.*(amount|price)/i,
		/(order|invoice|net|grand).*(total|amount|value)/i,
		/amount|total|revenue|sales/i,
		/price|value/i,
	],
	date: [
		/^created at$/i,
		/^purchase[- ]date$/i,
		/order.*date/i,
		/date/i,
		/paid at/i,
	],
	order: [
		/^(order[- ]?id|amazon-order-id)$/i,
		/(order|sub ?order|invoice|bill).*(id|no|number)/i,
		/^name$/i,
	],
	product: [
		/lineitem name/i,
		/product[- ]?(name|title)/i,
		/item[- ]?name/i,
		/product|item|sku/i,
	],
	quantity: [/lineitem quantity/i, /quantity|\bqty\b|units/i],
	customer: [
		/billing name|buyer[- ]name|customer[- ]?name/i,
		/^(customer|buyer|party|client)/i,
		/email/i,
	],
	place: [
		/shipping (province name|city)/i,
		/ship[- ]?(state|city)/i,
		/\bstate\b/i,
		/city|region|place/i,
	],
	status: [/financial status/i, /order.*status/i, /status|reason for credit/i],
};
/** Orders that brought no money. */
const LOST = /cancel|refund|void|return|\brto\b|failed/i;

export function findRoles(table: Table): Roles {
	const kinds = table.cols.map((_, col) => kindOf(table, col));
	const used = new Set<number>();
	const pick = (role: Role) => {
		for (const look of LOOK[role]) {
			const col = table.cols.findIndex((heading, i) => {
				if (used.has(i) || !look.test(heading)) return false;
				if (role === "amount" || role === "quantity")
					return kinds[i] === "number";
				return role === "date" ? kinds[i] === "date" : kinds[i] !== "date";
			});
			if (col >= 0) {
				used.add(col);
				return col;
			}
		}
		return null;
	};
	const amount = pick("amount");
	return {
		amount,
		date: pick("date"),
		order: pick("order"),
		product: pick("product"),
		quantity: pick("quantity"),
		customer: pick("customer"),
		place: pick("place"),
		status: pick("status"),
	};
}

export interface Bar {
	name: string;
	value: number;
	/** The value as shown, ₹ left out because we don't know the currency. */
	shown: string;
}
export interface Report extends Table {
	figures: { label: string; value: string; note: string }[];
	groups: { title: string; bars: Bar[] }[];
}

const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
const TOP = 10;

/** Totals, months and best sellers from one app's order export. */
export function report(table: Table, roles: Roles): Report {
	const { amount } = roles;
	if (amount === null)
		throw new EngineError(
			"no_amount",
			"Pick the column with the order amount.",
		);
	const at = (cells: Cell[], role: Role) => {
		const col = roles[role];
		return col === null ? "" : text(cells[col]).trim();
	};
	const order = roles.date === null ? null : dateOrder(table, roles.date);
	type Sum = { name: string; value: number; orders: number; units: number };
	const months = new Map<string, Sum>();
	const products = new Map<string, Sum>();
	const customers = new Map<string, Sum>();
	const places = new Map<string, Sum>();
	const put = (
		into: Map<string, Sum>,
		id: string,
		name: string,
		value: number,
		units: number,
		isOrder: boolean,
	) => {
		const sum = into.get(id) ?? { name, value: 0, orders: 0, units: 0 };
		sum.value += value;
		sum.units += units;
		if (isOrder) sum.orders++;
		into.set(id, sum);
	};

	const orders = new Set<string>();
	/** What the last row of an order said, for exports that leave its other rows blank. */
	let last: Cell[] = [];
	let total = 0;
	let count = 0;
	let lost = 0;
	let lostValue = 0;
	let unread = 0;
	for (let i = 0; i < table.size; i++) {
		let cells = table.row(i);
		const id =
			roles.order === null ? String(i) : key(cells[roles.order]) || String(i);
		const isFirst = !orders.has(id);
		orders.add(id);
		// Shopify writes the order once and leaves it out of the lines for its other products.
		const blank = !text(cells[amount]).trim();
		if (!isFirst && blank)
			cells = cells.map((c, n) => (text(c).trim() ? c : last[n]));
		else last = cells;
		const value = blank ? (isFirst ? null : 0) : readAmount(cells[amount]);
		if (value === null) {
			unread++;
			continue;
		}
		if (LOST.test(at(cells, "status"))) {
			if (isFirst) lost++;
			lostValue += value;
			continue;
		}
		total += value;
		if (isFirst) count++;
		const units =
			roles.quantity === null ? 1 : (readAmount(cells[roles.quantity]) ?? 1);
		if (roles.date !== null) {
			const read = readDate(
				cells[roles.date],
				order === "month" ? "month" : "day",
			);
			if ("y" in read)
				put(
					months,
					`${read.y}-${String(read.m).padStart(2, "0")}`,
					`${MONTHS[read.m - 1]} ${read.y}`,
					value,
					units,
					isFirst,
				);
		}
		for (const [role, into] of [
			["product", products],
			["customer", customers],
			["place", places],
		] as const) {
			const name = at(cells, role);
			if (name) put(into, key(name), name, value, units, isFirst);
		}
	}
	if (count === 0)
		throw new EngineError(
			"no_amount",
			`We found no amounts in ${table.cols[amount]}. Pick another column.`,
		);

	const money = (n: number) => text(amountCell(Math.round(n)));
	const number = (n: number) => n.toLocaleString("en-IN");
	const best = (sums: Map<string, Sum>, by: "value" | "units" = "value") =>
		[...sums.values()].sort((a, b) => b[by] - a[by]);
	// When an order has many products the total can't be shared out, so count units instead.
	const shared = orders.size < table.size && roles.product !== null;
	const lists: { title: string; sums: Sum[]; by: "value" | "units" }[] = [
		{
			title: "Months",
			sums: [...months]
				.sort(([a], [b]) => a.localeCompare(b))
				.map(([, sum]) => sum),
			by: "value",
		},
		{
			title: shared ? "Products by units" : "Products",
			sums: best(products, shared ? "units" : "value"),
			by: shared ? "units" : "value",
		},
		{ title: "Places", sums: best(places), by: "value" },
		{ title: "Customers", sums: best(customers), by: "value" },
	];
	const filled = lists.filter(({ sums }) => sums.length > 0);

	const all = [...months]
		.sort(([a], [b]) => a.localeCompare(b))
		.map(([, m]) => m);
	const [before, latest] = all.slice(-2);
	const step =
		latest && before?.value ? (latest.value / before.value - 1) * 100 : null;
	const figures = [
		{
			label: "Sales",
			value: money(total),
			note:
				step === null
					? `from ${number(count)} orders`
					: `${latest.name} is ${step < 0 ? "down" : "up"} ${Math.abs(step).toFixed(0)}% on ${before.name}`,
		},
		{
			label: "Orders",
			value: number(count),
			note: unread
				? `${number(unread)} rows had no amount`
				: lost
					? `${number(lost)} more were cancelled or returned`
					: "none cancelled or returned",
		},
		{
			label: "Average order",
			value: money(total / count),
			note: customers.size
				? `${number(customers.size)} customers`
				: `${number(table.size)} rows`,
		},
	];
	const cell = (n: number): Cell => ({ t: "n", v: n });
	const sheets = filled.map(
		({ title, sums }): Table => ({
			name: title.split(" ")[0],
			cols: [title.split(" ")[0].replace(/s$/, ""), "Sales", "Orders", "Units"],
			size: sums.length,
			row: (i) => [
				sums[i].name,
				amountCell(Math.round(sums[i].value * 100) / 100),
				cell(sums[i].orders),
				cell(sums[i].units),
			],
		}),
	);
	const facts: Cell[][] = [
		["Sales", amountCell(Math.round(total * 100) / 100)],
		["Orders", cell(count)],
		["Average order", amountCell(Math.round((total / count) * 100) / 100)],
		["Cancelled or returned orders", cell(lost)],
		["Value of those", amountCell(Math.round(lostValue * 100) / 100)],
		["Rows without an amount", cell(unread)],
	];
	return {
		name: "Summary",
		cols: ["Figure", "Value"],
		size: facts.length,
		row: (i) => facts[i],
		more: sheets,
		figures,
		groups: filled.map(({ title, sums, by }) => ({
			title,
			bars: (title === "Months" ? sums.slice(-12) : sums.slice(0, TOP)).map(
				(sum) => ({
					name: sum.name,
					value: sum[by],
					shown: by === "units" ? number(sum.units) : money(sum.value),
				}),
			),
		})),
	};
}
