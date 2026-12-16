import type { Rect } from '../framing';
import { clamp01, damp, frameLoop, pinnedChapter } from '../scrolly';
import { MARK_BOX } from './mark';
import type { FinaleScene } from './scene';

/** Shown when the chapter is not pinned (reduced motion): the mark as a building, in colour */
const STATIC_AT = 0.52;
/** Progress before the pin: the lowest floors are drafted while the section scrolls in */
const ENTRY = 0.12;
const DRIFT = 0.05;
const DRIFT_PERIOD = 26;
const IDLE_FRAME_MS = 1000 / 30;

const ndc = (w: number, h: number, left: number, top: number, right: number, bottom: number): Rect => ({
	l: (left / w) * 2 - 1,
	r: (right / w) * 2 - 1,
	t: 1 - (top / h) * 2,
	b: 1 - (bottom / h) * 2,
});

export function mountFinale(root: HTMLElement) {
	const stage = root.querySelector<HTMLElement>('[data-finale-stage]');
	const canvas = root.querySelector<HTMLCanvasElement>('[data-finale-canvas]');
	const copy = root.querySelector<HTMLElement>('[data-finale-copy]');
	if (!stage || !canvas || !copy) return;

	const reduced = matchMedia('(prefers-reduced-motion: reduce)');
	const pinned = pinnedChapter(root, stage);
	const scrollProgress = () => {
		if (!pinned.isPinned()) return 0;
		const top = root.getBoundingClientRect().top;
		return top > 0 ? -ENTRY * clamp01(top / innerHeight) : pinned.progress();
	};
	const animated = () => pinned.isPinned() && !reduced.matches;

	let finale: FinaleScene | null = null;
	let progress = 0;
	let drift = 0;
	let lastRender = 0;
	let locked = false;

	/* The mark's box on screen: beside the text on wide screens, under it on phones */
	let size = { w: 1, h: 1 };
	let rect = ndc(1, 1, 0, 0, 1, 1);
	const aspect = (MARK_BOX.x1 - MARK_BOX.x0) / (MARK_BOX.y1 - MARK_BOX.y0);
	function measure() {
		const box = stage!.getBoundingClientRect();
		const w = Math.max(1, box.width);
		const h = Math.max(1, box.height);
		const c = copy!.getBoundingClientRect();
		const wide = w >= 1024;
		const gutter = Math.max(20, (w - 1280) / 2 + (w >= 640 ? 32 : 20));
		// Room left for the mark, with space under it for its caption
		const area = wide
			? { l: c.right - box.left + 64, t: 120, r: w - gutter, b: h - 110 }
			: { l: 24, t: c.bottom - box.top + 28, r: w - 24, b: h - 92 };
		const aw = Math.max(40, area.r - area.l);
		const ah = Math.max(40, area.b - area.t);
		const mw = Math.min(aw, ah * aspect, wide ? 520 : 420);
		const mh = mw / aspect;
		const left = area.l + (aw - mw) / 2;
		const top = area.t + (ah - mh) / 2;
		rect = ndc(w, h, left, top, left + mw, top + mh);
		stage!.style.setProperty('--mark-left', `${left.toFixed(1)}px`);
		stage!.style.setProperty('--mark-top', `${top.toFixed(1)}px`);
		stage!.style.setProperty('--mark-width', `${mw.toFixed(1)}px`);
		stage!.style.setProperty('--mark-height', `${mh.toFixed(1)}px`);
		size = { w, h };
	}

	function draw() {
		if (!finale) return;
		const p = animated() ? progress : STATIC_AT;
		const az = reduced.matches ? 0 : DRIFT * Math.sin((drift / DRIFT_PERIOD) * Math.PI * 2);
		const lock = finale.render(p, { rect, azimuthOffset: az });
		const nowLocked = lock >= 0.999;
		if (nowLocked !== locked) {
			locked = nowLocked;
			root.dataset.locked = String(locked);
		}
		if (root.dataset.state !== 'ready') root.dataset.state = 'ready';
	}

	const fail = () => {
		finale?.dispose();
		finale = null;
		root.dataset.state = 'fallback';
	};

	const near = new IntersectionObserver(
		async ([entry]) => {
			if (!entry.isIntersecting) return;
			near.disconnect();
			try {
				const { createFinaleScene } = await import('./scene');
				finale = createFinaleScene(canvas);
			} catch {
				fail();
				return;
			}
			start();
		},
		{ rootMargin: '100% 0px' },
	);
	near.observe(root);

	function start() {
		progress = scrollProgress();
		const loop = frameLoop(root, (dt, now) => {
			if (!finale) return false;
			if (animated()) {
				const target = scrollProgress();
				const moving = Math.abs(target - progress) > 1e-4;
				progress = moving ? damp(progress, target, 6, dt) : target;
				if (moving) {
					draw();
					lastRender = now;
					return true;
				}
			}
			// Idle drift, while the drawing is still a model and not yet the mark
			if (reduced.matches || locked) return false;
			drift += dt;
			if (now - lastRender >= IDLE_FRAME_MS) {
				draw();
				lastRender = now;
			}
			return true;
		});

		const resize = () => {
			measure();
			finale?.resize(size.w, size.h);
			draw();
		};
		new ResizeObserver(resize).observe(stage!);
		document.fonts?.ready.then(resize);
		reduced.addEventListener('change', () => {
			draw();
			loop.wake();
		});
		canvas!.addEventListener('webglcontextlost', (e) => {
			e.preventDefault();
			fail();
		});
		resize();
		loop.wake();
	}
}
