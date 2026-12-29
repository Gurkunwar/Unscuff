import { full, loose } from "./combine.ts";
import { type ColumnKind, fits, kindOf } from "./kinds.ts";
import { key, type Table, text } from "./table.ts";

export interface Rule {
	name: string;
	kind: ColumnKind;
	/** Every row must have a value. */
	required: boolean;
	/** No value may be there twice. */
	unique?: boolean;
	/** The only values allowed, if there are any here. */
	list?: string[];
}
export interface Rules {
	columns: Rule[];
}
export type Fault = "missing_column" | "blank" | "kind" | "list" | "repeat";
export interface Problem {
	rule: Fault;
	column: string;
	count: number;
	/** The first few places, with the row number Excel shows. */
	places: { line: number; value: string }[];
}

const PLACES = 5;

/** Good starting rules, read from a file that is already right. */
export function suggestRules(table: Table): Rules {
	return {
		columns: table.cols.map((name, col) => {
			const kind = kindOf(table, col);
			const seen = new Map<string, string>();
			let filled = 0;
			for (let i = 0; i < table.size; i++) {
				const value = key(table.row(i)[col]);
				if (!value) continue;
				filled++;
				if (!seen.has(value)) seen.set(value, text(table.row(i)[col]).trim());
			}
			// A few words that come back again and again are a list to pick from.
			const isList =
				kind === "text" && seen.size <= 8 && filled >= seen.size * 3;
			return {
				name,
				kind,
				required: filled === table.size,
				...(isList ? { list: [...seen.values()].sort() } : {}),
			};
		}),
	};
}

/** Where each rule's column is in a file, by heading. -1 if it is missing. */
function locate(table: Table, rules: Rules) {
	const exact = table.cols.map(full);
	const near = table.cols.map(loose);
	return rules.columns.map(({ name }) => {
		const at = exact.indexOf(full(name));
		return at >= 0 ? at : near.indexOf(loose(name));
	});
}

/** Everything that is wrong with a file, with row numbers, ready to be fixed. Empty means it passes. */
export function validate(table: Table, rules: Rules): Problem[] {
	const at = locate(table, rules);
	const found: Problem[] = [];
	rules.columns.forEach((rule, r) => {
		const col = at[r];
		if (col < 0) {
			found.push({
				rule: "missing_column",
				column: rule.name,
				count: 1,
				places: [],
			});
			return;
		}
		const problems = new Map<Fault, Problem>();
		const add = (fault: Fault, i: number, value: string) => {
			const problem = problems.get(fault) ?? {
				rule: fault,
				column: rule.name,
				count: 0,
				places: [],
			};
			problem.count++;
			if (problem.places.length < PLACES)
				problem.places.push({ line: table.line?.(i) ?? i + 2, value });
			problems.set(fault, problem);
		};
		const allowed = rule.list?.length ? new Set(rule.list.map(key)) : null;
		const seen = new Set<string>();
		for (let i = 0; i < table.size; i++) {
			const cell = table.row(i)[col];
			const value = text(cell).trim();
			if (!value) {
				if (rule.required) add("blank", i, "");
				continue;
			}
			if (!fits(cell, rule.kind)) add("kind", i, value);
			else if (allowed && !allowed.has(key(cell))) add("list", i, value);
			if (rule.unique) {
				if (seen.has(key(cell))) add("repeat", i, value);
				seen.add(key(cell));
			}
		}
		found.push(...problems.values());
	});
	return found;
}
