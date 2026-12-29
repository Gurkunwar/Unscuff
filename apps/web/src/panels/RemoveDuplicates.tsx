import type { DedupeInfo, Keep } from "@unscuff/engine";
import { Button } from "@/components/ui/button";
import { count, download, Result, ResultTable, Segments, Wipe } from "./bench";
import { OneFile } from "./OneFile";

interface Options {
	/** Columns to compare. None means the whole row. */
	cols: number[];
	keep: Keep;
	/** We picked the column, so say why. */
	auto: boolean;
}

const sample = () =>
	new File(
		[
			`S.No,Student,Phone,Batch
1,Asha Rani,9876500001,Morning
2,Ravi Kumar,9876500002,Evening
3,Meena,9876500003,Morning
4,asha rani,+91 98765 00001,Morning
5,Dev Singh,9876500005,Evening
6,Ravi K.,09876500002,Evening
7,Farah,9876500007,Morning
8,Joseph,9876500008,Evening`,
		],
		"Admissions.csv",
	);

export default function RemoveDuplicates() {
	return (
		<OneFile<Options, DedupeInfo>
			sample={sample}
			start={{ cols: [], keep: "first", auto: false }}
			prepare={async (engine, file, { keep }) => {
				const cols = await engine.suggestCompare(file.id);
				return { cols, keep, auto: cols.length > 0 };
			}}
			run={(engine, file, { cols, keep }) => engine.dedupe(file.id, cols, keep)}
			picked={({ cols }) => cols}
			pick={({ cols, keep }, col) => ({
				cols: cols.includes(col)
					? cols.filter((c) => c !== col)
					: [...cols, col],
				keep,
				auto: false,
			})}
			found={({ file, options, result, change }) => {
				const { cols, auto } = options;
				const names = cols.map((col) => file.cols[col]).join(" and ");
				const [title, detail] = result.removed
					? [
							`${count(result.removed, "repeated row")} found`,
							cols.length === 0
								? "Everything in the row is the same. Pick a heading to compare only that."
								: auto
									? `No whole row repeats, so we compared ${names}. Pick another heading to change it.`
									: `They have the same ${names}. Press a heading to add or drop it.`,
						]
					: [
							"No repeated rows",
							cols.length
								? `No two rows have the same ${names}. Press a heading to add or drop it.`
								: "No two rows are the same. Pick a heading to compare only that, such as a phone number.",
						];
				return {
					title,
					detail,
					good: true,
					action: cols.length > 0 && (
						<Button
							variant="outline"
							className="max-sm:w-full"
							onClick={() => change({ ...options, cols: [], auto: false })}
						>
							Compare whole rows
						</Button>
					),
				};
			}}
			show={({ file, options, result, change, engine }) =>
				result.removed > 0 && (
					<Result
						title="Your clean sheet"
						size={`${count(result.size, "row")}, ${count(result.removed, "row")} removed`}
						about={`We keep the ${options.keep} copy of each and take out the rest.${result.format === "csv" ? " It’s too big for one Excel file, so you’ll get a CSV." : ""}`}
						format={result.format}
						controls={
							<Segments
								name="keep"
								label="Copy to keep"
								options={[
									{ value: "first", label: "Keep first" },
									{ value: "last", label: "Keep last" },
								]}
								value={options.keep}
								onChange={(keep) => change({ ...options, keep })}
							/>
						}
						onSave={() => download(engine(), result)}
						footer={`These are ${result.removed > result.gone.filter(Boolean).length ? "some of " : ""}the repeats. Green rows stay and crossed-out rows go. The download has all ${count(result.size, "row")} that are left.`}
					>
						<Wipe key={`${file.id}-${options.cols.join()}`}>
							<ResultTable
								cols={result.cols}
								rows={result.rows}
								gone={result.gone}
								mark={(row, col) =>
									!result.gone[row] &&
									(options.cols.length === 0 || options.cols.includes(col))
										? "new"
										: ""
								}
							/>
						</Wipe>
					</Result>
				)
			}
		/>
	);
}
