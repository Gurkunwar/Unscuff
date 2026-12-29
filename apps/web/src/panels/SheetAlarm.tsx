import { type ReactNode, useState } from "react";
import { Button } from "@/components/ui/button";
import { Segments, Select, Stage } from "./bench";
import code from "./sheet-alarm.gs.js?raw";

interface Alarm {
	/** The tab to watch. */
	tab: string;
	/** Hours without a change before it counts as stopped. 0 is off. */
	quiet: number;
	/** Percent of rows that may go missing between two checks. 0 is off. */
	drop: number;
	/** Watch for #REF!, #N/A and the like. */
	errors: boolean;
	/** Columns that must not be blank. */
	needed: string[];
}
/** The script to paste into Google Sheets, with these choices in it. */
const alarmScript = (alarm: Alarm) =>
	code.replace("ALARM = {}", () => `ALARM = ${JSON.stringify(alarm, null, 2)}`);

const Row = ({
	title,
	detail,
	children,
}: {
	title: string;
	detail: string;
	children: ReactNode;
}) => (
	<div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 p-4 not-last:border-b not-last:border-border md:px-6">
		<div className="min-w-0 flex-1 basis-60">
			<h3 className="font-medium">{title}</h3>
			<p className="text-sm text-muted-foreground">{detail}</p>
		</div>
		{children}
	</div>
);

export default function SheetAlarm() {
	const [alarm, setAlarm] = useState<Alarm>({
		tab: "Sheet1",
		quiet: 24,
		drop: 20,
		errors: true,
		needed: [],
	});
	const [columns, setColumns] = useState("");
	const [copied, setCopied] = useState("");
	const set = (change: Partial<Alarm>) => {
		setAlarm({ ...alarm, ...change });
		setCopied("");
	};
	const script = alarmScript({
		...alarm,
		tab: alarm.tab.trim(),
		needed: columns
			.split(",")
			.map((name) => name.trim())
			.filter(Boolean),
	});
	const off = !alarm.quiet && !alarm.drop && !alarm.errors && !columns.trim();

	async function copy() {
		try {
			await navigator.clipboard.writeText(script);
			setCopied("Copied. Now follow the three steps below.");
		} catch {
			setCopied("Your browser blocked copying. Select the text below instead.");
		}
	}

	return (
		<Stage>
			<div className="card min-w-0">
				<div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b border-border p-4 md:p-6">
					<h2>When should we email you?</h2>
					<label className="flex items-center gap-3 text-sm max-sm:w-full">
						<span className="shrink-0">Tab to watch</span>
						<input
							value={alarm.tab}
							onChange={({ target }) => set({ tab: target.value })}
							className="field min-w-0 max-sm:flex-1"
						/>
					</label>
				</div>
				<Row
					title="It stops updating"
					detail="Nobody, and no form or app, has changed anything."
				>
					<Select
						label="Hours without a change"
						value={String(alarm.quiet)}
						options={[
							{ value: "6", label: "For 6 hours" },
							{ value: "24", label: "For a day" },
							{ value: "72", label: "For 3 days" },
							{ value: "168", label: "For a week" },
							{ value: "0", label: "Don’t watch this" },
						]}
						onChange={(value) => set({ quiet: Number(value) })}
						className="w-full sm:w-52"
					/>
				</Row>
				<Row
					title="Rows go missing"
					detail="Someone deleted or pasted over a part of it."
				>
					<Select
						label="Rows that may go missing"
						value={String(alarm.drop)}
						options={[
							{ value: "5", label: "More than 5%" },
							{ value: "20", label: "More than 20%" },
							{ value: "50", label: "More than half" },
							{ value: "0", label: "Don’t watch this" },
						]}
						onChange={(value) => set({ drop: Number(value) })}
						className="w-full sm:w-52"
					/>
				</Row>
				<Row
					title="A formula breaks"
					detail="A cell shows #REF!, #N/A or the like."
				>
					<Segments
						name="errors"
						label="Watch formulas"
						options={[
							{ value: "yes", label: "Watch" },
							{ value: "no", label: "Don’t" },
						]}
						value={alarm.errors ? "yes" : "no"}
						onChange={(value) => set({ errors: value === "yes" })}
					/>
				</Row>
				<Row
					title="A column has blanks"
					detail="Headings that must always be filled, with commas between them."
				>
					<input
						aria-label="Columns that must be filled"
						placeholder="Phone, Amount"
						value={columns}
						onChange={({ target }) => {
							setColumns(target.value);
							setCopied("");
						}}
						className="field w-full sm:w-52"
					/>
				</Row>
			</div>
			<div aria-hidden="true" className="mx-auto h-10 w-0.5 bg-primary" />
			<section
				aria-labelledby="result"
				className="card min-w-0 overflow-clip shadow-float"
			>
				<div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4 p-4 md:p-6">
					<div>
						<h2 id="result">Your alarm</h2>
						<p className="text-muted-foreground">
							A small script that lives in your own sheet
						</p>
					</div>
					<Button
						onClick={copy}
						disabled={off || !alarm.tab.trim()}
						className="max-sm:w-full"
					>
						Copy the script
					</Button>
					<p role="status" className="w-full text-sm text-muted-foreground">
						{copied ||
							(off
								? "Pick at least one thing to watch."
								: "It checks every hour and emails the address of your Google account. We never see your sheet.")}
					</p>
				</div>
				<ol className="grid border-t border-border md:grid-cols-3">
					{[
						[
							"Open the editor",
							"In your Google Sheet, open Extensions, then Apps Script.",
						],
						[
							"Paste and save",
							"Delete what is there, paste the script and press the save icon.",
						],
						[
							"Press Run",
							"Pick “start” at the top and press Run. Google asks for your permission once.",
						],
					].map(([title, detail], i) => (
						<li
							key={title}
							className="border-border p-4 not-last:border-b md:p-6 md:not-last:border-r md:not-last:border-b-0"
						>
							<h3 className="font-medium">
								{i + 1}. {title}
							</h3>
							<p className="text-sm text-pretty text-muted-foreground">
								{detail}
							</p>
						</li>
					))}
				</ol>
				<details className="group border-t border-border">
					<summary className="flex min-h-14 cursor-pointer items-center px-4 text-sm font-medium md:px-6">
						See the script
					</summary>
					<pre
						// biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling block must be reachable by keyboard
						tabIndex={0}
						className="max-h-100 overflow-auto border-t border-border bg-background p-4 font-mono text-sm focus-visible:-outline-offset-3 md:p-6"
					>
						{script}
					</pre>
				</details>
			</section>
		</Stage>
	);
}
