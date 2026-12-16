import { lerpRect, type Rect } from '../framing';
import { clamp01, damp, frameLoop, pinnedChapter, ramp, smooth } from '../scrolly';
import type { HeroScene } from './scene';
import { STAGES, TOTAL, stageAt, stageProgress, stateAt } from './timeline';

/**
 * Scroll progress (0 → 1 over the pinned travel) where each stage starts. The first stage
 * also plays on its own at load, so the page opens with the structure being set out.
 */
const STAGE_AT = [0, 0.14, 0.35, 0.56, 0.77, 1] as const;
const DRIFT = 0.05; // rad, slow idle orbit
const DRIFT_PERIOD = 38; // s
const DRAG_RANGE = 0.3; // rad
const IDLE_FRAME_MS = 1000 / 30;

/** Sequence time for a scroll progress: linear within each stage. */
function timeAt(p: number) {
	for (let i = STAGES.length - 1; i >= 0; i--) {
		if (p >= STAGE_AT[i]) {
			const k = clamp01((p - STAGE_AT[i]) / (STAGE_AT[i + 1] - STAGE_AT[i]));
			return STAGES[i].start + (STAGES[i].end - STAGES[i].start) * k;
		}
	}
	return 0;
}

/** Normalised device coordinates for a pixel box inside a w × h viewport. */
const ndc = (w: number, h: number, left: number, top: number, right: number, bottom: number): Rect => ({
	l: (left / w) * 2 - 1,
	r: (right / w) * 2 - 1,
	t: 1 - (top / h) * 2,
	b: 1 - (bottom / h) * 2,
});

