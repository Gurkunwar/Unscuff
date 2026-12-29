import { type Kind, mostly } from "./kind.ts";

const STATES: Record<string, string> = Object.fromEntries(
	`01 Jammu and Kashmir|02 Himachal Pradesh|03 Punjab|04 Chandigarh|05 Uttarakhand|06 Haryana|07 Delhi|08 Rajasthan|09 Uttar Pradesh|10 Bihar|11 Sikkim|12 Arunachal Pradesh|13 Nagaland|14 Manipur|15 Mizoram|16 Tripura|17 Meghalaya|18 Assam|19 West Bengal|20 Jharkhand|21 Odisha|22 Chhattisgarh|23 Madhya Pradesh|24 Gujarat|25 Daman and Diu|26 Dadra and Nagar Haveli and Daman and Diu|27 Maharashtra|28 Andhra Pradesh|29 Karnataka|30 Goa|31 Lakshadweep|32 Kerala|33 Tamil Nadu|34 Puducherry|35 Andaman and Nicobar Islands|36 Telangana|37 Andhra Pradesh|38 Ladakh|97 Other Territory|99 Centre`
		.split("|")
		.map((line) => [line.slice(0, 2), line.slice(3)]),
);
const SIGNS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const SHAPE = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z][A-Z][0-9A-Z]$/;

/** The last character of a GSTIN is worked out from the other 14, so typos show. */
export function checkDigit(first14: string) {
	let sum = 0;
	for (let i = 0; i < 14; i++) {
		const product = SIGNS.indexOf(first14[i]) * (i % 2 ? 2 : 1);
		sum += Math.floor(product / 36) + (product % 36);
	}
	return SIGNS[(36 - (sum % 36)) % 36];
}
const valid = (value: string) =>
	SHAPE.test(value) &&
	value.slice(0, 2) in STATES &&
	checkDigit(value) === value[14];

const ALIKE: Record<string, string> = {
	O: "0",
	"0": "O",
	I: "1",
	"1": "I",
	S: "5",
	"5": "S",
	Z: "2",
	"2": "Z",
	B: "8",
	"8": "B",
	G: "6",
	"6": "G",
};
/** One look-alike character swapped, if exactly one swap makes the number right. */
function meant(value: string) {
	const tries = [...value].flatMap((sign, i) => {
		const other = ALIKE[sign];
		const next = value.slice(0, i) + other + value.slice(i + 1);
		return other && valid(next) ? [next] : [];
	});
	return tries.length === 1 ? tries[0] : null;
}

export function readGstin(
	input: string,
): { gstin: string; state: string } | { problem: string } {
	const value = input.toUpperCase().replace(/[\s.-]/g, "");
	if (valid(value)) return { gstin: value, state: STATES[value.slice(0, 2)] };
	if (value.length !== 15)
		return { problem: `Has ${value.length} characters, needs 15` };
	const guess = meant(value);
	if (guess) return { problem: `Typo? Perhaps ${guess}` };
	if (!(value.slice(0, 2) in STATES))
		return { problem: "No state has this code" };
	return {
		problem: SHAPE.test(value)
			? "Typo in one of the characters"
			: "Wrong pattern",
	};
}

export const gstins: Kind = {
	check: "GSTIN check",
	extra: () => ["State"],
	find: (values, heading) =>
		mostly(
			values,
			(value) => /^\d{2}[A-Z0-9]{13}$/i.test(value.replace(/[\s.-]/g, "")),
			/gst/i.test(heading),
		),
	prepare: () => ({
		fix(_cell, before) {
			const read = readGstin(before);
			return "gstin" in read
				? { after: read.gstin, extra: [read.state] }
				: read;
		},
	}),
};
