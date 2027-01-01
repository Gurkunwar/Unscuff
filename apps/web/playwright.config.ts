import { defineConfig } from "@playwright/test";

const site = "http://localhost:4388";
/** Not the port of `pnpm dev`, so both can run at once. */
const api = "http://localhost:8788";

/** Opens the built site in Chrome, next to the upload link API with its pretend Google. */
export default defineConfig({
	testDir: "e2e",
	// The right answers are plain text, the same on every computer.
	snapshotPathTemplate: "e2e/expected/{arg}{ext}",
	forbidOnly: Boolean(process.env.CI),
	retries: process.env.CI ? 1 : 0,
	reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
	use: { baseURL: site, trace: "retain-on-failure" },
	webServer: [
		{
			// Without --ignore-lock, Astro goes to the background when an AI agent starts it.
			command: "pnpm build && pnpm preview --port 4388 --ignore-lock",
			url: site,
			env: { PUBLIC_API: api },
			timeout: 120_000,
		},
		{
			command: "node ../../workers/api/dev.ts",
			port: 8788,
			env: { SITE: site, PORT: "8788" },
		},
	],
});
