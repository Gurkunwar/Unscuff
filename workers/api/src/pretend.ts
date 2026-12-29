/** A pretend D1 and a pretend Google, for tests and for trying the upload link without any account. */
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import type { Env, Statement } from "./env.ts";

export function database(path = ":memory:"): Env["DB"] {
	const db = new DatabaseSync(path);
	const folder = new URL("../migrations/", import.meta.url);
	if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'users'").get())
		for (const name of readdirSync(folder).sort())
			db.exec(readFileSync(new URL(name, folder), "utf8"));
	const statement = (sql: string, values: SQLInputValue[] = []): Statement => ({
		bind: (...values) => statement(sql, values as SQLInputValue[]),
		first: async <T>() => (db.prepare(sql).get(...values) as T) ?? null,
		all: async <T>() => ({ results: db.prepare(sql).all(...values) as T[] }),
		run: async () => db.prepare(sql).run(...values),
	});
	return { prepare: (sql) => statement(sql) };
}

interface Kept {
	name: string;
	parent?: string;
	appProperties?: Record<string, string>;
	origin?: string;
	size?: number;
	body?: Uint8Array;
}
/** Answers like the few Google addresses we use. */
export class PretendGoogle {
	base: string;
	files = new Map<string, Kept>();
	revoked = new Set<string>();
	/** Whether the person ticks the Drive box on the consent screen. */
	drive = true;
	onFile?: (file: Kept) => void;
	#challenge = "";
	#n = 0;

	constructor(base: string) {
		this.base = base;
	}
	async handle(request: Request): Promise<Response> {
		const url = new URL(request.url);
		const path = url.href.slice(this.base.length).split("?")[0];
		const ask = url.searchParams;
		if (path === "/consent") {
			this.#challenge = ask.get("code_challenge") ?? "";
			const back = new URL(ask.get("redirect_uri") ?? "");
			back.search = `?code=yes&state=${ask.get("state")}`;
			return new Response(null, {
				status: 302,
				headers: { Location: back.href },
			});
		}
		if (path === "/token") {
			const form = new URLSearchParams(await request.text());
			if (form.get("grant_type") === "refresh_token")
				return this.revoked.has(form.get("refresh_token") ?? "")
					? Response.json({ error: "invalid_grant" }, { status: 400 })
					: Response.json({ access_token: "access" });
			const digest = await crypto.subtle.digest(
				"SHA-256",
				new TextEncoder().encode(form.get("code_verifier") ?? ""),
			);
			if (Buffer.from(digest).toString("base64url") !== this.#challenge)
				return Response.json({ error: "invalid_grant" }, { status: 400 });
			const who = {
				sub: "g1",
				email: "owner@example.com",
				aud: form.get("client_id"),
			};
			return Response.json({
				id_token: `x.${Buffer.from(JSON.stringify(who)).toString("base64url")}.x`,
				access_token: "access",
				refresh_token: `refresh-${++this.#n}`,
				scope: `openid email${this.drive ? " https://www.googleapis.com/auth/drive.file" : ""}`,
			});
		}
		if (path === "/revoke") {
			this.revoked.add(
				new URLSearchParams(await request.text()).get("token") ?? "",
			);
			return Response.json({});
		}
		if (path.startsWith("/put/")) return this.#put(request, path.slice(5));
		if (request.headers.get("Authorization") !== "Bearer access")
			return Response.json({}, { status: 401 });
		if (request.method === "POST") {
			const { name, parents, appProperties } = (await request.json()) as {
				name: string;
				parents?: string[];
				appProperties?: Record<string, string>;
			};
			const parent = parents?.[0];
			if (parent && !this.files.has(parent))
				return Response.json({}, { status: 404 });
			const id = `file-${++this.#n}`;
			const origin = request.headers.get("Origin") ?? "";
			const size = Number(request.headers.get("X-Upload-Content-Length"));
			const kept = { name, parent, appProperties, origin, size };
			if (path === "/files") {
				this.files.set(id, kept);
				return Response.json({ id });
			}
			this.#waiting.set(id, kept);
			return new Response(null, {
				headers: { Location: `${this.base}/put/${id}` },
			});
		}
		const file = this.files.get(path.slice("/files/".length));
		return file
			? Response.json({ appProperties: file.appProperties })
			: Response.json({}, { status: 404 });
	}

	#waiting = new Map<string, Kept>();
	/** The sender's browser delivers the file, from the site that was named and no other. */
	async #put(request: Request, id: string) {
		const file = this.#waiting.get(id);
		const headers = {
			"Access-Control-Allow-Origin": file?.origin ?? "",
			"Access-Control-Allow-Methods": "PUT",
			"Access-Control-Allow-Headers": "Content-Type",
		};
		if (request.method === "OPTIONS") return new Response(null, { headers });
		const body = new Uint8Array(await request.arrayBuffer());
		if (!file || body.length !== file.size)
			return new Response(null, { status: 400, headers });
		const kept = { ...file, body };
		this.files.set(id, kept);
		this.onFile?.(kept);
		return Response.json({ id }, { headers });
	}
}
