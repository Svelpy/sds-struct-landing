/**
 * Scroll-linked chapters: a tall section whose stage sticks to the viewport while the
 * page scrolls through it. Progress runs 0 → 1 over the distance the stage stays pinned.
 */

export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** 0 → 1 between a and b */
export const ramp = (v: number, a: number, b: number) => clamp01((v - a) / (b - a));
export const smooth = (v: number) => v * v * (3 - 2 * v);
export const easeInOut = (v: number) => (v < 0.5 ? 4 * v * v * v : 1 - (-2 * v + 2) ** 3 / 2);
export const easeOut = (v: number) => 1 - (1 - v) ** 3;

export const prefersReducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Frame-rate independent exponential approach. */
export const damp = (from: number, to: number, lambda: number, dt: number) =>
	from + (to - from) * (1 - Math.exp(-lambda * dt));

export interface Pinned {
	/** Raw progress for the current scroll position (0 when the chapter is not pinned) */
	progress(): number;
	/** Scroll the page so that progress becomes p */
	scrollTo(p: number): void;
	/** False when CSS laid the chapter out flat (reduced motion, fallback) */
	isPinned(): boolean;
}

export function pinnedChapter(section: HTMLElement, stage: HTMLElement): Pinned {
	const travel = () => section.offsetHeight - stage.offsetHeight;
	return {
		progress() {
			const t = travel();
			return t > 1 ? clamp01(-section.getBoundingClientRect().top / t) : 0;
		},
		scrollTo(p) {
			const top = section.getBoundingClientRect().top + window.scrollY + Math.max(0, travel()) * clamp01(p);
			window.scrollTo({ top, behavior: prefersReducedMotion() ? 'instant' : 'smooth' });
		},
		isPinned: () => travel() > 1,
	};
}

/**
 * Runs `tick` on animation frames only while the element is near the viewport and the
 * tab is visible. `tick` returns true while it still needs frames (e.g. while easing).
 */
export function frameLoop(el: Element, tick: (dt: number, now: number) => boolean, margin = '25% 0px') {
	let raf = 0;
	let last = 0;
	let near = false;
	let wanted = true;

	const frame = (now: number) => {
		raf = 0;
		const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
		last = now;
		wanted = tick(dt, now);
		if (wanted && near && !document.hidden) raf = requestAnimationFrame(frame);
		else last = 0;
	};
	const wake = () => {
		wanted = true;
		if (!raf && near && !document.hidden) raf = requestAnimationFrame(frame);
	};

	new IntersectionObserver(
		([entry]) => {
			near = entry.isIntersecting;
			if (near) wake();
		},
		{ rootMargin: margin },
	).observe(el);
	document.addEventListener('visibilitychange', wake);
	addEventListener('scroll', wake, { passive: true });
	addEventListener('resize', wake);

	return { wake, isNear: () => near };
}
