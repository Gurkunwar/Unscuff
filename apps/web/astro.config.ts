import { fileURLToPath } from "node:url";
import react from "@astrojs/react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "astro/config";

export default defineConfig({
	/** Where the site lives. Change it when we have our own domain: shared links need the full address. */
	site: "https://unscuff.cleanfiles.workers.dev",
	prefetch: { prefetchAll: true },
	integrations: [react()],
	vite: {
		plugins: [tailwindcss()],
		resolve: {
			// DuckDB ships this browser build but doesn't list it in its package.json.
			alias: {
				"@duckdb/duckdb-wasm/blocking": fileURLToPath(
					new URL(
						"../../packages/engine/node_modules/@duckdb/duckdb-wasm/dist/duckdb-browser-blocking.mjs",
						import.meta.url,
					),
				),
			},
		},
		// The engine's worker loads the Excel library only when it needs it.
		worker: { format: "es" },
		optimizeDeps: {
			include: [
				"@unscuff/engine > papaparse",
				"@unscuff/engine > xlsx",
				"@unscuff/engine > fflate",
				"@unscuff/engine > pdfjs-dist/legacy/build/pdf.mjs",
			],
		},
	},
});
