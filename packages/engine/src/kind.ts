import type { Cell, Table } from "./table.ts";

export interface Fixed {
	/** The new cell. Left out when the cell stays as it was. */
	after?: Cell;
	/** Why the cell could not be fixed. It is then left alone. */
	problem?: string;
	/** Values for the kind's extra columns. */
	extra?: Cell[];
}
/** One sort of clean-up. A tool is a kind plus the words around it. */
export interface Kind {
	/** Heading of the column that explains what could not be fixed. */
	check: string;
	extra?(style: string): string[];
	/** Whether a column looks like it needs this. */
	find(values: string[], heading: string): boolean;
	/** Looks at the chosen columns once and returns the function that fixes one cell. */
	prepare(
		table: Table,
		cols: number[],
		style: string,
	): Prepared | Promise<Prepared>;
}
export interface Prepared {
	fix(cell: Cell, before: string, col: number): Fixed;
	/** Something the person should know about how the cells were read. */
	note?: string;
}

/** Whether enough of these values pass. A heading that says so lowers the bar. */
export function mostly(
	values: string[],
	test: (value: string) => boolean,
	named = false,
) {
	return (
		values.filter((v) => test(v.trim())).length / values.length >=
		(named ? 0.2 : 0.6)
	);
}
