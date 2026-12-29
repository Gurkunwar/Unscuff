import type { CleanInfo, KindName } from "@unscuff/engine";
import {
	count,
	download,
	Result,
	ResultTable,
	Segments,
	Select,
	Wipe,
} from "./bench";
import { OneFile } from "./OneFile";

interface Options {
	cols: number[];
	style: string;
	/** Only for dates: which number comes first when nothing in the file tells. */
	order: "" | "day" | "month";
}
/** The words and choices that make one clean-up a tool of its own. */
interface Words {
	file: string;
	sample: string;
	/** One of the things it fixes, such as “number”. */
	thing: string;
	ask: string;
	title: string;
	styles?: { value: string; label: string; about: string }[];
	about?: string;
	check: string;
}

const tools: Record<KindName, Words> = {
	phone: {
		file: "Customers.csv",
		sample: `Customer,Phone,City
Gupta Stores,098765 43210,Ludhiana
Meera Traders,+91-91234-56780,Jaipur
New Bharat Kirana,9.87654E+09,Indore
Sai Provision,919988776655,Pune
Anand Mart,98765,Surat
Lakshmi Textiles,(+91) 90000 12345,Chennai
Khan Hardware,9811122233 / 9811144455,Delhi`,
		thing: "number",
		ask: "Which column has the phone numbers?",
		title: "Your fixed sheet",
		styles: [
			{
				value: "spaced",
				label: "Spaced",
				about: "Numbers are written like +91 98765 43210.",
			},
			{
				value: "joined",
				label: "With +91",
				about: "Numbers are written like +919876543210.",
			},
			{
				value: "plain",
				label: "10 digits",
				about: "Numbers are written like 9876543210.",
			},
		],
		check: "Phone check",
	},
	date: {
		file: "Joining dates.csv",
		sample: `Employee,Joined,Left
Asha Rani,25/03/2024,
Ravi Kumar,5-Apr-24,31/12/2026
Meena Shah,2023-11-02,
Dev Singh,"March 9, 2025",
Farah Khan,45292,15.06.2026
Joseph M,31/02/2025,
Lakshmi N,07/08/2024,`,
		thing: "date",
		ask: "Which column has the dates?",
		title: "Your fixed sheet",
		styles: [
			{
				value: "slash",
				label: "05/01/2027",
				about: "Day, month, year. They are real Excel dates, so sorting works.",
			},
			{
				value: "name",
				label: "5 Jan 2027",
				about:
					"The month is a word, so nobody can mix it up. They still sort as dates in Excel.",
			},
			{
				value: "iso",
				label: "2027-01-05",
				about: "Year first, the way most software wants it.",
			},
		],
		check: "Date check",
	},
	text: {
		file: "Vendors.csv",
		sample: `Vendor,City,Code
  gupta   stores,LUDHIANA ,VN-01
MEERA TRADERS,jaipur,VN-02
SBI  bank of india, New Delhi,VN-03
new bharat kirana ,indore,VN-04
Sai Provision,Pune,VN-05`,
		thing: "cell",
		ask: "Which columns should we tidy?",
		title: "Your tidy sheet",
		styles: [
			{
				value: "title",
				label: "Like This",
				about:
					"Stray spaces are gone and names start with a capital. Short forms like SBI stay, and so do codes.",
			},
			{
				value: "upper",
				label: "LIKE THIS",
				about: "Stray spaces are gone and words are in capitals.",
			},
			{
				value: "keep",
				label: "Spaces only",
				about: "Stray spaces and hidden characters are gone. Capitals stay.",
			},
		],
		check: "Text check",
	},
	gstin: {
		file: "Suppliers.csv",
		sample: `Supplier,GSTIN,Invoice
Gupta Stores,27AAPFU0939F1ZV,INV-11
Meera Traders,29aagcb7383j1z4,INV-12
Sai Provision,27AAPFUO939F1ZV,INV-13
Anand Mart,27AAPFU0939F1Z,INV-14
Khan Hardware,07AAACS8577K1ZR,INV-15`,
		thing: "GSTIN",
		ask: "Which column has the GSTINs?",
		title: "Your checked sheet",
		about:
			"The last character of a GSTIN is worked out from the rest, so we can tell when one is mistyped. We also added the state.",
		check: "GSTIN check",
	},
	pin: {
		file: "Deliveries.csv",
		sample: `Order,Name,Pincode
1001,Asha Rani,141001
1002,Ravi Kumar,560 001
1003,Meena Shah,682001
1004,Dev Singh,99999
1005,Farah Khan,400001
1006,Joseph M,781001`,
		thing: "PIN code",
		ask: "Which column has the PIN codes?",
		title: "Your sheet with places",
		about:
			"We added the district and state of every PIN code, from the India Post list.",
		check: "PIN check",
	},
	amount: {
		file: "Budget.csv",
		sample: `Item,Amount
Shop rent,"₹ 1,20,000"
New machine,12.5 lakh
Stock,Rs. 4500000/-
Advance returned,"(35,000)"
Loan,1.2 Cr
Transport,to be decided`,
		thing: "amount",
		ask: "Which column has the amounts?",
		title: "Your converted sheet",
		styles: [
			{
				value: "commas",
				label: "12,34,567",
				about: "Real numbers with Indian commas, so Excel can add them up.",
			},
			{
				value: "words",
				label: "In words",
				about:
					"We added a column with each amount in words, ready for a cheque or an invoice.",
			},
			{ value: "lakh", label: "Lakh", about: "Amounts are in lakh." },
			{ value: "crore", label: "Crore", about: "Amounts are in crore." },
			{
				value: "million",
				label: "Million",
				about: "Amounts are in million, for readers outside India.",
			},
		],
		check: "Amount check",
	},
};

