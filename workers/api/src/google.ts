/** Everything we ask of Google: who you are, and a place in your Drive for one file at a time. */
import { type Env, Refuse } from "./env.ts";
import { fromText } from "./secrets.ts";

/** Only files and folders this app makes. Never the rest of the Drive. */
const DRIVE = "https://www.googleapis.com/auth/drive.file";
const FOLDER = "application/vnd.google-apps.folder";

const at = ({ GOOGLE }: Env) =>
	GOOGLE
		? {
				consent: `${GOOGLE}/consent`,
				token: `${GOOGLE}/token`,
				revoke: `${GOOGLE}/revoke`,
				files: `${GOOGLE}/files`,
				upload: `${GOOGLE}/upload`,
			}
		: {
				consent: "https://accounts.google.com/o/oauth2/v2/auth",
				token: "https://oauth2.googleapis.com/token",
				revoke: "https://oauth2.googleapis.com/revoke",
				files: "https://www.googleapis.com/drive/v3/files",
				upload: "https://www.googleapis.com/upload/drive/v3/files",
			};

export function consentUrl(
	env: Env,
	back: string,
	state: string,
	challenge: string,
) {
	const url = new URL(at(env).consent);
	url.search = new URLSearchParams({
		client_id: env.GOOGLE_CLIENT_ID,
		redirect_uri: back,
		response_type: "code",
		scope: `openid email ${DRIVE}`,
		// Together these make Google send a refresh token, which works while the owner is away.
		access_type: "offline",
		prompt: "consent",
		state,
		code_challenge: challenge,
		code_challenge_method: "S256",
	}).toString();
	return url.href;
}

const post = (env: Env, body: Record<string, string>) =>
	fetch(at(env).token, {
		method: "POST",
		body: new URLSearchParams({
			client_id: env.GOOGLE_CLIENT_ID,
			client_secret: env.GOOGLE_CLIENT_SECRET,
			...body,
		}),
	});

/** Swaps the code from the consent screen for the person and the key to their Drive. */
export async function exchange(
	env: Env,
	code: string,
	back: string,
	verifier: string,
) {
	const reply = await post(env, {
		grant_type: "authorization_code",
		code,
		redirect_uri: back,
		code_verifier: verifier,
	});
	if (!reply.ok) return null;
	const body = (await reply.json()) as Record<string, string>;
	// It came straight from Google over HTTPS, so the signature needs no check.
	const who = JSON.parse(
		new TextDecoder().decode(fromText(body.id_token.split(".")[1])),
	);
	if (who.aud !== env.GOOGLE_CLIENT_ID) return null;
	return {
		id: String(who.sub),
		email: String(who.email),
		refresh: body.refresh_token,
		access: body.access_token,
		/** People can untick this on Google's screen. */
		drive: (body.scope ?? "").split(" ").includes(DRIVE),
	};
}

const gone = () =>
	new Refuse(
		409,
		"drive_gone",
		"The Google Drive behind this link is no longer connected. Tell the person who sent you the link.",
	);
const busy = () =>
	new Refuse(
		502,
		"drive_busy",
		"Google Drive didn’t answer. Try again in a minute.",
	);

/** A key to the Drive that works for an hour. */
export async function accessToken(env: Env, refresh: string) {
	const reply = await post(env, {
		grant_type: "refresh_token",
		refresh_token: refresh,
	});
	const body = (await reply.json().catch(() => ({}))) as Record<string, string>;
	if (reply.ok) return body.access_token;
	throw body.error === "invalid_grant" ? gone() : busy();
}
/** Hands the key back, so it stops working at Google too. */
export const revoke = (env: Env, refresh: string) =>
	fetch(at(env).revoke, {
		method: "POST",
		body: new URLSearchParams({ token: refresh }),
	}).catch(() => null);

export async function makeFolder(env: Env, access: string, name: string) {
	const reply = await fetch(`${at(env).files}?fields=id`, {
		method: "POST",
		headers: {
			Authorization: `Bearer ${access}`,
			"Content-Type": "application/json",
		},
		body: JSON.stringify({ name, mimeType: FOLDER }),
	});
	if (!reply.ok) throw busy();
	return ((await reply.json()) as { id: string }).id;
}

/**
 * Opens an address that takes this one file and nothing else. The sender's browser puts the file
 * there itself, so it never passes through us. Null when the folder is gone.
 */
export async function openUpload(
	env: Env,
	access: string,
	file: {
		name: string;
		type: string;
		size: number;
		folder: string;
		submission: string;
	},
) {
	const reply = await fetch(
		`${at(env).upload}?uploadType=resumable&fields=id`,
		{
			method: "POST",
			headers: {
				Authorization: `Bearer ${access}`,
				"Content-Type": "application/json",
				"X-Upload-Content-Type": file.type,
				"X-Upload-Content-Length": String(file.size),
				// Google lets only the site named here use the address from a browser.
				Origin: env.SITE,
			},
			body: JSON.stringify({
				name: file.name,
				parents: [file.folder],
				appProperties: { submission: file.submission },
			}),
		},
	);
	if (reply.status === 404) return null;
	const url = reply.headers.get("Location");
	if (!reply.ok || !url) throw busy();
	return url;
}

/** Whether a file that a browser says it sent is really in the Drive, for this submission. */
export async function arrived(
	env: Env,
	access: string,
	file: string,
	submission: string,
) {
	const reply = await fetch(
		`${at(env).files}/${encodeURIComponent(file)}?fields=id,appProperties`,
		{ headers: { Authorization: `Bearer ${access}` } },
	);
	if (!reply.ok) return false;
	const body = (await reply.json()) as {
		appProperties?: { submission?: string };
	};
	return body.appProperties?.submission === submission;
}
