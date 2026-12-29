/** Checks what a browser sent before anything is stored. */
import { Refuse } from "./env.ts";

const KINDS = ["text", "number", "date", "phone", "email", "gstin", "pin"];
export const FAULTS = ["missing_column", "blank", "kind", "list", "repeat"];
/** File endings we take, and what Google should call them. */
export const TYPES: Record<string, string> = {
	xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
	xls: "application/vnd.ms-excel",
	csv: "text/csv",
};

type Body = Record<string, unknown>;
const bad = (message: string) => new Refuse(400, "bad_input", message);

/** The JSON of a request, up to 64 KB. */
export async function bodyOf(request: Request): Promise<Body> {
	const text = await request.text();
	if (text.length > 65_536) throw bad("That is too much text for one link.");
	try {
		const body = JSON.parse(text || "{}");
		if (body && typeof body === "object" && !Array.isArray(body)) return body;
	} catch {}
	throw bad("We couldn’t read that request.");
}
/** One line of plain text: control characters become spaces. */
export function line(body: Body, name: string, max: number, needed = false) {
	const value = body[name] ?? "";
	if (typeof value !== "string") throw bad(`“${name}” must be text.`);
	const text = value.replace(/[\p{Cc}\p{Cf}]+/gu, " ").trim();
	if (needed && !text) throw bad(`“${name}” is empty.`);
	if (text.length > max)
		throw bad(`“${name}” can have up to ${max} characters.`);
	return text;
}
export function whole(body: Body, name: string, min: number, max: number) {
	const value = body[name];
	if (!Number.isInteger(value) || Number(value) < min || Number(value) > max)
		throw bad(`“${name}” must be from ${min} to ${max}.`);
	return Number(value);
}

export function rulesOf(body: Body) {
	const columns = (body.rules as { columns?: unknown })?.columns;
	if (!Array.isArray(columns) || columns.length < 1 || columns.length > 100)
		throw bad("A link needs from 1 to 100 columns.");
	return {
		columns: columns.map((column: Body) => {
			const name = line(column, "name", 200, true);
			if (!KINDS.includes(String(column.kind)))
				throw bad(`We don’t know what “${name}” should hold.`);
			const list = Array.isArray(column.list) ? column.list : [];
			if (list.length > 200) throw bad(`The list for “${name}” is too long.`);
			return {
				name,
				kind: String(column.kind),
				required: column.required === true,
				...(column.unique === true ? { unique: true } : {}),
				...(list.length
					? { list: list.map((value) => String(value).slice(0, 200)) }
					: {}),
			};
		}),
	};
}
