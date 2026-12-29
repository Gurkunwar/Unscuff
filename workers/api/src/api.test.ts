import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import type { Env } from "./env.ts";
import worker from "./index.ts";
import { database, PretendGoogle } from "./pretend.ts";
import { seal, unseal } from "./secrets.ts";

const SITE = "https://site.test";
const API = "https://api.test";
let env: Env;
let google: PretendGoogle;
let jar: Record<string, string>;
/** Every request the API made or got, to prove that no file passed through it. */
let seen: string[];

const realFetch = globalThis.fetch;
beforeEach(() => {
	google = new PretendGoogle("https://google.test");
	env = {
		DB: database(),
		SITE,
		KEY: "test-key",
		GOOGLE_CLIENT_ID: "client",
		GOOGLE_CLIENT_SECRET: "secret",
		GOOGLE: google.base,
	};
	jar = {};
	seen = [];
	globalThis.fetch = async (input, init) => {
		const request = new Request(input, init);
		// Request drops Origin in Node, so put it back from what was asked.
		const origin = new Headers(init?.headers).get("Origin");
		if (origin) request.headers.set("Origin", origin);
		seen.push(await request.clone().text());
		return google.handle(request);
	};
});
test.after(() => {
	globalThis.fetch = realFetch;
});

async function call(
	method: string,
	path: string,
	body?: unknown,
	{ origin = SITE, ip = "1.1.1.1" } = {},
) {
	const text = body === undefined ? undefined : JSON.stringify(body);
	if (text) seen.push(text);
	const reply = await worker.fetch(
		new Request(path.startsWith("http") ? path : API + path, {
			method,
			body: text,
			headers: {
				Origin: origin,
				"CF-Connecting-IP": ip,
				Cookie: Object.entries(jar)
					.map(([k, v]) => `${k}=${v}`)
					.join("; "),
			},
		}),
		env,
	);
	for (const line of reply.headers.getSetCookie()) {
		const [, name, value] = /^(\w+)=([^;]*)/.exec(line) ?? [];
		if (/Max-Age=0/.test(line)) delete jar[name];
		else jar[name] = value;
	}
	const type = reply.headers.get("Content-Type") ?? "";
	return {
		status: reply.status,
		to: reply.headers.get("Location") ?? "",
		headers: reply.headers,
		// biome-ignore lint/suspicious/noExplicitAny: tests look inside freely
		body: (type.includes("json") ? await reply.json() : null) as any,
	};
}
async function connect() {
	const { to } = await call("GET", "/auth/google");
	const back = await google.handle(new Request(to));
	return call("GET", back.headers.get("Location") ?? "");
}
const wanted = {
	title: "June stock",
	owner: "Gupta Stores",
	message: "One row per item",
	rules: {
		columns: [
			{ name: "Item", kind: "text", required: true },
			{ name: "City", kind: "text", required: false, list: ["Pune", "Surat"] },
		],
	},
	days: 30,
	max_files: 2,
};
const make = async (change = {}) =>
	(await call("POST", "/links", { ...wanted, ...change })).body;
const begin = (id: string, change = {}, options = {}) =>
	call(
		"POST",
		`/send/${id}/uploads`,
		{ sender: "Ravi", name: "stock.xlsx", size: 11, ...change },
		options,
	);
/** What the sender's browser does: straight to Google. */
const deliver = async (url: string, text = "hello world") =>
	(await google.handle(new Request(url, { method: "PUT", body: text }))).json();

