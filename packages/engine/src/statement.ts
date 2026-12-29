import { amountCell, readAmount } from "./amount.ts";
import { type Day, dateCell, readDate } from "./date.ts";
import { type Cell, EngineError, type Table } from "./table.ts";

/** One piece of text on a page: where it starts and ends, and its height from the top. */
interface Piece {
	text: string;
	left: number;
	right: number;
	y: number;
}
export interface Entry {
	date: Day;
	details: string;
	ref: string;
	/** Money out is negative. */
	amount: number;
	balance: number | null;
	/** The balance does not follow from the row before. */
	wrong: boolean;
}
export interface Statement extends Table {
	entries: Entry[];
	/** Rows whose balance was checked, and how many did not add up. */
	checked: number;
	wrong: number;
	moneyIn: number;
	moneyOut: number;
}

type Role =
	| "date"
	| "value"
	| "details"
	| "ref"
	| "debit"
	| "credit"
	| "amount"
	| "balance"
	| "other";
/** What a bank calls each column. The order matters: "Value Date" is not the date we want. */
const ROLES: [Role, RegExp][] = [
	["value", /value\s*(date|dt)/i],
	["date", /\bdate\b|\bdt\b/i],
	["balance", /balance/i],
	["debit", /withdraw|debit|paid out|\bdr\b(?!.*\bcr\b)/i],
	["credit", /deposit|credit|paid in|(?<!\bdr\b.*)\bcr\b/i],
	["ref", /\bref|ch(e)?q|instrument|\btran.*id\b|\butr\b/i],
	["details", /narration|particular|description|remark|detail|transaction/i],
	["amount", /amount|\bamt\b/i],
];
const NUMERIC: Role[] = ["debit", "credit", "amount", "balance"];
const MONEY =
	/^[-+(]?\s*(?:₹|rs\.?|inr)?\s*[\d,]*\d\.\d{2}\)?\s*(?:cr|dr)?\.?$/i;
const NOISE =
	/^(page\b|statement (of|summary)|opening balance|closing balance|grand total|total\b|brought forward|carried forward|b\/f|c\/f|generated|this is a|\*|registered office|end of)/i;

interface Column {
	role: Role;
	left: number;
	right: number;
}

/** Groups the pieces of a page into lines, top to bottom. */
function lines(pieces: Piece[]): Piece[][] {
	const result: Piece[][] = [];
	for (const piece of [...pieces].sort(
		(a, b) => a.y - b.y || a.left - b.left,
	)) {
		const line = result.at(-1);
		if (line && piece.y - line[0].y < 3) line.push(piece);
		else result.push([piece]);
	}
	for (const line of result) line.sort((a, b) => a.left - b.left);
	return result;
}

/** Joins pieces that touch, because a PDF may break one value into several. */
function cells(line: Piece[]): Piece[] {
	const result: Piece[] = [];
	for (const piece of line) {
		const last = result.at(-1);
		if (last && piece.left - last.right < 3.5) {
			last.text += (piece.left - last.right > 0.8 ? " " : "") + piece.text;
			last.right = Math.max(last.right, piece.right);
		} else result.push({ ...piece });
	}
	return result;
}

/** Reads the headings, which a bank may break over two or three lines. */
function headings(rows: Piece[][], at: number): Column[] | null {
	const base = cells(rows[at]);
	if (!base.some(({ text }) => /\bdate\b|\bdt\b/i.test(text))) return null;
	const all = base.map((cell) => ({ ...cell }));
	for (const near of [at - 1, at + 1, at + 2]) {
		const row = rows[near];
		if (!row || Math.abs(row[0].y - rows[at][0].y) > 24) continue;
		// A line with a date or an amount in it is the first entry, not a heading.
		const extra = cells(row);
		if (extra.some(({ text }) => /\d/.test(text))) break;
		for (const cell of extra) {
			const under = all.find((h) => cell.left < h.right && cell.right > h.left);
			if (under) {
				under.text =
					near < at
						? `${cell.text} ${under.text}`
						: `${under.text} ${cell.text}`;
				under.left = Math.min(under.left, cell.left);
				under.right = Math.max(under.right, cell.right);
			} else if (ROLES.some(([, look]) => look.test(cell.text))) all.push(cell);
		}
	}
	all.sort((a, b) => a.left - b.left);
	const used = new Set<Role>();
	const columns = all.map(({ text, left, right }): Column => {
		const role =
			ROLES.find(([role, look]) => !used.has(role) && look.test(text))?.[0] ??
			"other";
		used.add(role);
		return { role, left, right };
	});
	const has = (...roles: Role[]) => roles.some((role) => used.has(role));
	return has("date") && has("debit", "credit", "amount") && columns.length >= 3
		? columns
		: null;
}

