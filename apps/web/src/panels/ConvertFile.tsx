import type { Format, TableInfo } from "@unscuff/engine";
import {
	count,
	download,
	Result,
	ResultTable,
	ResultText,
	Segments,
	Wipe,
} from "./bench";
import { OneFile } from "./OneFile";

const sample = () =>
	new File(
		[
			JSON.stringify({
				orders: [
					{
						id: 2041,
						shop: { name: "Gupta Stores", city: "Ludhiana" },
						amount: 2450.5,
						paid: true,
					},
					{
						id: 2042,
						shop: { name: "Meera Traders", city: "Jaipur" },
						amount: 1680,
						paid: false,
					},
					{
						id: 2043,
						shop: { name: "Sai Provision", city: "Pune" },
						amount: 890,
						paid: true,
					},
					{
						id: 2044,
						shop: { name: "Anand Mart", city: "Surat" },
						amount: 540,
						paid: true,
					},
				],
			}),
		],
		"orders.json",
	);

const about: Record<Format, string> = {
	xlsx: "Numbers, dates and codes keep their form, so sums work straight away.",
	csv: "Plain text that every spreadsheet and database can open.",
	json: "A list with one record per row, for apps and developers.",
};

export default function ConvertFile() {
	return (
		<OneFile<Format, TableInfo & { text: string }>
			sample={sample}
			start="xlsx"
			prepare={async (_, file) => (file.sheet ? "csv" : "xlsx")}
			run={async (engine, file, format) => ({
				...file,
				text: format === "xlsx" ? "" : await engine.peek(file.id, format),
			})}
			show={({ file, options, result, change, engine }) => {
				const tooBig = options === "xlsx" && file.format === "csv";
				const format = tooBig ? "csv" : options;
				return (
					<Result
						title="Your new file"
						size={`${count(file.size, "row")}, ${count(file.cols.length, "column")}`}
						about={`${tooBig ? "This is too big for one Excel file, so you’ll get a CSV." : about[format]}${file.sheets.length > 1 ? ` It has the sheet “${file.sheet}”; pick another one above.` : ""}`}
						format={format}
						controls={
							<Segments
								name="format"
								label="File type"
								options={[
									{ value: "xlsx", label: "Excel" },
									{ value: "csv", label: "CSV" },
									{ value: "json", label: "JSON" },
								]}
								value={options}
								onChange={change}
							/>
						}
						onSave={() => download(engine(), file, format)}
						footer={
							file.size > file.rows.length
								? `These are the first ${file.rows.length} rows. The download has all ${file.size.toLocaleString()}.`
								: "This is everything in the file."
						}
					>
						<Wipe key={`${file.id}-${result.text ? options : "xlsx"}`}>
							{result.text ? (
								<ResultText>{result.text}</ResultText>
							) : (
								<ResultTable cols={file.cols} rows={file.rows} />
							)}
						</Wipe>
					</Result>
				);
			}}
		/>
	);
}
