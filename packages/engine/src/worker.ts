import { ops } from "./ops.ts";
import { EngineError } from "./table.ts";

export interface Request {
	id: number;
	op: keyof typeof ops;
	args: unknown[];
}
export type Reply =
	| { id: number; result: unknown }
	| { id: number; error: { code: string; message: string } };

self.onmessage = async ({ data }: MessageEvent<Request>) => {
	const { id, op, args } = data;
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
