/**
 * Writes the messy files in test-files/, one folder per tool. Everything in them is made up.
 *   node packages/engine/scripts/test-files.ts         the small files, kept in git
 *   node packages/engine/scripts/test-files.ts --big   also a 1,000,000 row file, not kept in git
 */
import {
	copyFileSync,
	createWriteStream,
	mkdirSync,
	writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import * as XLSX from "xlsx";
import { checkDigit } from "../src/gstin.ts";

const root = join(import.meta.dirname, "../../../test-files");
const fixtures = join(import.meta.dirname, "../fixtures");

function save(path: string, data: string | Uint8Array) {
	const file = join(root, path);
	mkdirSync(dirname(file), { recursive: true });
	writeFileSync(file, data);
}
type Rows = (string | number | null)[][];
const cell = (v: string | number | null) =>
	/[",\n]/.test(String(v)) ? `"${String(v).replaceAll('"', '""')}"` : (v ?? "");
const csv = (path: string, rows: Rows) =>
	save(path, `${rows.map((row) => row.map(cell).join(",")).join("\n")}\n`);
function excel(
	path: string,
	sheets: Record<string, Rows>,
	bookType: "xlsx" | "xls" = "xlsx",
) {
	const book = XLSX.utils.book_new();
	for (const [name, rows] of Object.entries(sheets))
		XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), name);
	save(path, new Uint8Array(XLSX.write(book, { type: "array", bookType })));
}
/** The same "random" numbers every time, so the files don't change. */
let seed = 11;
const random = () => {
	seed = (seed * 16807) % 2147483647;
	return seed / 2147483647;
};
const pick = <T>(list: T[]) => list[Math.floor(random() * list.length)];
const two = (n: number) => String(n).padStart(2, "0");

const shops = [
	["C-101", "Gupta Stores", "Ludhiana"],
	["C-102", "Meera Traders", "Jaipur"],
	["C-103", "Sai Provision", "Pune"],
	["C-104", "Anand Mart", "Surat"],
	["C-105", "Bose Sweets", "Kolkata"],
	["C-106", "Khan Hardware", "Indore"],
	["C-107", "Lakshmi Textiles", "Kochi"],
	["C-108", "New Bharat Kirana", "Nagpur"],
];

// Codes typed in small letters and with spaces, one unknown customer, one order with no code.
csv("01-merge-two-sheets/orders.csv", [
	["Invoice", "Customer code", "Item", "Amount"],
	["INV-301", "C-101", "Basmati rice 25 kg", 2450],
	["INV-302", "c-102", "Toor dal 10 kg", 1680],
	["INV-303", " C-103 ", "Mustard oil 5 L", 890],
	["INV-304", "C-101", "Sugar 50 kg", 2250],
	["INV-305", "C-105", "Atta 10 kg", 460],
	["INV-306", "C-199", "Tea 1 kg", 540],
	["INV-307", "C-107", "Salt 20 kg", 380],
	["INV-308", null, "Soap box", 1200],
	["INV-309", "C-108", "Poha 5 kg", 310],
	["INV-310", "C-102", "Jaggery 10 kg", 720],
]);
excel("01-merge-two-sheets/customers.xlsx", {
	Customers: [
		["Customer list, April 2027"],
		[],
		["Code", "Shop name", "City"],
		...shops,
	],
});

const student = [
	"Asha Rani",
	"Ravi Kumar",
	"Meena Joshi",
	"Dev Singh",
	"Farah Ali",
];
csv("02-combine-files/january.csv", [
	["Student", "Phone", "Fee paid"],
	...student.slice(0, 3).map((name, i) => [name, `987650000${i}`, 4500]),
]);
excel("02-combine-files/february.xlsx", {
	Fees: [
		["Phone No.", "Student name", "Fee Paid (₹)"],
		...student.slice(1, 5).map((name, i) => [`987650010${i}`, name, 4750]),
	],
});
csv("02-combine-files/march.csv", [
	["student", "phone", "fee paid", "Remarks"],
	["Dev Singh", "9876500003", 4750, "Late fee waived"],
	["Farah Ali", "9876500004", 4750, null],
]);