test("a good file goes from the sender to the Drive, and never through us", async () => {
	assert.equal((await connect()).to, `${SITE}/tools/collect-files/`);
	const link = await make();
	assert.equal(link.columns, 2);
	const open = await call("POST", `/send/${link.id}`, {});
	assert.equal(open.body.owner, "Gupta Stores");
	assert.deepEqual(open.body.rules.columns[1].list, ["Pune", "Surat"]);
	const { body: upload } = await begin(link.id);
	assert.match(upload.url, /^https:\/\/google\.test\/put\//);
	const early = await call("POST", `/send/${link.id}/uploads/${upload.id}`, {
		file: "file-1",
	});
	assert.equal(early.body.error.code, "not_there");
	const { id: file } = (await deliver(upload.url)) as { id: string };
	const done = await call("POST", `/send/${link.id}/uploads/${upload.id}`, {
		file,
	});
	assert.equal(done.status, 200);
	const kept = google.files.get(file);
	assert.equal(kept?.name, "Ravi - stock.xlsx");
	assert.equal(kept?.origin, SITE);
	assert.equal(
		google.files.get(kept?.parent ?? "")?.name,
		"Unscuff - June stock",
	);
	const { body: list } = await call("GET", `/links/${link.id}/submissions`);
	assert.deepEqual([list[0].status, list[0].sender], ["accepted", "Ravi"]);
	assert.ok(!seen.join().includes("hello world"));
});

test("a file that fails leaves only the names of the rules", async () => {
	await connect();
	const link = await make();
	await call("POST", `/send/${link.id}/rejected`, {
		faults: ["blank", "9876543210", "list"],
	});
	const { body } = await call("GET", `/links/${link.id}/submissions`);
	assert.deepEqual(body[0].faults, ["blank", "list"]);
	assert.equal(body[0].file_name, "");
});

test("a password guards the rules, and guesses run out", async () => {
	await connect();
	const link = await make({ password: "mango" });
	const { body } = await call("POST", `/send/${link.id}`, {});
	assert.deepEqual([body.locked, body.rules], [true, undefined]);
	assert.equal((await begin(link.id)).status, 403);
	const good = await call("POST", `/send/${link.id}`, { password: "mango" });
	assert.equal(good.body.rules.columns.length, 2);
	for (let i = 0; i < 15; i++)
		assert.equal(
			(await call("POST", `/send/${link.id}`, { password: "mango" })).status,
			200,
		);
	for (let i = 0; i < 12; i++)
		await call("POST", `/send/${link.id}`, { password: `no${i}` });
	const late = await call("POST", `/send/${link.id}`, { password: "mango" });
	assert.equal(late.status, 429);
	const other = await call(
		"POST",
		`/send/${link.id}`,
		{ password: "mango" },
		{ ip: "2.2.2.2" },
	);
	assert.equal(other.status, 200);
});

test("links close by hand, by date and when they are full", async () => {
	await connect();
	const link = await make({ max_files: 1 });
	await call("POST", `/links/${link.id}/close`);
	assert.equal((await begin(link.id)).body.error.code, "closed");
	await call("POST", `/links/${link.id}/open`);
	const { body: upload } = await begin(link.id);
	const { id: file } = (await deliver(upload.url)) as { id: string };
	await call("POST", `/send/${link.id}/uploads/${upload.id}`, { file });
	assert.equal((await begin(link.id)).body.error.code, "full");
	const old = await make();
	await env.DB.prepare("UPDATE upload_links SET expires = 1 WHERE id = ?")
		.bind(old.id)
		.run();
	assert.equal((await begin(old.id)).body.error.code, "expired");
});

test("wrong types, sizes and rules are refused", async () => {
	await connect();
	const link = await make();
	const codes = [
		(await begin(link.id, { name: "run.exe" })).body.error.code,
		(await begin(link.id, { size: 51 * 1_048_576 })).body.error.code,
		(await begin(link.id, { sender: " " })).body.error.code,
		(await call("POST", "/links", { ...wanted, rules: { columns: [] } })).body
			.error.code,
	];
	assert.deepEqual(codes, [
		"wrong_type",
		"bad_input",
		"bad_input",
		"bad_input",
	]);
	assert.equal((await call("POST", "/send/nope", {})).status, 404);
});

test("only our site, and only the owner", async () => {
	await connect();
	const link = await make();
	const evil = await call("POST", "/links", wanted, {
		origin: "https://evil.test",
	});
	assert.equal(evil.status, 403);
	assert.equal(evil.headers.get("Access-Control-Allow-Origin"), null);
	jar = {};
	assert.equal((await call("GET", "/me")).status, 401);
	assert.equal((await call("POST", `/links/${link.id}/close`)).status, 401);
	// Someone else, signed in.
	await env.DB.prepare(
		"UPDATE users SET google_id = 'someone', email = 'x'",
	).run();
	await connect();
	assert.equal((await call("POST", `/links/${link.id}/close`)).status, 404);
	assert.deepEqual(
		(await call("GET", `/links/${link.id}/submissions`)).body,
		[],
	);
	assert.equal((await call("POST", `/send/${link.id}`, {})).status, 200);
});

test("signing in needs the same browser and the Drive box ticked", async () => {
	const { to } = await call("GET", "/auth/google");
	const back = await google.handle(new Request(to));
	jar = {};
	const other = await call("GET", back.headers.get("Location") ?? "");
	assert.equal(other.to, `${SITE}/tools/collect-files/#not-connected`);
	google.drive = false;
	assert.equal((await connect()).to, `${SITE}/tools/collect-files/#no-drive`);
	assert.equal(google.revoked.size, 1);
	assert.equal(jar.sid, undefined);
});

test("disconnecting hands the key back and closes every link", async () => {
	await connect();
	const link = await make();
	await call("DELETE", "/drive");
	assert.equal(google.revoked.size, 1);
	assert.equal((await call("GET", "/me")).status, 401);
	assert.equal((await begin(link.id)).body.error.code, "closed");
	const left = await env.DB.prepare("SELECT * FROM drive_connections").all();
	assert.equal(left.results.length, 0);
});

test("access taken away at Google, and a deleted folder", async () => {
	await connect();
	const link = await make();
	google.files.clear();
	assert.equal((await begin(link.id)).status, 201);
	google.revoked.add("refresh-1");
	assert.equal((await begin(link.id)).body.error.code, "drive_gone");
});

test("the key to the Drive is stored encrypted, for one owner", async () => {
	await connect();
	const row = await env.DB.prepare(
		"SELECT token FROM drive_connections",
	).first<{ token: string }>();
	assert.ok(row && !row.token.includes("refresh"));
	const sealed = await seal("k", "a", "refresh");
	assert.equal(await unseal("k", "a", sealed), "refresh");
	await assert.rejects(unseal("k", "b", sealed));
});
