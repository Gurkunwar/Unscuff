/** The part of Cloudflare's D1 that we use. */
export interface Statement {
	bind(...values: unknown[]): Statement;
	first<T>(): Promise<T | null>;
	all<T>(): Promise<{ results: T[] }>;
	run(): Promise<unknown>;
}
export interface Env {
	DB: { prepare(sql: string): Statement };
	/** Where the site runs, such as https://unscuff.example. Only it may call this API. */
	SITE: string;
	/** A long random secret. Changing it signs everyone out and disconnects every Drive. */
	KEY: string;
	GOOGLE_CLIENT_ID: string;
	GOOGLE_CLIENT_SECRET: string;
	/** Tests and local runs only: the address of a pretend Google. */
	GOOGLE?: string;
}

/** An answer that says no, in words the person can act on. */
export class Refuse extends Error {
	status: number;
	code: string;
	constructor(status: number, code: string, message: string) {
		super(message);
		this.status = status;
		this.code = code;
	}
}
