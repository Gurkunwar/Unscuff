import assert from "node:assert/strict";
import { test } from "node:test";
import * as XLSX from "xlsx";
import { inWords, readAmount } from "./amount.ts";
import { readDate } from "./date.ts";
import { readGstin } from "./gstin.ts";
import type { How } from "./join.ts";
import { ops } from "./ops.ts";
import { readPhone } from "./phone.ts";

const csv = (text: string | Uint8Array<ArrayBuffer>, name = "a.csv") =>
	new File([text], name);
const excel = (sheets: Record<string, unknown[][]>, name = "a.xlsx") => {
	const book = XLSX.utils.book_new();
	for (const [title, rows] of Object.entries(sheets))
		XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), title);
	return new File([XLSX.write(book, { type: "array" })], name);
};
const code = (expected: string) => (error: { code?: string }) =>
	error.code === expected;

const orders = `Invoice,Customer code,Amount
INV-1,C-104,2450.50
INV-2,C-117,1680
INV-3,c-104 ,890
INV-4,C-140,540`;
const customers = `Code,Shop name,Phone
C-104,Gupta Stores,09876543210
C-117,Meera Traders,919876543210
C-150,Anand Mart,9123456780`;

async function merged(a: File, b: File, how: How = "left") {
	const left = await ops.read(a);
	const right = await ops.read(b);
	const on = await ops.match(left.id, right.id);
	assert.ok(on);
	return {
		on,
		left,
		right,
		result: await ops.join(left.id, right.id, on, how),
	};
}
async function saved(id: number) {
	const blob = await ops.write(id, "xlsx");
	const book = XLSX.read(await blob.arrayBuffer(), { cellNF: true });
	return book.Sheets.Data;
}

test("reads CSV whatever the separator or encoding", async () => {
	const rows = async (file: File) => {
		const { cols, rows } = await ops.read(file);
		return [cols, ...rows];
	};
	const expected = [
		["Name", "City"],
		["José", "Pune"],
	];
	assert.deepEqual(await rows(csv("Name;City\nJosé;Pune")), expected);
	assert.deepEqual(await rows(csv("sep=|\nName|City\nJosé|Pune")), expected);
	assert.deepEqual(
		await rows(csv("\uFEFFName\tCity\r\nJosé\tPune\r\n")),
		expected,
	);
	const latin = Uint8Array.from("Name,City\nJosé,Pune", (c) => c.charCodeAt(0));
	assert.deepEqual(await rows(csv(latin)), expected);
	const wide = Buffer.from("\uFEFFName\tCity\nJosé\tPune", "utf16le");
	assert.deepEqual(await rows(csv(new Uint8Array(wide))), expected);
});

test("a stray quote mark does not swallow the rest of the file", async () => {
	const { size } = await ops.read(
		csv('Item,Size\nPipe,"5 inch\nRod,6\nNail,7'),
	);
	assert.equal(size, 3);
});

test("skips titles above the headings, blank rows and blank headings", async () => {
	const { cols, size, rows } = await ops.read(
		excel({
			Sheet1: [
				["Sales report"],
				[],
				["Invoice", "", "Amount"],
				["INV-1", "x", 10],
				[],
				["INV-2", "y", 20],
			],
		}),
	);
	assert.deepEqual(cols, ["Invoice", "Column 2", "Amount"]);
	assert.equal(size, 2);
	assert.deepEqual(rows[1], ["INV-2", "y", "20"]);
});

test("opens the first sheet with data, or the one asked for", async () => {
	const file = excel({ Empty: [[]], Jan: [["A"], ["1"]], Feb: [["B"], ["2"]] });
	const first = await ops.read(file);
	assert.deepEqual([first.sheet, first.sheets], ["Jan", ["Jan", "Feb"]]);
	assert.deepEqual((await ops.read(file, "Feb")).cols, ["B"]);
});

test("explains files it cannot use", async () => {
	await assert.rejects(ops.read(csv("")), code("empty"));
	await assert.rejects(ops.read(csv(" \n \n")), code("empty"));
	await assert.rejects(ops.read(csv("Name,City\n")), code("no_rows"));
	await assert.rejects(ops.read(csv("%PDF-1.7 …")), code("not_a_sheet"));
	await assert.rejects(ops.read(csv("PK\x03\x04 broken")), code("not_a_sheet"));
	const image = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 1]);
	await assert.rejects(ops.read(csv(image)), code("not_a_sheet"));
});

