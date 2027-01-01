import assert from "node:assert/strict";
import { test } from "node:test";
import { drop, outline, reach } from "./ink.ts";

// The same "random" paper every time.
const seeded = () => {
	let s = 1;
	return () => {
		s = (s * 16807) % 2147483647;
		return s / 2147483647;
	};
};

/** Size of the wet area, holes taken off. */
const area = (path) =>
	path
		.split("Z")
		.filter(Boolean)
		.reduce((sum, loop) => {
			const p = [...loop.matchAll(/(-?[\d.]+) (-?[\d.]+)(?=Q|$)/g)].map((m) => [
				+m[1],
				+m[2],
			]);
			return (
				sum +
				p.reduce((s, [x, y], i) => {
					const [a, b] = p[(i + 1) % p.length];
					return s + (x * b - a * y) / 2;
				}, 0)
			);
		}, 0);

test("ink starts at the button, only ever grows and ends on every corner", () => {
	const ink = drop(1180, 32, 1280, 900, seeded());
	const sizes = Array.from({ length: 21 }, (_, i) =>
		Math.abs(area(outline(ink, reach(i / 20)))),
	);
	assert.ok(sizes[1] > 0 && sizes[1] < 0.05 * 1280 * 900, `${sizes[1]}`);
	for (let i = 1; i < sizes.length; i++) assert.ok(sizes[i] > sizes[i - 1]);
	assert.ok(sizes[20] >= 1280 * 900);
	assert.equal(outline(ink, 0).includes("NaN"), false);
});

test("ink runs fast first, then slows down", () => {
	assert.equal(reach(0), 0);
	assert.equal(reach(1), 1);
	assert.ok(reach(0.5) > 0.6);
});
