/** Random addresses, keyed hashes and encryption, all from one secret key. */
const utf8 = new TextEncoder();
const toText = (bytes: Uint8Array) =>
	btoa(String.fromCharCode(...bytes))
		.replaceAll("+", "-")
		.replaceAll("/", "_")
		.replaceAll("=", "");
export const fromText = (text: string) =>
	Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (c) =>
		c.charCodeAt(0),
	);

/** Text nobody can guess. 16 bytes is 128 bits. */
export const random = (bytes = 16) =>
	toText(crypto.getRandomValues(new Uint8Array(bytes)));

export const sha256 = async (text: string) =>
	toText(
		new Uint8Array(await crypto.subtle.digest("SHA-256", utf8.encode(text))),
	);

const keyFor = async (secret: string, use: string) =>
	crypto.subtle.digest("SHA-256", utf8.encode(`${use}:${secret}`));

/**
 * A hash that nobody can check guesses against without our key.
 * ponytail: fast on purpose, since the free plan gives a request 10 ms; use a slow hash if we ever
 * keep account passwords (these only guard a link, and guesses are counted).
 */
export async function sign(secret: string, text: string) {
	const key = await crypto.subtle.importKey(
		"raw",
		await keyFor(secret, "sign"),
		{ name: "HMAC", hash: "SHA-256" },
		false,
		["sign"],
	);
	return toText(
		new Uint8Array(await crypto.subtle.sign("HMAC", key, utf8.encode(text))),
	);
}

/** Compares without giving away how much was right. */
export function same(a: string, b: string) {
	let different = a.length ^ b.length;
	for (let i = 0; i < a.length; i++)
		different |= a.charCodeAt(i) ^ b.charCodeAt(i % (b.length || 1));
	return different === 0;
}

const lock = async (secret: string) =>
	crypto.subtle.importKey(
		"raw",
		await keyFor(secret, "seal"),
		"AES-GCM",
		false,
		["encrypt", "decrypt"],
	);
/** Encrypts text for one owner; it can’t be opened for another. */
export async function seal(secret: string, owner: string, text: string) {
	const iv = crypto.getRandomValues(new Uint8Array(12));
	const data = await crypto.subtle.encrypt(
		{ name: "AES-GCM", iv, additionalData: utf8.encode(owner) },
		await lock(secret),
		utf8.encode(text),
	);
	return `${toText(iv)}.${toText(new Uint8Array(data))}`;
}
export async function unseal(secret: string, owner: string, sealed: string) {
	const [iv, data] = sealed.split(".").map(fromText);
	return new TextDecoder().decode(
		await crypto.subtle.decrypt(
			{ name: "AES-GCM", iv, additionalData: utf8.encode(owner) },
			await lock(secret),
			data,
		),
	);
}
