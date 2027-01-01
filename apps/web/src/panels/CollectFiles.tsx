import {
	type ColumnKind,
	EngineError,
	type Rule,
	type Rules,
} from "@unscuff/engine";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { API, api } from "../api";
import {
	count,
	DropCard,
	explain,
	Icon,
	morph,
	SampleOffer,
	Select,
	Stage,
	Steps,
	useEngine,
} from "./bench";
import { faultNames } from "./send-words";

interface Link {
	id: string;
	title: string;
	accepted: number;
	rejected: number;
	columns: number;
	folder: string;
	expires: number | null;
	max_files: number;
	password: boolean;
	shut: "closed" | "expired" | "full" | null;
}
interface Me {
	email: string;
	connected: boolean;
	links: Link[];
}
interface Draft {
	rules: Rules;
	title: string;
	owner: string;
	message: string;
	password: string;
	days: number;
	max_files: number;
}
interface Submission {
	id: string;
	status: "started" | "accepted" | "rejected";
	sender: string;
	file_name: string;
	faults: string[];
	created: number;
}

const DRAFT = "unscuff:link-draft";
const problems: Record<string, string> = {
	"#not-connected": "Google Drive wasn’t connected. Try again.",
	"#no-drive":
		"The box for Google Drive wasn’t ticked, so there is no place for the files. Connect again and tick it. We only see files that come through your links.",
};
const kinds: { value: ColumnKind | "list"; label: string }[] = [
	{ value: "text", label: "Any text" },
	{ value: "number", label: "Numbers" },
	{ value: "date", label: "Dates" },
	{ value: "phone", label: "Phone numbers" },
	{ value: "email", label: "Email addresses" },
	{ value: "gstin", label: "GSTINs" },
	{ value: "pin", label: "PIN codes" },
	{ value: "list", label: "Only from a list" },
];
const shutWords = {
	closed: "Closed",
	expired: "Past its last day",
	full: "Has all its files",
};
const addressOf = (id: string) => `${location.origin}/send/#${id}`;
const day = (time: number) =>
	new Date(time).toLocaleDateString("en-IN", {
		day: "numeric",
		month: "short",
		hour: "numeric",
		minute: "2-digit",
	});

const sample = () =>
	new File(
		[
			`Item code,Item,City,Quantity,Rate,Date
P-101,Basmati rice 25 kg,Pune,40,2450,05/01/2027
P-102,Toor dal 10 kg,Surat,22,1680,05/01/2027
P-103,Sunflower oil 15 l,Pune,18,2190,06/01/2027
P-104,Sugar 50 kg,Indore,30,2300,06/01/2027
P-105,Tea 5 kg,Surat,12,1450,07/01/2027
P-106,Jaggery 10 kg,Indore,25,620,07/01/2027
P-107,Wheat flour 10 kg,Pune,60,410,08/01/2027
P-108,Salt 25 kg,Surat,15,380,08/01/2027
P-109,Rock sugar 5 kg,Indore,20,540,09/01/2027`,
		],
		"Stock list.csv",
	);

const Check = ({
	label,
	about,
	checked,
	onChange,
}: {
	label: string;
	about: string;
	checked: boolean;
	onChange: (checked: boolean) => void;
}) => (
	<label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm whitespace-nowrap">
		<input
			type="checkbox"
			aria-label={about}
			checked={checked}
			onChange={({ target }) => onChange(target.checked)}
			className="size-5 cursor-pointer accent-primary"
		/>
		{label}
	</label>
);

