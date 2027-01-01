/**
 * Runs the API on this computer: pnpm --filter @unscuff/api dev
 * Without GOOGLE_CLIENT_ID in .env it uses a pretend Google, and files land in .dev/drive.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { basename } from "node:path";
import { Readable } from "node:stream";
import type { ReadableStream } from "node:stream/web";
import worker from "./src/index.ts";
import { database, PretendGoogle } from "./src/pretend.ts";

const port = Number(process.env.PORT || 8787);
const here = `http://localhost:${port}`;
const folder = new URL(".dev/drive/", import.meta.url);
mkdirSync(folder, { recursive: true });

const real = Boolean(process.env.GOOGLE_CLIENT_ID);
const google = new PretendGoogle(`${here}/google`);
google.onFile = ({ name, body }) => {
	if (body)
		writeFileSync(new URL(encodeURIComponent(basename(name)), folder), body);
};
const env = {
	// With the pretend Google, folders are forgotten on restart, and so is the database.
	DB: database(
		real ? new URL(".dev/db.sqlite", import.meta.url).pathname : undefined,
	),
	SITE: process.env.SITE || "http://localhost:4321",
	KEY: process.env.KEY || "only-for-this-computer",
	GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID || "pretend",
	GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET || "pretend",
	GOOGLE: real ? undefined : google.base,
};

createServer(async (incoming, outgoing) => {
	const body = !["GET", "HEAD", "OPTIONS"].includes(incoming.method ?? "GET");
	const request = new Request(`${here}${incoming.url}`, {
		method: incoming.method,
		headers: incoming.headers as Record<string, string>,
		...(body && {
			body: Readable.toWeb(incoming) as ReadableStream<Uint8Array>,
			duplex: "half",
		}),
	} as RequestInit);
	const reply = await (request.url.startsWith(google.base)
		? google.handle(request)
		: worker.fetch(request, env));
	outgoing.writeHead(reply.status, [
		...[...reply.headers].filter(([name]) => name !== "set-cookie").flat(),
		...reply.headers.getSetCookie().flatMap((value) => ["set-cookie", value]),
	]);
	outgoing.end(Buffer.from(await reply.arrayBuffer()));
}).listen(port, "localhost", () =>
	console.log(
		`API on ${here} for ${env.SITE}, with ${real ? "the real Google" : `a pretend Google. Files land in ${folder.pathname}`}`,
	),
);
