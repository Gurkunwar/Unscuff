import type { ColumnKind, TableInfo } from "@unscuff/engine";
import { useEffect, useRef, useState } from "react";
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
	morph,
	type Opened,
	Result,
	ResultTable,
	SampleOffer,
	Select,
	SheetCard,
	Stage,
	useEngine,
	Wipe,
} from "./bench";

/** Your own columns, kept in this browser. Only headings are kept, never rows. */
interface Layout {
	name: string;
	headings: string[];
	kinds: ColumnKind[];
	/** For every client layout seen before: which of their headings goes where. */
	known: Record<string, (string | null)[]>;
}
const KEY = "unscuff:layout";
const recall = (): Layout | null => {
	try {
		return JSON.parse(localStorage.getItem(KEY) ?? "null");
	} catch {
		return null;
	}
};
const remember = (layout: Layout) => {
	try {
		localStorage.setItem(KEY, JSON.stringify(layout));
	} catch {
		// Storage can be full or blocked. The tool still works, it just won't remember.
	}
};
/** Files with the same headings come from the same place. */
const sign = (headings: string[]) =>
	headings
		.map((h) => h.trim().toLowerCase())
		.sort()
		.join("|");

const samples = () => ({
	mine: new File(
		[
			"Date,Party,Mobile,Bill no,Amount\n05/01/2027,Gupta Stores,9876543210,B-101,2450",
		],
		"My layout.csv",
	),
	theirs: new File(
		[
			"Voucher Number,Customer Name,WhatsApp,Dt.,Bill Amt.,Salesman\nV/88,Anand Mart,9123456780,06/01/2027,540,Raju\nV/89,Khan Hardware,9811122233,07/01/2027,1250,Raju\nV/90,Meera Traders,9988776655,07/01/2027,760,Simran",
		],
		"Client sales.csv",
	),
});

interface View {
	layout: Layout | null;
	file: Opened | null;
	from: (number | null)[];
	/** We had seen this client's layout before. */
	known: boolean;
	result: TableInfo | null;
}