const stock: Rows = [
	["Item code", "Item", "Price", "In stock"],
	["0012", "Notebook, ruled", 45, 120],
	["0013", 'Scale 12"', 15, 60],
	["0014", "पेन (नीला)", 10, 500],
	["0015", "Glue stick", 35, null],
];
excel("03-convert-a-file/old-stock.xls", { Stock: stock }, "xls");
csv("03-convert-a-file/stock.csv", stock);
save(
	"03-convert-a-file/stock.json",
	JSON.stringify(
		stock
			.slice(1)
			.map((row) =>
				Object.fromEntries(row.map((value, i) => [String(stock[0][i]), value])),
			),
		null,
		2,
	),
);

const branches = ["Ludhiana", "Jaipur", "Pune", "Kochi"];
excel("04-split-a-big-file/all-branches.xlsx", {
	Sales: [
		["Bill no", "Branch", "Date", "Amount"],
		...Array.from({ length: 600 }, (_, i) => [
			`B-${10001 + i}`,
			pick(branches),
			`${two(1 + (i % 28))}/${two(1 + (Math.floor(i / 28) % 12))}/2027`,
			100 + Math.floor(random() * 90) * 50,
		]),
	],
});

csv("05-remove-duplicates/admissions.csv", [
	["S.No", "Student", "Phone", "Batch"],
	[1, "Asha Rani", "9876500001", "Morning"],
	[2, "Ravi Kumar", "9876500002", "Evening"],
	[3, "asha rani ", "+91 98765 00001", "Morning"],
	[4, "Meena Joshi", "9876500003", "Morning"],
	[5, "Ravi K.", "09876500002", "Evening"],
	[6, "Dev Singh", "9876500004", "Evening"],
	[7, "Meena Joshi", "98765-00003", "Morning"],
	[8, "Farah Ali", "9876500005", "Morning"],
]);

excel("06-fix-phone-numbers/contacts.xlsx", {
	Contacts: [
		["Name", "Mobile"],
		["Asha Rani", "98765 00001"],
		["Ravi Kumar", "+91-98765-00002"],
		["Meena Joshi", 9876500003],
		["Dev Singh", "09876500004"],
		["Farah Ali", "0091 9876500005"],
		["Gupta Stores", "98765 00006 / 98765 00007"],
		["Anand Mart", "98765"],
		["Bose Sweets", "1234567890"],
		["Khan Hardware", null],
		["Sai Provision", "(+91) 9876500010"],
	],
});

// 25/03 can only be day first, so 04/03 is 4 March. 31/02 does not exist.
csv("07-fix-dates/fees.csv", [
	["Receipt", "Paid on", "Amount"],
	["R-1", "04/03/2027", 4500],
	["R-2", "25/03/2027", 4500],
	["R-3", "5-3-27", 4750],
	["R-4", "7 March 2027", 4500],
	["R-5", "2027-03-09", 4500],
	["R-6", "Mar 11, 2027", 4750],
	["R-7", "31/02/2027", 4500],
	["R-8", "pending", 4500],
	["R-9", null, 4500],
]);

csv("08-tidy-text/members.csv", [
	["Member ID", "Name", "City", "Company"],
	["M-01", "  asha   RANI", "ludhiana ", "GUPTA STORES PVT LTD"],
	["M-02", "RAVI KUMAR", "JAIPUR", "sbi"],
	["M-03", "meena  joshi", " Pune", "Meera Traders"],
	["M-04", "DR. DEV SINGH", "new delhi", "AIIMS"],
	["M-05", "farah ali", "KOCHI", "lakshmi textiles"],
]);

