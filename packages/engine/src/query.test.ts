import assert from "node:assert/strict";
import { test } from "node:test";
import * as XLSX from "xlsx";
import { type Ask, type SqlTable, toSql } from "./ask.ts";
import { ops } from "./ops.ts";

const open = async (text: string, name: string) =>
	ops.openSql((await ops.read(new File([text], name))).id);
const run = async (sql: string) => {
	const { cols, rows } = await ops.query(sql);
	return [cols, ...rows];
};
const types = (table: SqlTable) => table.cols.map(({ type }) => type);
const fails = (sql: string, words: RegExp) =>
	assert.rejects(ops.query(sql), words);

test("SQL: a messy file becomes a table with real numbers and dates", async () => {
	const table = await open(
		`Bill no,Date,Amount,amount,Code,Order
"B-1, ""x""",05/01/2027,"₹ 1,20,000",1,007,1
B-2,13/02/2027,2450.50,2,012,2

B-3,,N/A,3,013,3
B-4,1/3/2027,10,4,014,4
${Array.from({ length: 9 }, (_, i) => `C-${i},1/4/2027,0,5,015,5`).join("\n")}`,
		"2027 Orders (final).csv",
	);
	assert.equal(table.name, "t_2027_orders_final");
	assert.deepEqual(types(table), [
		"text",
		"date",
		"number",
		"number",
		"text",
		"number",
	]);
	assert.equal(table.rows.length, 13);
	assert.deepEqual(table.rows[2], ["B-3", null, null, "3", "013", "3"]);
	assert.equal(table.cols[2].lost, 1);
	assert.equal(table.cols[3].name, "amount 2");
	assert.deepEqual(
		await run(
			`SELECT "Bill no", Date, Amount, Code, "Order" FROM ${table.name} LIMIT 3`,
		),
		[
			["Bill no", "Date", "Amount", "Code", "Order"],
			['B-1, "x"', "2027-01-05", "120000", "007", "1"],
			["B-2", "2027-02-13", "2450.5", "012", "2"],
			["B-3", null, null, "013", "3"],
		],
	);
	await ops.closeSql(table.name);
	await fails(`SELECT * FROM ${table.name}`, /no table called/);
});

test("SQL: the answer goes back to Excel with its numbers and dates", async () => {
	const { name } = await open("Day,Sold\n05/01/2027 14:30,3\n", "order.csv");
	assert.equal(name, "order_table");
	const { id } = await ops.query(`SELECT Day, Sold / 2 AS half FROM ${name}`);
	const book = XLSX.read(await (await ops.write(id, "xlsx")).arrayBuffer(), {
		cellNF: true,
	});
	assert.deepEqual(
		["A2", "B2"].map((at) => book.Sheets.Data[at].t),
		["n", "n"],
	);
	assert.equal(book.Sheets.Data.A2.w, "2027-01-05 14:30");
	assert.equal(book.Sheets.Data.B2.v, 1.5);
});

test("SQL: codes typed as text in Excel keep their zeros", async () => {
	const book = XLSX.utils.book_new();
	const sheet = XLSX.utils.aoa_to_sheet([
		["Emp no", "Card", "Pay"],
		["007", "1234567890123456", 50000.5],
	]);
	XLSX.utils.book_append_sheet(book, sheet, "Staff");
	const { id } = await ops.read(
		new File([XLSX.write(book, { type: "array" })], "staff.xlsx"),
	);
	const table = await ops.openSql(id);
	assert.deepEqual(types(table), ["text", "text", "number"]);
	assert.deepEqual((await run(`SELECT * FROM ${table.name}`))[1], [
		"007",
		"1234567890123456",
		"50000.5",
	]);
});