/** The column a value belongs to: the one it lines up with best on either side or in the middle. */
function nearest(piece: Piece, columns: Column[]): Column {
	const gap = (c: Column) =>
		Math.min(
			Math.abs(c.left - piece.left),
			Math.abs(c.right - piece.right),
			Math.abs((c.left + c.right) / 2 - (piece.left + piece.right) / 2),
		);
	return columns.reduce((best, c) => (gap(c) < gap(best) ? c : best));
}

interface Raw {
	date: Day;
	details: string[];
	ref: string[];
	debit: number | null;
	credit: number | null;
	amount: { value: number; side: string } | null;
	balance: number | null;
}

/** Turns the text of a statement into entries, whichever bank it came from. */
export function readEntries(pages: Piece[][]): Raw[] {
	const entries: Raw[] = [];
	let columns: Column[] | null = null;
	for (const page of pages) {
		const rows = lines(page);
		let start = 0;
		for (let i = 0; i < rows.length; i++) {
			const found = headings(rows, i);
			if (found) {
				columns = found;
				start = i + 1;
				break;
			}
		}
		if (!columns) continue;
		const known: Column[] = columns;
		const dateColumn = known.find(({ role }) => role === "date") as Column;
		const numeric = known.filter(({ role }) => NUMERIC.includes(role));
		// Serial numbers and value dates get a place of their own, so they don't end up in the details.
		const wordy = known.filter(
			({ role }) => !NUMERIC.includes(role) && role !== "date",
		);
		const details =
			wordy.find(({ role }) => role === "details") ??
			wordy.find(({ role }) => role === "other");
		const firstNumber = Math.min(...numeric.map(({ left }) => left));
		let open = false;
		let lastY = 0;
		for (const row of rows.slice(start)) {
			let parts = cells(row);
			const whole = parts
				.map(({ text }) => text)
				.join(" ")
				.trim();
			// The date is the first thing in its column. "01 Apr 2027" may be in one piece with the details.
			const head = parts.find(
				(p) =>
					Math.abs(p.left - dateColumn.left) < 25 ||
					(p.left < dateColumn.right && p.right > dateColumn.left),
			);
			const m = head?.text
				.trim()
				.match(
					/^(\d{1,2}[-/. ](?:\d{1,2}|[a-z]{3,9})[-/., ]*\d{2,4}|\d{4}-\d{2}-\d{2})(?!\d)\s*(.*)$/i,
				);
			const read = m ? readDate(m[1], "day") : null;
			if (head && m && read && "y" in read) {
				parts = parts.flatMap((p) =>
					p !== head
						? [p]
						: m[2]
							? [{ ...p, text: m[2], left: p.right - 1 }]
							: [],
				);
				entries.push({
					date: { ...read, time: "" },
					details: [],
					ref: [],
					debit: null,
					credit: null,
					amount: null,
					balance: null,
				});
				open = true;
			} else if (!open || NOISE.test(whole) || row[0].y - lastY > 30) {
				open = false;
				continue;
			}
			lastY = row[0].y;
			const entry = entries[entries.length - 1];
			for (const part of parts) {
				const value = part.text.trim();
				if (MONEY.test(value) && part.right > firstNumber - 20) {
					const { role } = nearest(part, numeric);
					const number = readAmount(value.replace(/\s*(cr|dr)\.?$/i, ""));
					const side = value.match(/(cr|dr)\.?$/i)?.[1].toLowerCase() ?? "";
					if (number === null) continue;
					if (role === "balance")
						entry.balance ??= side === "dr" ? -number : number;
					else if (role === "debit") entry.debit ??= Math.abs(number);
					else if (role === "credit") entry.credit ??= Math.abs(number);
					else entry.amount ??= { value: number, side };
				} else if (/^(cr|dr)\.?$/i.test(value)) {
					if (entry.amount && !entry.amount.side)
						entry.amount.side = value.slice(0, 2).toLowerCase();
				} else if (part.left < firstNumber && value && wordy.length) {
					const column = nearest(part, wordy);
					if (column === details) entry.details.push(value);
					else if (column.role === "ref") entry.ref.push(value);
				}
			}
		}
	}
	return entries.filter(
		({ debit, credit, amount }) => debit || credit || amount,
	);
}

