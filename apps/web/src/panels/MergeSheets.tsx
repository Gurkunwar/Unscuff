import type { How, JoinInfo, Pair } from "@unscuff/engine";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
	calm,
	count,
	DropCard,
	download,
	explain,
	Finding,
	Icon,
	Join,
	morph,
	type Opened,
	Result,
	ResultTable,
	SampleOffer,
	Segments,
	SheetCard,
	Stage,
	useEngine,
	Wipe,
} from "./bench";
import { sampleFiles } from "./merge-sheets.sample";

type Side = "left" | "right";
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
	const engine = useEngine();
	/** What the person asked for last. The view follows when the engine is done. */
	const want = useRef(start);
	const shown = useRef<JoinInfo>(null);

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
					(await engine().join(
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
			if (result) engine().drop(result.id);
			return;
		}
		if (shown.current) engine().drop(shown.current.id);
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
				if (!source) return;
				try {
					const info = await engine().read(source, sheet);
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
					? ((await engine()
							.match(files.left.id, files.right.id)
							.catch(() => null)) ?? null)
					: null;
			if (want.current === loaded)
				await update({ ...want.current, best, pair: best ?? nobody }, true);
			for (const side of sides) {
				const old = before[side];
				if (old && got[side]) engine().drop(old.id);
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
		const label = side === "left" ? "First file" : "Second file";
		const shared = { name: side, note: note[side], busy: busy[side] };
		const col = pair[side];
		return file ? (
			<SheetCard
				{...shared}
				onFile={(source) => add({ [side]: source })}
				file={file}
				picked={col === null ? [] : [col]}
				ready={Boolean(both)}
				keys={result?.keys[side]}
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
			<DropCard
				{...shared}
				title={label}
				onFiles={([source]) => add({ [side]: source })}
			/>
		);
	};

	const [title, detail] = joined
		? [
				`${files.left?.cols[pair.left ?? 0]} matches ${files.right?.cols[pair.right ?? 0]}`,
				`${result.found.toLocaleString()} of ${count(files.left?.size ?? 0, "row")} found a partner. Pick another heading to change it.`,
			]
		: problem
			? ["These columns can’t be joined", problem]
			: pair.left !== null && pair.right !== null
				? [
						"These two columns don’t match",
						"Pick another heading in either file.",
					]
				: [
						"We couldn’t find a shared column",
						"Pick the heading to match on in each file.",
					];

	return (
		<Stage ref={stage}>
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

			{both ? (
				<Finding
					ref={status}
					title={title}
					detail={detail}
					good={Boolean(joined)}
					last={!joined}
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
				</Finding>
			) : (
				<SampleOffer
					many
					onClick={() => add(sampleFiles(), { sample: true })}
				/>
			)}

			{joined && files.left && files.right && (
				<>
					<Join
						id={`${files.left.id}-${files.right.id}-${pair.left}-${pair.right}`}
					/>
					<Result
						key={`${files.left.id}-${files.right.id}`}
						title="Your merged sheet"
						size={`${count(result.size, "row")}, ${count(result.cols.length, "column")}`}
						about={describe(files.left, files.right, result, how)}
						format={result.format}
						controls={
							<Segments
								name="how"
								label="Rows to keep"
								options={choices}
								value={how}
								onChange={(how) => {
									setHow(how);
									update({ ...want.current, how });
								}}
							/>
						}
						onSave={() => download(engine(), result)}
						footer={
							<>
								{result.size > result.rows.length &&
									`These are the first ${result.rows.length} rows. The download has all ${result.size.toLocaleString()}. `}
								Green cells came from {files.right.name}.
							</>
						}
					>
						<Wipe key={`${pair.left}-${pair.right}`}>
							<ResultTable
								cols={result.cols}
								rows={result.rows}
								mark={(_, col) => (col >= result.split ? "new" : "")}
								keys={result.keys.result}
								hot={hot}
								onHot={setHot}
							/>
						</Wipe>
					</Result>
				</>
			)}
		</Stage>
	);
}

const choices: { value: How; label: string }[] = [
	{ value: "left", label: "First file" },
	{ value: "inner", label: "Matches" },
	{ value: "full", label: "Both files" },
];

/** What the chosen rows mean for these two files, in words. */
function describe(left: Opened, right: Opened, result: JoinInfo, how: How) {
	const { leftAlone, rightAlone, repeated, format } = result;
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
	return (
		about +
		twice +
		(format === "csv"
			? " It’s too big for one Excel file, so you’ll get a CSV."
			: "")
	);
}
