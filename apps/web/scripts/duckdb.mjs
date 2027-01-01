// Zips DuckDB into public/, because it is 36 MB and Cloudflare Pages takes 25 MB a file.
// The engine unzips it in the browser (packages/engine/src/query.ts).
import {
	existsSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { gzipSync } from "node:zlib";

const from = new URL(
	"../../../packages/engine/node_modules/@duckdb/duckdb-wasm/",
	import.meta.url,
);
const to = new URL("../public/", import.meta.url);
const { version } = JSON.parse(
	readFileSync(new URL("package.json", from), "utf8"),
);
// Not .gz: some servers would unzip that on the way out.
const name = `duckdb-${version}.bin`;

for (const old of readdirSync(to))
	if (/^duckdb-.*\.bin$/.test(old) && old !== name) rmSync(new URL(old, to));
if (!existsSync(new URL(name, to)))
	writeFileSync(
		new URL(name, to),
		gzipSync(readFileSync(new URL("dist/duckdb-eh.wasm", from)), { level: 9 }),
	);
