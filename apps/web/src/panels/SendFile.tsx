import { EngineError, type Problem, type Rules } from "@unscuff/engine";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { api } from "../api";
import {
	count,
	DropCard,
	explain,
	Finding,
	Join,
	morph,
	type Opened,
	SheetCard,
	Stage,
	useEngine,
} from "./bench";
import { problemWords, ruleWords } from "./send-words";

interface Open {
	title: string;
	owner: string;
	locked?: boolean;
	message: string;
	rules: Rules;
	max_mb: number;
}
const ACCEPT = ".xlsx,.xls,.csv";

/** Puts the file at the address Google gave, straight from this browser. */
const deliver = (
	url: string,
	file: File,
	onProgress: (share: number) => void,
) =>
	new Promise<string>((resolve, reject) => {
		const request = new XMLHttpRequest();
		const fail = () =>
			reject(
				new EngineError(
					"not_sent",
					"The file didn’t get through. Check your connection and send it again.",
				),
			);
		request.open("PUT", url);
		request.responseType = "json";
		request.upload.onprogress = ({ loaded, total }) =>
			onProgress(total ? loaded / total : 0);
		request.onload = () =>
			request.status < 300 && request.response?.id
				? resolve(request.response.id)
				: fail();
		request.onerror = fail;
		request.send(new Blob([file]));
	});

