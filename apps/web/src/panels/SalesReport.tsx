import {
	EngineError,
	type ReportInfo,
	type Role,
	type Roles,
	type TableInfo,
} from "@unscuff/engine";
import { count, download, Result, Select } from "./bench";
import { OneFile } from "./OneFile";

const sample = () => {
	const items: [string, number][] = [
		["Steel bottle", 499],
		["Lunch box", 749],
		["Water jug", 899],
		["Coffee mug", 249],
		["Spice rack", 1299],
	];
	const cities = ["Pune", "Jaipur", "Ludhiana", "Kochi", "Indore", "Surat"];
	const rows = Array.from({ length: 72 }, (_, i) => {
		const [item, price] = items[(i * i + 3 * i) % items.length];
		const month = 1 + Math.floor((i * i) / 1730);
		const units = 1 + (i % 3);
		return `#${1001 + i},${i % 17 === 5 ? "refunded" : "paid"},2027-0${month}-${String(1 + ((i * 5) % 28)).padStart(2, "0")},${price * units},${units},${item},Customer ${1 + ((i * 7) % 31)},${cities[(i * i) % cities.length]}`;
	});
	return new File(
		[
			`Name,Financial Status,Created at,Total,Lineitem quantity,Lineitem name,Billing Name,Shipping City\n${rows.join("\n")}`,
		],
		"orders_export.csv",
	);
};

const labels: Record<Role, string> = {
	amount: "Amount",
	date: "Date",
	order: "Order number",
	product: "Product",
	quantity: "Units",
	customer: "Customer",
	place: "Place",
	status: "Status",
};
const roleNames = Object.keys(labels) as Role[];
type Made = TableInfo & { made: ReportInfo | null; problem: string };

export default function SalesReport() {
	return (
		<OneFile<Roles, Made>
			sample={sample}
			start={
				Object.fromEntries(roleNames.map((role) => [role, null])) as Record<
					Role,
					null
				>
			}
			prepare={(engine, file) => engine.findRoles(file.id)}
			run={async (engine, file, roles) => {
				try {
					const made = await engine.report(file.id, roles);
					return { ...made, made, problem: "" };
				} catch (error) {
					// No amount column yet: let the person pick one.
					if (error instanceof EngineError)
						return { ...file, made: null, problem: error.message };
					throw error;
				}
			}}
			picked={(roles) => roleNames.flatMap((role) => roles[role] ?? [])}
			found={({ file, options, result, change }) => ({
				title: result.made
					? "We found the columns we need"
					: "We need the amount column",
				detail:
					result.problem ||
					"Works with exports from Shopify, Amazon, Flipkart, Meesho or your own sheet. Change any that are wrong.",
				good: Boolean(result.made),
				wide: true,
				action: (
					<ul className="grid w-full grid-cols-2 gap-x-3 gap-y-2 border-t border-border pt-3 lg:grid-cols-4">
						{roleNames.map((role) => (
							<li key={role} className="min-w-0 text-sm">
								<span className="mb-1 block text-muted-foreground">
									{labels[role]}
								</span>
								<Select
									label={labels[role]}
									value={String(options[role] ?? "")}
									options={[
										{ value: "", label: "Not in this file" },
										...file.cols.map((col, i) => ({
											value: String(i),
											label: col,
										})),
									]}
									onChange={(value) =>
										change({
											...options,
											[role]: value === "" ? null : Number(value),
										})
									}
								/>
							</li>
						))}
					</ul>
				),
			})}
			show={({ file, result: { made }, engine }) =>
				made && (
					<Result
						title="Your sales report"
						size={`From ${count(file.size, "row")} in ${file.file}`}
						about="The Excel file has a summary and a full list for every part below. Next month, drop in the new export and you get the same report."
						format="xlsx"
						onSave={() =>
							download(engine(), made, "xlsx", `${file.name} report`)
						}
						footer="Cancelled, returned and refunded orders are left out of sales."
					>
						<dl className="grid border-t border-border sm:grid-cols-3">
							{made.figures.map(({ label, value, note }) => (
								<div
									key={label}
									className="border-border p-4 not-last:border-b sm:not-last:border-r sm:not-last:border-b-0 md:p-6"
								>
									<dt className="text-sm text-muted-foreground">{label}</dt>
									<dd className="text-3xl font-semibold tracking-tight tabular-nums">
										{value}
									</dd>
									<dd className="text-sm text-muted-foreground">{note}</dd>
								</div>
							))}
						</dl>
						<div className="grid border-t border-border lg:grid-cols-2">
							{made.groups.map(({ title, bars }) => {
								const most = Math.max(...bars.map(({ value }) => value), 1);
								return (
									<section
										key={title}
										className="-mt-px min-w-0 border-t border-border p-4 md:p-6 lg:odd:border-r"
									>
										<h3 className="mb-3 font-medium">{title}</h3>
										<ol className="grid gap-1.5 text-sm">
											{bars.map(({ name, value, shown }) => (
												<li
													key={name}
													className="grid grid-cols-[minmax(0,7rem)_minmax(0,1fr)_auto] items-center gap-3 md:grid-cols-[minmax(0,9rem)_minmax(0,1fr)_auto]"
												>
													<span className="truncate" title={name}>
														{name}
													</span>
													<span
														aria-hidden="true"
														className="h-5 rounded-sm bg-match-strong"
														style={{
															width: `${Math.max((value / most) * 100, 1)}%`,
														}}
													/>
													<span className="text-right tabular-nums">
														{shown}
													</span>
												</li>
											))}
										</ol>
									</section>
								);
							})}
						</div>
					</Result>
				)
			}
		/>
	);
}
