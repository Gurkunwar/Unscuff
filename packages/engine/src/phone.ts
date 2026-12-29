import { type Kind, mostly } from "./kind.ts";

const MOBILE = /^(?:0{0,2}91)?0?([6-9]\d{9})$/;

/** The 10 digits of an Indian mobile number however it was typed, or the reason there aren't any. */
export function readPhone(
	value: string,
): { digits: string } | { problem: string } {
	let input = value.trim().replace(/\.0+$/, "");
	// Excel shows long numbers as 9.87654E+09. With enough digits left the number is still whole.
	const short = input.match(/^\d(?:\.(\d+))?e\+?\d+$/i);
	if (short) {
		if ((short[1]?.length ?? 0) < 8) return { problem: "Cut short by Excel" };
		input = Number(input).toFixed(0);
	}
	const parts = input.split(/[/,;&]|\bor\b/i).filter((p) => /\d{5}/.test(p));
	if (parts.length > 1) return { problem: "Two numbers in one cell" };
	const digits = input.replace(/\D/g, "");
	const found = MOBILE.exec(digits)?.[1];
	if (found)
		return /^(\d)\1{9}$/.test(found)
			? { problem: "Not a real number" }
			: { digits: found };
	if (/^(\+|00)(?!91)[1-9]/.test(input.replace(/[\s()-]/g, "")))
		return { problem: "From another country" };
	if (digits.length < 10) return { problem: "Too short" };
	if (digits.replace(/^0+/, "").length > 12) return { problem: "Too long" };
	return { problem: "Not a mobile number" };
}

const write: Record<string, (d: string) => string> = {
	spaced: (d) => `+91 ${d.slice(0, 5)} ${d.slice(5)}`,
	joined: (d) => `+91${d}`,
	plain: (d) => d,
};

export const phones: Kind = {
	check: "Phone check",
	find: (values, heading) =>
		mostly(
			values,
			(value) => "digits" in readPhone(value),
			/phone|mobile|contact|whats ?app|\bcell\b|\btel/i.test(heading),
		),
	prepare: (_table, _cols, style) => ({
		fix(_cell, before) {
			const read = readPhone(before);
			return "digits" in read ? { after: write[style](read.digits) } : read;
		},
	}),
};