test("reads a web page saved as .xls", async () => {
	const page = "<table><tr><td>Code</td></tr><tr><td>C-1</td></tr></table>";
	assert.deepEqual((await ops.read(csv(page, "report.xls"))).cols, ["Code"]);
});

test("finds the shared column and keeps the right rows for each choice", async () => {
	const { on, left, right, result } = await merged(csv(orders), csv(customers));
	assert.deepEqual(on, { left: 1, right: 0 });
	assert.deepEqual(
		[result.size, result.found, result.leftAlone, result.rightAlone],
		[4, 3, 1, 1],
	);
	assert.deepEqual(result.keys.left, ["c-104", "c-117", "c-104", ""]);
	assert.deepEqual(result.keys.right, ["c-104", "c-117", ""]);
	assert.deepEqual(result.rows[3].slice(3), [null, null]);
	assert.equal((await ops.join(left.id, right.id, on, "inner")).size, 3);
	const full = await ops.join(left.id, right.id, on, "full");
	assert.equal(full.size, 5);
	assert.deepEqual(full.rows[4], [
		null,
		"C-150",
		null,
		"Anand Mart",
		"9123456780",
	]);
});

test("a repeated value, a row number or nothing in common does not win", async () => {
	const a = "S.No,Code,Status\n1,C-1,Paid\n2,C-2,Paid\n3,C-9,Paid";
	const b = "S.No,Status,Customer\n1,Paid,C-1\n2,Paid,C-2\n3,Paid,C-3";
	const { on } = await merged(csv(a), csv(b));
	assert.deepEqual(on, { left: 1, right: 2 });
	const left = await ops.read(csv("A\nx"));
	const right = await ops.read(csv("B\ny"));
	assert.equal(await ops.match(left.id, right.id), null);
});

test("blank and error cells never match, and repeats are counted", async () => {
	const { left, right } = await merged(
		csv("Code,Item\nC-1,Tea\n,Rice"),
		csv("Code,Shop\nC-1,Gupta\nC-1,Gupta 2\n,No code"),
	);
	const on = { left: 0, right: 0 };
	const result = await ops.join(left.id, right.id, on, "inner");
	assert.deepEqual([result.size, result.found, result.repeated], [2, 1, 1]);
	assert.deepEqual(result.cols, ["Code", "Item", "Shop"]);
});

test("a number in Excel matches the same number typed in a CSV", async () => {
	const sheet = excel({
		S: [
			["Bill", "Amount"],
			[1042, 10],
			[1077, 20],
		],
	});
	const { result } = await merged(
		sheet,
		csv("Bill no,Status\n1042,Paid\n1077,Due"),
	);
	assert.equal(result.found, 2);
});

test("two columns with one name stay apart", async () => {
	const { result } = await merged(
		csv("Code,Name\nC-1,Tea", "Items.csv"),
		csv("Code,Name\nC-1,Gupta", "Shops.csv"),
	);
	assert.deepEqual(result.cols, ["Code", "Name", "Name (Shops)"]);
});

test("the Excel file has real numbers, and codes and phones stay whole", async () => {
	const { result } = await merged(csv(orders), csv(customers));
	const sheet = await saved(result.id);
	assert.deepEqual(
		[sheet.C2.t, sheet.C2.v, sheet.C3.w],
		["n", 2450.5, "1680.00"],
	);
	assert.deepEqual([sheet.E2.t, sheet.E2.v], ["s", "09876543210"]);
	assert.equal(sheet.E3.v, "919876543210");
	assert.equal(sheet.D5, undefined);
});

test("dates and formats from Excel survive", async () => {
	const book = XLSX.utils.book_new();
	const sheet = XLSX.utils.aoa_to_sheet([["Code", "Due", "Amount"], ["C-1"]]);
	sheet.B2 = { t: "n", v: 46432, z: "dd/mm/yyyy" };
	sheet.C2 = { t: "n", v: 245000, z: "#,##0.00" };
	sheet["!ref"] = "A1:C2";
	XLSX.utils.book_append_sheet(book, sheet, "S");
	const file = new File([XLSX.write(book, { type: "array" })], "a.xlsx");
	const { left, result } = await merged(file, csv("Code,Shop\nC-1,Gupta"));
	assert.deepEqual(left.rows[0], ["C-1", "14/02/2027", "245,000.00"]);
	const out = await saved(result.id);
	assert.deepEqual([out.B2.t, out.B2.v, out.B2.z], ["n", 46432, "dd/mm/yyyy"]);
	assert.deepEqual([out.C2.v, out.C2.z], [245000, "#,##0.00"]);
});