csv("09-add-places-from-pin-codes/deliveries.csv", [
	["Order", "Customer", "PIN"],
	["D-1", "Gupta Stores", "141001"],
	["D-2", "Meera Traders", "302 001"],
	["D-3", "Sai Provision", "411001"],
	["D-4", "Lakshmi Textiles", "682001"],
	["D-5", "Khan Hardware", "452001"],
	["D-6", "Wrong one", "999999"],
	["D-7", "Too short", "41100"],
	["D-8", "Blank", null],
]);

mkdirSync(join(root, "10-bank-statement"), { recursive: true });
for (const [from, to] of [
	["wide.pdf", "statement.pdf"],
	["named-month.pdf", "statement-another-bank.pdf"],
	["locked.pdf", "statement-password-is-MADE1234.pdf"],
])
	copyFileSync(join(fixtures, from), join(root, "10-bank-statement", to));

/** With the right check letter, a made-up GSTIN is a correct one. */
const gstin = (first14: string) => first14 + checkDigit(first14);
const good = ["03AAAAA1111A1Z", "08BBBBB2222B1Z", "27CCCCC3333C1Z"].map(gstin);
csv("11-check-gstin-numbers/suppliers.csv", [
	["Supplier", "GSTIN"],
	["Gupta Stores", good[0]],
	["Meera Traders", good[1].toLowerCase()],
	["Sai Provision", good[2].replace(/^(.{2})(.{10})/, "$1 $2 ")],
	["One letter wrong", `${good[0].slice(0, 5)}B${good[0].slice(6)}`],
	["Letter O, not zero", good[0].replace("0", "O")],
	["Too short", good[1].slice(0, 12)],
	["No number", null],
]);

csv("12-convert-amounts/budget.csv", [
	["Head", "Amount"],
	["Rent", "1,20,000"],
	["Salaries", "₹ 4.5 lakh"],
	["Machine", "1.2 crore"],
	["Travel", "Rs. 18,500/-"],
	["Refund", "(2,500)"],
	["Stationery", 940],
	["Not decided", "TBD"],
]);

csv("13-check-a-file/register.csv", [
	["Invoice", "City", "Phone", "Amount", "Date"],
	...Array.from({ length: 24 }, (_, i) => [
		`INV-${501 + i}`,
		i === 9 ? "PUNE" : shops[i % 4][2],
		i === 6 ? null : i === 15 ? "98765" : `98765${43210 + i * 7}`,
		i === 11 ? "pending" : i === 20 ? 245000 : 900 + i * 35,
		i === 3 ? "4-Jan-2027" : `${two(1 + i)}/01/2027`,
	]),
	["INV-505", "Ludhiana", "9876543238", 1040, "05/01/2027"],
]);

excel("14-query-a-file-with-sql/shop.xlsx", {
	Orders: [
		["Order", "Customer code", "Date", "Category", "Amount", "Status"],
		...Array.from({ length: 120 }, (_, i) => [
			`O-${1001 + i}`,
			shops[i % 7][0],
			`${two(1 + (i % 28))}/${two(1 + Math.floor(i / 40))}/2027`,
			["Grocery", "Hardware", "Clothes"][i % 3],
			200 + ((i * 173) % 4000),
			i % 9 === 4 ? "due" : "paid",
		]),
	],
	Customers: [["Code", "Shop", "City"], ...shops],
	Notes: [[]],
});

const prices: Rows = [
	["Item code", "Item", "Price"],
	["A-1", "Basmati rice 25 kg", 2450],
	["A-2", "Toor dal 10 kg", 1680],
	["A-3", "Mustard oil 5 L", 890],
	["A-4", "Sugar 50 kg", 2250],
	["A-5", "Atta 10 kg", 460],
];
csv("15-compare-two-files/prices-march.csv", prices);
csv("15-compare-two-files/prices-april.csv", [
	prices[0],
	prices[3],
	["A-1", "Basmati rice 25 kg", 2600],
	prices[2],
	["A-5", "Chakki atta 10 kg", 460],
	["A-6", "Tea 1 kg", 540],
]);