const cents = (n: number) => Math.round(n * 100);

/** Works out money in and out, and uses the running balance to prove every row. */
export function settle(raw: Raw[]): Entry[] {
	const signed = raw.map(({ debit, credit, amount }) =>
		amount
			? amount.side === "dr"
				? -Math.abs(amount.value)
				: amount.value
			: (credit ?? 0) - (debit ?? 0),
	);
	// Some banks print the newest entry first.
	const follows = (i: number, back: boolean) => {
		const [now, before] = back ? [i, i + 1] : [i, i - 1];
		const a = raw[before]?.balance;
		const b = raw[now].balance;
		return a == null || b === null ? null : cents(b) - cents(a);
	};
	const score = (back: boolean) =>
		raw.filter((_, i) => {
			const step = follows(i, back);
			return step !== null && Math.abs(step) === Math.abs(cents(signed[i]));
		}).length;
	const back = score(true) > score(false);
	return raw.map((entry, i) => {
		let amount = signed[i];
		const step = follows(i, back);
		// The balance knows which way the money went, even when the page doesn't say.
		if (step !== null && step === -cents(amount)) amount = -amount;
		return {
			date: entry.date,
			details: entry.details.join(" ").replace(/\s+/g, " ").trim(),
			ref: [...new Set(entry.ref)].join(" "),
			amount,
			balance: entry.balance,
			wrong: step !== null && step !== cents(amount),
		};
	});
}

const CHECK = "Balance check";

function toTable(name: string, entries: Entry[]): Statement {
	const wrong = entries.filter((entry) => entry.wrong).length;
	const cols = [
		"Date",
		"Details",
		"Reference",
		"Withdrawal",
		"Deposit",
		"Balance",
	];
	const cents2 = (n: number) => ({ ...amountCell(n), ...money(n) });
	return {
		name,
		cols: wrong ? [...cols, CHECK] : cols,
		size: entries.length,
		row(index) {
			const {
				date,
				details,
				ref,
				amount,
				balance,
				wrong: bad,
			} = entries[index];
			const row: Cell[] = [
				dateCell(date),
				details,
				ref,
				amount < 0 ? cents2(-amount) : "",
				amount < 0 ? "" : cents2(amount),
				balance === null ? "" : cents2(balance),
			];
			if (wrong) row.push(bad ? "Doesn’t add up" : "");
			return row;
		},
		entries,
		checked: entries.filter(({ balance }, i) => balance !== null && i > 0)
			.length,
		wrong,
		moneyIn: entries.reduce((sum, { amount }) => sum + Math.max(amount, 0), 0),
		moneyOut: entries.reduce(
			(sum, { amount }) => sum + Math.max(-amount, 0),
			0,
		),
	};
}
/** Statements always show paise. */
const money = (n: number) => ({
	z:
		n < 0
			? "#,##0.00"
			: "[>=10000000]##\\,##\\,##\\,##0.00;[>=100000]##\\,##\\,##0.00;##,##0.00",
	w: n.toLocaleString("en-IN", {
		minimumFractionDigits: 2,
		maximumFractionDigits: 2,
	}),
});

