/** The pieces every tool page is built from: files at the top, what we found, and the result. */
import {
	createEngine,
	type Engine,
	EngineError,
	type FileInfo,
	type Format,
	type TableInfo,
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

export type Opened = FileInfo & { source: File; sample: boolean };

export const count = (n: number, word: string) =>
	`${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;
export const calm = () =>
	matchMedia("(prefers-reduced-motion: reduce)").matches;
export const explain = (error: unknown) =>
	error instanceof EngineError
		? error.message
		: "Something went wrong. Reload the page and try again.";
/** Numbers line up on the right, as they do in Excel. */
const isNumeric = (rows: (string | null)[][], col: number) => {
	const values = rows.map((row) => row[col]).filter(Boolean);
	return (
		values.length > 0 &&
		values.every((value) => /^-?[^\w+]?\s?\d[\d,]*(\.\d+)?$/.test(value ?? ""))
	);
};

/** Changes the page and lets the browser morph the old boxes into the new ones. */
export async function morph(update: () => void) {
	if (!document.startViewTransition || calm()) flushSync(update);
	else {
		const move = document.startViewTransition(() => flushSync(update));
		// A second file can arrive halfway: the browser finishes this change and starts the next.
		move.ready.catch(() => {});
		await move.updateCallbackDone;
	}
}

/** The engine, started when the page opens and stopped when it closes. */
export function useEngine() {
	const engine = useRef<Engine>(null);
	useEffect(() => {
		engine.current = createEngine();
		return () => engine.current?.close();
	}, []);
	const get = () => {
		if (!engine.current) throw new Error("The engine has not started yet.");
		return engine.current;
	};
	/** Stops whatever is running. Every table it held is gone. */
	const restart = () => {
		engine.current?.close();
		engine.current = createEngine();
	};
	return Object.assign(get, { restart });
}

const ENDS: Record<string, string> = {
	"text/csv": "csv",
	"application/json": "json",
	"application/zip": "zip",
	"application/xml": "xml",
};
/** Hands a finished file to the browser. Returns its full name. */
export function save(blob: Blob, name: string) {
	const link = document.createElement("a");
	link.href = URL.createObjectURL(blob);
	link.download = `${name}.${ENDS[blob.type] ?? "xlsx"}`;
	link.click();
	setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
	return link.download;
}
export const download = async (
	engine: Engine,
	table: TableInfo,
	format?: Format,
	name = table.name,
) => save(await engine.write(table.id, format), name);

/** A place on this device where one page can leave a file for the next. */
function shelf<T>(use: (store: IDBObjectStore) => IDBRequest<T>) {
	return new Promise<T>((resolve, reject) => {
		const opening = indexedDB.open("unscuff", 1);
		opening.onupgradeneeded = () => opening.result.createObjectStore("carry");
		opening.onerror = () => reject(opening.error);
		opening.onsuccess = () => {
			const work = opening.result.transaction("carry", "readwrite");
			const asked = use(work.objectStore("carry"));
			work.oncomplete = () => {
				opening.result.close();
				resolve(asked.result);
			};
			work.onerror = () => reject(work.error);
		};
	});
}
/** Opens another tool with this file already in it. The file never leaves the device. */
export async function carry(source: File, sheet: string, tool: string) {
	try {
		await shelf((store) => store.put({ source, sheet }, "file"));
		location.href = `/tools/${tool}/#file`;
	} catch {
		// Private windows may refuse; the tool still opens, just empty.
		location.href = `/tools/${tool}/`;
	}
}
/** The file another tool left for this one, taken off the shelf. */
export async function carried(): Promise<{
	source: File;
	sheet: string;
} | null> {
	if (location.hash !== "#file") return null;
	history.replaceState(null, "", location.pathname);
	try {
		const left = await shelf((store) => store.get("file"));
		await shelf((store) => store.delete("file"));
		return left ?? null;
	} catch {
		return null;
	}
}

export function Icon({ path }: { path: string }) {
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

export const FILE =
	"M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8M8 17h5";

/** The green stage. A file dropped beside a card must not replace the page. */
export function Stage({
	ref,
	children,
}: {
	ref?: Ref<HTMLDivElement>;
	children: ReactNode;
}) {
	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: only stops a stray drop, there is nothing to operate
		<div
			ref={ref}
			onDragOver={(event) => event.preventDefault()}
			onDrop={(event) => event.preventDefault()}
			className="stage scroll-mt-20 rounded-xl p-3 [view-transition-name:stage] md:p-8 lg:p-11"
		>
			<div className="relative grid grid-cols-[minmax(0,1fr)]">{children}</div>
		</div>
	);
}

