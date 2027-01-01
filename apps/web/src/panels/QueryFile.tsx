import {
	type Ask,
	condition,
	type Fn,
	type Format,
	isDate,
	type Part,
	quote,
	type SqlTable,
	type SqlType,
	type TableInfo,
	type Test,
	testsFor,
	toSql,
} from "@unscuff/engine";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
	ChooseFile,
	calm,
	count,
	DropCard,
	download,
	explain,
	FILE,
	Finding,
	Icon,
	Join,
	LongTable,
	morph,
	Result,
	SampleOffer,
	Segments,
	Select,
	Stage,
	useDrop,
	useEngine,
	Wipe,
} from "./bench";

interface Loaded extends SqlTable {
	source: File;
	sample: boolean;
}

const samples = () => {
	const cities = ["Pune", "Jaipur", "Ludhiana", "Kochi", "Indore"];
	const rows = Array.from({ length: 60 }, (_, i) => {
		const day = String(1 + ((i * 7) % 28)).padStart(2, "0");
		const amount = (450 + ((i * 397) % 2900)).toLocaleString("en-IN");
		return `INV-${2041 + i},${day}/0${1 + Math.floor(i / 20)}/2027,C-${104 + (i % 6)},${cities[(i * 3 + (i % 4)) % 5]},"₹ ${amount}",${i % 7 === 3 ? "due" : "paid"}`;
	});
	return [
		new File(
			[`Invoice,Date,Customer code,City,Amount,Status\n${rows.join("\n")}`],
			"orders.csv",
		),
		new File(
			[
				"Code,Shop\nC-104,Gupta Stores\nC-105,Meera Traders\nC-106,Sai Provision\nC-107,Anand Mart\nC-108,Khan Hardware\nC-109,Bose Sweets",
			],
			"customers.csv",
		),
	];
};

const empty: Ask = { filters: [], groups: [], totals: [] };
const testLabels: Record<Test, string> = {
	is: "is",
	not: "is not",
	has: "contains",
	more: "is more than",
	less: "is less than",
	blank: "is blank",
	filled: "is filled in",
};
const dateLabels: Partial<Record<Test, string>> = {
	is: "is on",
	not: "is not on",
	more: "is after",
	less: "is before",
};
const fnLabels: Record<Fn, string> = {
	sum: "Total",
	avg: "Average",
	min: "Smallest",
	max: "Largest",
	count: "Number of rows",
};
const typeLabels: Record<SqlType, string> = {
	text: "text",
	number: "number",
	date: "date",
	time: "date",
};

const options = (names: string[]) =>
	names.map((name) => ({ value: name, label: name }));
const labelled = <T extends string>(
	keys: T[],
	label: (key: T) => string | undefined,
) => keys.map((key) => ({ value: key, label: label(key) ?? key }));

/** Good first choices, so that one press already shows something worth seeing. */
function best(table: SqlTable, used: string[] = []) {
	const free = table.cols.filter(({ name }) => !used.includes(name));
	const groups = free
		.filter(({ type, distinct }) => type === "text" && distinct > 1)
		.sort((a, b) => a.distinct - b.distinct);
	const numbers = free.filter(({ type }) => type === "number");
	const money = numbers.find(({ name }) =>
		/amount|total|price|sales|value|salary|fee|paid/i.test(name),
	);
	const few = groups[0] ?? free[0] ?? table.cols[0];
	return {
		filter: few.name,
		// Two groups say little, so three or more go first.
		group: (groups.find(({ distinct }) => distinct > 2) ?? few).name,
		number: (money ?? numbers.at(-1))?.name,
	};
}

