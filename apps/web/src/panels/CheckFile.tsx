import type { ProfileInfo } from "@unscuff/engine";
import { Button } from "@/components/ui/button";
import { carry, count, download, Result, ResultTable, Wipe } from "./bench";
import { OneFile } from "./OneFile";

const sample = () => {
	const cities = ["Pune", "Jaipur", "Ludhiana", "Indore"];
	const rows = Array.from({ length: 24 }, (_, i) =>
		[
			`INV-${i === 19 ? 107 : 101 + i}`,
			i === 5 ? "PUNE" : cities[i % 4],
			i === 9 ? "" : `98765${String(43210 + i * 7)}`,
			i === 14 ? "pending" : i === 17 ? 245000 : 900 + i * 35,
			i % 6 === 1 ? "7-Jan-2027" : `${String(1 + i).padStart(2, "0")}/01/2027`,
		].join(","),
	);
	rows.push(rows[3]);
	return new File(
		[`Invoice,City,Phone,Amount,Date\n${rows.join("\n")}`],
		"Sales register.csv",
	);
};

export default function CheckFile() {
	return (
		<OneFile<null, ProfileInfo>
			sample={sample}
			start={null}
			prepare={async () => null}
			run={(engine, file) => engine.profile(file.id)}
			found={({ file, result: { findings } }) => ({
				title: findings.length
					? `${count(findings.length, "thing")} to look at`
					: "This file looks clean",
				detail: findings.length
					? `We read all ${count(file.size, "row")}. The biggest one is first.`
					: `We read all ${count(file.size, "row")} and found nothing odd.`,
				good: findings.length === 0,
			})}
			show={({ file, result, engine }) => (
				<Result
					title="What we found"
					size={`${count(file.size, "row")}, ${count(file.cols.length, "column")}`}
					about="Nothing in your file was changed. The report has this list and the table below."
					format="xlsx"
					button="Download report"
					onSave={() =>
						download(engine(), result, "xlsx", `${file.name} check`)
					}
					footer="Lowest and highest are worked out from the cells that fit the column."
				>
					{result.findings.length > 0 && (
						<ul className="border-t border-border">
							{result.findings.map(({ title, detail, tool }) => (
								<li
									key={title}
									className="enter flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 py-3 not-last:border-b not-last:border-border md:px-6"
								>
									<div className="min-w-0 flex-1 basis-60">
										<h3 className="font-medium">{title}</h3>
										<p className="text-sm text-pretty text-muted-foreground">
											{detail}
										</p>
									</div>
									{tool && (
										<Button
											variant="outline"
											aria-label={`Fix it: ${title}`}
											onClick={() => carry(file.source, file.sheet, tool)}
										>
											Fix it
										</Button>
									)}
								</li>
							))}
						</ul>
					)}
					<Wipe key={file.id}>
						<ResultTable cols={result.cols} rows={result.rows} />
					</Wipe>
				</Result>
			)}
		/>
	);
}
