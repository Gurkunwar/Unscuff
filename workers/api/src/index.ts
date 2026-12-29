/**
 * The API behind the checked upload link. It keeps links, rules and results.
 * It never receives a file: the sender's browser gets an address from Google and sends it there.
 */
import { type Env, Refuse } from "./env.ts";
import {
	accessToken,
	arrived,
	consentUrl,
	exchange,
	makeFolder,
	openUpload,
	revoke,
} from "./google.ts";
import { bodyOf, FAULTS, line, rulesOf, TYPES, whole } from "./input.ts";
import { random, same, seal, sha256, sign, unseal } from "./secrets.ts";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const PAGE = "/tools/collect-files/";

interface User {
	id: string;
	email: string;
	/** The encrypted key to their Drive, if it is connected. */
	token: string | null;
}
interface Link {
	id: string;
	user_id: string;
	title: string;
	owner_name: string;
	message: string;
	rules: string;
	password: string | null;
	folder: string;
	max_mb: number;
	max_files: number;
	expires: number | null;
	closed: number;
	created: number;
	accepted: number;
	rejected: number;
}

const json = (body: unknown, status = 200) =>
	Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

const cookies = (request: Request) =>
	Object.fromEntries(
		(request.headers.get("Cookie") ?? "")
			.split(/;\s*/)
			.map((pair) => pair.split(/=(.*)/s).slice(0, 2)),
	) as Record<string, string | undefined>;
/** Scripts can't read it, and other sites can't send it along. */
const cookie = (
	request: Request,
	name: string,
	value: string,
	seconds: number,
) =>
	`${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}${request.url.startsWith("https:") ? "; Secure" : ""}`;

/** Counts tries and says stop after too many. With `add` 0 it only looks. */
async function limit(env: Env, key: string, max: number, ms: number, add = 1) {
	const now = Date.now();
	const row = await env.DB.prepare(
		`INSERT INTO hits (key, n, until) VALUES (?1, ?4, ?2)
		 ON CONFLICT (key) DO UPDATE SET
		   n = CASE WHEN until < ?3 THEN ?4 ELSE n + ?4 END,
		   until = CASE WHEN until < ?3 THEN ?2 ELSE until END
		 RETURNING n`,
	)
		.bind(key, now + ms, now, add)
		.first<{ n: number }>();
	if ((row?.n ?? 0) + (add ? 0 : 1) > max)
		throw new Refuse(
			429,
			"too_many",
			"Too many tries. Wait a while and try again.",
		);
}
/** Tells visitors apart for counting, without keeping their address. */
const visitor = (env: Env, request: Request) =>
	sign(env.KEY, `ip:${request.headers.get("CF-Connecting-IP") ?? "local"}`);

async function userOf(env: Env, request: Request) {
	const { sid } = cookies(request);
	const user =
		sid &&
		(await env.DB.prepare(
			`SELECT users.id, email, token FROM sessions
			 JOIN users ON users.id = sessions.user_id
			 LEFT JOIN drive_connections ON drive_connections.user_id = users.id
			 WHERE sessions.id = ? AND expires > ?`,
		)
			.bind(await sha256(sid), Date.now())
			.first<User>());
	if (!user) throw new Refuse(401, "signed_out", "Connect Google Drive first.");
	return user;
}
/** A working key to someone's Drive. */
async function driveOf(env: Env, user: string, token: string | null) {
	if (!token)
		throw new Refuse(
			409,
			"drive_gone",
			"The Google Drive behind this link is no longer connected.",
		);
	return accessToken(env, await unseal(env.KEY, user, token));
}

const LINKS = `SELECT upload_links.*,
	(SELECT count(*) FROM submissions WHERE link_id = upload_links.id AND status = 'accepted') AS accepted,
	(SELECT count(*) FROM submissions WHERE link_id = upload_links.id AND status = 'rejected') AS rejected
	FROM upload_links`;

/** Why a link takes no more files, or null when it does. */
const shut = (link: Link) =>
	link.closed
		? "closed"
		: link.expires && link.expires < Date.now()
			? "expired"
			: link.accepted >= link.max_files
				? "full"
				: null;

/** A link that is open, for someone who has its password. */
async function openLink(
	env: Env,
	request: Request,
	id: string,
	password: string,
) {
	const link = await linkOf(env, id);
	const why = shut(link);
	if (why) throw new Refuse(410, why, "This link doesn’t take files any more.");
	if (link.password) {
		// Only wrong passwords count. After too many, even the right one has to wait.
		const mine = `pw:${id}:${await visitor(env, request)}`;
		await limit(env, mine, 10, HOUR / 4, 0);
		await limit(env, `pw:${id}`, 200, HOUR, 0);
		if (!same(await sign(env.KEY, `${id}:${password}`), link.password)) {
			await limit(env, mine, 10, HOUR / 4);
			await limit(env, `pw:${id}`, 200, HOUR);
			throw new Refuse(403, "wrong_password", "That password isn’t right.");
		}
	}
	return link;
}
async function linkOf(env: Env, id: string) {
	const link = await env.DB.prepare(`${LINKS} WHERE id = ?`)
		.bind(id)
		.first<Link>();
	if (!link)
		throw new Refuse(
			404,
			"no_link",
			"This link doesn’t exist. Check that you copied all of it.",
		);
	return link;
}

