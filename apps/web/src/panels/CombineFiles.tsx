import type { CombineInfo } from "@unscuff/engine";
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
	morph,
	type Opened,
	Result,
	ResultTable,
	SampleOffer,
	Segments,
	Select,
	Stage,
	useDrop,
	useEngine,
	Wipe,
} from "./bench";

interface Want {
	files: Opened[];
	/** Columns the person said are really another one, with the heading they had. */
	same: Record<string, { to: string; name: string }>;
	/** Whether to add a column with the file each row came from. */
	named: boolean;
}

const samples = () => [
	new File(
		[
			"Bill no,Customer,Amount\nB-101,Gupta Stores,2450\nB-102,Meera Traders,1680\nB-103,Sai Provision,890",
		],
		"October.csv",
	),
	new File(
		[
			"Customer,Bill number,Amount,Paid by\nAnand Mart,B-104,540,UPI\nGupta Stores,B-105,3200,Cash",
		],
		"November.csv",
	),
	new File(
		[
			"Bill no,Party,Amount,Paid by\nB-106,Khan Hardware,1250,UPI\nB-107,Meera Traders,760,Card",
		],
		"December.csv",
	),
];

const SHOWN = 6;
const label = ({ name, sheet, sheets }: Opened) =>
	sheets.length > 1 ? `${name}, ${sheet}` : name;