export function SampleOffer({
	many,
	onClick,
}: {
	many?: boolean;
	onClick: () => void;
}) {
	return (
		<div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-3 px-2 pt-6 pb-3 text-center md:pt-8 md:pb-0">
			<p className="font-medium text-balance">
				{many ? "No files ready?" : "No file ready?"}
			</p>
			<Button variant="outline" onClick={onClick}>
				{many ? "Try it with sample files" : "Try it with a sample file"}
			</Button>
		</div>
	);
}

/** Lets a card take dropped files. The button beside it does the same job by keyboard. */
function useDrop(onFiles: (files: File[]) => void) {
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
				const files = [...event.dataTransfer.files];
				if (files.length) onFiles(files);
			},
		},
	};
}

const SHEETS = ".csv,.tsv,.txt,.xlsx,.xls,.json";
export function ChooseFile({
	name,
	label,
	busy,
	many,
	accept = SHEETS,
	variant,
	children,
	onFiles,
}: {
	name: string;
	label: string;
	busy: boolean;
	many?: boolean;
	accept?: string;
	variant?: "outline";
	children: ReactNode;
	onFiles: (files: File[]) => void;
}) {
	const input = useRef<HTMLInputElement>(null);
	return (
		<>
			<Button
				id={`choose-${name}`}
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
				accept={accept}
				multiple={many}
				hidden
				onChange={(event) => {
					const files = [...(event.target.files ?? [])];
					if (files.length) onFiles(files);
					event.target.value = "";
				}}
			/>
		</>
	);
}

/** Where a file goes in. `large` when it is the only thing on the stage. */
export function DropCard({
	name,
	title,
	note,
	busy,
	many,
	large,
	accept,
	kinds = "Excel, CSV or JSON",
	onFiles,
}: {
	name: string;
	title: string;
	note: string;
	busy: boolean;
	many?: boolean;
	large?: boolean;
	accept?: string;
	/** The files it takes, in words. */
	kinds?: string;
	onFiles: (files: File[]) => void;
}) {
	const { over, drop } = useDrop(onFiles);
	return (
		<div
			{...drop}
			style={{ viewTransitionName: `sheet-${name}` }}
			className={`card grid min-h-56 content-center justify-items-center gap-3 p-6 text-center transition-colors duration-150 ${large ? "md:min-h-84" : "md:min-h-76"} ${over ? "border-green bg-match" : ""}`}
		>
			<span
				className={`icon-tile transition-[translate] duration-150 motion-reduce:transition-none ${over ? "-translate-y-1" : ""}`}
			>
				<Icon path={FILE} />
			</span>
			<h2>{over ? `Let go to add ${many ? "them" : "it"}` : title}</h2>
			<ChooseFile
				name={name}
				label={`Choose ${title.toLowerCase()}`}
				busy={busy}
				many={many}
				accept={accept}
				onFiles={onFiles}
			>
				{busy ? "Reading…" : many ? "Choose files" : "Choose file"}
			</ChooseFile>
			<p role="status" className="max-w-[40ch] text-sm text-muted-foreground">
				{note || `or drop ${many ? "them" : "it"} here, ${kinds}`}
			</p>
		</div>
	);
}

/** The card for a tool that takes many files. The list of them goes inside. */
export function FilesCard({
	title,
	note,
	busy,
	onFiles,
	children,
}: {
	title: string;
	note: string;
	busy: boolean;
	onFiles: (files: File[]) => void;
	children: ReactNode;
}) {
	const { over, drop } = useDrop(onFiles);
	return (
		<div
			{...drop}
			data-sheet
			style={{ viewTransitionName: "sheet-files" }}
			className={`card min-w-0 overflow-clip ${over ? "border-green bg-match" : ""}`}
		>
			<div className="flex items-center justify-between gap-3 p-3 md:px-4">
				<h2 className="text-lg md:text-lg">
					{over ? "Let go to add them" : title}
				</h2>
				<ChooseFile
					name="files"
					label="Add more files"
					busy={busy}
					many
					variant="outline"
					onFiles={onFiles}
				>
					{busy ? "Reading…" : "Add files"}
				</ChooseFile>
			</div>
			{note && (
				<p role="alert" className="px-3 pb-3 text-sm md:px-4">
					{note}
				</p>
			)}
			{children}
		</div>
	);
}

