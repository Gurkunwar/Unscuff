import { EngineError } from "@unscuff/engine";

/** Where the API of the upload link runs. Empty until it is online. */
export const API: string =
	import.meta.env.PUBLIC_API ??
	(import.meta.env.DEV ? "http://localhost:8787" : "");

/** Asks the API. What goes wrong comes back as a sentence for the person. */
export async function api<T>(
	method: "GET" | "POST" | "DELETE",
	path: string,
	body?: unknown,
): Promise<T> {
	const reply = await fetch(API + path, {
		method,
		credentials: "include",
		body: body === undefined ? undefined : JSON.stringify(body),
	}).catch(() => null);
	const answer = await reply?.json().catch(() => null);
	if (reply?.ok) return answer;
	throw new EngineError(
		answer?.error?.code ?? "offline",
		answer?.error?.message ||
			"We couldn’t reach Unscuff. Check your connection and try again.",
	);
}
