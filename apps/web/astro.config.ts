import react from "@astrojs/react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "astro/config";

export default defineConfig({
	prefetch: { prefetchAll: true },
	integrations: [react()],
	vite: {
		plugins: [tailwindcss()],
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
