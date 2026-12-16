import type { Rect } from '../framing';
import { clamp01, damp, frameLoop, pinnedChapter } from '../scrolly';
import type { JointScene, JointState } from './scene';

/** Progress each tab shows: the end of its stage, once its action has played. */
const TAB_AT = [0.21, 0.5, 0.745, 0.985] as const;
/** Stage shown when the chapter is not pinned (reduced motion): the stress map */
const STATIC_TAB = 2;
/** Progress before the pin: the first pieces are drafted while the section scrolls in */
const ENTRY = 0.12;
const DRIFT = 0.06; // rad
const DRIFT_PERIOD = 30; // s
const DRAG_RANGE = 0.35; // rad
const IDLE_FRAME_MS = 1000 / 30;

const ndc = (w: number, h: number, left: number, top: number, right: number, bottom: number): Rect => ({
	l: (left / w) * 2 - 1,
	r: (right / w) * 2 - 1,
	t: 1 - (top / h) * 2,
	b: 1 - (bottom / h) * 2,
});

/** Wires the connection chapter: steps and tabs right away, three.js once the section nears. */
export function mountJoint(root: HTMLElement) {
	const stage = root.querySelector<HTMLElement>('[data-joint-stage]');
	const viewport = root.querySelector<HTMLElement>('[data-joint-viewport]');
	const canvas = root.querySelector<HTMLCanvasElement>('[data-joint-canvas]');
	const labelHost = root.querySelector<HTMLElement>('[data-joint-labels]');
	const copy = root.querySelector<HTMLElement>('[data-joint-copy]');
	const tabs = root.querySelector<HTMLElement>('[data-joint-tabs]');
	const legend = root.querySelector<HTMLElement>('[data-joint-legend]');
	const stamp = root.querySelector<HTMLElement>('[data-joint-stamp]');
	const steps = [...root.querySelectorAll<HTMLElement>('[data-joint-step]')];
	const buttons = [...root.querySelectorAll<HTMLButtonElement>('[data-joint-tab]')];
	if (!stage || !viewport || !canvas || !labelHost || !copy || !tabs) return;

	const reduced = matchMedia('(prefers-reduced-motion: reduce)');
	const pinned = pinnedChapter(root, stage);
	const scrollProgress = () => {
		if (!pinned.isPinned()) return 0;
		const top = root.getBoundingClientRect().top;
		return top > 0 ? -ENTRY * clamp01(top / innerHeight) : pinned.progress();
	};
	let joint: JointScene | null = null;
	let progress = scrollProgress();
	let chosen = pinned.isPinned() && !reduced.matches ? -1 : STATIC_TAB;
	let lastStage = -1;
	let lastRender = 0;
	let drift = 0;
	let dragAz = 0;
	let dragging = false;

	function showStage(s: number, stageProgress: number) {
		buttons.forEach((b, i) => b.style.setProperty('--p', (i < s ? 1 : i > s ? 0 : stageProgress).toFixed(3)));
		if (s === lastStage) return;
		lastStage = s;
		root.dataset.step = String(s);
		steps.forEach((el, i) => {
			el.classList.toggle('is-active', i === s);
			el.toggleAttribute('inert', i !== s);
		});
		buttons.forEach((b, i) => {
			if (i === s) b.setAttribute('aria-current', 'step');
			else b.removeAttribute('aria-current');
		});
	}
	showStage(chosen < 0 ? 0 : chosen, 1);

	/* Layout: where the model may sit, measured on resize */
	let size = { w: 1, h: 1 };
	let rect = ndc(1, 1, 0, 0, 1, 1);
	function measure() {
		const box = stage!.getBoundingClientRect();
		const w = Math.max(1, box.width);
		const h = Math.max(1, box.height);
		const c = copy!.getBoundingClientRect();
		const t = tabs!.getBoundingClientRect();
		const wide = w >= 1024;
		const header = wide ? 72 : 64;
		const gutter = Math.max(20, (w - 1280) / 2 + (w >= 640 ? 32 : 20));
		rect = wide
			? ndc(w, h, c.right - box.left + 40, header + 56, w - gutter, h - 56)
			: ndc(w, h, 10, c.bottom - box.top + 16, w - 10, t.top - box.top - 18);
		stage!.style.setProperty('--tabs-h', `${Math.round(box.bottom - t.top)}px`);
		size = { w, h };
	}

	function progressNow() {
		return chosen >= 0 ? TAB_AT[chosen] : progress;
	}

	function syncOverlays(state: JointState) {
		if (legend) legend.dataset.visible = String(state.legend);
		if (stamp) stamp.dataset.visible = String(state.verified);
	}

	function draw() {
		if (!joint) return;
		const az = (reduced.matches ? 0 : DRIFT * Math.sin((drift / DRIFT_PERIOD) * Math.PI * 2)) + dragAz;
		const state = joint.render(progressNow(), { rect, azimuthOffset: az });
		showStage(state.stage, chosen >= 0 ? 1 : state.stageProgress);
		syncOverlays(state);
		if (root.dataset.state !== 'ready') root.dataset.state = 'ready';
	}

	/* Tabs work before (and without) the 3D: they scroll the chapter or switch its state */
	buttons.forEach((b, i) =>
		b.addEventListener('click', () => {
			if (pinned.isPinned() && !reduced.matches) {
				chosen = -1;
				pinned.scrollTo(TAB_AT[i]);
			} else {
				chosen = i;
				showStage(i, 1);
				draw();
			}
		}),
	);

	reduced.addEventListener('change', () => {
		chosen = pinned.isPinned() && !reduced.matches ? -1 : STATIC_TAB;
		draw();
	});

	const fail = () => {
		joint?.dispose();
		joint = null;
		root.dataset.state = 'fallback';
		steps.forEach((el) => el.removeAttribute('inert'));
	};

	/* three.js loads once the chapter is about a screen away */
	const near = new IntersectionObserver(
		async ([entry]) => {
			if (!entry.isIntersecting) return;
			near.disconnect();
			try {
				const { createJointScene } = await import('./scene');
				joint = createJointScene(canvas, labelHost);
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
		// Arriving by a jump (menu, link) shows the state at that point, not a fast-forward
		progress = scrollProgress();
		const loop = frameLoop(root, (dt, now) => {
			if (!joint) return false;
			if (chosen < 0) {
				const target = scrollProgress();
				const moving = Math.abs(target - progress) > 1e-4;
				progress = moving ? damp(progress, target, 6, dt) : target;
				if (moving) {
					draw();
					lastRender = now;
					return true;
				}
			}
			if (!reduced.matches && !dragging) drift += dt;
			// The idle drift only needs 30 fps
			if (dragging || now - lastRender >= IDLE_FRAME_MS) {
				draw();
				lastRender = now;
			}
			return !reduced.matches || dragging;
		});

		const resize = () => {
			measure();
			joint?.resize(size.w, size.h);
			// A layout change can pin or unpin the chapter
			if (!reduced.matches) chosen = pinned.isPinned() ? -1 : chosen < 0 ? STATIC_TAB : chosen;
			draw();
		};
		new ResizeObserver(resize).observe(stage!);
		document.fonts?.ready.then(resize);
		resize();

		/* Mouse drag turns the joint; touch keeps scrolling the page */
		let px = 0;
		viewport!.addEventListener('pointerdown', (e) => {
			if (e.pointerType !== 'mouse' || e.button !== 0) return;
			dragging = true;
			px = e.clientX;
			viewport!.setPointerCapture(e.pointerId);
			viewport!.dataset.dragging = 'true';
			loop.wake();
		});
		viewport!.addEventListener('pointermove', (e) => {
			if (!dragging) return;
			dragAz = Math.max(-DRAG_RANGE, Math.min(DRAG_RANGE, dragAz - (e.clientX - px) * 0.005));
			px = e.clientX;
		});
		const endDrag = () => {
			dragging = false;
			delete viewport!.dataset.dragging;
			loop.wake();
		};
		viewport!.addEventListener('pointerup', endDrag);
		viewport!.addEventListener('pointercancel', endDrag);

		canvas!.addEventListener('webglcontextlost', (e) => {
			e.preventDefault();
			fail();
		});

		loop.wake();
	}
}