export default function QueryFile() {
	const [tables, setTables] = useState<Loaded[]>([]);
	const [from, setFrom] = useState("");
	const [ask, setAsk] = useState(empty);
	const [sql, setSql] = useState("");
	const [answer, setAnswer] = useState<{ info: TableInfo; took: string }>();
	const [error, setError] = useState("");
	const [note, setNote] = useState("");
	const [busy, setBusy] = useState(false);
	const [slow, setSlow] = useState(false);
	const [format, setFormat] = useState<Format>("xlsx");
	const [hints, setHints] = useState<string[]>([]);
	const stage = useRef<HTMLDivElement>(null);
	const editor = useRef<HTMLTextAreaElement>(null);
	const engine = useEngine();
	const turn = useRef(0);
	const waiting = useRef(0);
	const shown = useRef<TableInfo>(null);

	const table = tables.find(({ name }) => name === from) ?? tables[0];
	const written = table ? toSql(ask, table) : "";
	/** The person has typed, so the buttons no longer say what the SQL says. */
	const own = sql !== written;

	function forget() {
		if (shown.current) engine().drop(shown.current.id);
		shown.current = null;
		setAnswer(undefined);
	}

	async function run(text: string) {
		clearTimeout(waiting.current);
		const mine = ++turn.current;
		const patience = setTimeout(() => setSlow(true), 1500);
		const started = performance.now();
		try {
			const info = await engine().query(text);
			if (mine !== turn.current) return engine().drop(info.id);
			const seconds = (performance.now() - started) / 1000;
			if (shown.current) engine().drop(shown.current.id);
			shown.current = info;
			setAnswer({
				info,
				took: seconds < 0.01 ? "under 0.01" : seconds.toFixed(2),
			});
			setError("");
		} catch (problem) {
			if (mine !== turn.current) return;
			forget();
			setError(explain(problem));
		} finally {
			clearTimeout(patience);
			if (mine === turn.current) setSlow(false);
		}
	}

	/** The buttons changed: write the SQL and show its answer at once. */
	function change(next: Ask, to = table) {
		const text = toSql(next, to);
		setAsk(next);
		setSql(text);
		if (text === sql) return;
		clearTimeout(waiting.current);
		waiting.current = window.setTimeout(run, 120, text);
	}
	function edit<K extends keyof Ask>(
		part: K,
		index: number,
		value: Ask[K][number] | null,
	) {
		const list = [...ask[part]] as Ask[K][number][];
		list.splice(index, 1, ...(value ? [value] : []));
		change({ ...ask, [part]: list });
		if (!value) document.getElementById(`add-${part}`)?.focus();
	}

	/** Every sheet of a workbook becomes a table. */
	async function open(source: File, sample: boolean): Promise<Loaded[]> {
		const file = await engine().read(source);
		const files = [file];
		for (const sheet of file.sheets)
			if (sheet !== file.sheet)
				try {
					files.push(await engine().read(source, sheet));
				} catch {
					// An empty sheet has nothing to ask about.
				}
		const made: Loaded[] = [];
		for (const { id, sheet } of files) {
			const name = files.length > 1 ? sheet : undefined;
			made.push({ ...(await engine().openSql(id, name)), source, sample });
		}
		return made;
	}

	async function add(sources: File[], sample = false) {
		const patience = setTimeout(() => setBusy(true), 150);
		const problems: string[] = [];
		const opened: Loaded[] = [];
		for (const source of sources)
			try {
				opened.push(...(await open(source, sample)));
			} catch (problem) {
				problems.push(explain(problem));
			}
		clearTimeout(patience);
		setBusy(false);
		setNote(problems.join(" "));
		if (!opened.length) return;
		const first = tables.length === 0;
		if (!first) return morph(() => setTables([...tables, ...opened]));

		const start = opened[0];
		const next: Ask = sample
			? {
					filters: [],
					groups: [{ col: "City", part: "month" }],
					totals: [{ fn: "sum", col: "Amount" }],
				}
			: empty;
		const text = toSql(next, start);
		await run(text);
		await morph(() => {
			setTables(opened);
			setFrom(start.name);
			setAsk(next);
			setSql(text);
		});
		document.getElementById("ask")?.focus({ preventScroll: true });
		stage.current?.scrollIntoView({ behavior: calm() ? "auto" : "smooth" });
	}

	async function remove(gone: Loaded) {
		setNote("");
		await engine().closeSql(gone.name);
		const left = tables.filter(({ name }) => name !== gone.name);
		if (!left.length) {
			turn.current++;
			forget();
			setError("");
		}
		await morph(() => setTables(left));
		if (left.length && gone.name === table.name) {
			setFrom(left[0].name);
			change(empty, left[0]);
		}
		document.getElementById("choose-files")?.focus();
	}

	/** A query that never ends can only be stopped by starting the engine again. */
	async function stop() {
		turn.current++;
		setSlow(false);
		setBusy(true);
		forget();
		engine().close();
		engine.restart();
		const sources = new Map(tables.map((t) => [t.source, t.sample]));
		const again: Loaded[] = [];
		try {
			for (const [source, sample] of sources)
				again.push(...(await open(source, sample)));
			setError("Stopped. Your tables are ready again.");
		} catch (problem) {
			setError(explain(problem));
		}
		setTables(again);
		setBusy(false);
	}

	function insert(name: string) {
		const box = editor.current;
		if (!box) return;
		const { selectionStart: start, selectionEnd: end } = box;
		const gap = /[^\s(,.]$/.test(box.value.slice(0, start)) ? " " : "";
		box.setRangeText(gap + quote(name), start, end, "end");
		box.focus();
		setSql(box.value);
	}

	const { over, drop } = useDrop((files) => add(files));

	if (!table)
		return (
			<Stage ref={stage}>
				<DropCard
					name="files"
					title="Your files"
					note={
						busy
							? "Getting the SQL engine ready. The first time takes a few seconds."
							: note
					}
					busy={busy}
					many
					large
					onFiles={(files) => add(files)}
				/>
				<SampleOffer many onClick={() => add(samples(), true)} />
			</Stage>
		);

	const names = table.cols.map(({ name }) => name);
	const typeOf = (col: string) =>
		table.cols.find(({ name }) => name === col)?.type ?? "text";
	const numbers = table.cols
		.filter(({ type }) => type === "number")
		.map(({ name }) => name);
	const adders = [
		{
			part: "filters" as const,
			label: "Filter",
			icon: "M3 5h18M7 12h10M10 19h4",
			press: () => {
				const col = best(table).filter;
				change({
					...ask,
					filters: [...ask.filters, { col, test: "is", value: "" }],
				});
			},
		},
		{
			part: "groups" as const,
			label: "Group",
			icon: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
			press: () => {
				const used = ask.groups.map(({ col }) => col);
				change({
					...ask,
					groups: [
						...ask.groups,
						{ col: best(table, used).group, part: "month" },
					],
				});
			},
		},
		{
			part: "totals" as const,
			label: "Total",
			icon: "M18 6V4H6l6 8-6 8h12v-2",
			press: () => {
				const used = ask.totals.map(({ col }) => col);
				const col = best(table, used).number;
				change({
					...ask,
					totals: [
						...ask.totals,
						col ? { fn: "sum", col } : { fn: "count", col: "" },
					],
				});
			},
		},
	];

	return (
		<Stage ref={stage}>
			<div
				{...drop}
				data-sheet
				style={{ viewTransitionName: "sheet-files" }}
				className={`card min-w-0 overflow-clip ${over ? "border-green bg-match" : ""}`}
			>
				<div className="flex items-center justify-between gap-3 p-3 md:px-4">
					<h2 className="text-lg md:text-lg">
						{over ? "Let go to add them" : count(tables.length, "table")}
					</h2>
					<ChooseFile
						name="files"
						label="Add more files"
						busy={busy}
						many
						variant="outline"
						onFiles={(files) => add(files)}
					>
						{busy ? "Reading…" : "Add files"}
					</ChooseFile>
				</div>
				{note && (
					<p role="alert" className="px-3 pb-3 text-sm md:px-4">
						{note}
					</p>
				)}
				<ul className="-ml-px flex flex-wrap">
					{tables.map((t) => {
						const lost = t.cols.filter((col) => col.lost > 0);
						return (
							<li
								key={t.name}
								className="max-w-full min-w-0 flex-auto border-t border-l border-border"
							>
								<div className="flex min-w-0 items-center gap-3 p-3 md:px-4">
									<span className="icon-tile">
										<Icon path={FILE} />
									</span>
									<span className="min-w-0 flex-1">
										<span className="block truncate font-medium">{t.name}</span>
										<span className="block truncate text-sm text-muted-foreground">
											{count(t.size, "row")} from {t.source.name}
											{t.sample && ", sample"}
										</span>
									</span>
									<RemoveButton
										label={`Remove ${t.name}`}
										onClick={() => remove(t)}
									/>
								</div>
								<LongTable
									label={`Rows of ${t.name}`}
									height="max-h-60"
									size={t.size}
									more={(from) => engine().rows(t.name, from)}
									numeric={t.cols.map(({ type }) => type === "number")}
									cols={t.cols.map(({ name }) => name)}
									rows={t.rows}
									head={(i) => (
										<button
											type="button"
											title="Put this column in the SQL"
											onClick={() => insert(t.cols[i].name)}
											className={`grid min-h-14 w-full cursor-pointer content-center px-3 transition-colors duration-150 hover:bg-border focus-visible:-outline-offset-4 md:px-4 ${t.cols[i].type === "number" ? "text-right" : "text-left"}`}
										>
											{t.cols[i].name}
											<span className="font-normal text-muted-foreground">
												{typeLabels[t.cols[i].type]}
											</span>
										</button>
									)}
								/>
								{lost.length > 0 && (
									<p className="border-t border-border p-3 text-sm text-muted-foreground md:px-4">
										{lost
											.map(
												(col) =>
													`${count(col.lost, "cell")} in ${col.name} can’t be read as a ${typeLabels[col.type]} and ${col.lost === 1 ? "is" : "are"} blank here.`,
											)
											.join(" ")}
									</p>
								)}
							</li>
						);
					})}
				</ul>
			</div>

			<div className="py-8 md:py-10">
				<section
					id="ask"
					data-match
					aria-labelledby="ask-title"
					tabIndex={-1}
					className="card arrive grid min-w-0 gap-4 p-4 shadow-card outline-none [animation-delay:240ms] md:p-6"
				>
					<div className="flex flex-wrap items-center gap-3">
						<h2 id="ask-title" className="mr-auto">
							Ask your {tables.length > 1 ? "tables" : "file"}
						</h2>
						{own ? (
							<Button variant="outline" onClick={() => change(ask)}>
								Go back to the buttons
							</Button>
						) : (
							<>
								{tables.length > 1 && (
									<Select
										label="Table"
										value={table.name}
										options={options(tables.map(({ name }) => name))}
										onChange={(name) => {
											const to = tables.find((t) => t.name === name);
											if (!to) return;
											setFrom(name);
											change(empty, to);
										}}
										className="max-sm:w-full sm:max-w-56"
									/>
								)}
								<div className="grid grid-cols-3 gap-2 max-sm:w-full">
									{adders.map(({ part, label, icon, press }) => (
										<Button
											key={part}
											id={`add-${part}`}
											variant="outline"
											onClick={press}
											className="gap-1.5 px-2 sm:gap-2 sm:px-4"
										>
											<Icon path={icon} />
											{label}
										</Button>
									))}
								</div>
							</>
						)}
					</div>

					{!own &&
						ask.filters.length + ask.groups.length + ask.totals.length > 0 && (
							<ul className="grid gap-4 sm:gap-2">
								{ask.filters.map((filter, i) => {
									const type = typeOf(filter.col);
									const asks = !["blank", "filled"].includes(filter.test);
									const wrong =
										asks &&
										filter.value.trim() !== "" &&
										condition(filter, type) === null;
									return (
										<Line
											// biome-ignore lint/suspicious/noArrayIndexKey: a line has no name of its own, and every field is set from state
											key={`f${i}`}
											lead={i ? "and" : "Only where"}
											remove="Remove this filter"
											onRemove={() => edit("filters", i, null)}
										>
											<Select
												label="Column to filter"
												value={filter.col}
												options={options(names)}
												onChange={(col) =>
													edit("filters", i, { col, test: "is", value: "" })
												}
												className="flex-1 basis-32"
											/>
											<Select
												label="How to filter"
												value={filter.test}
												options={labelled(testsFor(type), (test) =>
													isDate(type)
														? (dateLabels[test] ?? testLabels[test])
														: testLabels[test],
												)}
												onChange={(test) =>
													edit("filters", i, { ...filter, test: test as Test })
												}
												className="flex-1 basis-32"
											/>
											{asks && (
												<input
													aria-label="Value to filter by"
													aria-invalid={wrong}
													type={isDate(type) ? "date" : "text"}
													list={type === "text" ? "hints" : undefined}
													placeholder={type === "number" ? "5000" : "Any value"}
													value={filter.value}
													onFocus={async () => {
														setHints([]);
														if (type === "text")
															setHints(
																await engine().common(table.name, filter.col),
															);
													}}
													onChange={({ target }) =>
														edit("filters", i, {
															...filter,
															value: target.value,
														})
													}
													className="field w-full min-w-0 flex-1 basis-40"
												/>
											)}
											{wrong && (
												<p role="alert" className="w-full text-sm">
													Type a number, like 5000 or 1,20,000.
												</p>
											)}
										</Line>
									);
								})}
								{ask.groups.map((group, i) => (
									<Line
										// biome-ignore lint/suspicious/noArrayIndexKey: a line has no name of its own, and every field is set from state
										key={`g${i}`}
										lead={i ? "and" : "For each"}
										remove="Remove this group"
										onRemove={() => edit("groups", i, null)}
									>
										<Select
											label="Column to group by"
											value={group.col}
											options={options(names)}
											onChange={(col) => edit("groups", i, { ...group, col })}
											className="flex-1 basis-32"
										/>
										{isDate(typeOf(group.col)) && (
											<Select
												label="Part of the date"
												value={group.part}
												options={labelled(
													["day", "month", "year"] as Part[],
													(part) => `by ${part}`,
												)}
												onChange={(part) =>
													edit("groups", i, { ...group, part: part as Part })
												}
												className="flex-1 basis-32"
											/>
										)}
									</Line>
								))}
								{ask.totals.map((total, i) => (
									<Line
										// biome-ignore lint/suspicious/noArrayIndexKey: a line has no name of its own, and every field is set from state
										key={`t${i}`}
										lead={i ? "and" : "Show"}
										remove="Remove this total"
										onRemove={() => edit("totals", i, null)}
									>
										<Select
											label="What to work out"
											value={total.fn}
											options={labelled(
												(Object.keys(fnLabels) as Fn[]).filter(
													(fn) =>
														numbers.length > 0 || !["sum", "avg"].includes(fn),
												),
												(fn) => fnLabels[fn],
											)}
											onChange={(fn) => {
												const adds = fn === "sum" || fn === "avg";
												const col =
													total.col && (!adds || numbers.includes(total.col))
														? total.col
														: (best(table).number ?? names[0]);
												edit("totals", i, { fn: fn as Fn, col });
											}}
											className="flex-1 basis-32"
										/>
										{total.fn !== "count" && (
											<Select
												label="Column to work it out from"
												value={total.col}
												options={options(
													total.fn === "sum" || total.fn === "avg"
														? numbers
														: names,
												)}
												onChange={(col) => edit("totals", i, { ...total, col })}
												className="flex-1 basis-32"
											/>
										)}
									</Line>
								))}
							</ul>
						)}
					<datalist id="hints">
						{hints.map((hint) => (
							<option key={hint} value={hint} />
						))}
					</datalist>

					<div className="grid gap-3">
						<label htmlFor="sql" className="text-sm text-muted-foreground">
							{own
								? "Your own SQL. Press Run to see the answer."
								: "The SQL, written for you. Change anything you like."}
						</label>
						<textarea
							id="sql"
							ref={editor}
							value={sql}
							rows={Math.min(Math.max(sql.split("\n").length, 4), 16)}
							spellCheck={false}
							autoCapitalize="off"
							autoCorrect="off"
							aria-invalid={error !== ""}
							aria-describedby="sql-note"
							onChange={({ target }) => setSql(target.value)}
							onKeyDown={(event) => {
								if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
									event.preventDefault();
									run(sql);
								}
							}}
							className="field field-sizing-content max-h-112 min-h-32 w-full bg-background py-3 font-mono leading-relaxed"
						/>
						<div className="flex flex-wrap items-center gap-x-4 gap-y-3">
							{slow ? (
								<Button onClick={stop} className="max-sm:w-full">
									Stop
								</Button>
							) : (
								<Button
									disabled={busy}
									onClick={() => run(sql)}
									className="max-sm:w-full"
								>
									Run
								</Button>
							)}
							<p
								id="sql-note"
								role="status"
								className={`min-w-0 flex-1 text-sm break-words ${error ? "" : "text-muted-foreground"}`}
							>
								{slow
									? "Still working. Stop it if you didn’t expect this."
									: error || (
											<span className="max-md:hidden">
												or press Ctrl or ⌘ with Enter
											</span>
										)}
							</p>
						</div>
					</div>
				</section>
			</div>

			<Join
				id={`${tables.map(({ name }) => name).join()}-${Boolean(answer)}`}
			/>
			{answer &&
				(answer.info.size === 0 ? (
					<Finding
						good={false}
						last
						title="No rows match"
						detail="Change a filter or the SQL and try again."
					/>
				) : (
					<Result
						title="Your answer"
						size={`${count(answer.info.size, "row")}, ${count(answer.info.cols.length, "column")}`}
						about={`Worked out in ${answer.took} seconds.${answer.info.format === "csv" ? " It’s too big for one Excel file, so you’ll get a CSV." : ""}`}
						format={answer.info.format === "csv" ? "csv" : format}
						controls={
							answer.info.format === "xlsx" && (
								<Segments
									name="format"
									label="File type"
									options={[
										{ value: "xlsx", label: "Excel" },
										{ value: "csv", label: "CSV" },
									]}
									value={format}
									onChange={setFormat}
								/>
							)
						}
						onSave={() =>
							download(
								engine(),
								answer.info,
								answer.info.format === "csv" ? "csv" : format,
							)
						}
						footer={
							answer.info.size > answer.info.rows.length
								? `Scroll the table to see more. The download has all ${answer.info.size.toLocaleString()} rows.`
								: "This is everything in the file."
						}
					>
						<Wipe>
							<LongTable
								height="max-h-112"
								size={answer.info.size}
								more={(from) => engine().rows(answer.info.id, from)}
								cols={answer.info.cols}
								rows={answer.info.rows}
							/>
						</Wipe>
					</Result>
				))}
		</Stage>
	);
}

function Line({
	lead,
	remove,
	onRemove,
	children,
}: {
	lead: string;
	remove: string;
	onRemove: () => void;
	children: React.ReactNode;
}) {
	return (
		<li className="flex flex-wrap items-start gap-2">
			<span className="w-full text-sm font-medium sm:w-24 sm:py-3">{lead}</span>
			<div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
				{children}
			</div>
			<RemoveButton label={remove} onClick={onRemove} />
		</li>
	);
}

function RemoveButton({
	label,
	onClick,
}: {
	label: string;
	onClick: () => void;
}) {
	return (
		<button
			type="button"
			aria-label={label}
			onClick={onClick}
			className="inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors duration-150 hover:bg-secondary hover:text-foreground"
		>
			<Icon path="M18 6 6 18M6 6l12 12" />
		</button>
	);
}