export default function CombineFiles() {
	const [view, setView] = useState<Want & { result: CombineInfo | null }>({
		files: [],
		same: {},
		named: true,
		result: null,
	});
	const [notes, setNotes] = useState<string[]>([]);
	const [busy, setBusy] = useState(false);
	const stage = useRef<HTMLDivElement>(null);
	const status = useRef<HTMLDivElement>(null);
	const engine = useEngine();
	const want = useRef<Want>(view);
	const shown = useRef<CombineInfo>(null);
	const { files, same, named, result } = view;

	async function update(next: Want, moves = false) {
		want.current = next;
		let result: CombineInfo | null = null;
		if (next.files.length > 1)
			try {
				result = await engine().combine(
					next.files.map(({ id }) => id),
					Object.fromEntries(
						Object.entries(next.same).map(([from, { to }]) => [from, to]),
					),
					next.named ? next.files.map(label) : undefined,
				);
			} catch (error) {
				setNotes([explain(error)]);
			}
		if (want.current !== next) {
			if (result) engine().drop(result.id);
			return;
		}
		if (shown.current) engine().drop(shown.current.id);
		shown.current = result;
		const apply = () => setView({ ...next, result });
		if (moves) await morph(apply);
		else apply();
	}

	async function add(sources: File[], sample = false) {
		const slow = setTimeout(() => setBusy(true), 150);
		const problems: string[] = [];
		const first = want.current.files.length < 2;
		const opened = await Promise.all(
			sources.map(async (source): Promise<Opened[]> => {
				try {
					const file = await engine().read(source);
					// Every sheet of a workbook counts as a file of its own.
					const others = await Promise.all(
						file.sheets
							.filter((sheet) => sheet !== file.sheet)
							.map((sheet) => engine().read(source, sheet)),
					);
					return [file, ...others].map((info) => ({ ...info, source, sample }));
				} catch (error) {
					problems.push(explain(error));
					return [];
				}
			}),
		);
		clearTimeout(slow);
		setBusy(false);
		setNotes(problems);
		if (!opened.flat().length) return;
		const files = [...want.current.files, ...opened.flat()];
		await update({ ...want.current, files }, true);
		if (first && files.length > 1) {
			status.current?.focus({ preventScroll: true });
			stage.current?.scrollIntoView({ behavior: calm() ? "auto" : "smooth" });
		} else document.getElementById("choose-files")?.focus();
	}

	async function remove(file: Opened) {
		setNotes([]);
		await update(
			{
				...want.current,
				files: want.current.files.filter(({ id }) => id !== file.id),
				same: {},
			},
			true,
		);
		engine().drop(file.id);
		document.getElementById("choose-files")?.focus();
	}

	const { over, drop } = useDrop((files) => add(files));

	if (files.length === 0)
		return (
			<Stage ref={stage}>
				<DropCard
					name="files"
					title="Your files"
					note={notes.join(" ")}
					busy={busy}
					many
					large
					onFiles={(files) => add(files)}
				/>
				<SampleOffer many onClick={() => add(samples(), true)} />
			</Stage>
		);

	const columns = result?.columns ?? [];
	const everywhere = columns.filter((c) => c.files.length === files.length);
	const targets = Object.values(same).map(({ to }) => to);
	/** Columns that some files lack, with the ones they could be another name for. */
	const loose = columns
		.filter((c) => c.files.length < files.length && !targets.includes(c.id))
		.map((column) => ({
			column,
			options: columns.filter(
				(other) =>
					other !== column &&
					!other.files.some((file) => column.files.includes(file)),
			),
		}))
		.filter(({ options }) => options.length > 0);
	const open = [
		...Object.entries(same).map(([id, { to, name }]) => ({
			id,
			name,
			to,
			where: "",
			options: columns.filter((c) => c.id === to),
		})),
		...loose.map(({ column, options }) => ({
			id: column.id,
			name: column.name,
			to: "",
			where:
				column.files.length === 1
					? `only in ${label(files[column.files[0]])}`
					: `in ${column.files.length} of ${files.length} files`,
			options,
		})),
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
						{over ? "Let go to add them" : count(files.length, "file")}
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
				{notes.length > 0 && (
					<p role="alert" className="px-3 pb-3 text-sm md:px-4">
						{notes.join(" ")}
					</p>
				)}
				<ul className="grid border-t border-border md:grid-cols-2 lg:grid-cols-3">
					{files.map((file) => (
						<li
							key={file.id}
							className="-mt-px flex min-w-0 items-center gap-3 border-t border-border p-3 md:px-4"
						>
							<span className="icon-tile">
								<Icon path={FILE} />
							</span>
							<span className="min-w-0 flex-1">
								<span className="block truncate font-medium" title={file.file}>
									{label(file)}
								</span>
								<span className="block text-sm text-muted-foreground">
									{count(file.size, "row")}
									{file.sample && ", sample"}
								</span>
							</span>
							<button
								type="button"
								aria-label={`Remove ${label(file)}`}
								onClick={() => remove(file)}
								className="inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors duration-150 hover:bg-secondary hover:text-foreground"
							>
								<Icon path="M18 6 6 18M6 6l12 12" />
							</button>
						</li>
					))}
				</ul>
			</div>

			<Finding
				ref={status}
				good={Boolean(result)}
				last={!result}
				wide={open.length > 0}
				title={
					!result
						? "Add at least one more file"
						: everywhere.length === columns.length
							? `All ${files.length} files have the same columns`
							: `${count(everywhere.length, "column")} in every file`
				}
				detail={
					!result
						? "Then we stack them into one sheet."
						: open.length
							? "These are missing from some files. Is one just another name for the same thing?"
							: everywhere.length === columns.length
								? "We lined them up by heading, whatever their order."
								: "The other columns stay, with blank cells for files that don’t have them."
				}
			>
				{open.length > 0 && (
					<ul className="grid w-full gap-2 border-t border-border pt-3">
						{open.slice(0, SHOWN).map(({ id, name, to, where, options }) => (
							<li key={id}>
								<div className="grid items-center gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
									<span className="min-w-0">
										<strong className="font-medium">{name}</strong>{" "}
										<span className="text-muted-foreground">{where}</span>
									</span>
									<Select
										label={`Put ${name} in`}
										value={to}
										options={[
											{ value: "", label: "Its own column" },
											...options.map((column) => ({
												value: column.id,
												label: `Same as ${column.name}`,
											})),
										]}
										onChange={(value) => {
											const { [id]: _, ...rest } = want.current.same;
											update({
												...want.current,
												same: value
													? { ...rest, [id]: { to: value, name } }
													: rest,
											});
										}}
									/>
								</div>
							</li>
						))}
						{open.length > SHOWN && (
							<li className="text-sm text-muted-foreground">
								and {count(open.length - SHOWN, "more column")} that some files
								don’t have
							</li>
						)}
					</ul>
				)}
				{!result && files[0].sample && (
					<Button variant="outline" onClick={() => add(samples(), true)}>
						Add the sample files
					</Button>
				)}
			</Finding>

			{result && (
				<>
					<Join id={`${files.map(({ id }) => id).join()}-${open.length}`} />
					<Result
						title="Your combined sheet"
						size={`${count(result.size, "row")}, ${count(result.cols.length, "column")}`}
						about={`Every row from all ${files.length} files.${named ? ` The ${result.cols[0]} column says where each row came from.` : ""}${result.format === "csv" ? " It’s too big for one Excel file, so you’ll get a CSV." : ""}`}
						format={result.format}
						controls={
							<Segments
								name="named"
								label="Column with the file names"
								options={[
									{ value: "yes", label: "With file names" },
									{ value: "no", label: "Without" },
								]}
								value={named ? "yes" : "no"}
								onChange={(value) =>
									update({ ...want.current, named: value === "yes" })
								}
							/>
						}
						onSave={() => download(engine(), result)}
						footer={
							result.size > result.rows.length
								? `These are the first rows of each file. The download has all ${result.size.toLocaleString()}.`
								: "This is everything in the file."
						}
					>
						<Wipe key={files.map(({ id }) => id).join()}>
							<ResultTable
								cols={result.cols}
								rows={result.rows}
								mark={(_, col) => (named && col === 0 ? "new" : "")}
							/>
						</Wipe>
					</Result>
				</>
			)}
		</Stage>
	);
}
