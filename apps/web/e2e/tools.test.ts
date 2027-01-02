import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { test as base, expect, type Page } from "@playwright/test";

const root = join(import.meta.dirname, "../../..");
const files = join(root, "test-files");
// The engine already has the Excel library, so the site doesn't need its own.
const XLSX: typeof import("../../../packages/engine/node_modules/xlsx") =
	createRequire(join(root, "packages/engine/package.json"))("xlsx");

/** Every test also fails on an error in the page, or on a request to anyone but us. */
const test = base.extend<{ quiet: undefined }>({
	quiet: [
		async ({ context, baseURL }, use) => {
			const wrong: string[] = [];
			const ours = [baseURL, "http://localhost:8788"];
			context.on("weberror", (error) => wrong.push(error.error().message));
			context.on("console", (message) => {
				// 401 is how the API says that nobody is signed in yet. The other one is the paper texture, which this
				// test server makes the browser check again. If a tool misses anything, its result is wrong anyway.
				const fine = /401|ERR_INTERNET_DISCONNECTED/;
				if (message.type() === "error" && !fine.test(message.text()))
					wrong.push(message.text());
			});
			context.on("request", (request) => {
				const { protocol, origin } = new URL(request.url());
				if (protocol.startsWith("http") && !ours.includes(origin))
					wrong.push(`Asked ${request.url()}`);
			});
			await use(undefined);
			expect(wrong).toEqual([]);
		},
		{ auto: true },
	],
});

const open = async (page: Page, path: string) => {
	await page.goto(path);
	// The panel can only take a file once React has it.
	await expect(page.locator("astro-island[ssr]")).toHaveCount(0);
};
const add = (page: Page, at: number, ...names: string[]) =>
	page
		.locator("main input[type=file]")
		.nth(at)
		.setInputFiles(names.map((name) => join(files, name)));

/** Downloads the result and writes every sheet as text, so a change is easy to read. */
async function result(page: Page) {
	const waiting = page.waitForEvent("download");
	await page.getByRole("button", { name: /^Download/ }).click();
	const download = await waiting;
	const data = readFileSync(await download.path());
	if (!/\.xlsx?$/.test(download.suggestedFilename())) return data.toString();
	const book = XLSX.read(data, { cellNF: true });
	return book.SheetNames.map(
		(name) => `# ${name}\n${XLSX.utils.sheet_to_csv(book.Sheets[name])}\n`,
	).join("\n");
}

/** The files for each tool, one list for every place that takes a file. */
const tools: Record<string, string[][]> = {
	"merge-sheets": [
		["01-merge-two-sheets/orders.csv"],
		["01-merge-two-sheets/customers.xlsx"],
	],
	"combine-files": [
		[
			"02-combine-files/january.csv",
			"02-combine-files/february.xlsx",
			"02-combine-files/march.csv",
		],
	],
	"convert-files": [["03-convert-a-file/old-stock.xls"]],
	"split-files": [["04-split-a-big-file/all-branches.xlsx"]],
	"remove-duplicates": [["05-remove-duplicates/admissions.csv"]],
	"fix-phone-numbers": [["06-fix-phone-numbers/contacts.xlsx"]],
	"fix-dates": [["07-fix-dates/fees.csv"]],
	"clean-text": [["08-tidy-text/members.csv"]],
	"find-pin-codes": [["09-add-places-from-pin-codes/deliveries.csv"]],
	"bank-statement": [["10-bank-statement/statement.pdf"]],
	"check-gstin": [["11-check-gstin-numbers/suppliers.csv"]],
	"convert-amounts": [["12-convert-amounts/budget.csv"]],
	"check-file": [["13-check-a-file/register.csv"]],
	"query-file": [["14-query-a-file-with-sql/shop.xlsx"]],
	"compare-files": [
		["15-compare-two-files/prices-march.csv"],
		["15-compare-two-files/prices-april.csv"],
	],
	"sales-report": [["16-sales-report/shopify-orders.csv"]],
	"match-layout": [
		["17-match-a-clients-layout/my-layout.csv"],
		["17-match-a-clients-layout/client-april.csv"],
	],
};
for (const [slug, places] of Object.entries(tools))
	test(`${slug} turns its messy files into the right answer`, async ({
		page,
	}) => {
		await open(page, `/tools/${slug}/`);
		// A place that has its file no longer asks for one, so the next one is found by its heading.
		for (const [at, names] of places.entries()) {
			await add(page, at, ...names);
			const name = names[0].split("/")[1];
			await expect(page.locator(".stage")).toContainText(
				name.replace(/\.\w+$/, ""),
			);
		}
		expect(await result(page)).toMatchSnapshot(`${slug}.txt`);

		await page.setViewportSize({ width: 360, height: 740 });
		const tooWide = () =>
			document.documentElement.scrollWidth -
			document.documentElement.clientWidth;
		expect(await page.evaluate(tooWide)).toBe(0);
	});

