import { type Kind, mostly } from "./kind.ts";
import { type Cell, type ExcelCell, type Table, text } from "./table.ts";

const UNITS: [RegExp, number][] = [
	[/^(k|thousand)$/i, 1e3],
	[/^(l|la[kc]s?|lakhs?)$/i, 1e5],
	[/^(cr|crores?)$/i, 1e7],
	[/^(m|mn|million)$/i, 1e6],
	[/^(b|bn|billion)$/i, 1e9],
];
const AMOUNT =
	/^([-−+]?)\s*(?:₹|rs\.?|inr)?\s*([-−]?)\s*(\d{1,3}(?:,\d{2,3})+|\d+)?(\.\d+)?\s*([a-z]+)?\.?\s*(?:\/-)?\s*(dr|cr)?\.?$/i;

/** 1,23,456.50 or ₹1.5 lakh or (500) or 500/- as a number. Null if it isn't an amount. */
export function readAmount(cell: Cell, credit = false): number | null {
	if (cell && typeof cell !== "string" && cell.t === "n")
		return cell.date ? null : Number(cell.v);
	let value = text(cell).trim();
	const minus = /^\(.*\)$/.test(value);
	if (minus) value = value.slice(1, -1).trim();
	const m = value.match(AMOUNT);
	if (!m || (!m[3] && !m[4])) return null;
	let side = m[6];
	let word = m[5];
	// In a bank or ledger column "Cr" means credit, not crore.
	if (word && !side && (/^dr$/i.test(word) || (credit && /^cr$/i.test(word)))) {
		side = word;
		word = "";
	}
	const unit = word ? UNITS.find(([test]) => test.test(word))?.[1] : 1;
	if (!unit) return null;
	const size = Number((m[3] ?? "0").replaceAll(",", "") + (m[4] ?? "")) * unit;
	const negative =
		((minus !== Boolean(m[1] && m[1] !== "+")) !== Boolean(m[2])) !==
		/^dr$/i.test(side ?? "");
	// 1.15 × 100000 is 114999.99999999999 to a computer.
	return Number((negative ? -size : size).toFixed(4));
}
/** Whether a column marks money out with "Dr", which makes its "Cr" a credit. */
export function usesDrCr(table: Table, col: number) {
	for (let i = 0; i < Math.min(table.size, 2000); i++)
		if (/\d\s*dr\.?$/i.test(text(table.row(i)[col]).trim())) return true;
	return false;
}

const commas = (least: number, most: number) =>
	new Intl.NumberFormat("en-IN", {
		minimumFractionDigits: least,
		maximumFractionDigits: most,
	});
// Made once: asking for a new one per cell takes 20 seconds on a million rows.
const [plain, rupees, paise] = [commas(0, 2), commas(0, 0), commas(2, 2)];
const show = (value: number, digits?: 0 | 2) =>
	(digits === undefined ? plain : digits ? paise : rupees).format(value);
/** Commas the Indian way, 12,34,567, in any copy of Excel. */
const LAKH = (d: string) =>
	`[>=10000000]##\\,##\\,##\\,##0${d};[>=100000]##\\,##\\,##0${d};##,##0${d}`;
// ponytail: Excel's rules leave no room for negatives below -1,00,000, so those get the reader's own commas.
export function amountCell(value: number): ExcelCell {
	const d = Number.isInteger(value) ? "" : ".00";
	return {
		t: "n",
		v: value,
		z: value < 0 ? `#,##0${d}` : LAKH(d),
		w: show(value, d ? 2 : 0),
	};
}

const ONES =
	" One Two Three Four Five Six Seven Eight Nine Ten Eleven Twelve Thirteen Fourteen Fifteen Sixteen Seventeen Eighteen Nineteen".split(
		" ",
	);
const TENS = "  Twenty Thirty Forty Fifty Sixty Seventy Eighty Ninety".split(
	" ",
);
function whole(n: number): string {
	if (n < 20) return ONES[n];
	if (n < 100)
		return TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : "");
	for (const [size, name] of [
		[1e7, "Crore"],
		[1e5, "Lakh"],
		[1e3, "Thousand"],
		[100, "Hundred"],
	] as const)
		if (n >= size)
			return `${whole(Math.floor(n / size))} ${name} ${whole(n % size)}`.trim();
	return "";
}
/** As written on a cheque or an invoice. */
export function inWords(value: number): string {
	const paise = Math.round(Math.abs(value) * 100);
	const rupees = Math.floor(paise / 100);
	const rest = paise % 100;
	const main = rupees || !rest ? `Rupees ${whole(rupees) || "Zero"}` : "";
	const small = rest ? `${whole(rest)} Paise` : "";
	return `${value < 0 ? "Minus " : ""}${[main, small].filter(Boolean).join(" and ")} Only`;
}

const scales: Record<string, [number, string]> = {
	lakh: [1e5, "lakh"],
	crore: [1e7, "crore"],
	million: [1e6, "million"],
};

export const amounts: Kind = {
	check: "Amount check",
	extra: (style) => (style === "words" ? ["Amount in words"] : []),
	find: (values, heading) => {
		const named =
			/amount|amt|price|total|fee|salary|balance|rate|cost|value|mrp|₹|\brs\b|paid|due|turnover|budget|revenue|sales/i.test(
				heading,
			);
		return (
			mostly(values, (value) => readAmount(value) !== null, named) &&
			(named || values.some((v) => /,|₹|rs|la[kc]|cr/i.test(v)))
		);
	},
	prepare(table, cols, style) {
		const credit = new Map(cols.map((col) => [col, usesDrCr(table, col)]));
		return {
			fix(cell, _before, col) {
				const value = readAmount(cell, credit.get(col));
				if (value === null) return { problem: "Not an amount" };
				if (style === "words") {
					if (Math.abs(value) >= 1e13) return { problem: "Too big for words" };
					return { after: amountCell(value), extra: [inWords(value)] };
				}
				const scale = scales[style];
				if (!scale) return { after: amountCell(value) };
				const [size, name] = scale;
				// Three figures that count, so ₹4,500 is 0.045 lakh and not 0.
				const small = Math.abs(value / size) < 1 && value !== 0;
				const scaled = Number(
					small ? (value / size).toPrecision(3) : (value / size).toFixed(2),
				);
				return {
					after: `${scaled.toLocaleString("en-IN", { maximumFractionDigits: 12 })} ${name}`,
				};
			},
		};
	},
};