/** What we could tell about the order of day and month. */
const orders: Record<string, string> = {
	day: "The day comes first in this file.",
	month: "The month comes first in this file, so we turned them round.",
	both: "Some rows start with the day and some with the month. How should we read 03/04/2027?",
	unknown: "Nothing shows which comes first, so we read the day first.",
};

export default function CleanColumns({ kind }: { kind: KindName }) {
	const words = tools[kind];
	const { thing, styles } = words;
	return (
		<OneFile<Options, CleanInfo>
			sample={() => new File([words.sample], words.file)}
			start={{ cols: [], style: styles?.[0].value ?? "", order: "" }}
			prepare={async (engine, file, { style }) => ({
				cols: await engine.findColumns(file.id, kind),
				style,
				order: "",
			})}
			run={(engine, file, { cols, style, order }) =>
				engine.clean(file.id, kind, cols, order ? `${style}+${order}` : style)
			}
			picked={({ cols }) => cols}
			pick={(options, col) => ({
				...options,
				cols: options.cols.includes(col)
					? options.cols.filter((c) => c !== col)
					: [...options.cols, col],
			})}
			found={({ file, options, result, change }) => {
				const { cols, order } = options;
				if (cols.length === 0)
					return {
						title: words.ask,
						detail: "Pick its heading in your file.",
						good: false,
					};
				const names = cols.map((col) => file.cols[col]);
				const where =
					names.length > 2 ? `${names.length} columns` : names.join(" and ");
				const { fixed, problems, note } = result;
				const look = problems
					? `${count(problems, thing)} ${problems === 1 ? "needs" : "need"} a look.`
					: "";
				const unsure = note === "both" || note === "unknown";
				return {
					title: fixed
						? `${count(fixed, thing)} fixed in ${where}`
						: problems
							? `Nothing to fix in ${where}`
							: `Every ${thing} in ${where} is fine`,
					detail: [
						look,
						note && note !== "unknown" ? orders[note] : "",
						note === "unknown"
							? order === "month"
								? "We read the month first, as you chose."
								: orders.unknown
							: "",
						note ? "" : "Press a heading to add or drop it.",
					]
						.filter(Boolean)
						.join(" "),
					good: true,
					action: unsure && (
						<Segments
							name="order"
							label="What comes first"
							options={[
								{ value: "day", label: "Day first" },
								{ value: "month", label: "Month first" },
							]}
							value={order || (note === "unknown" ? "day" : "")}
							onChange={(order) =>
								change({ ...options, order: order as Options["order"] })
							}
						/>
					),
				};
			}}
			show={({ file, options, result, change, engine }) => {
				if (options.cols.length === 0) return null;
				const about =
					styles?.find(({ value }) => value === options.style)?.about ??
					words.about;
				const added = result.cols.length > file.cols.length;
				const setStyle = (style: string) => change({ ...options, style });
				return (
					<Result
						title={words.title}
						size={`${count(result.size, "row")}, ${count(result.cols.length, "column")}`}
						about={`${about}${result.problems ? ` We left unclear ones as they were, and the “${words.check}” column says why.` : ""}${result.format === "csv" ? " It’s too big for one Excel file, so you’ll get a CSV." : ""}`}
						format={result.format}
						controls={
							styles &&
							(styles.length > 3 ? (
								<Select
									label="How to write them"
									value={options.style}
									options={styles}
									onChange={setStyle}
									className="max-sm:w-full"
								/>
							) : (
								<Segments
									name="style"
									label="How to write them"
									value={options.style}
									options={styles}
									onChange={setStyle}
								/>
							))
						}
						onSave={() => download(engine(), result)}
						footer={
							result.rows.length
								? `${result.size > result.rows.length ? `These are ${result.rows.length} rows with something to see. The download has all ${result.size.toLocaleString()}. ` : ""}Green cells are new or changed.${result.problems ? " Grey ones need a look." : ""}`
								: "Nothing had to change."
						}
					>
						<Wipe key={`${file.id}-${options.cols.join()}`}>
							<ResultTable
								cols={result.cols}
								rows={result.rows}
								was={result.was}
								mark={(row, col) => {
									const extra = added && col >= file.cols.length;
									const isCheck = result.cols[col] === words.check;
									if (result.problem[row][col]) return "check";
									if (extra && result.rows[row][col])
										return isCheck ? "check" : "new";
									return result.was[row][col] ? "new" : "";
								}}
							/>
						</Wipe>
					</Result>
				);
			}}
		/>
	);
}