test("a result too big for Excel becomes CSV", async () => {
	const rows = Array.from({ length: 300_000 }, (_, i) => `C-${i},a,b,c,d,e,f`);
	const big = csv(`Code,1,2,3,4,5,6\n${rows.join("\n")}`);
	const { result } = await merged(big, csv("Code,Shop\nC-1,Gupta"));
	assert.equal(result.format, "csv");
	assert.equal((await ops.write(result.id)).type, "text/csv");
});

test("CSV output quotes what it must", async () => {
	const { result } = await merged(
		csv('Code,Note\nC-1,"a, ""b"""'),
		csv("Code,Shop\nC-1,₹"),
	);
	const text = await (await ops.write(result.id, "csv")).text();
	assert.equal(text, 'Code,Note,Shop\r\nC-1,"a, ""b""",₹\r\n');
});

test("one phone typed four ways is one phone", async () => {
	const { result } = await merged(
		csv(
			"Mobile,Name\n09876500001,Asha\n+91 98765-00002,Ravi\n919876500003,Meena\n98765-00004,Dev",
		),
		excel({
			S: [
				["Phone", "Fee"],
				[9876500001, 1],
				[9876500002, 2],
				[9876500003, 3],
				[9876500004, 4],
			],
		}),
	);
	assert.equal(result.found, 4);
});

test("reads Indian mobile numbers and explains the rest", () => {
	const good = [
		"9876543210",
		"+91 98765 43210",
		"+91-9876543210",
		"098765 43210",
		"919876543210",
		"0091 9876543210",
		"9876543210.0",
		"9.876543210E+09",
		"Mob: 98765-43210",
		"(+91) 98765 43210",
	];
	for (const value of good)
		assert.deepEqual(readPhone(value), { digits: "9876543210" }, value);
	assert.deepEqual(readPhone("9198765432"), { digits: "9198765432" });
	const bad = {
		"98765": "Too short",
		"9.88E+09": "Cut short by Excel",
		"9876543210 / 9123456780": "Two numbers in one cell",
		"+1 415 555 0132": "From another country",
		"0161 2401234": "Not a mobile number",
		"9999999999": "Not a real number",
		"98765432101234": "Too long",
		"not given": "Too short",
	};
	for (const [value, problem] of Object.entries(bad))
		assert.deepEqual(readPhone(value), { problem }, value);
});

test("cleans phone columns and names what needs a look", async () => {
	const file = await ops.read(
		csv(
			"Name,Contact,Amount\nAsha,098765 43210,2450\nRavi,9123456780,890\nMeena,98765,10\nDev,,20",
		),
	);
	assert.deepEqual(await ops.findColumns(file.id, "phone"), [1]);
	const result = await ops.clean(file.id, "phone", [1], "spaced");
	assert.deepEqual([result.fixed, result.problems, result.size], [2, 1, 4]);
	assert.deepEqual(result.cols, ["Name", "Contact", "Amount", "Phone check"]);
	assert.deepEqual(result.rows[0], ["Asha", "+91 98765 43210", "2450", ""]);
	assert.equal(result.was[0][1], "098765 43210");
	assert.deepEqual(result.rows[2], ["Meena", "98765", "10", "Too short"]);
	const plain = await ops.clean(file.id, "phone", [1], "plain");
	assert.equal(plain.fixed, 1);
});

test("removes repeated rows, ignoring row numbers, and keeps the one asked for", async () => {
	const file = await ops.read(
		csv(
			"S.No,Name,Phone\n1,Asha,9876500001\n2,Ravi,9876500002\n3,ASHA ,+91 9876500001\n4,Dev,",
		),
	);
	assert.deepEqual(await ops.suggestCompare(file.id), []);
	const first = await ops.dedupe(file.id, [], "first");
	assert.deepEqual(
		[first.size, first.removed, first.gone],
		[3, 1, [false, true]],
	);
	const last = await ops.dedupe(file.id, [], "last");
	assert.deepEqual(last.gone, [true, false]);
	const out = await (await ops.write(last.id, "csv")).text();
	assert.equal(
		out,
		"S.No,Name,Phone\r\n2,Ravi,9876500002\r\n3,ASHA ,+91 9876500001\r\n4,Dev,\r\n",
	);
});