/** One file in that list. */
export const FileLine = ({
	name,
	about,
	onRemove,
}: {
	name: string;
	about: string;
	onRemove: () => void;
}) => (
	<div className="flex min-w-0 items-center gap-3 p-3 md:px-4">
		<span className="icon-tile">
			<Icon path={FILE} />
		</span>
		<span className="min-w-0 flex-1">
			<span className="block truncate font-medium" title={name}>
				{name}
			</span>
			<span className="block truncate text-sm text-muted-foreground">
				{about}
			</span>
		</span>
		<RemoveButton label={`Remove ${name}`} onClick={onRemove} />
	</div>
);

export const RemoveButton = ({
	label,
	onClick,
	className = "",
}: {
	label: string;
	onClick: () => void;
	className?: string;
}) => (
	<button
		type="button"
		aria-label={label}
		onClick={onClick}
		className={`inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors duration-150 hover:bg-secondary hover:text-foreground ${className}`}
	>
		<Icon path="M18 6 6 18M6 6l12 12" />
	</button>
);

const cell =
	"h-10 max-w-64 truncate border-b border-border px-3 whitespace-nowrap md:px-4";
const scroller = "overflow-x-auto focus-visible:-outline-offset-3";
/** Rows shown on phones, so the result stays close. */
const PHONE_ROWS = 3;

interface CardProps {
	name: string;
	note: string;
	busy: boolean;
	onFile: (file: File) => void;
}