/** Wires the hero: lazy-loads three.js, maps scroll to the sequence, stage tabs, drag. */
export async function mountHero(root: HTMLElement) {
	const stage = root.querySelector<HTMLElement>('[data-hero-stage]');
	const viewport = root.querySelector<HTMLElement>('[data-hero-viewport]');
	const canvas = root.querySelector<HTMLCanvasElement>('[data-hero-canvas]');
	const labelHost = root.querySelector<HTMLElement>('[data-hero-labels]');
	const copy = root.querySelector<HTMLElement>('[data-hero-copy]');
	const hud = root.querySelector<HTMLElement>('[data-hero-hud]');
	const caption = root.querySelector<HTMLElement>('[data-hero-caption]');
	const legend = root.querySelector<HTMLElement>('[data-hero-legend]');
	const titleBlock = root.querySelector<HTMLElement>('[data-hero-titleblock]');
	const sheetFrame = root.querySelector<HTMLElement>('[data-hero-sheet]');
	const buttons = [...root.querySelectorAll<HTMLButtonElement>('[data-hero-tab]')];
	if (!stage || !viewport || !canvas || !labelHost || !copy || !hud) return;

	const reduced = matchMedia('(prefers-reduced-motion: reduce)');
	let hero: HeroScene;
	try {
		const { createHeroScene } = await import('./scene');
		hero = createHeroScene(canvas, labelHost);
	} catch {
		root.dataset.state = 'fallback';
		return;
	}

	const pinned = pinnedChapter(root, stage);
	const amp = String(Math.round(hero.amplification / 5) * 5);
	const captions = buttons.map((b) => (b.dataset.caption ?? '').replace('{amp}', amp));

	const started = performance.now();
	let progress = pinned.progress();
	/** Stage chosen with the tabs when the chapter is not pinned (reduced motion) */
	let chosen = reduced.matches ? STAGES.length - 1 : -1;
	let drift = 0;
	let dragAz = 0;
	let dragEl = 0;
	let dragging = false;
	let lastStage = -1;
	let lastRender = 0;
	let copyShown = true;
	let failed = false;

	/* Layout, measured on resize: where the model may sit in each phase */
	let size = { w: 1, h: 1 };
	let rects = { copy: ndc(1, 1, 0, 0, 1, 1), free: ndc(1, 1, 0, 0, 1, 1), sheet: ndc(1, 1, 0, 0, 1, 1) };
	function measure() {
		const box = stage!.getBoundingClientRect();
		const w = Math.max(1, box.width);
		const h = Math.max(1, box.height);
		const at = (el: Element | null) => {
			const r = el?.getBoundingClientRect();
			return r ? { l: r.left - box.left, r: r.right - box.left, t: r.top - box.top, b: r.bottom - box.top } : null;
		};
		const c = at(copy);
		const u = at(hud);
		const tb = at(titleBlock);
		const header = w >= 1024 ? 72 : 64;
		const wide = w >= 1024;
		const gutter = Math.max(20, (w - 1280) / 2 + (w >= 640 ? 32 : 20));
		const hudTop = u ? u.t : h - 120;
		stage!.style.setProperty('--hud-h', `${Math.round(h - hudTop)}px`);
		// Portrait screens: let the long model run past the side edges rather than shrink
		const bleed = h > w ? w * 0.14 : 0;
		const free = ndc(w, h, gutter - bleed, header + (wide ? 36 : 20), w - gutter + bleed, hudTop - (wide ? 28 : 16));
		const copyRect =
			wide && c
				? ndc(w, h, c.r + 24, header + 40, w - Math.max(16, gutter * 0.5), hudTop - 24)
				: ndc(w, h, 12 - bleed * 0.6, (c ? c.b : h * 0.5) + 8, w - 12 + bleed * 0.6, hudTop - 10);
		// The drawing takes the sheet above its title block
		let sheet = free;
		if (tb && wide) sheet = ndc(w, h, gutter + 24, header + 52, w - gutter - 24, tb.t - 20);
		else if (tb) sheet = ndc(w, h, 18, header + 40, w - 18, tb.t - 18);
		size = { w, h };
		rects = { copy: copyRect, free, sheet };
	}

	function sequenceTime() {
		if (chosen >= 0) return STAGES[chosen].end - 0.001;
		// The opening stage plays by itself; it stops just short of the next stage
		const auto = Math.min((performance.now() - started) / 1000, STAGES[0].end - 0.001);
		return Math.min(TOTAL, Math.max(auto, timeAt(progress)));
	}

	function syncUi(t: number) {
		const s = stageAt(t);
		buttons.forEach((b, i) => {
			const p = i < s ? 1 : i > s ? 0 : stageProgress(t, i);
			b.style.setProperty('--p', p.toFixed(3));
		});
		if (s !== lastStage) {
			buttons.forEach((b, i) => {
				if (i === s) b.setAttribute('aria-current', 'step');
				else b.removeAttribute('aria-current');
			});
			if (caption) caption.textContent = captions[s];
			lastStage = s;
		}
		const state = stateAt(t);
		if (legend) legend.dataset.visible = String(state.legend);
		if (titleBlock) titleBlock.dataset.visible = String(state.titleBlock);
		if (sheetFrame) sheetFrame.style.opacity = state.sheetMix.toFixed(3);
		return state;
	}

	function draw() {
		const t = sequenceTime();
		const state = syncUi(t);

		/* The text column gives way to the model as soon as the reader scrolls */
		const copyMix = pinned.isPinned() ? 1 - smooth(ramp(progress, 0.012, 0.085)) : 1;
		copy!.style.opacity = copyMix.toFixed(3);
		copy!.style.transform = copyMix < 1 ? `translate3d(0, ${(-48 * (1 - copyMix)).toFixed(1)}px, 0)` : '';
		const shown = copyMix > 0.05;
		if (shown !== copyShown) {
			copyShown = shown;
			copy!.style.visibility = shown ? '' : 'hidden';
			root.dataset.copy = shown ? 'shown' : 'hidden';
			document.dispatchEvent(new CustomEvent('sds:hero-copy', { detail: { visible: shown } }));
		}

		const rect = lerpRect(lerpRect(rects.free, rects.copy, copyMix), rects.sheet, state.sheetMix);
		const az = (reduced.matches ? 0 : DRIFT * Math.sin((drift / DRIFT_PERIOD) * Math.PI * 2)) + dragAz;
		hero.render(t, { rect, azimuthOffset: az, elevationOffset: dragEl });
		if (root.dataset.state !== 'ready') root.dataset.state = 'ready';
	}

	const loop = frameLoop(root, (dt, now) => {
		if (failed) return false;
		const target = pinned.progress();
		const moving = Math.abs(target - progress) > 1e-4;
		progress = moving ? damp(progress, target, 7, dt) : target;
		const intro = chosen < 0 && performance.now() - started < STAGES[0].end * 1000 + 200;
		const busy = moving || dragging || intro;
		if (!reduced.matches && !dragging) drift += dt;
		// Idle drift only needs 30 fps
		if (busy || now - lastRender >= IDLE_FRAME_MS) {
			draw();
			lastRender = now;
		}
		return busy || !reduced.matches;
	});

	const ro = new ResizeObserver(() => {
		measure();
		hero.resize(size.w, size.h);
		if (!failed) draw();
	});
	ro.observe(stage);
	document.fonts?.ready.then(() => {
		measure();
		draw();
	});
	measure();
	hero.resize(size.w, size.h);

	reduced.addEventListener('change', () => {
		chosen = reduced.matches ? STAGES.length - 1 : -1;
		loop.wake();
		draw();
	});

	/* Tabs: scroll to the start of a stage, or show its end state when not pinned */
	buttons.forEach((b, i) =>
		b.addEventListener('click', () => {
			if (pinned.isPinned() && !reduced.matches) {
				chosen = -1;
				pinned.scrollTo(STAGE_AT[i] + 0.012);
			} else {
				chosen = i;
				draw();
			}
		}),
	);

	/* Mouse drag orbits the model; touch keeps scrolling the page */
	let px = 0;
	let py = 0;
	viewport.addEventListener('pointerdown', (e) => {
		if (e.pointerType !== 'mouse' || e.button !== 0) return;
		dragging = true;
		px = e.clientX;
		py = e.clientY;
		viewport.setPointerCapture(e.pointerId);
		viewport.dataset.dragging = 'true';
		loop.wake();
	});
	viewport.addEventListener('pointermove', (e) => {
		if (!dragging) return;
		dragAz = Math.max(-DRAG_RANGE, Math.min(DRAG_RANGE, dragAz - (e.clientX - px) * 0.004));
		dragEl = Math.max(-0.1, Math.min(0.16, dragEl + (e.clientY - py) * 0.003));
		px = e.clientX;
		py = e.clientY;
	});
	const endDrag = () => {
		dragging = false;
		delete viewport.dataset.dragging;
		loop.wake();
	};
	viewport.addEventListener('pointerup', endDrag);
	viewport.addEventListener('pointercancel', endDrag);

	canvas.addEventListener('webglcontextlost', (e) => {
		e.preventDefault();
		failed = true;
		root.dataset.state = 'fallback';
		document.dispatchEvent(new CustomEvent('sds:hero-copy', { detail: { visible: true } }));
	});

	draw();
	loop.wake();
}