test("suggests an ID column when no whole row repeats, never a name or an amount", async () => {
	const rows = Array.from(
		{ length: 20 },
		(_, i) => `Asha,INV-${i % 18},${100 + (i % 19)},x${i}y`,
	);
	const file = await ops.read(
		csv(`Name,Invoice,Amount,Ref\n${rows.join("\n")}`),
	);
	assert.deepEqual(await ops.suggestCompare(file.id), [1]);
	const none = await ops.read(csv("Name,Amount\nAsha,10\nAsha,20\nRavi,10"));
	assert.deepEqual(await ops.suggestCompare(none.id), []);
});

test("rows with nothing to compare are kept", async () => {
	const file = await ops.read(
		csv("Name,Email\nAsha,\nRavi,\nDev,d@x.in\nDev 2,D@x.in"),
	);
	assert.equal((await ops.dedupe(file.id, [1], "first")).size, 3);
});

test("stacks files, lining up headings that mean the same", async () => {
	const a = await ops.read(
		csv("Invoice No,Phone,Amount (₹)\nA1,1,10", "Jan.csv"),
	);
	const b = await ops.read(
		csv("amount,City,invoice number\n20,Pune,B1", "Feb.csv"),
	);
	const both = await ops.combine([a.id, b.id], {}, ["Jan", "Feb"]);
	assert.deepEqual(both.cols, [
		"File",
		"Invoice No",
		"Phone",
		"Amount (₹)",
		"City",
	]);
	assert.deepEqual(both.rows, [
		["Jan", "A1", "1", "10", null],
		["Feb", "B1", null, "20", "Pune"],
	]);
	assert.deepEqual(
		both.columns.map(({ files }) => files.length),
		[2, 1, 2, 1],
	);
	const joined = await ops.combine([a.id, b.id], { city: "phone" });
	assert.deepEqual(joined.cols, ["Invoice No", "Phone", "Amount (₹)"]);
	assert.deepEqual(joined.rows[1], ["B1", "Pune", "20"]);
	const back = await ops.combine([b.id, a.id], { city: "phone" });
	assert.deepEqual(back.cols, ["amount", "Phone", "invoice number"]);
});

test("headings stay apart when one file has both, or the same one twice", async () => {
	const a = await ops.read(csv("Invoice,Invoice no,Note,Note\nx,1,p,q"));
	const b = await ops.read(csv("Invoice no,Note\n2,r"));
	const { cols, rows } = await ops.combine([a.id, b.id], {});
	assert.deepEqual(cols, ["Invoice", "Invoice no", "Note", "Note"]);
	assert.deepEqual(rows[1], [null, "2", "r", null]);
});

test("reads and writes JSON", async () => {
	const file = csv(
		'{"data":[{"id":7,"shop":{"city":"Pune"},"tags":["a","b"],"paid":true},{"id":8,"note":"x"}]}',
		"a.json",
	);
	const table = await ops.read(file);
	assert.deepEqual(table.cols, ["id", "shop.city", "tags", "paid", "note"]);
	assert.deepEqual(table.rows, [
		["7", "Pune", "a, b", "TRUE", ""],
		["8", "", "", "", "x"],
	]);
	const lines = await ops.read(csv('{"a":1}\n{"a":2}', "a.json"));
	assert.equal(lines.size, 2);
	await assert.rejects(ops.read(csv("{oops", "a.json")), code("not_a_sheet"));
	assert.deepEqual((await ops.read(csv("[Code],City\n1,Pune"))).cols, [
		"[Code]",
		"City",
	]);

	const sheet = await ops.read(
		csv("Code,Amount,Amount\n007,2450.5,\n008,10,3"),
	);
	const out = JSON.parse(await (await ops.write(sheet.id, "json")).text());
	assert.deepEqual(out, [
		{ Code: "007", Amount: 2450.5, "Amount (2)": null },
		{ Code: "008", Amount: 10, "Amount (2)": 3 },
	]);
});

const day = (value: string, order?: "day" | "month") => {
	const read = readDate(value, order);
	return "y" in read ? `${read.y}-${read.m}-${read.d}${read.time}` : read;
};
test("reads dates however they are typed", () => {
	for (const value of [
		"5 Jan 2027",
		"05-Jan-27",
		"5th January, 2027",
		"Jan 5, 2027",
		"2027-01-05",
		"2027/1/5",
		"Tuesday, 5 January 2027",
		"46392",
		"5-jan-2027",
	])
		assert.equal(day(value), "2027-1-5", value);
	assert.equal(day("5/1/2027", "day"), "2027-1-5");
	assert.equal(day("1/5/2027", "month"), "2027-1-5");
	assert.equal(day("25/1/2027", "month"), "2027-1-25");
	assert.equal(day("2027-01-05T14:30:00Z"), "2027-1-5 14:30");
	assert.equal(day("05/01/2027 2:30 PM", "day"), "2027-1-5 14:30");
	assert.deepEqual(day("31/02/2027"), { problem: "Not a real date" });
	assert.deepEqual(day("soon"), { problem: "Not a date" });
	assert.deepEqual(day("3/4/2027"), { first: 3, second: 4 });
});