export function SheetCard({
	name,
	note,
	busy,
	onFile,
	file,
	picked,
	ready = true,
	keys = [],
	hot = "",
	onHot = () => {},
	onPick,
	onSheet,
}: CardProps & {
	file: Opened;
	picked: number[];
	/** Whether headings can be picked yet. */
	ready?: boolean;
	/** The matched value of each row, to light up its partners elsewhere. */
	keys?: string[];
	hot?: string;
	onHot?: (key: string) => void;
	/** Without this, headings are plain text. */
	onPick?: (col: number) => void;
	onSheet: (sheet: string) => void;
}) {
	const { over, drop } = useDrop(([file]) => onFile(file));
	const { cols, rows, size } = file;
	const numeric = cols.map((_, i) => isNumeric(rows, i));
	return (
		<div
			{...drop}
			data-sheet
			style={{ viewTransitionName: `sheet-${name}` }}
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
					name={name}
					label={`Change ${file.file}`}
					busy={busy}
					variant="outline"
					onFiles={([file]) => onFile(file)}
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
				<div className="flex items-center gap-3 px-3 pb-3 text-sm font-medium md:px-4">
					<span aria-hidden="true">Sheet</span>
					<Select
						label="Sheet"
						value={file.sheet}
						disabled={busy}
						options={file.sheets.map((sheet) => ({
							value: sheet,
							label: sheet,
						}))}
						onChange={onSheet}
						className="flex-1"
					/>
				</div>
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
									{onPick ? (
										<button
											type="button"
											aria-pressed={picked.includes(i)}
											disabled={!ready}
											onClick={() => onPick?.(i)}
											className={`min-h-11 w-full px-3 font-medium whitespace-nowrap transition-colors duration-150 focus-visible:-outline-offset-4 enabled:cursor-pointer md:px-4 ${numeric[i] ? "text-right" : "text-left"} ${picked.includes(i) ? "bg-primary text-primary-foreground focus-visible:outline-primary-foreground" : "enabled:hover:bg-border"}`}
										>
											{col}
										</button>
									) : (
										<span
											className={`flex h-11 items-center px-3 font-medium whitespace-nowrap md:px-4 ${numeric[i] ? "justify-end" : ""}`}
										>
											{col}
										</span>
									)}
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
											className={`${cell} ${numeric[i] ? "text-right" : ""} ${picked.includes(i) && key ? (lit ? "bg-match-strong" : "bg-match") : ""}`}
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

/** What to do, in order, side by side at the bottom of a card. */
export const Steps = ({
	steps,
}: {
	steps: [title: string, detail: string][];
}) => (
	<ol className="grid border-t border-border md:grid-cols-3">
		{steps.map(([title, detail], i) => (
			<li
				key={title}
				className="border-border p-4 not-last:border-b md:p-6 md:not-last:border-r md:not-last:border-b-0"
			>
				<h3 className="font-medium">
					{i + 1}. {title}
				</h3>
				<p className="text-sm text-pretty text-muted-foreground">{detail}</p>
			</li>
		))}
	</ol>
);

/** The step between the files and the result: what we worked out. */
export function Finding({
	ref,
	title,
	detail,
	good,
	last,
	wide,
	children,
}: {
	ref?: Ref<HTMLDivElement>;
	title: string;
	detail: ReactNode;
	good: boolean;
	/** Nothing follows it, so it needs less room below. */
	last: boolean;
	/** Holds a list, so it is as wide as the cards around it. */
	wide?: boolean;
	children?: ReactNode;
}) {
	return (
		<div
			className={`grid justify-items-center ${last ? "pt-3 md:pt-6" : "py-8 md:pt-16 md:pb-10"}`}
		>
			<div
				ref={ref}
				data-match
				role="status"
				tabIndex={-1}
				className={`card arrive flex max-w-full flex-wrap items-center gap-x-4 gap-y-3 p-3 shadow-card outline-none [animation-delay:240ms] ${wide ? "w-full" : "max-sm:w-full"}`}
			>
				<span
					className={`icon-tile ${good ? "" : "bg-secondary text-foreground"}`}
				>
					<Icon path={good ? "m5 12.5 4.5 4.5L19 7.5" : "M12 7v6M12 17h.01"} />
				</span>
				<div className="min-w-0 flex-1 pr-2">
					<h2 className="text-lg md:text-lg">{title}</h2>
					<p className="max-w-[60ch] text-sm text-pretty text-muted-foreground">
						{detail}
					</p>
				</div>
				{children}
			</div>
		</div>
	);
}

export function Segments<T extends string>({
	name,
	label,
	options,
	value,
	onChange,
}: {
	name: string;
	label: string;
	options: { value: T; label: string }[];
	value: T;
	onChange: (value: T) => void;
}) {
	return (
		<div
			role="radiogroup"
			aria-label={label}
			className="segments max-sm:w-full"
		>
			{options.map((option) => (
				<label key={option.value}>
					<input
						type="radio"
						name={name}
						value={option.value}
						checked={value === option.value}
						onChange={() => onChange(option.value)}
					/>
					{option.label}
				</label>
			))}
		</div>
	);
}

/** A choice with more options than fit side by side. */
export function Select({
	label,
	value,
	options,
	disabled,
	onChange,
	className = "",
}: {
	label: string;
	value: string;
	disabled?: boolean;
	options: { value: string; label: string }[];
	onChange: (value: string) => void;
	className?: string;
}) {
	return (
		<span className={`relative flex min-w-0 items-center ${className}`}>
			<select
				aria-label={label}
				value={value}
				disabled={disabled}
				onChange={({ target }) => onChange(target.value)}
				className="btn btn-outline w-full appearance-none truncate pr-11"
			>
				{options.map((option) => (
					<option key={option.value} value={option.value}>
						{option.label}
					</option>
				))}
			</select>
			<span className="pointer-events-none absolute right-3">
				<Icon path="m7 10 5 5 5-5" />
			</span>
		</span>
	);
}

/** The finished sheet: its size, the choices that shape it, the download and a preview. */
export function Result({
	title,
	size,
	about,
	format,
	button,
	controls,
	footer,
	onSave,
	children,
}: {
	title: string;
	size: string;
	/** One or two sentences on what the choices did. */
	about: string;
	format: Format;
	/** What the button says when it isn’t “Download Excel file”. */
	button?: string;
	controls?: ReactNode;
	footer: ReactNode;
	onSave: () => Promise<string>;
	children: ReactNode;
}) {
	const [saving, setSaving] = useState(false);
	const [saved, setSaved] = useState({ message: "", about: "" });

	async function save() {
		setSaving(true);
		try {
			setSaved({ message: `Downloaded as “${await onSave()}”.`, about });
		} catch (error) {
			setSaved({ message: explain(error), about });
		}
		setSaving(false);
	}
	const kind = { xlsx: "Excel", csv: "CSV", json: "JSON" }[format];

	return (
		<section
			data-result
			aria-labelledby="result"
			className="card arrive min-w-0 overflow-clip shadow-float [animation-delay:420ms]"
		>
			<div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4 p-4 md:p-6">
				<div>
					<h2 id="result">{title}</h2>
					<p role="status" className="text-muted-foreground tabular-nums">
						{size}
					</p>
				</div>
				<div className="flex flex-wrap items-center gap-3 max-sm:w-full">
					{controls}
					<Button onClick={save} disabled={saving} className="max-sm:w-full">
						{saving ? "Making your file…" : (button ?? `Download ${kind} file`)}
					</Button>
				</div>
				<p role="status" className="w-full text-sm text-muted-foreground">
					{/* The message goes away once a choice changes the file. */}
					{saved.message && saved.about === about ? saved.message : about}
				</p>
			</div>
			{children}
			<p className="border-t border-border px-4 py-3 text-sm text-muted-foreground md:px-6">
				{footer}
			</p>
		</section>
	);
}

/** Uncovers what is inside from the left, behind a green line. Change its key to play it again. */
export function Wipe({ children }: { children: ReactNode }) {
	return (
		<div className="relative">
			<div className="wipe-after">{children}</div>
			<div
				aria-hidden="true"
				className="pointer-events-none absolute inset-0 overflow-clip"
			>
				<div className="wipe-line h-full" />
			</div>
		</div>
	);
}

/** The start of a file as plain text, for formats that are read by programs. */
export function ResultText({ children }: { children: string }) {
	return (
		<section
			aria-label="Start of the file"
			// biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling block must be reachable by keyboard
			tabIndex={0}
			className={`${scroller} border-t border-border bg-background`}
		>
			<pre className="p-4 font-mono text-sm leading-relaxed md:p-6">
				{children}
			</pre>
		</section>
	);
}

type Mark = "new" | "check" | "";

export function ResultTable({
	ref,
	label = "Result rows",
	cols,
	head,
	rows,
	mark = () => "",
	was,
	gone = [],
	numeric = cols.map((_, i) => isNumeric(rows, i)),
	height,
	onScroll,
	keys = [],
	hot = "",
	onHot = () => {},
}: {
	ref?: Ref<HTMLElement>;
	label?: string;
	cols: string[];
	/** Draws a heading that does more than say its name. */
	head?: (col: number) => ReactNode;
	rows: (string | null)[][];
	/** Green for what the tool added or changed, grey for what needs a look. */
	mark?: (row: number, col: number) => Mark;
	/** What a changed cell said before. */
	was?: (string | null)[][];
	/** Rows that will not be in the file. */
	gone?: boolean[];
	/** Which columns line up on the right. */
	numeric?: boolean[];
	/** Scrolls inside a box this high, with its headings in view. */
	height?: "max-h-60" | "max-h-112";
	onScroll?: (event: React.UIEvent<HTMLElement>) => void;
	keys?: string[];
	hot?: string;
	onHot?: (key: string) => void;
}) {
	return (
		<section
			ref={ref}
			aria-label={label}
			// biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling table must be reachable by keyboard
			tabIndex={0}
			onScroll={onScroll}
			className={`${scroller} ${height ? `${height} overflow-y-auto` : ""}`}
		>
			<table
				className={`w-full text-sm tabular-nums ${height ? "border-separate border-spacing-0" : ""}`}
			>
				<thead>
					<tr className="bg-background">
						{cols.map((col, i) => (
							<th
								// biome-ignore lint/suspicious/noArrayIndexKey: columns never reorder, and two can share a name
								key={i}
								scope="col"
								className={`h-11 border-y border-border ${head ? "" : "px-3 md:px-4"} ${height ? "sticky top-0 bg-background" : ""} font-medium whitespace-nowrap ${numeric[i] ? "text-right" : "text-left"}`}
							>
								{head ? head(i) : col}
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
								// biome-ignore lint/suspicious/noArrayIndexKey: rows are replaced as a whole
								key={r}
								onPointerEnter={() => onHot(key)}
								className={`enter last:*:border-b-transparent ${lit ? "bg-secondary" : ""} ${gone[r] ? "text-muted-foreground line-through" : ""}`}
							>
								{row.map((value, i) => {
									const how = value === null ? "" : mark(r, i);
									const before = was?.[r][i];
									return (
										<td
											// biome-ignore lint/suspicious/noArrayIndexKey: columns never reorder, and two can share a name
											key={i}
											className={`${cell} ${numeric[i] ? "text-right" : ""} ${value === null ? "text-muted-foreground" : ""} ${how === "new" ? (lit ? "bg-match-strong" : "bg-match") : how === "check" ? "bg-secondary" : ""}`}
										>
											{value ?? "blank"}
											{before && (
												<s className="ml-3 text-muted-foreground">
													<span className="sr-only">was </span>
													{before}
												</s>
											)}
										</td>
									);
								})}
							</tr>
						);
					})}
				</tbody>
			</table>
		</section>
	);
}

/** A table of any length. It asks for more rows as the person nears the last one. */
export function LongTable({
	rows,
	size,
	more,
	numeric = [],
	...table
}: {
	label?: string;
	cols: string[];
	head?: (col: number) => ReactNode;
	/** The first rows. Other rows here mean another table, so it starts over. */
	rows: (string | null)[][];
	/** How many there are in all. */
	size: number;
	more: (from: number) => Promise<(string | null)[][]>;
	numeric?: boolean[];
	height: "max-h-60" | "max-h-112";
}) {
	const [added, setAdded] = useState({ to: rows, rows: [] as typeof rows });
	const asking = useRef<typeof rows>(null);
	const box = useRef<HTMLElement>(null);
	// biome-ignore lint/correctness/useExhaustiveDependencies: other rows are another table, read from the top
	useLayoutEffect(() => {
		box.current?.scrollTo({ top: 0 });
	}, [rows]);
	// ponytail: rows stay on the page once shown; draw only the visible ones if people scroll past ~10,000
	const all = added.to === rows ? [...rows, ...added.rows] : rows;

	async function onScroll({ currentTarget: box }: React.UIEvent<HTMLElement>) {
		const left = box.scrollHeight - box.scrollTop - box.clientHeight;
		if (left > 600 || all.length >= size || asking.current === rows) return;
		asking.current = rows;
		try {
			const next = await more(all.length);
			if (asking.current !== rows) return;
			setAdded({ to: rows, rows: [...all.slice(rows.length), ...next] });
			asking.current = null;
		} catch {
			// The table is gone, for instance after DROP TABLE. What is shown stays.
		}
	}
	return (
		<ResultTable
			{...table}
			ref={box}
			rows={all}
			numeric={table.cols.map((_, i) => numeric[i] ?? isNumeric(rows, i))}
			onScroll={onScroll}
		/>
	);
}

const ROUND = 14;

/** Lines from the chosen columns that meet above the next step and run on into the result. */
export function Join({ id }: { id: string }) {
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
			const target = match ?? result;
			if (!target || !cards.length) return;
			const middle = target.offsetLeft + target.offsetWidth / 2;
			const floor = Math.max(...cards.map((c) => c.offsetTop + c.offsetHeight));
			const bus = (floor + target.offsetTop) / 2;
			const lines = cards.map((card) => {
				const table = card.querySelector("table");
				const head = card.querySelector("[aria-pressed=true]")?.closest("th");
				const at =
					table && head
						? table.offsetLeft +
							head.offsetLeft +
							head.offsetWidth / 2 -
							(table.parentElement?.scrollLeft ?? 0)
						: card.offsetWidth / 2;
				const x =
					card.offsetLeft + Math.min(Math.max(at, 24), card.offsetWidth - 24);
				const way = Math.sign(middle - x) || 1;
				const r = Math.min(ROUND, Math.abs(middle - x) / 2);
				return `M${x} ${card.offsetTop + card.offsetHeight}V${bus - r}Q${x} ${bus} ${x + way * r} ${bus}H${middle - way * r}Q${middle} ${bus} ${middle} ${bus + r}V${target.offsetTop}`;
			});
			if (match && result)
				lines.push(
					`M${middle} ${match.offsetTop + match.offsetHeight}V${result.offsetTop}`,
				);
			setPaths(lines);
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
						// biome-ignore lint/suspicious/noArrayIndexKey: always the files in order, then the result
						key={i}
						d={d}
						pathLength={1}
						className={`join-draw ${i === paths.length - 1 && i > 0 ? "[animation-delay:480ms]" : ""} ${paths.length === 3 && i === 0 ? "max-md:hidden" : ""}`}
					/>
				))}
			</g>
		</svg>
	);
}
