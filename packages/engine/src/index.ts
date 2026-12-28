import type { Ops } from "./ops.ts";
import { EngineError } from "./table.ts";
import type { Reply, Request } from "./worker.ts";

export type { How, Pair } from "./join.ts";
export type { FileInfo, JoinInfo, TableInfo } from "./ops.ts";
export type { Format } from "./write.ts";
export { EngineError };
export type Engine = Ops & { close(): void };

/** Starts the engine in a Web Worker, so the page stays smooth while it works. */
export function createEngine(): Engine {
	const worker = new Worker(new URL("./worker.ts", import.meta.url), {
		type: "module",
	});
	const waiting = new Map<
		number,
		{ resolve: (value: never) => void; reject: (error: Error) => void }
	>();
	let last = 0;

	worker.onmessage = ({ data }: MessageEvent<Reply>) => {
		const call = waiting.get(data.id);
		waiting.delete(data.id);
		if ("error" in data)
			call?.reject(new EngineError(data.error.code, data.error.message));
		else call?.resolve(data.result as never);
	};
	worker.onerror = () => {
		for (const { reject } of waiting.values())
			reject(
				new EngineError(
					"crashed",
					"This browser couldn’t finish the job. Reload the page and try a smaller file.",
				),
			);
		waiting.clear();
	};

	const call =
		(op: Request["op"]) =>
		(...args: unknown[]) =>
			new Promise<never>((resolve, reject) => {
				const id = ++last;
				waiting.set(id, { resolve, reject });
				worker.postMessage({ id, op, args } satisfies Request);
			});
	return {
		read: call("read"),
		match: call("match"),
		join: call("join"),
		write: call("write"),
		drop: call("drop"),
		close: () => worker.terminate(),
	};
}