export default function MatchLayout() {
	const [view, setView] = useState<View>({
		layout: null,
		file: null,
		from: [],
		known: false,
		result: null,
	});
	const [note, setNote] = useState({ mine: "", theirs: "" });
	const [busy, setBusy] = useState({ mine: false, theirs: false });
	/** Your own layout is kept; the sample is not. */
	const [kept, setKept] = useState(false);
	const stage = useRef<HTMLDivElement>(null);
	const status = useRef<HTMLDivElement>(null);
	const engine = useEngine();
	const now = useRef(view);
	const { layout, file, from, known, result } = view;

	useEffect(() => {
		const layout = recall();
		if (layout) {
			now.current = { ...now.current, layout };
			setView(now.current);
			setKept(true);
		}
	}, []);

	async function put(next: Omit<View, "result">, moves: boolean) {
		const old = now.current.result;
		const { layout, file, from } = next;
		const result =
			layout && file
				? await engine().applyLayout(file.id, layout.headings, from)
				: null;
		now.current = { ...next, result };
		const apply = () => setView(now.current);
		if (moves) await morph(apply);
		else apply();
		if (old) engine().drop(old.id);
	}

	/** Where each heading comes from: what you chose last time, or our best match. */
	async function match(layout: Layout, file: Opened) {
		const saved = layout.known[sign(file.cols)];
		if (saved)
			return {
				known: true,
				from: saved.map((name) => {
					const at = file.cols.indexOf(name ?? "");
					return name === null || at < 0 ? null : at;
				}),
			};
		return {
			known: false,
			from: await engine().matchLayout(file.id, layout.headings, layout.kinds),
		};
	}

	async function during(side: "mine" | "theirs", work: () => Promise<void>) {
		const slow = setTimeout(
			() => setBusy((b) => ({ ...b, [side]: true })),
			150,
		);
		setNote((n) => ({ ...n, [side]: "" }));
		try {
			await work();
		} catch (error) {
			setNote((n) => ({ ...n, [side]: explain(error) }));
		}
		clearTimeout(slow);
		setBusy((b) => ({ ...b, [side]: false }));
	}

	const addMine = (source: File, save = true) =>
		during("mine", async () => {
			const info = await engine().read(source);
			const layout: Layout = {
				name: info.name,
				headings: info.cols,
				kinds: await engine().kinds(info.id),
				known: {},
			};
			engine().drop(info.id);
			if (save) remember(layout);
			setKept(save);
			const { file } = now.current;
			const found = file
				? await match(layout, file)
				: { known: false, from: [] };
			await put({ layout, file, ...found }, true);
		});

	const addTheirs = (source: File, sheet?: string, sample = false) =>
		during("theirs", async () => {
			const info = await engine().read(source, sheet);
			const file = { ...info, source, sample };
			const { layout, file: old } = now.current;
			const found = layout
				? await match(layout, file)
				: { known: false, from: [] };
			await put({ layout, file, ...found }, true);
			if (old) engine().drop(old.id);
			if (layout) {
				status.current?.focus({ preventScroll: true });
				stage.current?.scrollIntoView({ behavior: calm() ? "auto" : "smooth" });
			}
		});

	function choose(to: number, col: number | null) {
		// A column can only go to one place.
		const next = from.map((c, i) => (i === to ? col : c === col ? null : c));
		put({ layout, file, from: next, known }, false);
	}
	/** Downloading says the match is right, so that is when we remember it. */
	async function save() {
		if (!layout || !file || !result) return "";
		if (!file.sample) {
			layout.known[sign(file.cols)] = from.map((col) =>
				col === null ? null : file.cols[col],
			);
			remember(layout);
		}
		return download(engine(), result);
	}

	const missing = from.filter((col) => col === null).length;
	const unused = file ? file.cols.filter((_, i) => !from.includes(i)) : [];
	return (
		<Stage ref={stage}>
			<div className="grid gap-3 md:gap-6">
				<div
					className={`grid gap-3 md:gap-6 ${layout || file ? "" : "md:grid-cols-2"}`}
				>
					{layout ? (
						<div className="card min-w-0 p-3 md:p-4">
							<div className="flex flex-wrap items-center gap-3">
								<span className="icon-tile">
									<Icon path={FILE} />
								</span>
								<div className="min-w-0 flex-1">
									<h2 className="truncate text-lg md:text-lg">Your layout</h2>
									<p className="text-sm text-muted-foreground">
										{count(layout.headings.length, "column")} from {layout.name}
										{kept && ", kept in this browser"}
									</p>
								</div>
								<ChooseFile
									name="mine"
									label="Change your layout"
									busy={busy.mine}
									variant="outline"
									onFiles={([source]) => addMine(source)}
								>
									{busy.mine ? "Reading…" : "Change"}
								</ChooseFile>
							</div>
							<p className="mt-3 truncate border-t border-border pt-3 text-sm">
								{layout.headings.join(", ")}
							</p>
							{note.mine && (
								<p role="alert" className="mt-2 text-sm">
									{note.mine}
								</p>
							)}
						</div>
					) : (
						<DropCard
							name="mine"
							title="Your layout"
							note={
								note.mine ||
								"Any file with your columns in your order. You only do this once."
							}
							busy={busy.mine}
							onFiles={([source]) => addMine(source)}
						/>
					)}
					{file ? (
						<SheetCard
							name="theirs"
							note={note.theirs}
							busy={busy.theirs}
							file={file}
							picked={from.flatMap((col) => col ?? [])}
							onFile={(source) => addTheirs(source)}
							onSheet={(sheet) => addTheirs(file.source, sheet, file.sample)}
						/>
					) : (
						<DropCard
							name="theirs"
							title="Their file"
							note={note.theirs}
							busy={busy.theirs}
							onFiles={([source]) => addTheirs(source)}
						/>
					)}
				</div>
			</div>
			{!file && (
				<SampleOffer
					many
					onClick={async () => {
						const { mine, theirs } = samples();
						if (!layout) await addMine(mine, false);
						await addTheirs(theirs, undefined, true);
					}}
				/>
			)}
			{layout && file && result && (
				<>
					<Finding
						ref={status}
						title={
							known
								? "We remember this layout"
								: missing
									? `${count(layout.headings.length - missing, "column")} matched, ${missing} to check`
									: `All ${count(layout.headings.length, "column")} matched`
						}
						detail={
							known
								? "These are the columns you used last time."
								: "Check these once. When you download, we remember them for next month."
						}
						good={missing === 0 || known}
						last={false}
						wide
					>
						<ul className="grid w-full gap-x-6 gap-y-2 border-t border-border pt-3 lg:grid-cols-2">
							{layout.headings.map((heading, to) => (
								<li
									// biome-ignore lint/suspicious/noArrayIndexKey: two headings can share a name
									key={to}
									className="grid grid-cols-2 items-center gap-3 text-sm"
								>
									<span className="truncate font-medium" title={heading}>
										{heading}
									</span>
									<Select
										label={`Column for ${heading}`}
										value={String(from[to] ?? "")}
										options={[
											{ value: "", label: "Leave blank" },
											...file.cols.map((col, i) => ({
												value: String(i),
												label: col,
											})),
										]}
										onChange={(value) =>
											choose(to, value === "" ? null : Number(value))
										}
									/>
								</li>
							))}
						</ul>
					</Finding>
					<Join id={`${file.id}-${layout.name}`} />
					<Result
						title="Their data, your layout"
						size={`${count(result.size, "row")}, ${count(result.cols.length, "column")}`}
						about={
							unused.length
								? `Not used from their file: ${unused.join(", ")}.`
								: "Every column of their file has a place."
						}
						format={result.format}
						onSave={save}
						footer={
							result.size > result.rows.length
								? `These are the first ${result.rows.length} rows. The download has all ${result.size.toLocaleString()}.`
								: "This is everything in the file."
						}
					>
						<Wipe key={file.id}>
							<ResultTable
								cols={result.cols}
								rows={result.rows}
								mark={(_, col) => (from[col] === null ? "" : "new")}
							/>
						</Wipe>
					</Result>
				</>
			)}
		</Stage>
	);
}
