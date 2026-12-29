import type { Engine, TableInfo } from "@unscuff/engine";
import { type ReactNode, useEffect, useRef, useState } from "react";
import {
	calm,
	carried,
	DropCard,
	explain,
	Finding,
	Join,
	morph,
	type Opened,
	SampleOffer,
	SheetCard,
	Stage,
	useEngine,
} from "./bench";

interface Shown<O, R> {
	file: Opened;
	options: O;
	result: R;
	change: (options: O) => void;
	engine: () => Engine;
}

/**
 * A tool that takes one file: drop it, see what we found, change the choices, download.
 * A tool gives its options, the engine call to run, and the words around the result.
 */
export function OneFile<O, R extends TableInfo>({
	sample,
	start,
	prepare,
	run,
	picked,
	pick,
	found,
	show,
}: {
	sample: () => File;
	start: O;
	/** Chooses good options for a file that was just opened. */
	prepare: (engine: Engine, file: Opened, before: O) => Promise<O>;
	run: (engine: Engine, file: Opened, options: O) => Promise<R>;
	/** The headings that are chosen, and what happens when one is pressed. */
	picked?: (options: O) => number[];
	pick?: (options: O, col: number) => O;
	found?: (shown: Shown<O, R>) => {
		title: string;
		detail: string;
		good: boolean;
		wide?: boolean;
		action?: ReactNode;
	};
	/** The result, or null when there is nothing to download. */
	show: (shown: Shown<O, R>) => ReactNode;
}) {
	const [view, setView] = useState<{ file: Opened; options: O; result: R }>();
	const [options, setOptions] = useState(start);
	const [note, setNote] = useState("");
	const [busy, setBusy] = useState(false);
	const stage = useRef<HTMLDivElement>(null);
	const status = useRef<HTMLDivElement>(null);
	const engine = useEngine();
	/** Counts what was asked for, so a slow answer can't replace a newer one. */
	const asked = useRef(0);
	const shown = useRef(view);

	/** Shows an answer and frees the tables it replaces. */
	async function put(next: NonNullable<typeof view>, moves: boolean) {
		const old = shown.current;
		shown.current = next;
		const apply = () => {
			setView(next);
			setOptions(next.options);
		};
		if (moves) await morph(apply);
		else apply();
		const kept = [next.file.id, next.result.id];
		for (const id of new Set([old?.result.id, old?.file.id]))
			if (id !== undefined && !kept.includes(id)) engine().drop(id);
	}

	async function open(source: File, sheet?: string, isSample = false) {
		const mine = ++asked.current;
		const first = !shown.current;
		setNote("");
		// Small files open at once, so don't flash a message for them.
		const slow = setTimeout(() => setBusy(true), 150);
		try {
			const info = await engine().read(source, sheet);
			const file = { ...info, source, sample: isSample };
			const options = await prepare(
				engine(),
				file,
				shown.current?.options ?? start,
			);
			const result = await run(engine(), file, options);
			if (mine === asked.current) {
				await put({ file, options, result }, true);
				if (first) {
					(status.current ?? document.getElementById("choose-file"))?.focus({
						preventScroll: true,
					});
					stage.current?.scrollIntoView({
						behavior: calm() ? "auto" : "smooth",
					});
				}
			}
		} catch (error) {
			if (mine === asked.current) setNote(explain(error));
		}
		clearTimeout(slow);
		if (mine === asked.current) setBusy(false);
	}

	// Another tool may have sent a file along.
	// biome-ignore lint/correctness/useExhaustiveDependencies: once, when the page opens
	useEffect(() => {
		carried().then((file) => file && open(file.source, file.sheet));
	}, []);

	async function change(options: O) {
		if (!shown.current) return;
		const mine = ++asked.current;
		const { file } = shown.current;
		// The control moves at once; the result follows.
		setOptions(options);
		try {
			const result = await run(engine(), file, options);
			if (mine === asked.current) await put({ file, options, result }, false);
			else if (result.id !== file.id) engine().drop(result.id);
		} catch (error) {
			if (mine === asked.current) setNote(explain(error));
		}
	}

	if (!view)
		return (
			<Stage ref={stage}>
				<DropCard
					name="file"
					title="Your file"
					note={note}
					busy={busy}
					large
					onFiles={([file]) => open(file)}
				/>
				<SampleOffer onClick={() => open(sample(), undefined, true)} />
			</Stage>
		);

	const all = { ...view, options, change, engine };
	const finding = found?.({ ...all, options: view.options });
	const result = show(all);
	return (
		<Stage ref={stage}>
			<SheetCard
				name="file"
				note={note}
				busy={busy}
				onFile={(file) => open(file)}
				file={view.file}
				picked={picked?.(options) ?? []}
				onPick={pick && ((col) => change(pick(options, col)))}
				onSheet={(sheet) => open(view.file.source, sheet, view.file.sample)}
			/>
			{finding ? (
				<Finding ref={status} {...finding} last={!result}>
					{finding.action}
				</Finding>
			) : (
				<div className="h-10 md:h-14" />
			)}
			{result && (
				<>
					<Join id={`${view.file.id}-${picked?.(options).join() ?? ""}`} />
					{result}
				</>
			)}
		</Stage>
	);
}
