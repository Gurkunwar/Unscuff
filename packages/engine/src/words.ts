import type { Kind } from "./kind.ts";

/** Characters nobody can see: zero-width marks, control codes, soft hyphens. */
const HIDDEN =
	// biome-ignore lint/suspicious/noControlCharactersInRegex: finding control characters is the job
	/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u00ad\u200b\u200e\u200f\u2060\ufeff]/g;
const tidy = (value: string) =>
	value.replace(HIDDEN, "").replace(/\s+/g, " ").trim();

const SMALL = /^(and|of|the|in|on|at|by|for|to|or|a|an)$/;
function titled(value: string) {
	const shouting = value === value.toUpperCase();
	return value
		.split(" ")
		.map((word, i) => {
			// SBI and J.K. stay as they are, unless the whole cell is in capitals.
			if (!shouting && word === word.toUpperCase()) return word;
			const low = word.toLowerCase();
			if (i > 0 && SMALL.test(low)) return low;
			return low.replace(/(^|[-/(.'’"])(\p{L})/gu, (_, before, letter) =>
				before === "'" || before === "’"
					? before + letter
					: before + letter.toUpperCase(),
			);
		})
		.join(" ");
}

const cases: Record<string, (value: string) => string> = {
	keep: (value) => value,
	title: titled,
	upper: (value) => value.toUpperCase(),
	lower: (value) => value.toLowerCase(),
};

export const texts: Kind = {
	check: "Text check",
	// Columns that hold words. Codes, numbers, dates and emails keep their capitals.
	find: (values) =>
		values.filter((v) => /^[^\d@]*\p{L}{2}[^\d@]*$/u.test(v)).length >=
			values.length * 0.6 || values.some((v) => tidy(v) !== v),
	prepare: (table, cols, style) => {
		const wordy = new Set(
			cols.filter((col) => {
				const size = Math.min(table.size, 500);
				let codes = 0;
				let filled = 0;
				for (let i = 0; i < size; i++) {
					const cell = table.row(i)[col];
					if (!cell) continue;
					filled++;
					if (typeof cell !== "string" ? cell.t !== "s" : /\d|@/.test(cell))
						codes++;
				}
				return codes < filled * 0.4;
			}),
		);
		return {
			fix(cell, _before, col) {
				if (!cell || (typeof cell !== "string" && cell.t !== "s")) return {};
				const value = tidy(typeof cell === "string" ? cell : String(cell.v));
				return { after: wordy.has(col) ? cases[style](value) : value };
			},
		};
	},
};
