import { drop, outline, reach } from "./ink";

// Light, until someone chooses dark. The small script in Base.astro brings their choice back on every page.
const root = document.documentElement;
const button = document.querySelector<HTMLElement>("[data-theme-switch]");

const dark = () => root.dataset.theme === "dark";
const label = () => button?.setAttribute("aria-pressed", String(dark()));

function change() {
	if (dark()) delete root.dataset.theme;
	else root.dataset.theme = "dark";
	try {
		if (dark()) localStorage.setItem("theme", "dark");
		else localStorage.removeItem("theme");
	} catch {
		// Storage is blocked. The choice lasts for this page.
	}
	label();
}

const LENGTH = 1300;
/** The width of the wet edge, in the ink's own time. */
const EDGE = 0.022;
let latest: ViewTransition | undefined;

/** The new theme soaks in from the button. Between it and the old page runs a thin wet edge. */
async function soak(from: Element) {
	const { left, top, width, height } = from.getBoundingClientRect();
	const w = innerWidth;
	const h = innerHeight;
	const ink = drop(left + width / 2, top + height / 2, w, h);
	root.dataset.ink = "";
	const transition = document.startViewTransition(change);
	latest = transition;
	transition.finished.finally(() => {
		if (latest === transition) delete root.dataset.ink;
	});
	await transition.ready;

	const shape = (half: "old" | "new", clipPath: string) =>
		root.animate(
			{ clipPath: [clipPath, clipPath] },
			{ duration: LENGTH, pseudoElement: `::view-transition-${half}(root)` },
		);
	const page = `M-9 -9H${w + 9}V${h + 9}H-9Z`;
	const before = shape("old", `path("${page}")`);
	const after = shape("new", 'path("M0 0Z")');
	const set = (animation: Animation, clipPath: string) =>
		(animation.effect as KeyframeEffect).setKeyframes({
			clipPath: [clipPath, clipPath],
		});
	const draw = () => {
		if (after.playState !== "running") return;
		const at = reach(Number(after.currentTime) / LENGTH) * (1 + EDGE);
		set(before, `path(evenodd, "${page}${outline(ink, at)}")`);
		set(after, `path("${outline(ink, at - EDGE) || "M0 0Z"}")`);
		requestAnimationFrame(draw);
	};
	draw();
}

button?.addEventListener("click", () => {
	const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
	if (!document.startViewTransition || calm) change();
	// Pressed again halfway: the browser finishes the first change and starts the next.
	else soak(button).catch(() => {});
});
addEventListener("storage", label);
addEventListener("pageshow", label);
label();
