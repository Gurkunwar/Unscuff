// Draws the picture that shows when someone shares a link: run `pnpm dev`, then node scripts/share.mjs
// X writes the page title over the bottom left corner and may trim the top and bottom, so both stay empty.
import { readFileSync } from "node:fs";
import { chromium } from "@playwright/test";

const logo = readFileSync(new URL("../src/logo.svg", import.meta.url), "utf8");
// What our tools really make of these.
const rows = [
	["09876500001", "+91 98765 00001"],
	["7 March 2027", "07/03/2027"],
	["₹ 4.5 lakh", "4,50,000"],
	["RAVI   KUMAR", "Ravi Kumar"],
];
const cell = "height:80px;padding:0 24px;font-size:28px;white-space:pre";

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.goto("http://localhost:4321/", { waitUntil: "networkidle" });
await page.evaluate(
	(html) => {
		document.querySelector("astro-dev-toolbar")?.remove();
		document.body.innerHTML = html;
	},
	`<div class="paper" style="position:fixed;inset:0;display:grid;grid-template-columns:560px 1fr;background-color:var(--background)">
	<div style="padding:92px 0 0 64px">
		<div style="width:181px">${logo.replace("<svg ", '<svg style="display:block;width:100%" ')}</div>
		<p style="margin-top:52px;font-size:68px;line-height:1.05;letter-spacing:-.035em;font-weight:600">Messy file in.<br>Clean file out.</p>
		<p style="margin-top:26px;font-size:26px;line-height:1.35;color:var(--muted-foreground)">Free spreadsheet fixes in your browser.<br>We never receive your files.</p>
	</div>
	<div class="stage" style="display:grid;align-items:center;padding:0 36px;border-radius:40px 0 0 40px">
		<table class="shadow-float" style="width:100%;border-collapse:separate;border-spacing:0;border-radius:24px;overflow:hidden;background:var(--card)">
			${rows
				.map(
					([before, after], i) =>
						`<tr>${[before, after]
							.map(
								(value, side) =>
									`<td style="${cell};${i ? "border-top:1px solid var(--border);" : ""}${side ? "background:var(--match);font-weight:500" : "color:var(--muted-foreground)"}">${value}</td>`,
							)
							.join("")}</tr>`,
				)
				.join("")}
		</table>
	</div>
</div>`,
);
await page.evaluate(() => document.fonts.ready);
await page.waitForTimeout(300);
await page.screenshot({
	path: new URL("../public/share.jpg", import.meta.url).pathname,
	type: "jpeg",
	quality: 90,
});
await browser.close();
