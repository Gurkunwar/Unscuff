import type { Change, DiffInfo, Pair } from "@unscuff/engine";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
	calm,
	count,
	DropCard,
	download,
	explain,
	Finding,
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

type Side = "left" | "right";
interface View {
	files: Record<Side, Opened | null>;
	on: Pair | null;
	only: "" | Change;
	result: DiffInfo | null;
}
const names: Record<Side, string> = { left: "Old file", right: "New file" };

const samples = () => ({
	left: new File(
		[
			"Code,Item,Price,Stock\nP-101,Basmati rice 25 kg,2450,40\nP-102,Toor dal 10 kg,1680,22\nP-103,Sunflower oil 15 l,2190,18\nP-104,Sugar 50 kg,2300,30\nP-105,Tea 5 kg,1450,12",
		],
		"Price list June.csv",
	),
	right: new File(
		[
			"Code,Item,Price,Stock\nP-101,Basmati rice 25 kg,2600,40\nP-102,Toor dal 10 kg,1680,22\nP-104,Sugar 50 kg,2300,4\nP-105,Tea 5 kg,1450,12\nP-106,Jaggery 10 kg,620,25",
		],
		"Price list July.csv",
	),
});

export default function CompareFiles() {
	const [view, setView] = useState<View>({
		files: { left: null, right: null },
		on: null,
		only: "",
		result: null,
	});
	const [note, setNote] = useState({ left: "", right: "" });
	const [busy, setBusy] = useState({ left: false, right: false });
	const [problem, setProblem] = useState("");
	const stage = useRef<HTMLDivElement>(null);
	const status = useRef<HTMLDivElement>(null);
	const engine = useEngine();
	const want = useRef<Omit<View, "result">>(view);
	const shown = useRef<DiffInfo>(null);
	const { files, on, only, result } = view;

	async function update(next: Omit<View, "result">, moves = false) {
		want.current = next;
		const { left, right } = next.files;
		let result: DiffInfo | null = null;
		setProblem("");
		if (left && right)
			try {
				result = await engine().diff(
					left.id,
					right.id,
					next.on,
					next.only || undefined,
				);
			} catch (error) {
				setProblem(explain(error));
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

	async function add(
		sources: Partial<Record<Side, File>>,
		{ sheet, sample = false }: { sheet?: string; sample?: boolean } = {},
	) {
		const sides = Object.keys(sources) as Side[];
		const first = !want.current.files.left || !want.current.files.right;
		const slow = setTimeout(
			() =>
				setBusy({
					left: sides.includes("left"),
					right: sides.includes("right"),
				}),
			150,
		);
		const opened: Partial<Record<Side, Opened>> = {};
		await Promise.all(
			sides.map(async (side) => {
				const source = sources[side];
				if (!source) return;
				try {
					const info = await engine().read(source, sheet);
					opened[side] = { ...info, source, sample };
					setNote((n) => ({ ...n, [side]: "" }));
				} catch (error) {
					setNote((n) => ({ ...n, [side]: explain(error) }));
				}
			}),
		);
		clearTimeout(slow);
		setBusy({ left: false, right: false });
		if (!Object.keys(opened).length) return;
		const old = want.current.files;
		const files = { ...old, ...opened };
		const on =
			files.left && files.right
				? await engine().suggestKey(files.left.id, files.right.id)
				: null;
		await update({ files, on, only: "" }, true);
		for (const side of sides) {
			const before = old[side];
			if (opened[side] && before) engine().drop(before.id);
		}
		if (first && files.left && files.right) {
			status.current?.focus({ preventScroll: true });
			stage.current?.scrollIntoView({ behavior: calm() ? "auto" : "smooth" });
		}
	}

	const both = files.left && files.right;
	const slot = (side: Side) => {
		const file = files[side];
		const shared = { name: side, note: note[side], busy: busy[side] };
		return file ? (
			<SheetCard
				{...shared}
				file={file}
				picked={on ? [on[side]] : []}
				ready={Boolean(both)}
				onFile={(source) => add({ [side]: source })}
				onPick={(col) => {
					const other = side === "left" ? files.right : files.left;
					if (!other) return;
					// The same heading in the other file, if it has one.
					const same = other.cols.findIndex(
						(name) => name.toLowerCase() === file.cols[col].toLowerCase(),
					);
					const partner =
						same >= 0 ? same : (on?.[side === "left" ? "right" : "left"] ?? 0);
					update({
						...want.current,
						on:
							side === "left"
								? { left: col, right: partner }
								: { left: partner, right: col },
					});
				}}
				onSheet={(sheet) => add({ [side]: file.source }, { sheet })}
			/>
		) : (
			<DropCard
				{...shared}
				title={names[side]}
				onFiles={([source]) => add({ [side]: source })}
			/>
		);
	};

	const total = result ? result.added + result.removed + result.changed : 0;
	const key = on && files.right ? files.right.cols[on.right] : "";
	const columns = result
		? [
				result.onlyNew.length
					? `New ${result.onlyNew.length === 1 ? "column" : "columns"}: ${result.onlyNew.join(", ")}.`
					: "",
				result.onlyOld.length ? `Gone: ${result.onlyOld.join(", ")}.` : "",
			].join(" ")
		: "";

	return (
		<Stage ref={stage}>
			<div
				className={`grid gap-3 md:grid-cols-2 md:gap-6 ${both ? "" : "relative"}`}
			>
				{slot("left")}
				{slot("right")}
			</div>
			{result ? (
				<Finding
					ref={status}
					title={
						total
							? `${count(total, "difference")} found`
							: "These files say the same"
					}
					detail={`${key ? `We paired rows by ${key}. Press another heading to change it.` : "We compared whole rows. Press a heading to pair rows by it."} ${columns}`.trim()}
					good
					last={total === 0}
				>
					{on && (
						<Button
							variant="outline"
							className="max-sm:w-full"
							onClick={() => update({ ...want.current, on: null, only: "" })}
						>
							Compare whole rows
						</Button>
					)}
				</Finding>
			) : problem ? (
				<Finding
					title="We couldn’t compare these"
					detail={problem}
					good={false}
					last
				/>
			) : (
				!both && (
					<SampleOffer many onClick={() => add(samples(), { sample: true })} />
				)
			)}
			{result && total > 0 && files.left && files.right && (
				<>
					<Join
						id={`${files.left.id}-${files.right.id}-${on?.left}-${on?.right}`}
					/>
					<Result
						key={`${files.left.id}-${files.right.id}`}
						title="What changed"
						size={`${result.changed.toLocaleString()} changed, ${result.added.toLocaleString()} added, ${result.removed.toLocaleString()} removed`}
						about={`${count(result.same, "row")} stayed the same and ${result.same === 1 ? "is" : "are"} left out.`}
						format={result.format}
						controls={
							<Select
								label="Changes to show"
								value={only}
								options={[
									{ value: "", label: "All changes" },
									{ value: "changed", label: `Changed (${result.changed})` },
									{ value: "added", label: `Added (${result.added})` },
									{ value: "removed", label: `Removed (${result.removed})` },
								]}
								onChange={(only) =>
									update({ ...want.current, only: only as View["only"] })
								}
								className="max-sm:w-full"
							/>
						}
						onSave={() => download(engine(), result)}
						footer={`${result.size > result.rows.length ? `These are the first ${result.rows.length}. The download has all ${result.size.toLocaleString()}. ` : ""}Green is new, with the old value crossed out beside it. Crossed-out rows are gone.`}
					>
						<Wipe key={`${on?.left}-${on?.right}`}>
							<ResultTable
								cols={result.cols.slice(0, -1)}
								rows={result.rows.map((row) => row.slice(0, -1))}
								was={result.was}
								gone={result.kinds.map((kind) => kind === "removed")}
								mark={(row, col) =>
									result.kinds[row] === "added" || result.was[row][col]
										? "new"
										: ""
								}
							/>
						</Wipe>
					</Result>
				</>
			)}
		</Stage>
	);
}