csv("16-sales-report/shopify-orders.csv", [
	[
		"Name",
		"Email",
		"Financial Status",
		"Created at",
		"Total",
		"Lineitem quantity",
		"Lineitem name",
		"Shipping City",
	],
	...Array.from({ length: 60 }, (_, i) => [
		`#${1001 + i}`,
		`buyer${i % 17}@example.com`,
		i % 13 === 5 ? "refunded" : "paid",
		`2027-${two(1 + Math.floor(i / 20))}-${two(1 + (i % 20))} 11:30:00 +0530`,
		500 + ((i * 7) % 11) * 150,
		1 + (i % 3),
		["Blue mug", "Steel plate", "Wooden bowl", "Tea set"][i % 4],
		shops[i % 5][2],
	]),
]);

csv("17-match-a-clients-layout/my-layout.csv", [
	["Date", "Party name", "Bill no", "Amount"],
	["01/04/2027", "Example Party", "1", 1000],
]);
const month = (file: string, mm: string, from: number) =>
	csv(`17-match-a-clients-layout/${file}`, [
		["Invoice Number", "Invoice Date", "Customer", "Total (₹)", "Salesman"],
		...shops
			.slice(0, 5)
			.map(([, name], i) => [
				`GS/${from + i}`,
				`${two(3 + i * 4)}/${mm}/2027`,
				name,
				1200 + i * 350,
				"Ravi",
			]),
	]);
month("client-april.csv", "04", 101);
month("client-may.csv", "05", 140);

const staff = ["Employee ID", "Name", "Joined", "Salary", "Department"];
// Long enough for the rules to see that Department is one of two.
csv("18-checked-upload-link/good-file.csv", [
	staff,
	...[
		...student,
		"Kiran Rao",
		"Nisha Jain",
		"Imran Shah",
		"Tara Das",
		"Om Nair",
	].map((name, i) => [
		`E-${two(i + 1)}`,
		name,
		`${two(i + 1)}/04/2027`,
		30000 + i * 2000,
		i % 3 ? "Sales" : "Accounts",
	]),
]);
csv("18-checked-upload-link/bad-file.csv", [
	staff,
	["E-11", "Leela Roy", "06/04/2027", 32000, "Sales"],
	["E-12", null, "07/04/2027", 31000, "Accounts"],
	["E-13", "Arjun Sen", "soon", 30000, "Sales"],
	["E-14", "Zoya Mir", "09/04/2027", "thirty thousand", "Saels"],
]);

csv("19-google-sheet-alarm/daily-sales.csv", [
	["Date", "Shop", "Sales"],
	...Array.from({ length: 14 }, (_, i) => [
		`${two(i + 1)}/04/2027`,
		shops[i % 3][1],
		5000 + i * 220,
	]),
]);

// Files every tool should refuse or handle in plain words.
save("00-odd-files/empty.csv", "");
csv("00-odd-files/only-headings.csv", [["Name", "Phone", "Amount"]]);
csv("00-odd-files/one-row.csv", [
	["Name", "Phone", "Amount"],
	["Asha Rani", "9876500001", 4500],
]);
save(
	"00-odd-files/not-really-excel.xlsx",
	"This is a text file with the wrong name.\n",
);
save(
	"00-odd-files/photo.png",
	Buffer.from(
		"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
		"base64",
	),
);

if (process.argv.includes("--big")) {
	const out = createWriteStream(join(root, "big-orders.csv"));
	out.write("Order,Customer code,Date,City,Amount,Status\n");
	for (let i = 0; i < 1_000_000; i += 1000)
		out.write(
			Array.from({ length: 1000 }, (_, k) => {
				const n = i + k;
				const [code, , city] = shops[n % 8];
				return `O-${n},${code},${two(1 + (n % 28))}/${two(1 + (n % 12))}/2027,${city},${100 + ((n * 37) % 9000)},${n % 9 === 4 ? "due" : "paid"}\n`;
			}).join(""),
		);
	out.end();
}
