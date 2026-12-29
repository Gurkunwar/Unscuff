import type { SplitInfo } from "@unscuff/engine";
import { count, FILE, Icon, Result, Segments, Select, save } from "./bench";
import { OneFile } from "./OneFile";

interface Options {
	/** The column to split on, or null to cut every so many rows. */
	col: number | null;
	rows: number;
	as: "sheets" | "files";
}

const sample = () =>
	new File(
		[
			`Order,City,Customer,Amount
1001,Pune,Asha Rani,2450
1002,Jaipur,Ravi Kumar,1680
1003,Pune,Meena Shah,890
1004,Ludhiana,Dev Singh,540
1005,Jaipur,Farah Khan,3200
1006,Pune,Joseph M,760
1007,Ludhiana,Lakshmi N,1150
1008,Pune,Imran Q,430`,
		],
		"Orders.csv",
	);

const SIZES = [100, 500, 1000, 5000, 10_000, 50_000, 100_000, 500_000];
/** The size nearest to cutting the file in a handful of parts. */
const fair = (size: number) =>
	SIZES.find((rows) => size / rows <= 10) ?? SIZES[SIZES.length - 1];

export default function SplitFile() {
	return (
		<OneFile<Options, SplitInfo>
			sample={sample}
			start={{ col: null, rows: 1000, as: "sheets" }}
			prepare={async (engine, file, { as }) => ({
				col: await engine.suggestSplit(file.id),
				rows: fair(file.size),
				as,
			})}
			run={(engine, file, { col, rows }) =>
				engine.split(file.id, col === null ? { rows } : { col })
			}
			picked={({ col }) => (col === null ? [] : [col])}
			pick={(options, col) => ({
				...options,
				col: options.col === col ? null : col,
			})}
			found={({ file, options, result, change }) => ({
				title:
					options.col === null
						? `${count(result.count, "part")} of up to ${options.rows.toLocaleString()} rows`
						: `${count(result.count, "part")}, one for each ${file.cols[options.col]}`,
				detail:
					options.col === null
						? "Pick a heading to split by what is in that column instead."
						: "Pick another heading, or split by number of rows.",
				good: true,
				action: (
					<Select
						label="How to split"
						value={options.col === null ? String(options.rows) : "column"}
						options={[
							{
								value: "column",
								label:
									options.col === null
										? "By a column"
										: `By ${file.cols[options.col]}`,
							},
							...SIZES.filter((rows) => file.size / rows <= 500).map(
								(rows) => ({
									value: String(rows),
									label: `Every ${rows.toLocaleString()} rows`,
								}),
							),
						]}
						onChange={async (value) =>
							change(
								value === "column"
									? { ...options, col: options.col ?? 0 }
									: { ...options, col: null, rows: Number(value) },
							)
						}
						className="max-sm:w-full"
					/>
				),
			})}
			show={({ file, options, result, change, engine }) => {
				const as = result.sheets ? options.as : "files";
				return (
					<Result
						title="Your parts"
						size={`${count(file.size, "row")} in ${count(result.count, "part")}`}
						about={
							as === "sheets"
								? "One Excel file with a sheet for each part."
								: `A ZIP with a separate file for each part.${result.sheets ? "" : " There is too much here for one Excel file."}`
						}
						format="xlsx"
						button={as === "sheets" ? "Download Excel file" : "Download ZIP"}
						controls={
							result.sheets && (
								<Segments
									name="as"
									label="What to download"
									options={[
										{ value: "sheets", label: "One file" },
										{ value: "files", label: "Separate files" },
									]}
									value={as}
									onChange={(as) =>
										change({ ...options, as: as as Options["as"] })
									}
								/>
							)
						}
						onSave={async () =>
							save(
								await engine().writeParts(result.id, as),
								`${file.name} split`,
							)
						}
						footer={
							result.count > result.parts.length
								? `These are ${result.parts.length} of the ${result.count.toLocaleString()} parts. The download has them all.`
								: "Every row is in exactly one part."
						}
					>
						<ul className="grid border-t border-border sm:grid-cols-2 lg:grid-cols-3">
							{result.parts.map(({ name, size }) => (
								<li
									key={name}
									className="enter -mt-px flex min-w-0 items-center gap-3 border-t border-border p-3 md:px-6"
								>
									<span className="icon-tile">
										<Icon path={FILE} />
									</span>
									<span className="min-w-0">
										<span className="block truncate font-medium" title={name}>
											{name}
										</span>
										<span className="block text-sm text-muted-foreground tabular-nums">
											{count(size, "row")}
										</span>
									</span>
								</li>
							))}
						</ul>
					</Result>
				);
			}}
		/>
	);
}