test("one clear date settles the whole column, and a mixed column asks", async () => {
	const us = await ops.read(
		csv("Name,Date\nA,03/04/2027\nB,03/25/2027\nC,2027-04-01"),
	);
	assert.deepEqual(await ops.findColumns(us.id, "date"), [1]);
	const fixed = await ops.clean(us.id, "date", [1], "slash");
	assert.equal(fixed.note, "month");
	assert.deepEqual(
		fixed.rows.map((r) => r[1]),
		["04/03/2027", "25/03/2027", "01/04/2027"],
	);
	const mixed = await ops.read(csv("Date\n03/04/2027\n03/25/2027\n25/03/2027"));
	const asked = await ops.clean(mixed.id, "date", [0], "slash");
	assert.deepEqual([asked.note, asked.problems], ["both", 1]);
	const told = await ops.clean(mixed.id, "date", [0], "iso+month");
	assert.equal(told.rows[0][0], "2027-03-04");
	const dated = await saved(told.id);
	assert.equal(dated["!data"]?.[1][0]?.t ?? dated.A2?.t, "n");
});

test("tidies text without touching codes", async () => {
	const file = await ops.read(
		csv(
			"Name,Code\n  asha   RANI ,ab-1 \nSBI bank of india,cd-2\nMEERA D'SOUZA,EF-3",
		),
	);
	assert.deepEqual(await ops.findColumns(file.id, "text"), [0, 1]);
	const { rows } = await ops.clean(file.id, "text", [0, 1], "title");
	assert.deepEqual(rows, [
		["Asha RANI", "ab-1"],
		["SBI Bank of India", "cd-2"],
		["Meera D'souza", "EF-3"],
	]);
});

test("checks GSTINs, names the state and spots a look-alike", async () => {
	assert.deepEqual(readGstin("27aapfu0939f1zv"), {
		gstin: "27AAPFU0939F1ZV",
		state: "Maharashtra",
	});
	assert.deepEqual(readGstin("27AAPFUO939F1ZV"), {
		problem: "Typo? Perhaps 27AAPFU0939F1ZV",
	});
	assert.deepEqual(readGstin("27AAPFU0939F1Z"), {
		problem: "Has 14 characters, needs 15",
	});
	assert.deepEqual(readGstin("27AAPFU0938F1ZV"), {
		problem: "Typo in one of the characters",
	});
	const file = await ops.read(csv("Party,GST No\nA,27AAPFU0939F1ZV\nB,"));
	const { cols, rows } = await ops.clean(
		file.id,
		"gstin",
		await ops.findColumns(file.id, "gstin"),
	);
	assert.deepEqual(cols, ["Party", "GST No", "State"]);
	assert.deepEqual(rows, [
		["A", "27AAPFU0939F1ZV", "Maharashtra"],
		["B", "", ""],
	]);
});

test("adds district and state from PIN codes", async () => {
	const file = await ops.read(
		csv(
			"City,Pincode\nLudhiana,141 001\nKochi,682001\nNowhere,999999\nShort,1410",
		),
	);
	assert.deepEqual(await ops.findColumns(file.id, "pin"), [1]);
	const { rows, problems } = await ops.clean(file.id, "pin", [1]);
	assert.equal(problems, 2);
	assert.deepEqual(rows[0], ["Ludhiana", "141001", "Ludhiana", "Punjab", ""]);
	assert.deepEqual(rows[1].slice(2, 4), ["Ernakulam", "Kerala"]);
	assert.equal(rows[2][4], "Not in the India Post list");
});

