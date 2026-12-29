import { type Kind, mostly } from "./kind.ts";

let loaded: Promise<Map<string, string[]>> | undefined;
/** District and state of every PIN code. From the India Post directory, packed as steps between codes. */
function directory() {
	loaded ??= import("./pins.json", { with: { type: "json" } }).then(
		({ default: { places, pins } }) => {
			const all = new Map<string, string[]>();
			let pin = 0;
			let place: string[] = [];
			for (const entry of pins.split(" ")) {
				const [step, index] = entry.split(".");
				pin += Number.parseInt(step, 36);
				if (index) place = places[Number.parseInt(index, 36)].split("|");
				all.set(String(pin), place);
			}
			return all;
		},
	);
	return loaded;
}

const digits = (value: string) => value.replace(/[\s-]/g, "");

export const pins: Kind = {
	check: "PIN check",
	extra: () => ["District", "State"],
	find: (values, heading) =>
		mostly(
			values,
			(value) => /^[1-9]\d{5}$/.test(digits(value)),
			/\bpin|postal|\bzip/i.test(heading),
		) && !/amount|price|total/i.test(heading),
	async prepare() {
		const all = await directory();
		return {
			fix(_cell, before) {
				const pin = digits(before);
				if (!/^[1-9]\d{5}$/.test(pin)) return { problem: "Needs 6 digits" };
				const place = all.get(pin);
				return place
					? { after: pin, extra: place }
					: { problem: "Not in the India Post list" };
			},
		};
	},
};
