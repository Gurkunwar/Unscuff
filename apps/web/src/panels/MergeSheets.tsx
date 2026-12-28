import {
	createEngine,
	type Engine,
	EngineError,
	type FileInfo,
	type How,
	type JoinInfo,
	type Pair,
} from "@unscuff/engine";
import {
	type ReactNode,
	type Ref,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { flushSync } from "react-dom";
import { Button } from "@/components/ui/button";
import { sampleFiles } from "./merge-sheets.sample";

type Side = "left" | "right";
type Opened = FileInfo & { source: File; sample: boolean };
type Files = Partial<Record<Side, Opened>>;
/** The chosen heading in each file; null until there is one. */
type Choice = Record<Side, number | null>;
interface Want {
	files: Files;
	best: Pair | null;
	pair: Choice;
	how: How;
}

const nobody: Choice = { left: null, right: null };
const start: Want = { files: {}, best: null, pair: nobody, how: "left" };
const count = (n: number, word: string) =>
	`${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const explain = (error: unknown) =>
	error instanceof EngineError
		? error.message
		: "Something went wrong. Reload the page and try again.";
/** Numbers line up on the right, as they do in Excel. */
const isNumeric = (rows: (string | null)[][], col: number) => {
	const values = rows.map((row) => row[col]).filter(Boolean);
	return (
		values.length > 0 &&
		values.every((value) => /^-?\D?\s?\d[\d,]*(\.\d+)?$/.test(value ?? ""))
	);
};

/** Changes the page and lets the browser morph the old boxes into the new ones. */
async function morph(update: () => void) {
	if (!document.startViewTransition || calm()) flushSync(update);
	else
		await document.startViewTransition(() => flushSync(update))
			.updateCallbackDone;
}

export default function MergeSheets() {
	const [view, setView] = useState({
		...start,
		result: null as JoinInfo | null,
		problem: "",
	});
	const [how, setHow] = useState(start.how);
	const [note, setNote] = useState({ left: "", right: "" });
	const [busy, setBusy] = useState({ left: false, right: false });
	const [hot, setHot] = useState("");
	const stage = useRef<HTMLDivElement>(null);
	const status = useRef<HTMLDivElement>(null);
	const engine = useRef<Engine>(null);
	/** What the person asked for last. The view follows when the engine is done. */
	const want = useRef(start);
	const shown = useRef<JoinInfo>(null);

	useEffect(() => {
		engine.current = createEngine();
		return () => engine.current?.close();
	}, []);

	const { files, best, pair, result, problem } = view;
	const both = files.left && files.right;
	const joined = result && result.found > 0;
	const auto = !best || (pair.left === best.left && pair.right === best.right);

	/** Joins again and shows the outcome, unless something newer was asked for meanwhile. */
	async function update(next: Want, moves = false) {
		want.current = next;
		const { left, right } = next.files;
		let result: JoinInfo | null = null;
		let problem = "";
		if (left && right && next.pair.left !== null && next.pair.right !== null) {
			try {
				result =
					(await engine.current?.join(
						left.id,
						right.id,
						{ left: next.pair.left, right: next.pair.right },
						next.how,
					)) ?? null;
			} catch (error) {
				problem = explain(error);
			}
		}
		if (want.current !== next) {
			if (result) engine.current?.drop(result.id);
			return;
		}
		if (shown.current) engine.current?.drop(shown.current.id);
		shown.current = result;
		const apply = () => {
			setView({ ...next, result, problem });
			setHot("");
		};
		if (moves) await morph(apply);
		else apply();
	}

	async function add(
		chosen: Partial<Record<Side, File>>,
		{ sheet, sample = false }: { sheet?: string; sample?: boolean } = {},
	) {
		const sides = Object.keys(chosen) as Side[];
		const each = <T,>(value: T) =>
			Object.fromEntries(sides.map((side) => [side, value]));
		setNote((old) => ({ ...old, ...each("") }));
		// Small files open at once, so don't flash a message for them.
		const slow = setTimeout(
			() => setBusy((old) => ({ ...old, ...each(true) })),
			150,
		);
		const before = want.current.files;
		const got: Files = {};
		await Promise.all(
			sides.map(async (side) => {
				const source = chosen[side];
				if (!source || !engine.current) return;
				try {
					const info = await engine.current.read(source, sheet);
					got[side] = { ...info, source, sample };
				} catch (error) {
					setNote((old) => ({ ...old, [side]: explain(error) }));
				}
			}),
		);
		if (got.left || got.right) {
			const files = { ...want.current.files, ...got };
			const loaded = { ...want.current, files, best: null, pair: nobody };
			want.current = loaded;
			const best =
				files.left && files.right
					? ((await engine.current
							?.match(files.left.id, files.right.id)
							.catch(() => null)) ?? null)
					: null;
			if (want.current === loaded)
				await update({ ...want.current, best, pair: best ?? nobody }, true);
			for (const side of sides) {
				const old = before[side];
				if (old && got[side]) engine.current?.drop(old.id);
			}
		}
		clearTimeout(slow);
		setBusy((old) => ({ ...old, ...each(false) }));

		const now = want.current.files;
		if (now.left && now.right && !(before.left && before.right)) {
			status.current?.focus({ preventScroll: true });
			stage.current?.scrollIntoView({ behavior: calm() ? "auto" : "smooth" });
		} else if (got.left || got.right)
			document.getElementById(`choose-${sides[0]}`)?.focus();
	}

	const slot = (side: Side) => {
		const file = files[side];
		const shared = {
			side,
			note: note[side],
			busy: busy[side],
			onFile: (source: File) => add({ [side]: source }),
		};
		return file ? (
			<SheetCard
				{...shared}
				file={file}
				picked={pair[side]}
				ready={Boolean(both)}
				keys={result?.keys[side] ?? []}
				hot={hot}
				onHot={setHot}
				onPick={(col) =>
					update({
						...want.current,
						pair: { ...want.current.pair, [side]: col },
					})
				}
				onSheet={(sheet) => add({ [side]: file.source }, { sheet })}
			/>
		) : (
			<DropCard {...shared} />
		);
	};

	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: only stops a file dropped beside a card from replacing the page
		<div
			ref={stage}
			onDragOver={(event) => event.preventDefault()}
			onDrop={(event) => event.preventDefault()}
			className="stage scroll-mt-20 rounded-xl p-3 [view-transition-name:stage] md:p-8 lg:p-11"
		>
			<div className="relative grid grid-cols-[minmax(0,1fr)]">
				<div
					className={`grid gap-3 md:gap-6 ${both ? "md:grid-cols-[minmax(0,1.24fr)_minmax(0,1fr)]" : "relative md:grid-cols-2"}`}
				>
					{slot("left")}
					{slot("right")}
					{!both && (
						<span
							aria-hidden="true"
							className="absolute top-1/2 left-1/2 flex size-11 -translate-1/2 items-center justify-center rounded-full bg-primary text-primary-foreground"
						>
							<Icon path="M12 5v14M5 12h14" />
						</span>
					)}
				</div>

				{files.left && files.right ? (
					<Match
						ref={status}
						left={files.left}
						right={files.right}
						pair={pair}
						result={joined ? result : null}
						problem={problem}
					>
						{!auto && best && (
							<Button
								variant="outline"
								className="max-sm:w-full"
								onClick={async () => {
									await update({ ...want.current, pair: best });
									status.current?.focus({ preventScroll: true });
								}}
							>
								Use the best match
							</Button>
						)}
					</Match>
				) : (
					<div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-3 px-2 pt-6 pb-3 text-center md:pt-8 md:pb-0">
						<p className="font-medium text-balance">No files ready?</p>
						<Button
							variant="outline"
							onClick={() => add(sampleFiles(), { sample: true })}
						>
							Try it with sample files
						</Button>
					</div>
				)}

				{joined && files.left && files.right && (
					<>
						<Join
							id={`${files.left.id}-${files.right.id}-${pair.left}-${pair.right}`}
						/>
						<Result
							key={`${files.left.id}-${files.right.id}`}
							left={files.left}
							right={files.right}
							pair={pair}
							result={result}
							how={how}
							onHow={(how) => {
								setHow(how);
								update({ ...want.current, how });
							}}
							hot={hot}
							onHot={setHot}
							onSave={async () => {
								const blob = await engine.current?.write(result.id);
								if (!blob) return "";
								const name = `${result.name}.${blob.type === "text/csv" ? "csv" : "xlsx"}`;
								const link = document.createElement("a");
								link.href = URL.createObjectURL(blob);
								link.download = name;
								link.click();
								setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
								return name;
							}}
						/>
					</>
				)}
			</div>
		</div>
	);
}

function Icon({ path }: { path: string }) {
	return (
		<svg
			aria-hidden="true"
			width="22"
			height="22"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="2"
			strokeLinecap="round"
			strokeLinejoin="round"
		>
			<path d={path} />
		</svg>
	);
}

const FILE =
	"M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8M8 17h5";

/** Lets a card take a dropped file. The button beside it does the same job by keyboard. */
function useDrop(onFile: (file: File) => void) {
	const [over, setOver] = useState(false);
	return {
		over,
		drop: {
			onDragOver: () => setOver(true),
			onDragLeave: (event: React.DragEvent) => {
				if (!event.currentTarget.contains(event.relatedTarget as Node | null))
					setOver(false);
			},
			onDrop: (event: React.DragEvent) => {
				event.preventDefault();
				setOver(false);
				const file = event.dataTransfer.files[0];
				if (file) onFile(file);
			},
		},
	};
}

function ChooseFile({
	side,
	label,
	busy,
	variant,
	children,
	onFile,
}: {
	side: Side;
	label: string;
	busy: boolean;
	variant?: "outline";
	children: ReactNode;
	onFile: (file: File) => void;
}) {
	const input = useRef<HTMLInputElement>(null);
	return (
		<>
			<Button
				id={`choose-${side}`}
				aria-label={label}
				variant={variant}
				disabled={busy}
				onClick={() => input.current?.click()}
			>
				{children}
			</Button>
			<input
				ref={input}
				type="file"
				accept=".csv,.tsv,.txt,.xlsx,.xls"
				hidden
				onChange={(event) => {
					const file = event.target.files?.[0];
					if (file) onFile(file);
					event.target.value = "";
				}}
			/>
		</>
	);
}

interface CardProps {
	side: Side;
	note: string;
	busy: boolean;
	onFile: (file: File) => void;
}

function DropCard({ side, note, busy, onFile }: CardProps) {
	const { over, drop } = useDrop(onFile);
	const label = side === "left" ? "First file" : "Second file";
	return (
		<div
			{...drop}
			style={{ viewTransitionName: `sheet-${side}` }}
			className={`card grid min-h-56 content-center justify-items-center gap-3 p-6 text-center transition-colors duration-150 md:min-h-76 ${over ? "border-green bg-match" : ""}`}
		>
			<span
				className={`icon-tile transition-[translate] duration-150 motion-reduce:transition-none ${over ? "-translate-y-1" : ""}`}
			>
				<Icon path={FILE} />
			</span>
			<h2>{over ? "Let go to add it" : label}</h2>
			<ChooseFile
				side={side}
				label={`Choose ${label.toLowerCase()}`}
				busy={busy}
				onFile={onFile}
			>
				{busy ? "Reading file…" : "Choose file"}
			</ChooseFile>
			<p role="status" className="max-w-[36ch] text-sm text-muted-foreground">
				{note || "or drop it here, Excel or CSV"}
			</p>
		</div>
	);
}

const cell =
	"h-10 max-w-64 truncate border-b border-border px-3 whitespace-nowrap md:px-4";
const scroller = "overflow-x-auto focus-visible:-outline-offset-3";
/** Rows shown on phones, so the result stays close. */
const PHONE_ROWS = 3;

function SheetCard({
	side,
	note,
	busy,
	onFile,
	file,
	picked,
	ready,
	keys,
	hot,
	onHot,
	onPick,
	onSheet,
}: CardProps & {
	file: Opened;
	picked: number | null;
	/** Headings can be picked once both files are in. */
	ready: boolean;
	keys: string[];
	hot: string;
	onHot: (key: string) => void;
	onPick: (col: number) => void;
	onSheet: (sheet: string) => void;
}) {
	const { over, drop } = useDrop(onFile);
	const { cols, rows, size } = file;
	const numeric = cols.map((_, i) => isNumeric(rows, i));
	return (
		<div
			{...drop}
			data-sheet
			style={{ viewTransitionName: `sheet-${side}` }}
			className={`card relative flex min-w-0 flex-col overflow-clip ${over ? "border-green" : ""}`}
		>
			<div className="flex items-center gap-3 p-3 md:px-4">
				<span className="icon-tile md:max-lg:hidden">
					<Icon path={FILE} />
				</span>
				<div className="min-w-0 flex-1">
					<h2 className="truncate text-lg md:text-lg" title={file.file}>
						{file.file}
					</h2>
					<p className="text-sm text-muted-foreground">
						{over
							? "Let go to use this file"
							: `${count(size, "row")}${file.sample ? ", sample" : ""}`}
					</p>
				</div>
				<ChooseFile
					side={side}
					label={`Change ${file.file}`}
					busy={busy}
					variant="outline"
					onFile={onFile}
				>
					{busy ? "Reading…" : "Change"}
				</ChooseFile>
			</div>
			{note && (
				<p role="alert" className="px-3 pb-3 text-sm md:px-4">
					{note}
				</p>
			)}
			{file.sheets.length > 1 && (
				<label className="flex items-center gap-3 px-3 pb-3 text-sm font-medium md:px-4">
					Sheet
					<span className="relative flex min-w-0 flex-1 items-center">
						<select
							value={file.sheet}
							disabled={busy}
							onChange={(event) => onSheet(event.target.value)}
							className="btn btn-outline w-full appearance-none truncate pr-11"
						>
							{file.sheets.map((sheet) => (
								<option key={sheet}>{sheet}</option>
							))}
						</select>
						<span className="pointer-events-none absolute right-3">
							<Icon path="m7 10 5 5 5-5" />
						</span>
					</span>
				</label>
			)}
			<section
				aria-label={`${file.name} rows`}
				// biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling table must be reachable by keyboard
				tabIndex={0}
				className={scroller}
			>
				<table className="w-full text-sm tabular-nums">
					<thead>
						<tr>
							{cols.map((col, i) => (
								<th
									// biome-ignore lint/suspicious/noArrayIndexKey: columns never reorder, and two can share a name
									key={i}
									scope="col"
									className="border-y border-border bg-background p-0"
								>
									<button
										type="button"
										aria-pressed={picked === i}
										disabled={!ready}
										onClick={() => onPick(i)}
										className={`min-h-11 w-full px-3 font-medium whitespace-nowrap transition-colors duration-150 focus-visible:-outline-offset-4 enabled:cursor-pointer md:px-4 ${numeric[i] ? "text-right" : "text-left"} ${picked === i ? "bg-primary text-primary-foreground focus-visible:outline-primary-foreground" : "enabled:hover:bg-border"}`}
									>
										{col}
									</button>
								</th>
							))}
						</tr>
					</thead>
					<tbody onPointerLeave={() => onHot("")}>
						{rows.map((row, r) => {
							const key = keys[r] ?? "";
							const lit = key !== "" && key === hot;
							return (
								<tr
									// biome-ignore lint/suspicious/noArrayIndexKey: the first rows of a file never reorder
									key={r}
									onPointerEnter={() => onHot(key)}
									className={`last:*:border-b-transparent ${lit ? "bg-secondary" : ""} ${r >= PHONE_ROWS ? "max-md:hidden" : ""}`}
								>
									{row.map((value, i) => (
										<td
											// biome-ignore lint/suspicious/noArrayIndexKey: columns never reorder, and two can share a name
											key={i}
											className={`${cell} ${numeric[i] ? "text-right" : ""} ${picked === i && key ? (lit ? "bg-match-strong" : "bg-match") : ""}`}
										>
											{value}
										</td>
									))}
								</tr>
							);
						})}
					</tbody>
				</table>
			</section>
			{size > PHONE_ROWS && (
				<p
					className={`mt-auto border-border px-3 py-2.5 text-sm text-muted-foreground md:border-t md:px-4 ${size > rows.length ? "" : "md:hidden"}`}
				>
					<span className="md:hidden">
						and {count(size - PHONE_ROWS, "more row")}
					</span>
					<span className="max-md:hidden">
						and {count(size - rows.length, "more row")}
					</span>
				</p>
			)}
		</div>
	);
}

/** The step between the files and the result: which columns were matched, and how well. */
function Match({
	ref,
	left,
	right,
	pair,
	result,
	problem,
	children,
}: {
	ref: Ref<HTMLDivElement>;
	left: Opened;
	right: Opened;
	pair: Choice;
	result: JoinInfo | null;
	problem: string;
	children: ReactNode;
}) {
	const chosen = pair.left !== null && pair.right !== null;
	const [title, detail] = result
		? [
				`${left.cols[pair.left ?? 0]} matches ${right.cols[pair.right ?? 0]}`,
				`${result.found.toLocaleString()} of ${count(left.size, "row")} found a partner. Pick another heading to change it.`,
			]
		: problem
			? ["These columns can’t be joined", problem]
			: chosen
				? [
						"These two columns don’t match",
						"Pick another heading in either file.",
					]
				: [
						"We couldn’t find a shared column",
						"Pick the heading to match on in each file.",
					];
	return (
		<div
			className={`grid justify-items-center ${result ? "py-8 md:pt-16 md:pb-10" : "pt-3 md:pt-6"}`}
		>
			<div
				ref={ref}
				data-match
				role="status"
				tabIndex={-1}
				className="card arrive flex max-w-full flex-wrap items-center gap-x-4 gap-y-3 p-3 pr-5 shadow-card outline-none [animation-delay:240ms] max-sm:w-full"
			>
				<span
					className={`icon-tile ${result ? "" : "bg-secondary text-foreground"}`}
				>
					<Icon
						path={result ? "m5 12.5 4.5 4.5L19 7.5" : "M12 7v6M12 17h.01"}
					/>
				</span>
				<div className="min-w-0 flex-1">
					<h2 className="text-lg md:text-lg">{title}</h2>
					<p className="max-w-[60ch] text-sm text-muted-foreground">{detail}</p>
				</div>
				{children}
			</div>
		</div>
	);
}

const choices: { value: How; label: string }[] = [
	{ value: "left", label: "First file" },
	{ value: "inner", label: "Matches" },
	{ value: "full", label: "Both files" },
];

function Result({
	left,
	right,
	pair,
	result,
	how,
	onHow,
	hot,
	onHot,
	onSave,
}: {
	left: Opened;
	right: Opened;
	pair: Choice;
	result: JoinInfo;
	how: How;
	onHow: (how: How) => void;
	hot: string;
	onHot: (key: string) => void;
	/** Makes the file and returns its name. */
	onSave: () => Promise<string>;
}) {
	const [saving, setSaving] = useState(false);
	const [saved, setSaved] = useState("");
	const { cols, rows, size, split, repeated, leftAlone, rightAlone } = result;
	const numeric = cols.map((_, i) => isNumeric(rows, i));
	const about = {
		left: leftAlone
			? `Every row in ${left.name}. ${count(leftAlone, "row")} had no match, so the new cells are blank.`
			: `Every row in ${left.name}. All of them found a match.`,
		inner: `Only rows found in both files. ${leftAlone.toLocaleString()} from ${left.name} and ${rightAlone.toLocaleString()} from ${right.name} are left out.`,
		full: "Every row from both files. Cells are blank where there was no match.",
	}[how];
	const twice = repeated
		? ` ${count(repeated, "row")} had more than one match in ${right.name}, so you’ll see ${repeated === 1 ? "it" : "them"} more than once.`
		: "";

	async function save() {
		setSaving(true);
		try {
			const name = await onSave();
			setSaved(name && `Downloaded as “${name}”.`);
		} catch (error) {
			setSaved(explain(error));
		}
		setSaving(false);
	}

	return (
		<section
			data-result
			aria-labelledby="merged"
			className="card arrive min-w-0 overflow-clip shadow-float [animation-delay:420ms]"
		>
			<div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4 p-4 md:p-6">
				<div>
					<h2 id="merged">Your merged sheet</h2>
					<p role="status" className="text-muted-foreground tabular-nums">
						{count(size, "row")}, {count(cols.length, "column")}
					</p>
				</div>
				<div className="flex flex-wrap items-center gap-3 max-sm:w-full">
					<div
						role="radiogroup"
						aria-label="Rows to keep"
						className="segments max-sm:w-full"
					>
						{choices.map(({ value, label }) => (
							<label key={value}>
								<input
									type="radio"
									name="how"
									value={value}
									checked={how === value}
									onChange={() => {
										setSaved("");
										onHow(value);
									}}
								/>
								{label}
							</label>
						))}
					</div>
					<Button onClick={save} disabled={saving} className="max-sm:w-full">
						{saving
							? "Making your file…"
							: `Download ${result.format === "csv" ? "CSV" : "Excel"} file`}
					</Button>
				</div>
				<p role="status" className="w-full text-sm text-muted-foreground">
					{saved || about + twice}
					{!saved &&
						result.format === "csv" &&
						" It’s too big for one Excel file, so you’ll get a CSV."}
				</p>
			</div>
			<div key={`${pair.left}-${pair.right}`} className="relative">
				<section
					aria-label="Merged rows"
					// biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling table must be reachable by keyboard
					tabIndex={0}
					className={`wipe-after ${scroller}`}
				>
					<table className="w-full text-sm tabular-nums">
						<thead>
							<tr className="bg-background">
								{cols.map((col, i) => (
									<th
										// biome-ignore lint/suspicious/noArrayIndexKey: columns never reorder, and two can share a name
										key={i}
										scope="col"
										className={`h-11 border-y border-border px-3 font-medium whitespace-nowrap md:px-4 ${numeric[i] ? "text-right" : "text-left"}`}
									>
										{col}
									</th>
								))}
							</tr>
						</thead>
						<tbody onPointerLeave={() => onHot("")}>
							{rows.map((row, r) => {
								const key = result.keys.result[r];
								const lit = key !== "" && key === hot;
								return (
									<tr
										// biome-ignore lint/suspicious/noArrayIndexKey: rows are replaced as a whole
										key={r}
										onPointerEnter={() => onHot(key)}
										className={`enter last:*:border-b-transparent ${lit ? "bg-secondary" : ""}`}
									>
										{row.map((value, i) => (
											<td
												// biome-ignore lint/suspicious/noArrayIndexKey: columns never reorder, and two can share a name
												key={i}
												className={`${cell} ${numeric[i] ? "text-right" : ""} ${value === null ? "text-muted-foreground" : i >= split ? (lit ? "bg-match-strong" : "bg-match") : ""}`}
											>
												{value ?? "blank"}
											</td>
										))}
									</tr>
								);
							})}
						</tbody>
					</table>
				</section>
				<div
					aria-hidden="true"
					className="pointer-events-none absolute inset-0 overflow-clip"
				>
					<div className="wipe-line h-full" />
				</div>
			</div>
			<p className="border-t border-border px-4 py-3 text-sm text-muted-foreground md:px-6">
				{size > rows.length &&
					`These are the first ${rows.length} rows. The download has all ${size.toLocaleString()}. `}
				Green cells came from {right.name}.
			</p>
		</section>
	);
}

const ROUND = 14;

/** Lines from the two chosen columns that meet above the match and run on into the result. */
function Join({ id }: { id: string }) {
	const svg = useRef<SVGSVGElement>(null);
	const [paths, setPaths] = useState<string[]>([]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: `id` changes when another heading is picked, so measure again
	useLayoutEffect(() => {
		const box = svg.current?.parentElement;
		if (!box) return;
		// offset* values ignore the cards' entrance movement, so the lines land in the right place.
		const measure = () => {
			const match = box.querySelector<HTMLElement>("[data-match]");
			const result = box.querySelector<HTMLElement>("[data-result]");
			const cards = [...box.querySelectorAll<HTMLElement>("[data-sheet]")];
			if (!match || !result || cards.length < 2) return;
			const middle = match.offsetLeft + match.offsetWidth / 2;
			const floor = Math.max(...cards.map((c) => c.offsetTop + c.offsetHeight));
			const bus = (floor + match.offsetTop) / 2;
			const lines = cards.flatMap((card) => {
				const table = card.querySelector("table");
				const head = card.querySelector("[aria-pressed=true]")?.closest("th");
				if (!table || !head) return [];
				const at =
					table.offsetLeft +
					head.offsetLeft +
					head.offsetWidth / 2 -
					(table.parentElement?.scrollLeft ?? 0);
				const x =
					card.offsetLeft + Math.min(Math.max(at, 24), card.offsetWidth - 24);
				const way = Math.sign(middle - x) || 1;
				const r = Math.min(ROUND, Math.abs(middle - x) / 2);
				return `M${x} ${card.offsetTop + card.offsetHeight}V${bus - r}Q${x} ${bus} ${x + way * r} ${bus}H${middle - way * r}Q${middle} ${bus} ${middle} ${bus + r}V${match.offsetTop}`;
			});
			const down = `M${middle} ${match.offsetTop + match.offsetHeight}V${result.offsetTop}`;
			setPaths([...lines, down]);
		};
		measure();
		const watch = new ResizeObserver(measure);
		watch.observe(box);
		box.addEventListener("scroll", measure, true);
		return () => {
			watch.disconnect();
			box.removeEventListener("scroll", measure, true);
		};
	}, [id]);

	return (
		<svg
			ref={svg}
			aria-hidden="true"
			className="pointer-events-none absolute inset-0 size-full overflow-visible text-primary"
		>
			<g key={id} fill="none" stroke="currentColor" strokeWidth={2.5}>
				{paths.map((d, i) => (
					<path
						// biome-ignore lint/suspicious/noArrayIndexKey: always first file, second file, result
						key={i}
						d={d}
						pathLength={1}
						className={`join-draw ${i === 2 ? "[animation-delay:480ms]" : i === 0 ? "max-md:hidden" : ""}`}
					/>
				))}
			</g>
		</svg>
	);
}
