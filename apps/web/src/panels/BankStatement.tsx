import type { StatementInfo } from "@unscuff/engine";
import { EngineError } from "@unscuff/engine";
import { type SubmitEvent, useRef, useState } from "react";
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
	Result,
	ResultTable,
	SampleOffer,
	Segments,
	Stage,
	save,
	useEngine,
	Wipe,
} from "./bench";

const PDF = ".pdf,application/pdf";
type Output = "xlsx" | "csv" | "tally";

export default function BankStatement() {
	const [view, setView] = useState<{ file: File; result: StatementInfo }>();
	const [locked, setLocked] = useState<File>();
	const [note, setNote] = useState("");
	const [busy, setBusy] = useState(false);
	const [output, setOutput] = useState<Output>("xlsx");
	const [bank, setBank] = useState("Bank Account");
	const [other, setOther] = useState("Suspense A/c");
	const stage = useRef<HTMLDivElement>(null);
	const status = useRef<HTMLDivElement>(null);
	const engine = useEngine();

	async function open(file: File, password?: string) {
		setNote("");
		const slow = setTimeout(() => setBusy(true), 150);
		try {
			const result = await engine().readStatement(file, password);
			const old = view?.result.id;
			await morph(() => {
				setLocked(undefined);
				setView({ file, result });
			});
			if (old !== undefined) engine().drop(old);
			status.current?.focus({ preventScroll: true });
			stage.current?.scrollIntoView({ behavior: calm() ? "auto" : "smooth" });
		} catch (error) {
			if (error instanceof EngineError && error.code === "locked")
				setLocked(file);
			else setNote(explain(error));
		}
		clearTimeout(slow);
		setBusy(false);
	}
	function unlock(event: SubmitEvent<HTMLFormElement>) {
		event.preventDefault();
		const password = new FormData(event.currentTarget).get("password");
		if (locked && password) open(locked, String(password));
	}

	if (locked)
		return (
			<Stage ref={stage}>
				<form
					onSubmit={unlock}
					className="card grid min-h-56 content-center justify-items-center gap-3 p-6 text-center [view-transition-name:sheet-statement] md:min-h-84"
				>
					<h2>This statement has a password</h2>
					<p className="max-w-[44ch] text-sm text-muted-foreground">
						Your bank’s email says what it is. It is often a mix of your name
						and birth date. It stays on this page.
					</p>
					<div className="mt-1 flex w-full max-w-100 gap-2">
						<input
							name="password"
							type="password"
							autoComplete="off"
							aria-label="Password of the PDF"
							// biome-ignore lint/a11y/noAutofocus: it is the only thing to do at this step
							autoFocus
							className="field min-w-0 flex-1"
						/>
						<Button type="submit" disabled={busy}>
							{busy ? "Opening…" : "Open"}
						</Button>
					</div>
					<p role="alert" className="text-sm">
						{note}
					</p>
					<button
						type="button"
						onClick={() => {
							setLocked(undefined);
							setNote("");
						}}
						className="min-h-11 cursor-pointer text-sm font-medium underline-offset-4 hover:underline"
					>
						Use another file
					</button>
				</form>
			</Stage>
		);
	if (!view)
		return (
			<Stage ref={stage}>
				<DropCard
					name="statement"
					title="Your statement"
					note={note}
					busy={busy}
					large
					accept={PDF}
					kinds="as the PDF your bank sent"
					onFiles={([file]) => open(file)}
				/>
				<SampleOffer
					onClick={async () => {
						const blob = await (await fetch("/sample-statement.pdf")).blob();
						open(new File([blob], "Sample statement.pdf"));
					}}
				/>
			</Stage>
		);

	const { file, result } = view;
	const about = {
		xlsx: "One row per transaction, with real dates and amounts.",
		csv: "One row per transaction, as plain text.",
		tally: `Money out becomes a Payment and money in a Receipt. Every entry goes to “${other}”, where you can sort them out in Tally.`,
	}[output];
	return (
		<Stage ref={stage}>
			<div
				data-sheet
				style={{ viewTransitionName: "sheet-statement" }}
				className="card flex min-w-0 items-center gap-3 p-3 md:p-4"
			>
				<span className="icon-tile">
					<Icon path={FILE} />
				</span>
				<div className="min-w-0 flex-1">
					<h2 className="truncate text-lg md:text-lg" title={file.name}>
						{file.name}
					</h2>
					<p className="text-sm text-muted-foreground tabular-nums">
						{result.moneyIn} in, {result.moneyOut} out
					</p>
				</div>
				<ChooseFile
					name="statement"
					label="Change the statement"
					busy={busy}
					accept={PDF}
					variant="outline"
					onFiles={([file]) => open(file)}
				>
					{busy ? "Reading…" : "Change"}
				</ChooseFile>
			</div>
			{note && (
				<p role="alert" className="card mt-3 p-3 text-sm">
					{note}
				</p>
			)}
			<Finding
				ref={status}
				title={
					result.wrong
						? `${count(result.wrong, "row")} to check`
						: `${count(result.size, "transaction")} found`
				}
				detail={
					result.wrong
						? "The balance after these rows doesn’t follow from the row before. Compare them with the PDF."
						: result.checked
							? "We added up every row and it matches the balance your bank printed."
							: "This statement has no running balance, so we couldn’t double-check it. Compare the totals."
				}
				good={!result.wrong && result.checked > 0}
				last={false}
			/>
			<Join id={String(result.id)} />
			<Result
				title="Your transactions"
				size={`${count(result.size, "row")}, ${result.moneyIn} in and ${result.moneyOut} out`}
				about={about}
				format={output === "csv" ? "csv" : result.format}
				button={output === "tally" ? "Download Tally file" : undefined}
				controls={
					<Segments
						name="output"
						label="File type"
						options={[
							{ value: "xlsx", label: "Excel" },
							{ value: "csv", label: "CSV" },
							{ value: "tally", label: "Tally" },
						]}
						value={output}
						onChange={(value) => setOutput(value as Output)}
					/>
				}
				onSave={async () =>
					output === "tally"
						? save(
								await engine().writeTally(result.id, bank, other),
								`${result.name} for Tally`,
							)
						: download(engine(), result, output)
				}
				footer={
					result.size > result.rows.length
						? `These are the first ${result.rows.length} rows. The download has all ${result.size.toLocaleString()}.`
						: "This is every transaction in the statement."
				}
			>
				{output === "tally" && (
					<div className="grid gap-4 border-t border-border p-4 sm:grid-cols-2 md:p-6">
						<label className="grid gap-1 text-sm">
							<span className="font-medium">Your bank’s ledger in Tally</span>
							<input
								value={bank}
								onChange={({ target }) => setBank(target.value)}
								className="field"
							/>
						</label>
						<label className="grid gap-1 text-sm">
							<span className="font-medium">Ledger for the other side</span>
							<input
								value={other}
								onChange={({ target }) => setOther(target.value)}
								className="field"
							/>
						</label>
						<p className="text-sm text-muted-foreground sm:col-span-2">
							Both names must be spelled exactly as in Tally. Try it on a copy
							of your company first.
						</p>
					</div>
				)}
				<Wipe key={result.id}>
					<ResultTable
						cols={result.cols}
						rows={result.rows}
						mark={(row, col) => (result.bad[row] && col >= 3 ? "check" : "")}
					/>
				</Wipe>
			</Result>
		</Stage>
	);
}
