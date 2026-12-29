import type { Problem, Rules } from "@unscuff/engine";

export const faultNames: Record<string, string> = {
	missing_column: "a column was missing",
	blank: "cells were blank",
	kind: "the wrong kind of value",
	list: "values that aren’t on the list",
	repeat: "the same value twice",
};
export const kindNames: Record<string, string> = {
	text: "text",
	number: "numbers",
	date: "dates",
	phone: "phone numbers",
	email: "email addresses",
	gstin: "GSTINs",
	pin: "PIN codes",
};

/** One rule, as the sender reads it before choosing a file. */
export const ruleWords = ({
	kind,
	list,
	required,
	unique,
}: Rules["columns"][number]) =>
	[
		list?.length ? `one of ${list.join(", ")}` : kindNames[kind],
		required ? "" : "can be blank",
		unique ? "no repeats" : "",
	]
		.filter(Boolean)
		.join(", ");

/** What is wrong and where, so it can be fixed in the file. */
export function problemWords(
	{ rule, column, count, places }: Problem,
	rules: Rules,
) {
	const wanted = rules.columns.find(({ name }) => name === column);
	const cells = `${count.toLocaleString()} ${count === 1 ? "cell" : "cells"} in ${column}`;
	const more = count > places.length ? ", and more" : "";
	const lines = places.map(({ line }) => line).join(", ");
	const shown = `${places.map(({ line, value }) => `row ${line} has “${value}”`).join(", ")}${more}.`;
	const Shown = shown[0]?.toUpperCase() + shown.slice(1);
	switch (rule) {
		case "missing_column":
			return {
				title: `The column “${column}” is missing`,
				detail: "Add it, or give the right column this heading.",
			};
		case "blank":
			return {
				title: `${cells} ${count === 1 ? "is" : "are"} blank`,
				detail: `Fill in ${places.length === 1 ? "row" : "rows"} ${lines}${more}.`,
			};
		case "list":
			return {
				title: `${cells} ${count === 1 ? "isn’t" : "aren’t"} on the list`,
				detail: `${Shown} Allowed: ${wanted?.list?.slice(0, 12).join(", ")}${(wanted?.list?.length ?? 0) > 12 ? " and others" : ""}.`,
			};
		case "repeat":
			return {
				title: `${cells} ${count === 1 ? "repeats" : "repeat"} an earlier value`,
				detail: `Each one may be there once. ${Shown}`,
			};
		default:
			return {
				title: `${cells} ${count === 1 ? "doesn’t" : "don’t"} look right`,
				detail: `The column needs ${kindNames[wanted?.kind ?? "text"]}, but ${shown}`,
			};
	}
}