test("reads amounts and writes them the Indian way and in words", async () => {
	const good: [string, number][] = [
		["1,23,456.50", 123456.5],
		["₹ 1.5 lakh", 150000],
		["2.3 Cr", 23000000],
		["Rs. 500/-", 500],
		["(1,200)", -1200],
		["-45", -45],
		["1.15 lac", 115000],
		["12k", 12000],
		["3 million", 3e6],
		["500.00 Dr", -500],
		[".50", 0.5],
		["Rs 1,000", 1000],
	];
	for (const [value, amount] of good)
		assert.equal(readAmount(value), amount, value);
	assert.equal(readAmount("500 Cr", true), 500);
	for (const value of ["", "abc", "12 kg", "1,2", "12/01/2027"])
		assert.equal(readAmount(value), null, value);
	assert.equal(
		inWords(1234567.5),
		"Rupees Twelve Lakh Thirty-Four Thousand Five Hundred Sixty-Seven and Fifty Paise Only",
	);
	assert.equal(inWords(10000000), "Rupees One Crore Only");
	assert.equal(inWords(0), "Rupees Zero Only");
	assert.equal(inWords(0.05), "Five Paise Only");
	const file = await ops.read(
		csv('Item,Amount\nA,"12,34,567"\nB,4500\nC,free'),
	);
	const cols = await ops.findColumns(file.id, "amount");
	assert.deepEqual(cols, [1]);
	const commas = await ops.clean(file.id, "amount", cols, "commas");
	assert.deepEqual(
		commas.rows.map((r) => r[1]),
		["12,34,567", "4,500", "free"],
	);
	const lakh = await ops.clean(file.id, "amount", cols, "lakh");
	assert.deepEqual(
		lakh.rows.map((r) => r[1]),
		["12.35 lakh", "0.045 lakh", "free"],
	);
	const book = await saved(commas.id);
	assert.deepEqual([book.B2.v, book.B2.w], [1234567, "12,34,567"]);
	const words = await ops.clean(file.id, "amount", cols, "words");
	assert.deepEqual(words.rows[1], [
		"B",
		"4,500",
		"Rupees Four Thousand Five Hundred Only",
		"",
	]);
});

test("splits by column value and by rows, into sheets or a ZIP", async () => {
	const file = await ops.read(
		csv("City,Name\nPune,A\npune,B\nJaipur,C\nA/B: [x],D\n,E"),
	);
	assert.equal(
		await ops.suggestSplit(
			(await ops.read(csv("City,Name\nPune,A\nPune,B\nJaipur,C\nJaipur,D"))).id,
		),
		0,
	);
	const cities = await ops.split(file.id, { col: 0 });
	assert.deepEqual(cities.parts, [
		{ name: "Pune", size: 2 },
		{ name: "Jaipur", size: 1 },
		{ name: "A B x", size: 1 },
		{ name: "Blank", size: 1 },
	]);
	const book = XLSX.read(
		await (await ops.writeParts(cities.id, "sheets")).arrayBuffer(),
	);
	assert.deepEqual(book.SheetNames, ["Pune", "Jaipur", "A B x", "Blank"]);
	assert.equal(book.Sheets.Pune.B3.v, "B");
	const halves = await ops.split(file.id, { rows: 2 });
	assert.deepEqual(
		halves.parts.map(({ size }) => size),
		[2, 2, 1],
	);
	const { unzipSync } = await import("fflate");
	const zip = unzipSync(
		new Uint8Array(
			await (await ops.writeParts(halves.id, "files")).arrayBuffer(),
		),
	);
	assert.equal(Object.keys(zip).length, 3);
	assert.ok(Object.keys(zip).every((name) => name.endsWith(".xlsx")));
});

test("says what was added, removed and changed", async () => {
	const old = await ops.read(
		csv("Code,Item,Price\nA1,Rice,100\nA2,Dal,80\nA3,Oil,150\nA4,Salt,20"),
	);
	const now = await ops.read(
		csv(
			"Price,Code,Item,Tax\n100,A1,rice,5\n95,A2,Dal,5\n20,A4,Salt,0\n40,A5,Tea,5",
		),
	);
	const on = await ops.suggestKey(old.id, now.id);
	assert.deepEqual(on, { left: 0, right: 1 });
	const all = await ops.diff(old.id, now.id, on);
	assert.deepEqual(
		[all.added, all.removed, all.changed, all.same],
		[1, 1, 1, 2],
	);
	assert.deepEqual(all.rows, [
		["Changed", "95", "A2", "Dal", "5", "Price: 80 → 95"],
		["Added", "40", "A5", "Tea", "5", ""],
		["Removed", "150", "A3", "Oil", null, ""],
	]);
	assert.equal(all.was[0][1], "80");
	assert.deepEqual(all.onlyNew, ["Tax"]);
	const added = await ops.diff(old.id, now.id, on, "added");
	assert.deepEqual([added.size, added.removed], [1, 1]);
	const whole = await ops.diff(old.id, old.id, null);
	assert.deepEqual([whole.size, whole.same], [0, 4]);
});