test("SQL: the buttons write SQL that runs", async () => {
	const table = await open(
		`City,Order date,Amount,Paid by
Pune,05/01/2027,100,UPI
pune,20/01/2027,50,Cash
Jaipur,02/02/2027,500,O'Neil
Kochi,03/02/2027,20,`,
		"sales.csv",
	);
	const ask = (part: Partial<Ask>) =>
		run(toSql({ filters: [], groups: [], totals: [], ...part }, table));
	const rows = async (part: Partial<Ask>) => (await ask(part)).length - 1;
	const filter = (col: string, test: string, value = "") => ({
		filters: [{ col, test, value }] as Ask["filters"],
	});
	assert.equal(await rows({}), 4);
	assert.equal(await rows(filter("City", "is", "PUNE")), 2);
	assert.equal(await rows(filter("City", "has", "i")), 2);
	assert.equal(await rows(filter("Paid by", "is", "o'neil")), 1);
	assert.equal(await rows(filter("Paid by", "not", "upi")), 3);
	assert.equal(await rows(filter("Paid by", "blank")), 1);
	assert.equal(await rows(filter("Amount", "more", "₹ 50")), 2);
	assert.equal(await rows(filter("Amount", "more", "lots")), 4);
	assert.equal(await rows(filter("Order date", "less", "2027-01-20")), 1);
	assert.deepEqual(
		await ask({
			groups: [{ col: "Order date", part: "month" }],
			totals: [
				{ fn: "sum", col: "Amount" },
				{ fn: "count", col: "" },
			],
		}),
		[
			["order_date_month", "total_amount", "row_count"],
			["2027-01", "150", "2"],
			["2027-02", "520", "2"],
		],
	);
	assert.deepEqual(
		(await ask({ groups: [{ col: "City", part: "day" }] })).length,
		5,
	);
	assert.deepEqual(await ask({ totals: [{ fn: "avg", col: "Amount" }] }), [
		["average_amount"],
		["167.5"],
	]);
	assert.deepEqual(await ops.common(table.name, "City"), [
		"Jaipur",
		"Kochi",
		"Pune",
		"pune",
	]);
});

test("SQL: long tables and answers arrive a page at a time, in order", async () => {
	const lines = Array.from({ length: 120 }, (_, i) => `R${i},${i}`);
	const { name, rows } = await open(`Id,N\n${lines.join("\n")}`, "long.csv");
	const { id } = await ops.query(`SELECT * FROM ${name} ORDER BY N DESC`);
	assert.equal(rows.length, 50);
	assert.deepEqual((await ops.rows(name, 50))[0], ["R50", "50"]);
	assert.equal((await ops.rows(name, 100)).length, 20);
	assert.deepEqual((await ops.rows(id, 100)).at(-1), ["R0", "0"]);
	assert.deepEqual(await ops.rows(id, 120), []);
});

test("SQL: joins, odd types and today", async () => {
	await open("Code,Shop\nA,Gupta Stores\nB,Meera Traders", "shops.csv");
	await open("Code,Amount\nA,0.1\nA,0.2", "bills.csv");
	assert.deepEqual(
		await run(
			"SELECT Shop, sum(Amount) AS total FROM bills JOIN shops USING (Code) GROUP BY Shop;",
		),
		[
			["Shop", "total"],
			["Gupta Stores", "0.3"],
		],
	);
	assert.deepEqual(
		(
			await run(
				"SELECT [1, 2] AS list, TIME '10:30' AS t, INTERVAL 2 DAY AS gap, 1 > 0 AS yes; ",
			)
		)[1],
		["[1, 2]", "10:30:00", "2 days", "true"],
	);
	const now = new Date();
	const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
	assert.deepEqual((await run("SELECT today(), current_date"))[1], [
		today,
		today,
	]);
});

test("SQL: mistakes are explained, and nothing outside can be opened", async () => {
	await open("Status,Amount\npaid,5\ndue,6", "money.csv");
	await fails("SELECT Amont FROM money", /no column called “Amont”.*“Amount”/);
	await fails("SELECT * FROM mony", /no table called “mony”.*money/);
	await fails("SELEC 1", /wrong near “SELEC”/);
	await fails("SELECT * FROM", /stops too early/);
	await fails("SELECT sum(Status) FROM money", /sum\(\) can’t be used on text/);
	await fails("  ", /Write a query/);
	await fails("SELECT 1; SELECT 2", /one query at a time/);
	await fails("SELECT * FROM 'https://example.com/a.csv'", /Cannot access/);
	await fails("SELECT * FROM read_csv('/etc/hosts')", /Cannot access/);
	assert.equal((await run("SELECT ';' AS semi;"))[1][0], ";");
	assert.equal((await ops.query("SELECT * FROM money WHERE false")).size, 0);
});