/** Reads a bank statement PDF. Asks for the password if the bank locked it. */
export async function readStatement(
	file: File,
	password?: string,
): Promise<Statement> {
	// Runs in this worker instead of starting another one.
	const scope = globalThis as { pdfjsWorker?: unknown };
	scope.pdfjsWorker ??= await import(
		// @ts-expect-error the package has no types for this file
		"pdfjs-dist/legacy/build/pdf.worker.min.mjs"
	);
	const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
	const data = new Uint8Array(await file.arrayBuffer());
	if (
		new TextDecoder("latin1").decode(data.subarray(0, 1024)).indexOf("%PDF") < 0
	)
		throw new EngineError(
			"not_a_pdf",
			`“${file.name}” isn’t a PDF. Add the statement as your bank sent it.`,
		);
	let pages: Piece[][];
	try {
		const opening = getDocument({
			data,
			password,
			disableFontFace: true,
			useSystemFonts: false,
			verbosity: 0,
		});
		const pdf = await opening.promise;
		pages = [];
		for (let n = 1; n <= pdf.numPages; n++) {
			const page = await pdf.getPage(n);
			const { height } = page.getViewport({ scale: 1 });
			const { items } = await page.getTextContent();
			pages.push(
				items.flatMap((item) =>
					"str" in item && item.str.trim()
						? [
								{
									text: item.str,
									left: item.transform[4],
									right: item.transform[4] + item.width,
									y: height - item.transform[5],
								},
							]
						: [],
				),
			);
		}
		await opening.destroy();
	} catch (error) {
		if ((error as Error).name === "PasswordException")
			throw password
				? new EngineError(
						"wrong_password",
						"That password didn’t open it. Try again.",
					)
				: new EngineError("locked", "This statement has a password.");
		throw new EngineError(
			"not_a_pdf",
			`We couldn’t open “${file.name}”. Download it from your bank again.`,
		);
	}
	if (pages.flat().length < 20)
		throw new EngineError(
			"scan",
			"This PDF is a scan or a photo, so there is no text to read. Download the statement from your bank’s website instead.",
		);
	const entries = settle(readEntries(pages));
	if (entries.length === 0)
		throw new EngineError(
			"no_table",
			"We couldn’t find a list of transactions in this PDF. It needs columns for the date and the amount.",
		);
	return toTable(file.name.replace(/\.[^.]+$/, ""), entries);
}

const xml = (value: string) =>
	value
		.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
		// biome-ignore lint/suspicious/noControlCharactersInRegex: Tally rejects a file with control characters
		.replace(/[\u0000-\u0008\u000b-\u001f]/g, "");

/** Vouchers for Tally: a Payment for money out, a Receipt for money in. */
export function toTally(
	{ entries }: Statement,
	bank: string,
	other: string,
): Blob {
	const line = (ledger: string, amount: number) =>
		// In Tally a debit is negative and "deemed positive".
		`<ALLLEDGERENTRIES.LIST><LEDGERNAME>${xml(ledger)}</LEDGERNAME><ISDEEMEDPOSITIVE>${amount < 0 ? "Yes" : "No"}</ISDEEMEDPOSITIVE><AMOUNT>${amount.toFixed(2)}</AMOUNT></ALLLEDGERENTRIES.LIST>`;
	const vouchers = entries.map(({ date, details, ref, amount }) => {
		const type = amount < 0 ? "Payment" : "Receipt";
		const day = `${date.y}${String(date.m).padStart(2, "0")}${String(date.d).padStart(2, "0")}`;
		const note = [details, ref && `Ref ${ref}`].filter(Boolean).join(", ");
		// Money out: debit the other ledger, credit the bank. Money in: the other way round.
		const size = Math.abs(amount);
		const lines =
			amount < 0
				? line(other, -size) + line(bank, size)
				: line(bank, -size) + line(other, size);
		return `<TALLYMESSAGE xmlns:UDF="TallyUDF"><VOUCHER VCHTYPE="${type}" ACTION="Create" OBJVIEW="Accounting Voucher View"><DATE>${day}</DATE><NARRATION>${xml(note)}</NARRATION><VOUCHERTYPENAME>${type}</VOUCHERTYPENAME><PERSISTEDVIEW>Accounting Voucher View</PERSISTEDVIEW>${lines}</VOUCHER></TALLYMESSAGE>\n`;
	});
	return new Blob(
		[
			"<ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER><BODY><IMPORTDATA><REQUESTDESC><REPORTNAME>Vouchers</REPORTNAME></REQUESTDESC><REQUESTDATA>\n",
			...vouchers,
			"</REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>\n",
		],
		{ type: "application/xml" },
	);
}