test("a file nobody can use is explained in plain words", async ({ page }) => {
	await open(page, "/tools/fix-phone-numbers/");
	for (const [name, words] of [
		["empty.csv", "is empty"],
		["only-headings.csv", "has headings but no rows"],
		["photo.png", "We couldn’t read “photo.png”"],
	]) {
		await add(page, 0, `00-odd-files/${name}`);
		await expect(page.locator(".stage")).toContainText(words);
	}
	await add(page, 0, "00-odd-files/one-row.csv");
	await expect(page.locator(".stage")).toContainText("+91 98765 00001");
});

test("a locked bank statement opens with its password", async ({ page }) => {
	await open(page, "/tools/bank-statement/");
	await add(page, 0, "10-bank-statement/statement-password-is-MADE1234.pdf");
	await page.locator("main input[type=password]").fill("MADE1234");
	await page.getByRole("button", { name: "Open" }).click();
	await expect(page.locator(".stage")).toContainText("8 transactions found");
});

test("an upload link stops a bad file and takes a good one", async ({
	page,
}) => {
	await open(page, "/tools/collect-files/");
	const guide = page.getByText("You set the rules, they send the file");
	await expect(guide).toBeVisible();
	await add(page, 0, "18-checked-upload-link/good-file.csv");
	await expect(guide).toHaveCount(0);
	const connect = page.getByRole("button", { name: "Connect Google Drive" });
	await connect.click();
	await expect(page.getByLabel("Your name or business")).toBeFocused();
	await page.getByLabel("Your name or business").fill("Gupta Stores");
	await connect.click();
	await page.getByRole("button", { name: "Create link" }).click();
	const link = await page.locator('main a[href*="/send/#"]').textContent();

	await page.goto(String(link));
	const main = page.locator("main");
	await expect(main).toContainText("Gupta Stores asked you for this file");
	await add(page, 0, "18-checked-upload-link/bad-file.csv");
	await expect(main).toContainText("to fix first");
	await expect(main).toContainText("Saels");
	await expect(page.getByRole("button", { name: "Send file" })).toHaveCount(0);

	await add(page, 0, "18-checked-upload-link/good-file.csv");
	await expect(main).toContainText("Everything looks right");
	await page.getByLabel("Your name").fill("Asha");
	await page.getByRole("button", { name: "Send file" }).click();
	await expect(main).toContainText("Gupta Stores has your file now");
});

test("the Google Sheet alarm copies its script", async ({ page, context }) => {
	await context.grantPermissions(["clipboard-read", "clipboard-write"]);
	await open(page, "/tools/sheet-alarm/");
	await page.getByRole("button", { name: "Copy the script" }).click();
	await expect
		.poll(() => page.evaluate(() => navigator.clipboard.readText()))
		.toContain("function start");
});

test("the site is light until dark is chosen, and remembers it", async ({
	page,
}) => {
	await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
	const html = page.locator("html");
	await open(page, "/");
	await expect(html).not.toHaveAttribute("data-theme", "dark");
	await page.locator("header button[aria-pressed]").click();
	await expect(html).toHaveAttribute("data-theme", "dark");
	await open(page, "/tools/merge-sheets/");
	await expect(html).toHaveAttribute("data-theme", "dark");
});

test("a shared link has a title and a picture", async ({ page, request }) => {
	await page.goto("/tools/merge-sheets/");
	const tag = (name: string) =>
		page.locator(`meta[property="og:${name}"]`).getAttribute("content");
	expect(await tag("title")).toBe(await page.title());
	// The address is the real site's, so ask for the same picture from this build.
	const picture = new URL(String(await tag("image")));
	expect(picture.protocol).toBe("https:");
	const reply = await request.get(picture.pathname);
	expect(reply.headers()["content-type"]).toBe("image/jpeg");
});

test("a tool works without internet, as the privacy page promises", async ({
	page,
	context,
}) => {
	await open(page, "/privacy/");
	await expect(
		page.locator("footer").getByRole("link", { name: "Privacy" }),
	).toHaveAttribute("href", "/privacy/");
	await expect(
		page.getByRole("link", { name: "Open Fix dates" }),
	).toHaveAttribute("href", "/tools/fix-dates/");
	await open(page, "/tools/fix-dates/");
	await page.waitForLoadState("networkidle");
	await context.setOffline(true);
	await add(page, 0, "07-fix-dates/fees.csv");
	expect(await result(page)).toMatchSnapshot("fix-dates.txt");

	await context.setOffline(false);
	await open(page, "/tools/fix-phone-numbers/");
	await page.waitForLoadState("networkidle");
	await context.setOffline(true);
	await add(page, 0, "06-fix-phone-numbers/contacts.xlsx");
	expect(await result(page)).toMatchSnapshot("fix-phone-numbers.txt");
});

test("every tool is tested here", () => {
	const all = readdirSync(join(root, "tools"));
	const own = ["collect-files", "sheet-alarm"];
	expect([...Object.keys(tools), ...own].sort()).toEqual(all.sort());
});