export default function SendFile() {
	const [link, setLink] = useState<Open>();
	const [shut, setShut] = useState("");
	const [note, setNote] = useState("");
	const [busy, setBusy] = useState(false);
	const [view, setView] = useState<{ file: Opened; problems: Problem[] }>();
	const [sender, setSender] = useState("");
	const [share, setShare] = useState<number>();
	const [failed, setFailed] = useState("");
	const [sent, setSent] = useState("");
	const id = useRef("");
	const password = useRef("");
	const status = useRef<HTMLDivElement>(null);
	const engine = useEngine();

	async function open() {
		setNote("");
		try {
			setLink(
				await api<Open>("POST", `/send/${id.current}`, {
					password: password.current,
				}),
			);
		} catch (error) {
			if (
				error instanceof EngineError &&
				["wrong_password", "too_many"].includes(error.code)
			)
				setNote(error.message);
			else setShut(explain(error));
		}
	}
	// biome-ignore lint/correctness/useExhaustiveDependencies: once, when the page opens
	useEffect(() => {
		// The address after # never leaves the browser on its own, so it isn't in anyone's logs.
		id.current = location.hash.slice(1).replace(/[^\w-]/g, "");
		if (id.current) open();
		else setShut("This link isn’t complete. Check that you copied all of it.");
	}, []);

	async function check(source: File, sheet?: string) {
		if (!link) return;
		setNote("");
		setFailed("");
		if (!/\.(xlsx|xls|csv)$/i.test(source.name))
			return setNote("This link takes Excel and CSV files only.");
		if (source.size > link.max_mb * 1_048_576)
			return setNote(
				`This file is over ${link.max_mb} MB. Send a smaller one.`,
			);
		const slow = setTimeout(() => setBusy(true), 150);
		try {
			const info = await engine().read(source, sheet);
			const problems = await engine().validate(info.id, link.rules);
			const old = view?.file.id;
			await morph(() =>
				setView({ file: { ...info, source, sample: false }, problems }),
			);
			if (old !== undefined) engine().drop(old);
			status.current?.focus({ preventScroll: true });
			status.current?.scrollIntoView({ block: "nearest" });
			// The owner sees which rules stop people. The file's values stay here.
			if (problems.length)
				api("POST", `/send/${id.current}/rejected`, {
					password: password.current,
					faults: [...new Set(problems.map(({ rule }) => rule))],
				}).catch(() => {});
		} catch (error) {
			setNote(explain(error));
		}
		clearTimeout(slow);
		setBusy(false);
	}

	async function send() {
		if (!view) return;
		const { source } = view.file;
		setFailed("");
		setShare(0);
		try {
			const upload = await api<{ id: string; url: string }>(
				"POST",
				`/send/${id.current}/uploads`,
				{
					password: password.current,
					sender,
					name: source.name,
					size: source.size,
				},
			);
			const file = await deliver(upload.url, source, setShare);
			// It has arrived. If this last note gets lost, only the owner's list is a little behind.
			await api("POST", `/send/${id.current}/uploads/${upload.id}`, {
				file,
			}).catch(() => {});
			await morph(() => setSent(source.name));
		} catch (error) {
			setFailed(explain(error));
		}
		setShare(undefined);
	}

	const heading = (title: string, lead: string) => (
		<div className="grid justify-items-center gap-3 text-center">
			<h1 className="max-w-full wrap-break-word">{title}</h1>
			<p className="lead text-balance">{lead}</p>
		</div>
	);
	if (shut) return heading("This link can’t take a file", shut);
	if (!link) return heading("Opening your link…", "This takes a moment.");
	const lead = `${link.owner} asked you for this file.`;

	if (link.locked)
		return (
			<>
				{heading(link.title, lead)}
				<Stage>
					<form
						onSubmit={(event) => {
							event.preventDefault();
							open();
						}}
						className="card grid min-h-56 content-center justify-items-center gap-3 p-6 text-center"
					>
						<h2>This link has a password</h2>
						<p className="text-sm text-muted-foreground">
							{link.owner} can tell you what it is.
						</p>
						<div className="flex w-full max-w-100 gap-2">
							<input
								type="password"
								aria-label="Password of this link"
								autoComplete="off"
								required
								onChange={({ target }) => {
									password.current = target.value;
								}}
								className="field min-w-0 flex-1"
							/>
							<Button type="submit">Open</Button>
						</div>
						<p role="alert" className="text-sm">
							{note}
						</p>
					</form>
				</Stage>
			</>
		);

	if (sent)
		return (
			<>
				{heading("Sent", `${link.owner} has your file now.`)}
				<Stage>
					<Finding
						title={sent}
						detail={`It is in the Google Drive of ${link.owner}. You can close this page.`}
						good
						last
					>
						<Button
							variant="outline"
							className="max-sm:w-full"
							onClick={() => {
								setView(undefined);
								setSent("");
							}}
						>
							Send another file
						</Button>
					</Finding>
				</Stage>
			</>
		);

	const { rules } = link;
	const bad = view?.problems ?? [];
	return (
		<>
			{heading(link.title, link.message || lead)}
			<Stage>
				{view ? (
					<SheetCard
						name="send"
						note={note}
						busy={busy}
						file={view.file}
						picked={[]}
						onFile={(source) => check(source)}
						onSheet={(sheet) => check(view.file.source, sheet)}
					/>
				) : (
					<DropCard
						name="send"
						title="Your file"
						note={
							note ||
							`It is checked here first, then goes to the Google Drive of ${link.owner}.`
						}
						busy={busy}
						large
						accept={ACCEPT}
						kinds="Excel or CSV"
						onFiles={([source]) => check(source)}
					/>
				)}
				{view && bad.length > 0 && (
					<Finding
						ref={status}
						title={`${count(bad.length, "thing")} to fix first`}
						detail="Fix these in your file, save it, and choose it again. Nothing has been sent."
						good={false}
						last
						wide
					>
						<ul className="w-full border-t border-border pt-1">
							{bad.map((problem) => {
								const { title, detail } = problemWords(problem, rules);
								return (
									<li
										key={title}
										className="py-3 not-last:border-b not-last:border-border"
									>
										<h3 className="font-medium">{title}</h3>
										<p className="text-sm text-pretty wrap-break-word text-muted-foreground">
											{detail}
										</p>
									</li>
								);
							})}
						</ul>
					</Finding>
				)}
				{view && bad.length === 0 && (
					<>
						<Finding
							ref={status}
							title="Everything looks right"
							detail={`We checked all ${count(view.file.size, "row")}.`}
							good
							last={false}
						/>
						<Join id={String(view.file.id)} />
						<form
							onSubmit={(event) => {
								event.preventDefault();
								send();
							}}
							className="card flex flex-wrap items-end justify-between gap-4 p-4 shadow-float md:p-6"
						>
							<label className="grid flex-1 basis-60 gap-1 text-sm">
								<span className="font-medium">Your name</span>
								<input
									required
									maxLength={80}
									autoComplete="name"
									value={sender}
									onChange={({ target }) => setSender(target.value)}
									className="field"
								/>
							</label>
							<Button
								type="submit"
								disabled={share !== undefined}
								className="max-sm:w-full"
							>
								{share === undefined
									? "Send file"
									: `Sending ${Math.round(share * 100)}%`}
							</Button>
							<p role="status" className="w-full text-sm text-muted-foreground">
								{failed ||
									`The file and your name go to the Google Drive of ${link.owner}. Unscuff keeps your name, the file’s name and its size, never what is in it.`}
							</p>
						</form>
					</>
				)}
			</Stage>
			{!view && (
				<section className="grid gap-x-10 gap-y-4 lg:grid-cols-[320px_minmax(0,1fr)]">
					<h2>What the file needs</h2>
					<ul className="card">
						{rules.columns.map((rule) => (
							<li
								key={rule.name}
								className="flex flex-wrap justify-between gap-x-6 px-5 py-3 not-last:border-b not-last:border-border"
							>
								<span className="font-medium">{rule.name}</span>
								<span className="text-muted-foreground">{ruleWords(rule)}</span>
							</li>
						))}
					</ul>
				</section>
			)}
		</>
	);
}
