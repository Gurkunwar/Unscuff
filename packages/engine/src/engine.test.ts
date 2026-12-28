import assert from "node:assert/strict";
import { test } from "node:test";
import * as XLSX from "xlsx";
import type { How } from "./join.ts";
import { ops } from "./ops.ts";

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
	return book.Sheets.Merged;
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