test("the health check finds what is wrong", async () => {
	const rows = Array.from({ length: 40 }, (_, i) =>
		[
			`INV-${i === 30 ? 4 : i}`,
			i % 2 ? "Pune" : i === 2 ? "PUNE" : "Jaipur",
			i === 5 ? "n/a" : i === 6 ? 900000 : 100 + i,
			i === 7 ? "" : "05/01/2027",
		].join(","),
	);
	const file = await ops.read(
		csv(`Invoice,City,Amount,Date\n${rows.join("\n")}`),
	);
	const { findings, rows: columns } = await ops.profile(file.id);
	const titles = findings.map(({ title }) => title);
	for (const part of [
		"repeats a value in Invoice",
		"City spells",
		"in Amount doesn’t fit",
		"in Amount is far",
		"nothing in Date",
	])
		assert.ok(
			titles.some((title) => title.includes(part)),
			`${part} in ${titles.join(" | ")}`,
		);
	assert.deepEqual(
		columns.map((r) => r[1]),
		["Text", "Text", "Numbers", "Dates"],
	);
	const clean = await ops.profile((await ops.read(csv("A,B\nx,1\ny,2"))).id);
	assert.deepEqual(clean.findings, []);
});

test("matches a client's columns to your layout", async () => {
	const mine = await ops.read(
		csv(
			"Date,Party,Mobile,Amount,Remarks\n05/01/2027,Gupta Stores,9876543210,2450,paid",
		),
	);
	const theirs = await ops.read(
		csv(
			"Bill Amt.,WhatsApp,Customer Name,Dt.,Extra\n900,9123456780,Meera,06/01/2027,z",
		),
	);
	const from = await ops.matchLayout(
		theirs.id,
		mine.cols,
		await ops.kinds(mine.id),
	);
	assert.deepEqual(from, [3, 2, 1, 0, null]);
	const result = await ops.applyLayout(theirs.id, mine.cols, from);
	assert.deepEqual(result.rows, [
		["06/01/2027", "Meera", "9123456780", "900", null],
	]);
	assert.deepEqual(await ops.matchLayout(theirs.id, ["Phone", "Colour"]), [
		1,
		null,
	]);
});

test("salaries stay numbers next to a cell with words", async () => {
	const pay = await ops.read(
		csv(
			"Salary,Joined\n32000,01/04/2027\n31000,2/4/27\n30000,soon\n35000,3 Apr 2027\nlater,4/4/2027",
		),
	);
	assert.deepEqual(await ops.kinds(pay.id), ["number", "date"]);
});

test("rules come from a good file and explain a bad one by Excel row", async () => {
	const good = await ops.read(
		csv(
			"Emp No,Name,Dept,Phone,Joined\n1,A,HR,9876543210,05/01/2027\n2,B,Ops,9876543211,06/01/2027\n3,C,HR,9876543212,07/01/2027\n4,D,HR,9876543213,07/01/2027\n5,E,Ops,9876543214,07/01/2027\n6,F,Ops,9876543215,08/01/2027",
		),
	);
	const rules = await ops.suggestRules(good.id);
	assert.deepEqual(
		rules.columns.map(({ kind }) => kind),
		["number", "text", "text", "phone", "date"],
	);
	assert.deepEqual(rules.columns[2].list, ["HR", "Ops"]);
	assert.deepEqual(await ops.validate(good.id, rules), []);
	rules.columns[0].unique = true;
	const bad = await ops.read(
		csv(
			"Staff list\n\nName,Emp No,Dept,Phone\nA,1,HR,98765\n\n,2,Sales,9876543210\nC,2,hr,",
		),
	);
	const problems = await ops.validate(bad.id, rules);
	assert.deepEqual(
		problems.map(({ rule, column, places }) => [
			rule,
			column,
			places.map(({ line }) => line),
		]),
		[
			["repeat", "Emp No", [7]],
			["blank", "Name", [6]],
			["list", "Dept", [6]],
			["kind", "Phone", [4]],
			["blank", "Phone", [7]],
			["missing_column", "Joined", []],
		],
	);
});