export default function CollectFiles() {
	/** Undefined while we ask, null when nobody is signed in. */
	const [me, setMe] = useState<Me | null>();
	const [draft, setDraft] = useState<Draft>();
	const [note, setNote] = useState("");
	const [problem, setProblem] = useState("");
	const [busy, setBusy] = useState(false);
	const [copied, setCopied] = useState("");
	const [fresh, setFresh] = useState("");
	const engine = useEngine();
	const top = useRef<HTMLHeadingElement>(null);

	async function refresh() {
		try {
			setMe(await api<Me>("GET", "/me"));
		} catch (error) {
			setMe(null);
			if (!(error instanceof EngineError && error.code === "signed_out"))
				setProblem(explain(error));
		}
	}
	// biome-ignore lint/correctness/useExhaustiveDependencies: once, when the page opens
	useEffect(() => {
		// Back from Google: say what went wrong, and bring back the link that was being made.
		if (problems[location.hash]) setProblem(problems[location.hash]);
		if (location.hash) history.replaceState(null, "", location.pathname);
		try {
			const kept = sessionStorage.getItem(DRAFT);
			if (kept) setDraft(JSON.parse(kept));
			sessionStorage.removeItem(DRAFT);
		} catch {}
		refresh();
	}, []);

	async function start(source: File) {
		setNote("");
		setBusy(true);
		try {
			const file = await engine().read(source);
			const rules = await engine().suggestRules(file.id);
			// Written the way a person would type them.
			for (const rule of rules.columns)
				rule.list = rule.list?.map((value, i) => (i ? ` ${value}` : value));
			engine().drop(file.id);
			await morph(() =>
				setDraft({
					rules,
					title: file.name,
					owner: "",
					message: "",
					password: "",
					days: 30,
					max_files: 100,
				}),
			);
			top.current?.focus();
		} catch (error) {
			setNote(explain(error));
		}
		setBusy(false);
	}
	const change = (part: Partial<Draft>) =>
		setDraft((draft) => draft && { ...draft, ...part });
	const setRule = (at: number, part: Partial<Rule> | null) =>
		draft &&
		change({
			rules: {
				columns: part
					? draft.rules.columns.map((rule, i) =>
							i === at ? { ...rule, ...part } : rule,
						)
					: draft.rules.columns.filter((_, i) => i !== at),
			},
		});

	async function connect() {
		setProblem("");
		setBusy(true);
		try {
			await api("GET", "/me");
		} catch (error) {
			// Signed out is expected here. Anything else would end on a dead page.
			if (!(error instanceof EngineError && error.code === "signed_out")) {
				setProblem(explain(error));
				return setBusy(false);
			}
		}
		try {
			if (draft) sessionStorage.setItem(DRAFT, JSON.stringify(draft));
		} catch {}
		location.href = `${API}/auth/google`;
	}
	async function create() {
		if (!draft) return;
		setProblem("");
		setBusy(true);
		try {
			const link = await api<Link>("POST", "/links", {
				...draft,
				rules: {
					columns: draft.rules.columns.map(({ list, ...rule }) => ({
						...rule,
						list: list?.map((value) => value.trim()).filter(Boolean),
					})),
				},
			});
			await morph(() => {
				setDraft(undefined);
				setFresh(link.id);
				setMe((me) => me && { ...me, links: [link, ...me.links] });
			});
			top.current?.focus();
		} catch (error) {
			setProblem(explain(error));
		}
		setBusy(false);
	}
	async function copy(id: string) {
		try {
			await navigator.clipboard.writeText(addressOf(id));
			setCopied(id);
		} catch {
			setProblem(
				"Your browser blocked copying. Open the link and copy its address.",
			);
		}
	}
	async function toggle(link: Link) {
		setProblem("");
		try {
			const next = await api<Link>(
				"POST",
				`/links/${link.id}/${link.shut === "closed" ? "open" : "close"}`,
			);
			setMe(
				(me) =>
					me && {
						...me,
						links: me.links.map((l) => (l.id === next.id ? next : l)),
					},
			);
		} catch (error) {
			setProblem(explain(error));
		}
	}
	async function disconnect() {
		if (
			!confirm(
				"Disconnect Google Drive? All your links will close. Files that already arrived stay in your Drive.",
			)
		)
			return;
		try {
			await api("DELETE", "/drive");
			setFresh("");
			setMe(null);
		} catch (error) {
			setProblem(explain(error));
		}
	}

	const trouble = problem && (
		<p role="alert" className="card mb-3 p-4 text-sm md:mb-6">
			{problem}
		</p>
	);

	if (draft) {
		return (
			<Stage>
				<section className="card min-w-0" aria-labelledby="rules">
					<div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4 md:p-6">
						<div>
							<h2 id="rules" ref={top} tabIndex={-1} className="outline-none">
								What a good file looks like
							</h2>
							<p className="text-sm text-muted-foreground">
								We read these from your file. Change what is too strict.
							</p>
						</div>
						<Button variant="outline" onClick={() => setDraft(undefined)}>
							Start again
						</Button>
					</div>
					<ul>
						{draft.rules.columns.map((rule, i) => (
							<li
								key={rule.name}
								className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 p-4 not-last:border-b not-last:border-border md:grid-cols-[minmax(0,1fr)_13rem_auto_auto_auto] md:px-6 md:py-2"
							>
								<h3 className="truncate font-medium" title={rule.name}>
									{rule.name}
								</h3>
								<Select
									label={`What ${rule.name} holds`}
									value={rule.list ? "list" : rule.kind}
									options={kinds}
									onChange={(value) =>
										setRule(
											i,
											value === "list"
												? { kind: "text", list: [] }
												: { kind: value as ColumnKind, list: undefined },
										)
									}
									className="max-md:order-4 max-md:col-span-2"
								/>
								<div className="flex gap-x-6 max-md:order-5 max-md:col-span-2 md:contents">
									<Check
										label="Must be filled"
										about={`${rule.name} must be filled`}
										checked={rule.required}
										onChange={(required) => setRule(i, { required })}
									/>
									<Check
										label="No repeats"
										about={`${rule.name} has no repeats`}
										checked={rule.unique === true}
										onChange={(unique) => setRule(i, { unique })}
									/>
								</div>
								<button
									type="button"
									aria-label={`Don’t ask for ${rule.name}`}
									onClick={() => setRule(i, null)}
									className="grid size-11 cursor-pointer place-items-center rounded-md text-muted-foreground transition-colors duration-150 hover:bg-secondary hover:text-foreground max-md:order-2"
								>
									<Icon path="M6 6l12 12M18 6 6 18" />
								</button>
								{rule.list && (
									<input
										aria-label={`Values allowed in ${rule.name}`}
										placeholder="Pune, Surat, Indore"
										value={rule.list.join(",")}
										onChange={({ target }) =>
											setRule(i, { list: target.value.split(",") })
										}
										className="field order-6 col-span-full mb-2 w-full"
									/>
								)}
							</li>
						))}
					</ul>
				</section>
				<div aria-hidden="true" className="mx-auto h-10 w-0.5 bg-primary" />
				<form
					onSubmit={(event) => {
						event.preventDefault();
						if (me?.connected) create();
						else connect();
					}}
					className="card min-w-0 shadow-float"
				>
					<div className="grid gap-4 p-4 sm:grid-cols-2 md:p-6">
						<h2 className="sm:col-span-2">Your link</h2>
						<label className="grid gap-1 text-sm">
							<span className="font-medium">What are you collecting?</span>
							<input
								required
								maxLength={100}
								value={draft.title}
								onChange={({ target }) => change({ title: target.value })}
								className="field"
							/>
						</label>
						<label className="grid gap-1 text-sm">
							<span className="font-medium">Your name or business</span>
							<input
								required
								maxLength={100}
								placeholder="Senders see this"
								value={draft.owner}
								onChange={({ target }) => change({ owner: target.value })}
								className="field"
							/>
						</label>
						<label className="grid gap-1 text-sm sm:col-span-2">
							<span className="font-medium">
								Message{" "}
								<span className="font-normal text-muted-foreground">
									(optional)
								</span>
							</span>
							<input
								maxLength={500}
								value={draft.message}
								onChange={({ target }) => change({ message: target.value })}
								className="field"
							/>
						</label>
						<div className="grid gap-1 text-sm">
							<span className="font-medium">Open for</span>
							<Select
								label="Open for"
								value={String(draft.days)}
								options={[
									{ value: "7", label: "7 days" },
									{ value: "30", label: "30 days" },
									{ value: "90", label: "90 days" },
									{ value: "0", label: "Until I close it" },
								]}
								onChange={(days) => change({ days: Number(days) })}
							/>
						</div>
						<label className="grid gap-1 text-sm">
							<span className="font-medium">
								Password{" "}
								<span className="font-normal text-muted-foreground">
									(optional)
								</span>
							</span>
							<input
								maxLength={100}
								autoComplete="off"
								value={draft.password}
								onChange={({ target }) => change({ password: target.value })}
								className="field"
							/>
						</label>
					</div>
					<div className="flex flex-wrap items-center justify-between gap-4 border-t border-border p-4 md:p-6">
						<p className="max-w-[52ch] flex-1 basis-60 text-sm text-pretty text-muted-foreground">
							{me?.connected
								? `Good files land in a new folder in the Drive of ${me.email}.`
								: "Files go to your own Google Drive. Google will ask if we may add files there. We can’t see anything else in it."}
						</p>
						<Button
							type="submit"
							disabled={
								draft.rules.columns.length === 0 || busy || me === undefined
							}
							className="max-sm:w-full"
						>
							{busy
								? me?.connected
									? "Creating…"
									: "Connecting…"
								: me?.connected
									? "Create link"
									: "Connect Google Drive"}
						</Button>
						<p role="alert" className="w-full text-sm empty:hidden">
							{problem}
						</p>
					</div>
				</form>
			</Stage>
		);
	}

	const links = me?.links ?? [];
	return (
		<Stage>
			{trouble}
			{links.length > 0 && (
				<section className="card mb-3 min-w-0 md:mb-6" aria-labelledby="links">
					<h2
						id="links"
						ref={top}
						tabIndex={-1}
						className="p-4 pb-2 outline-none md:p-6 md:pb-2"
					>
						{fresh ? "Your link is ready" : "Your links"}
					</h2>
					<ul>
						{links.map((link) => (
							<li
								key={link.id}
								className={`p-4 not-last:border-b not-last:border-border md:px-6 ${link.id === fresh ? "bg-match" : ""}`}
							>
								<div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
									<div className="min-w-0 flex-1 basis-60">
										<h3 className="truncate font-medium">{link.title}</h3>
										<p className="text-sm text-muted-foreground">
											{link.shut ? `${shutWords[link.shut]}. ` : ""}
											{count(link.accepted, "file")} in,{" "}
											{link.rejected.toLocaleString()} stopped
											{link.expires && !link.shut
												? `. Open until ${new Date(link.expires).toLocaleDateString("en-IN", { day: "numeric", month: "long" })}`
												: ""}
										</p>
									</div>
									<div className="flex flex-wrap gap-2 max-sm:w-full">
										{!link.shut && (
											<Button
												variant={link.id === fresh ? undefined : "outline"}
												className="max-sm:w-full"
												onClick={() => copy(link.id)}
											>
												{copied === link.id ? "Copied" : "Copy link"}
											</Button>
										)}
										<a
											href={link.folder}
											target="_blank"
											rel="noreferrer"
											className="btn btn-outline max-sm:flex-1"
										>
											Open folder
										</a>
										{(!link.shut || link.shut === "closed") && (
											<Button
												variant="outline"
												className="max-sm:flex-1"
												onClick={() => toggle(link)}
											>
												{link.shut ? "Open again" : "Close"}
											</Button>
										)}
									</div>
								</div>
								{link.id === fresh && (
									<p className="mt-2 text-sm break-all">
										<a
											href={addressOf(link.id)}
											target="_blank"
											rel="noreferrer"
											className="underline underline-offset-4"
										>
											{addressOf(link.id)}
										</a>
									</p>
								)}
								{link.accepted + link.rejected > 0 && <Log link={link} />}
							</li>
						))}
					</ul>
				</section>
			)}
			{links.length === 0 && (
				<section className="card mb-3 min-w-0 md:mb-6" aria-labelledby="how">
					<h2 id="how" className="p-4 md:px-6">
						You set the rules, they send the file
					</h2>
					<Steps
						steps={[
							[
								"Show us one good file",
								"Its columns become your rules, like “Joined must be a date”.",
							],
							[
								"Share your link",
								"Send it to anyone who owes you a file, on WhatsApp or by email.",
							],
							[
								"Good files reach your Drive",
								"Senders see what to fix, row by row, before they can send.",
							],
						]}
					/>
				</section>
			)}
			<DropCard
				name="good"
				title={links.length ? "New link" : "One good file"}
				note={
					note ||
					"This file stays on your device. You can change the rules next."
				}
				busy={busy}
				large={links.length === 0}
				onFiles={([source]) => start(source)}
			/>
			{links.length === 0 && <SampleOffer onClick={() => start(sample())} />}
			{me?.connected && (
				<p className="mt-4 flex flex-wrap items-center justify-center gap-x-4 text-sm font-medium">
					Files go to {me.email}
					<button
						type="button"
						onClick={disconnect}
						className="min-h-11 cursor-pointer underline underline-offset-4"
					>
						Disconnect Google
					</button>
				</p>
			)}
		</Stage>
	);
}

/** What came through a link, loaded when it is opened. */
function Log({ link }: { link: Link }) {
	const [rows, setRows] = useState<Submission[]>();
	const [problem, setProblem] = useState("");
	return (
		<details
			onToggle={async ({ currentTarget }) => {
				if (!currentTarget.open) return;
				try {
					setRows(await api("GET", `/links/${link.id}/submissions`));
				} catch (error) {
					setProblem(explain(error));
				}
			}}
		>
			<summary className="flex min-h-11 w-fit cursor-pointer items-center text-sm font-medium underline-offset-4 hover:underline">
				What came in
			</summary>
			{problem && <p className="text-sm">{problem}</p>}
			<ul className="text-sm">
				{rows?.map((row) => (
					<li
						key={row.id}
						className="flex flex-wrap justify-between gap-x-6 border-t border-border py-2"
					>
						<span className="min-w-0">
							{row.status === "rejected"
								? `Stopped: ${row.faults.map((fault) => faultNames[fault]).join(", ")}`
								: `${row.sender} sent ${row.file_name}${row.status === "started" ? " (not finished)" : ""}`}
						</span>
						<time className="text-muted-foreground tabular-nums">
							{day(row.created)}
						</time>
					</li>
				))}
			</ul>
		</details>
	);
}
