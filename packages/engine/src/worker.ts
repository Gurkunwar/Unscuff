import type { Ops } from "./ops.ts";

/**
 * The engine lives in a file of its own. When a big library borrows a helper from this one, the browser
 * may run this file a second time, and the open tables must survive that.
 */
const engine = import("./ops.ts");
// Almost every download is an Excel file, so its library loads ahead. From then on a tool works without
// internet, which the privacy page promises. If this fails, the tool loads it again when it needs it.
engine.then(() => import("xlsx")).catch(() => {});

export interface Request {
	id: number;
	op: keyof Ops;
	args: unknown[];
}
export type Reply =
	| { id: number; result: unknown }
	| { id: number; error: { code: string; message: string } };

self.onmessage = async ({ data }: MessageEvent<Request>) => {
	const { id, op, args } = data;
	const { ops, EngineError } = await engine;
	let reply: Reply;
	try {
		const run = ops[op] as (...args: unknown[]) => Promise<unknown>;
		reply = { id, result: await run(...args) };
	} catch (error) {
		reply = {
			id,
			error:
				error instanceof EngineError
					? { code: error.code, message: error.message }
					: {
							code: "failed",
							message: "Something went wrong with this file. Try it again.",
						},
		};
		if (!(error instanceof EngineError)) console.error(error);
	}
	self.postMessage(reply);
};