test("reports sales from an order export, whichever app made it", async () => {
	const shopify = await ops.read(
		csv(
			[
				"Name,Email,Financial Status,Created at,Total,Lineitem quantity,Lineitem name,Shipping City",
				"#1001,a@x.in,paid,2027-01-05 10:00:00 +0530,1500,2,Mug,Pune",
				"#1001,a@x.in,,,,1,Plate,",
				"#1002,b@x.in,paid,2027-02-10 10:00:00 +0530,3000,1,Mug,Jaipur",
				"#1003,c@x.in,refunded,2027-02-11 10:00:00 +0530,900,1,Bowl,Pune",
			].join("\n"),
		),
	);
	const roles = await ops.findRoles(shopify.id);
	assert.deepEqual(
		[
			roles.amount,
			roles.date,
			roles.order,
			roles.product,
			roles.quantity,
			roles.status,
		],
		[4, 3, 0, 6, 5, 2],
	);
	const made = await ops.report(shopify.id, roles);
	assert.deepEqual(
		made.figures.map(({ value }) => value),
		["4,500", "2", "2,250"],
	);
	assert.equal(made.figures[0].note, "Feb 2027 is up 100% on Jan 2027");
	assert.deepEqual(made.groups[1], {
		title: "Products by units",
		bars: [
			{ name: "Mug", value: 3, shown: "3" },
			{ name: "Plate", value: 1, shown: "1" },
		],
	});
	const book = XLSX.read(await (await ops.write(made.id)).arrayBuffer());
	assert.deepEqual(book.SheetNames, [
		"Summary",
		"Months",
		"Products",
		"Places",
		"Customers",
	]);
	const other = await ops.read(
		csv(
			"Sub Order No,Order Date,Customer State,Product Name,Quantity,Order Value,Reason for Credit Entry\n1,05-01-2027,Punjab,Saree,1,700,DELIVERED\n2,06-01-2027,Punjab,Kurti,1,300,RTO",
		),
	);
	const second = await ops.report(other.id, await ops.findRoles(other.id));
	assert.deepEqual(
		second.figures.map(({ value }) => value),
		["700", "1", "700"],
	);
});

const fixture = async (name: string) => {
	const { readFile } = await import("node:fs/promises");
	return new File(
		[await readFile(new URL(`../fixtures/${name}`, import.meta.url))],
		name,
	);
};
for (const name of [
	"wide.pdf",
	"named-month.pdf",
	"one-amount.pdf",
	"locked.pdf",
])
	test(`reads every transaction of a bank statement: ${name}`, async () => {
		const file = await fixture(name);
		if (name === "locked.pdf") {
			await assert.rejects(ops.readStatement(file), code("locked"));
			await assert.rejects(
				ops.readStatement(file, "nope"),
				code("wrong_password"),
			);
		}
		const info = await ops.readStatement(file, "MADE1234");
		assert.deepEqual([info.size, info.wrong, info.checked], [8, 0, 7]);
		assert.deepEqual(
			[info.moneyIn, info.moneyOut],
			["1,43,912.50", "60,761.75"],
		);
		const first = info.rows.find((row) => row[1]?.includes("GUPTA"));
		assert.equal(first?.[0], "01/04/2027");
		assert.equal(
			first?.[1],
			"UPI-GUPTA STORES-gupta@okbank 987654321012-PAYMENT FROM PHONE",
		);
		assert.deepEqual(first?.slice(3), ["2,450.00", "", "97,550.00"]);
		if (name !== "locked.pdf") assert.equal(first?.[2], "0000987654321012");
		const last = info.rows.find((row) => row[1]?.includes("INTEREST"));
		assert.equal(last?.[1], "INTEREST PAID TILL 30-APR-2027");
		const xml = await (
			await ops.writeTally(info.id, "Example Bank", "Suspense")
		).text();
		assert.equal(xml.match(/<VOUCHER /g)?.length, 8);
		assert.ok(xml.includes("SAI PROVISION &#38; SONS"));
		assert.ok(
			xml.includes(
				"<LEDGERNAME>Suspense</LEDGERNAME><ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE><AMOUNT>-2450.00</AMOUNT>",
			),
		);
	});

test("a statement that is not a PDF, or has no table, says so", async () => {
	await assert.rejects(ops.readStatement(csv("a,b\n1,2")), code("not_a_pdf"));
});

test("the health check is quiet about a clean file", async () => {
	const rows = Array.from({ length: 40 }, (_, i) => `INV-${i},${900 + i}`);
	const file = await ops.read(csv(`Invoice,Amount\n${rows.join("\n")}`));
	assert.deepEqual((await ops.profile(file.id)).findings, []);
});