/** What the sender's page needs to know. */
const forSender = (link: Link) => ({
	title: link.title,
	owner: link.owner_name,
	message: link.message,
	rules: JSON.parse(link.rules),
	max_mb: link.max_mb,
	types: Object.keys(TYPES),
});
const forOwner = ({ user_id, folder, rules, password, ...link }: Link) => ({
	...link,
	password: password !== null,
	columns: JSON.parse(rules).columns.length,
	folder: `https://drive.google.com/drive/folders/${folder}`,
	shut: shut({ ...link, user_id, folder, rules, password }),
});

type Handler = (
	request: Request,
	env: Env,
	id: string,
	part: string,
) => Promise<Response>;

const routes: [method: string, path: RegExp, handler: Handler][] = [
	[
		"GET",
		/^\/auth\/google$/,
		async (request, env) => {
			const state = random();
			const verifier = random(32);
			const back = new URL("/auth/callback", request.url).href;
			return new Response(null, {
				status: 302,
				headers: {
					Location: consentUrl(env, back, state, await sha256(verifier)),
					"Set-Cookie": cookie(request, "oauth", `${state}.${verifier}`, 600),
				},
			});
		},
	],
	[
		"GET",
		/^\/auth\/callback$/,
		async (request, env) => {
			const url = new URL(request.url);
			const [state, verifier] = (cookies(request).oauth ?? "").split(".");
			const home = (problem: string, session?: string) => {
				const headers = new Headers({
					Location: `${env.SITE}${PAGE}${problem && `#${problem}`}`,
				});
				headers.append("Set-Cookie", cookie(request, "oauth", "", 0));
				if (session)
					headers.append(
						"Set-Cookie",
						cookie(request, "sid", session, (30 * DAY) / 1000),
					);
				return new Response(null, { status: 302, headers });
			};
			const code = url.searchParams.get("code");
			if (!code || !state || url.searchParams.get("state") !== state)
				return home("not-connected");
			const back = new URL("/auth/callback", request.url).href;
			const who = await exchange(env, code, back, verifier);
			if (!who?.refresh) return home("not-connected");
			if (!who.drive) {
				await revoke(env, who.refresh);
				return home("no-drive");
			}
			const now = Date.now();
			const user = await env.DB.prepare(
				`INSERT INTO users (id, google_id, email, created) VALUES (?, ?, ?, ?)
				 ON CONFLICT (google_id) DO UPDATE SET email = excluded.email RETURNING id`,
			)
				.bind(random(), who.id, who.email, now)
				.first<{ id: string }>();
			if (!user) return home("not-connected");
			await env.DB.prepare(
				`INSERT INTO drive_connections (user_id, token, created) VALUES (?, ?, ?)
				 ON CONFLICT (user_id) DO UPDATE SET token = excluded.token, created = excluded.created`,
			)
				.bind(user.id, await seal(env.KEY, user.id, who.refresh), now)
				.run();
			const session = random(32);
			await env.DB.prepare(
				"INSERT INTO sessions (id, user_id, expires) VALUES (?, ?, ?)",
			)
				.bind(await sha256(session), user.id, now + 30 * DAY)
				.run();
			return home("", session);
		},
	],
	[
		"GET",
		/^\/me$/,
		async (request, env) => {
			const user = await userOf(env, request);
			const { results } = await env.DB.prepare(
				`${LINKS} WHERE user_id = ? ORDER BY created DESC LIMIT 100`,
			)
				.bind(user.id)
				.all<Link>();
			return json({
				email: user.email,
				connected: user.token !== null,
				links: results.map(forOwner),
			});
		},
	],
	[
		"POST",
		/^\/auth\/logout$/,
		async (request, env) => {
			await env.DB.prepare("DELETE FROM sessions WHERE id = ?")
				.bind(await sha256(cookies(request).sid ?? ""))
				.run();
			const reply = json({});
			reply.headers.append("Set-Cookie", cookie(request, "sid", "", 0));
			return reply;
		},
	],
	[
		// Disconnect: Google forgets the key, we delete it, and every link closes.
		"DELETE",
		/^\/drive$/,
		async (request, env) => {
			const user = await userOf(env, request);
			if (user.token)
				await revoke(env, await unseal(env.KEY, user.id, user.token));
			for (const sql of [
				"DELETE FROM drive_connections WHERE user_id = ?",
				"UPDATE upload_links SET closed = 1 WHERE user_id = ?",
				"DELETE FROM sessions WHERE user_id = ?",
			])
				await env.DB.prepare(sql).bind(user.id).run();
			const reply = json({});
			reply.headers.append("Set-Cookie", cookie(request, "sid", "", 0));
			return reply;
		},
	],
	[
		"POST",
		/^\/links$/,
		async (request, env) => {
			const user = await userOf(env, request);
			await limit(env, `links:${user.id}`, 30, DAY);
			const body = await bodyOf(request);
			const title = line(body, "title", 100, true);
			const owner = line(body, "owner", 100, true);
			const message = line(body, "message", 500);
			const password = line(body, "password", 100);
			const rules = rulesOf(body);
			const days = whole(body, "days", 0, 365);
			const files = whole(body, "max_files", 1, 1000);
			const id = random();
			const now = Date.now();
			const access = await driveOf(env, user.id, user.token);
			const folder = await makeFolder(env, access, `Unscuff - ${title}`);
			await env.DB.prepare(
				`INSERT INTO upload_links
				 (id, user_id, title, owner_name, message, rules, password, folder, max_mb, max_files, expires, created)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			)
				.bind(
					id,
					user.id,
					title,
					owner,
					message,
					JSON.stringify(rules),
					password ? await sign(env.KEY, `${id}:${password}`) : null,
					folder,
					50,
					files,
					days ? now + days * DAY : null,
					now,
				)
				.run();
			return json(forOwner(await linkOf(env, id)), 201);
		},
	],
	[
		"POST",
		/^\/links\/([\w-]+)\/(close|open)$/,
		async (request, env, id, part) => {
			const user = await userOf(env, request);
			await env.DB.prepare(
				"UPDATE upload_links SET closed = ? WHERE id = ? AND user_id = ?",
			)
				.bind(part === "close" ? 1 : 0, id, user.id)
				.run();
			const link = await linkOf(env, id);
			if (link.user_id !== user.id)
				throw new Refuse(404, "no_link", "This link doesn’t exist.");
			return json(forOwner(link));
		},
	],
	[
		"GET",
		/^\/links\/([\w-]+)\/submissions$/,
		async (request, env, id) => {
			const user = await userOf(env, request);
			const { results } = await env.DB.prepare(
				`SELECT submissions.id, status, sender, file_name, size, faults, submissions.created
				 FROM submissions JOIN upload_links ON upload_links.id = link_id
				 WHERE link_id = ? AND user_id = ? ORDER BY submissions.created DESC LIMIT 200`,
			)
				.bind(id, user.id)
				.all<{ faults: string }>();
			return json(
				results.map((row) => ({ ...row, faults: JSON.parse(row.faults) })),
			);
		},
	],
	[
		// The sender opens the link. With a password, only its title shows until that is right.
		"POST",
		/^\/send\/([\w-]+)$/,
		async (request, env, id) => {
			const password = line(await bodyOf(request), "password", 100);
			const link = await linkOf(env, id);
			if (link.password && !password && !shut(link))
				return json({
					title: link.title,
					owner: link.owner_name,
					locked: true,
				});
			return json(forSender(await openLink(env, request, id, password)));
		},
	],
	[
		// A file didn't pass. Only the names of the rules are kept.
		"POST",
		/^\/send\/([\w-]+)\/rejected$/,
		async (request, env, id) => {
			const body = await bodyOf(request);
			const link = await openLink(
				env,
				request,
				id,
				line(body, "password", 100),
			);
			await limit(env, `no:${id}:${await visitor(env, request)}`, 60, HOUR);
			await limit(env, `no:${id}`, 500, HOUR);
			const faults = Array.isArray(body.faults) ? body.faults : [];
			await env.DB.prepare(
				`INSERT INTO submissions (id, link_id, status, sender, file_name, size, faults, created)
				 VALUES (?, ?, 'rejected', '', '', 0, ?, ?)`,
			)
				.bind(
					random(),
					link.id,
					JSON.stringify(FAULTS.filter((fault) => faults.includes(fault))),
					Date.now(),
				)
				.run();
			return json({});
		},
	],
	[
		"POST",
		/^\/send\/([\w-]+)\/uploads$/,
		async (request, env, id) => {
			const body = await bodyOf(request);
			const link = await openLink(
				env,
				request,
				id,
				line(body, "password", 100),
			);
			await limit(env, `up:${id}:${await visitor(env, request)}`, 20, HOUR);
			await limit(env, `up:${id}`, 200, HOUR);
			const sender = line(body, "sender", 80, true);
			const name = line(body, "name", 200, true).replace(/[\\/]/g, "-");
			const type = TYPES[name.split(".").pop()?.toLowerCase() ?? ""];
			if (!type)
				throw new Refuse(
					400,
					"wrong_type",
					"This link takes Excel and CSV files only.",
				);
			const size = whole(body, "size", 1, link.max_mb * 1_048_576);
			const row = await env.DB.prepare(
				"SELECT token FROM drive_connections WHERE user_id = ?",
			)
				.bind(link.user_id)
				.first<{ token: string }>();
			const access = await driveOf(env, link.user_id, row?.token ?? null);
			const submission = random();
			const file = {
				name: `${sender} - ${name}`,
				type,
				size,
				submission,
				folder: link.folder,
			};
			let url = await openUpload(env, access, file);
			if (!url) {
				// The owner deleted the folder, so make a new one.
				const folder = await makeFolder(env, access, `Unscuff - ${link.title}`);
				await env.DB.prepare("UPDATE upload_links SET folder = ? WHERE id = ?")
					.bind(folder, id)
					.run();
				url = await openUpload(env, access, { ...file, folder });
			}
			if (!url)
				throw new Refuse(502, "drive_busy", "Google Drive didn’t answer.");
			// ponytail: files sent at the same moment can pass max_files by a few; count started ones if that matters
			await env.DB.prepare(
				`INSERT INTO submissions (id, link_id, status, sender, file_name, size, faults, created)
				 VALUES (?, ?, 'started', ?, ?, ?, '[]', ?)`,
			)
				.bind(submission, id, sender, name, size, Date.now())
				.run();
			return json({ id: submission, url }, 201);
		},
	],
	[
		// The browser says the file is in. We ask Google before we believe it.
		"POST",
		/^\/send\/([\w-]+)\/uploads\/([\w-]+)$/,
		async (request, env, id, submission) => {
			const file = line(await bodyOf(request), "file", 200, true);
			await limit(env, `done:${id}:${await visitor(env, request)}`, 60, HOUR);
			const row = await env.DB.prepare(
				`SELECT upload_links.user_id, token FROM submissions
				 JOIN upload_links ON upload_links.id = link_id
				 LEFT JOIN drive_connections ON drive_connections.user_id = upload_links.user_id
				 WHERE submissions.id = ? AND link_id = ?`,
			)
				.bind(submission, id)
				.first<{ user_id: string; token: string | null }>();
			if (!row)
				throw new Refuse(404, "no_upload", "We don’t know this upload.");
			const access = await driveOf(env, row.user_id, row.token);
			if (!(await arrived(env, access, file, submission)))
				throw new Refuse(409, "not_there", "The file isn’t in the Drive yet.");
			await env.DB.prepare(
				"UPDATE submissions SET status = 'accepted' WHERE id = ?",
			)
				.bind(submission)
				.run();
			return json({});
		},
	],
];

async function answer(request: Request, env: Env): Promise<Response> {
	const { pathname } = new URL(request.url);
	const route = routes.find(
		([method, path]) => method === request.method && path.test(pathname),
	);
	if (!route) return json({ error: { code: "not_found", message: "" } }, 404);
	try {
		// Only our own pages may change something, whatever cookies come along.
		if (request.method !== "GET" && request.headers.get("Origin") !== env.SITE)
			throw new Refuse(
				403,
				"wrong_site",
				"This request came from another site.",
			);
		const [, id = "", part = ""] = route[1].exec(pathname) ?? [];
		return await route[2](request, env, id, part);
	} catch (error) {
		if (error instanceof Refuse)
			return json(
				{ error: { code: error.code, message: error.message } },
				error.status,
			);
		// The message could hold an address or a token, so only the kind of error is logged.
		console.error(pathname.split("/")[1], error instanceof Error && error.name);
		return json(
			{
				error: {
					code: "broken",
					message: "Something went wrong on our side. Try again in a minute.",
				},
			},
			500,
		);
	}
}

export default {
	async fetch(request: Request, env: Env): Promise<Response> {
		const reply =
			request.method === "OPTIONS"
				? new Response(null, { status: 204 })
				: await answer(request, env);
		const { headers } = reply;
		headers.set("Vary", "Origin");
		if (request.headers.get("Origin") === env.SITE) {
			headers.set("Access-Control-Allow-Origin", env.SITE);
			headers.set("Access-Control-Allow-Credentials", "true");
			headers.set("Access-Control-Allow-Methods", "GET, POST, DELETE");
			headers.set("Access-Control-Allow-Headers", "Content-Type");
			headers.set("Access-Control-Max-Age", "86400");
		}
		return reply;
	},
	/** Every night: throw out what has run its time. */
	async scheduled(_: unknown, env: Env) {
		const now = Date.now();
		await env.DB.prepare("DELETE FROM hits WHERE until < ?").bind(now).run();
		await env.DB.prepare("DELETE FROM sessions WHERE expires < ?")
			.bind(now)
			.run();
	},
};
