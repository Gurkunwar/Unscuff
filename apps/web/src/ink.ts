/**
 * How ink soaks through paper: when it reaches each spot, and the outline of its edge at any moment.
 * Pure maths, so it can be tested. theme.ts puts it on the screen.
 */
export type Ink = {
	cols: number;
	rows: number;
	cell: number;
	/** When the ink reaches each grid point: 0 where it lands, 1 at the last spot on the screen. */
	time: Float32Array;
};

const smooth = (t: number) => t * t * (3 - 2 * t);

/** Soft random hills between 0 and 1, `size` pixels apart. */
function hills(size: number, random: () => number) {
	const values = Float32Array.from({ length: 4096 }, random);
	const at = (i: number, j: number) => values[(i * 57 + j * 131) & 4095];
	return (x: number, y: number) => {
		const i = Math.floor(x / size);
		const j = Math.floor(y / size);
		const u = smooth(x / size - i);
		const v = smooth(y / size - j);
		return (
			(at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) +
			(at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v
		);
	};
}

/** Ink dropped at x, y on paper whose fibres pull it along faster in some places than in others. */
export function drop(
	x: number,
	y: number,
	width: number,
	height: number,
	random = Math.random,
): Ink {
	const cell = Math.max(9, Math.sqrt((width * height) / 14_000));
	const cols = Math.ceil(width / cell) + 3;
	const rows = Math.ceil(height / cell) + 3;
	const time = new Float32Array(cols * rows);
	const wide = hills(260, random);
	const mid = hills(74, random);
	const fine = hills(24, random);
	// A few drops land ahead of the edge and are swallowed by it.
	const drops = Array.from({ length: 9 }, () => {
		const far = 90 + random() * Math.min(520, width / 2);
		const turn = random() * 2 * Math.PI;
		return {
			x: x + Math.cos(turn) * far,
			y: y + Math.sin(turn) * far,
			start: far * (0.6 + random() * 0.25),
		};
	});
	let first = Number.POSITIVE_INFINITY;
	let last = 0;
	for (let j = 1; j < rows - 1; j++)
		for (let i = 1; i < cols - 1; i++) {
			const px = (i - 1) * cell;
			const py = (j - 1) * cell;
			// The fibres bend the edge as a whole, then roughen it by the same few pixels everywhere.
			const pull = 0.75 + 0.5 * wide(px, py);
			const rough = 84 * mid(px, py) + 26 * fine(px, py);
			let t = Math.hypot(px - x, py - y) * pull + rough;
			for (const d of drops)
				t = Math.min(t, d.start + Math.hypot(px - d.x, py - d.y) * 2.4 + rough);
			time[j * cols + i] = t;
			first = Math.min(first, t);
			last = Math.max(last, t);
		}
	for (let j = 0; j < rows; j++)
		for (let i = 0; i < cols; i++) {
			const k = j * cols + i;
			// The rim outside the screen stays dry, which closes every outline.
			const rim = i === 0 || j === 0 || i === cols - 1 || j === rows - 1;
			time[k] = rim ? 9 : (time[k] - first) / (last - first);
		}
	return { cols, rows, cell, time };
}

/** How far the ink has come, from 0 to 1: a quick start, then slower as the paper drinks it (Bosanquet, Washburn). */
export function reach(t: number) {
	const pull = 9;
	const way = (s: number) => s - (1 - Math.exp(-pull * s)) / pull;
	return Math.sqrt(way(Math.min(Math.max(t, 0), 1)) / way(1));
}

/** The wet area at `level` as SVG path data (marching squares, rounded off). */
export function outline({ cols, rows, cell, time }: Ink, level: number) {
	const next = new Map<number, number>();
	const wet = (k: number) => time[k] <= level;
	for (let j = 0; j < rows - 1; j++)
		for (let i = 0; i < cols - 1; i++) {
			const k = j * cols + i;
			const [a, b, c, d] = [
				wet(k),
				wet(k + 1),
				wet(k + cols + 1),
				wet(k + cols),
			];
			if (a === b && b === c && c === d) continue;
			// Each side of the square that the edge crosses has its own number.
			const top = 2 * k;
			const right = 2 * (k + 1) + 1;
			const bottom = 2 * (k + cols);
			const left = 2 * k + 1;
			const sides = [
				[a, b, top],
				[b, c, right],
				[c, d, bottom],
				[d, a, left],
			] as const;
			// Going round the square, the edge leaves where wet turns dry and comes back at the next change.
			const out = sides.flatMap(([p, q, side]) => (p && !q ? [side] : []));
			const back = sides.flatMap(([p, q, side]) => (!p && q ? [side] : []));
			if (out.length === 1) next.set(out[0], back[0]);
			else if (a) {
				next.set(top, right);
				next.set(bottom, left);
			} else {
				next.set(right, bottom);
				next.set(left, top);
			}
		}
	const point = (side: number) => {
		const k = side >> 1;
		const down = side & 1;
		const to = k + (down ? cols : 1);
		const part = (level - time[k]) / (time[to] - time[k]);
		return [
			((k % cols) - 1 + (down ? 0 : part)) * cell,
			(Math.floor(k / cols) - 1 + (down ? part : 0)) * cell,
		];
	};
	let path = "";
	for (const [start] of next) {
		if (!next.has(start)) continue;
		const loop: number[][] = [];
		for (let side: number | undefined = start; side !== undefined; ) {
			loop.push(point(side));
			const after = next.get(side);
			next.delete(side);
			side = after;
			if (side === start) break;
		}
		const half = (i: number) => {
			const [p, q] = [loop[i], loop[(i + 1) % loop.length]];
			return `${((p[0] + q[0]) / 2).toFixed(1)} ${((p[1] + q[1]) / 2).toFixed(1)}`;
		};
		path += `M${half(loop.length - 1)}`;
		for (let i = 0; i < loop.length; i++)
			path += `Q${loop[i][0].toFixed(1)} ${loop[i][1].toFixed(1)} ${half(i)}`;
		path += "Z";
	}
	return path;
}
