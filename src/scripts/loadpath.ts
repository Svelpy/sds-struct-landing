/**
 * The load path ("ruta de la carga") behind the light sections. The page is drawn as one
 * building in section: each light section is a floor carried by a beam, two columns run down
 * the margins, and a footing sits under the footer. A point load P rides the scroll: it crosses
 * each beam (the beam deflects and its bending-moment diagram follows the load), goes down the
 * column to the next floor, and ends in the footing at the bottom of the page.
 *
 * Statics are exact for a simply supported beam: M = P·a·b/L under the load. The deflection is
 * the beam's first vibration mode, a damped oscillator driven by the moving load, so a quick
 * scroll leaves the beam ringing for a moment after the load has passed.
 *
 * Everything is drawn in page coordinates on one SVG, so it scrolls with the content natively;
 * the script only moves the load and redraws the loaded beam.
 */

const NS = 'http://www.w3.org/2000/svg';

/** Height of the reading line, as a fraction of the viewport: a beam is crossed as it passes it */
const READ_AT = 0.58;
/** Scroll distance taken to cross one beam, as a fraction of the viewport */
const CROSS = 0.42;
/** Floor-to-floor height written on the level marks, in metres */
const STOREY = 3.5;
/** First mode of every beam: natural frequency and damping ratio */
const OMEGA = 2 * Math.PI * 1.4;
const ZETA = 0.07;

type Attrs = Record<string, string | number>;

function svgEl<K extends keyof SVGElementTagNameMap>(name: K, attrs: Attrs, parent: Element) {
	const node = document.createElementNS(NS, name);
	for (const key in attrs) node.setAttribute(key, String(attrs[key]));
	parent.appendChild(node);
	return node;
}

const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
const smooth = (t: number) => t * t * (3 - 2 * t);
const crisp = (v: number) => Math.round(v) + 0.5;
const decimal = (v: number) => v.toFixed(2).replace('.', ',');
const levelText = (m: number) => (Math.abs(m) < 0.005 ? '±0,00' : `${m > 0 ? '+' : '−'}${decimal(Math.abs(m))}`);

interface Beam {
	y: number;
	/** Where the load steps on and off: beams alternate direction, like a stair */
	from: number;
	to: number;
	/** Scroll positions where the crossing starts and ends */
	start: number;
	end: number;
	/** First-mode amplitude (1 = static deflection under P at midspan) and its rate */
	q: number;
	v: number;
	/** At rest and unloaded, with its drawing already cleared */
	idle: boolean;
	line: SVGPathElement;
	diagram: SVGPathElement;
	value: SVGTextElement;
}

interface Place {
	x: number;
	y: number;
	/** Beam the load is on, or -1 while it goes down a column */
	beam: number;
	/** Trail of the path so far */
	trail: string;
	/** Progress of the last descent into the footing */
	arrived: number;
}

export function mountLoadPath(root: HTMLElement) {
	const svg = root.querySelector('svg');
	if (!svg) return;
	const reduced = matchMedia('(prefers-reduced-motion: reduce)');

	let beams: Beam[] = [];
	let left = 0;
	let right = 0;
	let footTop = 0;
	let endScroll = 0;
	let deflect = 12;
	let depth = 40;
	let trail: SVGPathElement | null = null;
	let load: SVGGElement | null = null;
	let soil: SVGGElement | null = null;

	function build() {
		svg!.replaceChildren();
		beams = [];
		const floors = [...document.querySelectorAll<HTMLElement>('[data-floor]')];
		if (!floors.length) return;

		const width = root.offsetWidth;
		const height = root.offsetHeight;
		const vh = innerHeight;
		const narrow = width < 640;
		const top = root.getBoundingClientRect().top;

		// Columns just outside the content: in the margin when there is one, else in the gutter
		const pad = narrow ? 20 : 32;
		const margin = Math.max(0, (width - 1280) / 2);
		const inset = margin >= 56 ? margin - 24 : Math.max(10, (margin + pad) / 2);
		left = crisp(inset);
		right = crisp(width - inset);
		deflect = narrow ? 10 : 16;
		depth = narrow ? 26 : 40;
		const offset = narrow ? 34 : 40;

		const ys = floors.map((f) => crisp(f.getBoundingClientRect().top - top + offset));
		const groundY = crisp(height - 46);
		footTop = groundY + 10;
		endScroll = Math.max(1, document.documentElement.scrollHeight - vh);

		// Crossing windows: centred where the beam meets the reading line, kept in order and
		// inside the scroll range, with room after the last one for the descent to the footing
		const n = ys.length;
		const centre = ys.map((y) => y - READ_AT * vh);
		const half = ys.map(() => (CROSS * vh) / 2);
		for (let k = 0; k < n - 1; k++) {
			const room = (centre[k + 1] - centre[k]) * 0.4;
			half[k] = Math.min(half[k], room);
			half[k + 1] = Math.min(half[k + 1], room);
		}
		let limit = endScroll - 0.12 * vh;
		for (let k = n - 1; k >= 0; k--) {
			centre[k] = Math.min(centre[k], limit - half[k]);
			limit = centre[k] - half[k] - 24;
		}

		/* ---------------------------------------------------------------- static drawing */
		const frame = svgEl('g', { class: 'ruta-frame' }, svg!);
		svgEl('path', { d: `M${left} ${ys[0]}V${footTop}M${right} ${ys[0]}V${footTop}` }, frame);

		const marks = svgEl('g', { class: 'ruta-marks' }, svg!);
		ys.forEach((y, k) => {
			svgEl('path', { class: 'ruta-axis', d: `M${left} ${y}H${right}` }, frame);
			// Pin on the left, roller on the right
			svgEl('path', { d: `M${left} ${y}l-5 8h10zM${left - 8} ${y + 8}h16` }, frame);
			svgEl('path', { d: `M${right} ${y}l-5 7h10zM${right - 8} ${y + 10}h16` }, frame);
			// Level mark: the floors step down from the first sheet to ±0,00 at the last one
			const x = left + 16;
			svgEl('path', { d: `M${x - 4} ${y + 12}h8l-4 6z` }, marks);
			const label = svgEl('text', { x: x + 8, y: y + 19, class: 'ruta-level' }, marks);
			label.textContent = levelText((n - 1 - k) * STOREY);
		});

		// Ground and footings under both columns
		let hatch = '';
		for (let x = 4; x < width; x += 9) hatch += `M${x} ${groundY + 1}l-6 7`;
		svgEl('path', { class: 'ruta-hatch', d: hatch }, svg!);
		svgEl('path', { class: 'ruta-ground', d: `M0 ${groundY}H${width}` }, svg!);
		const fw = narrow ? 34 : 56;
		for (const x of [left, right]) {
			svgEl('rect', { class: 'ruta-footing', x: x - fw / 2, y: footTop, width: fw, height: 14 }, svg!);
		}
		const foundation = svgEl('text', { x: left + fw / 2 + 8, y: footTop + 11, class: 'ruta-level' }, marks);
		foundation.textContent = levelText(-1.5);

		/* ---------------------------------------------------------------- moving parts */
		trail = svgEl('path', { class: 'ruta-trail' }, svg!);

		beams = ys.map((y, k) => {
			// The last beam is crossed right to left, so the load ends on the left column,
			// clear of the floating WhatsApp button
			const rtl = (n - 1 - k) % 2 === 0;
			const g = svgEl('g', { class: 'ruta-loaded' }, svg!);
			return {
				y,
				from: rtl ? right : left,
				to: rtl ? left : right,
				start: centre[k] - half[k],
				end: centre[k] + half[k],
				q: 0,
				v: 0,
				idle: false,
				diagram: svgEl('path', { class: 'ruta-diagram' }, g),
				line: svgEl('path', { class: 'ruta-beam' }, g),
				value: svgEl('text', { class: 'ruta-value' }, g),
			};
		});

		// Soil pressure under the footing that receives the load
		soil = svgEl('g', { class: 'ruta-soil', opacity: 0 }, svg!);
		const sy = footTop + 14;
		svgEl('rect', { x: left - fw / 2, y: sy, width: fw, height: 9 }, soil);
		for (let i = 0; i < 4; i++) {
			const x = left - fw / 2 + (fw / 4) * (i + 0.5);
			svgEl('path', { d: `M${x} ${sy + 9}v-6m-2.5 2.5l2.5-2.5 2.5 2.5` }, soil);
		}

		load = svgEl('g', { class: 'ruta-load' }, svg!);
		svgEl('path', { class: 'ruta-load-shaft', d: 'M0 -32V-7' }, load);
		svgEl('path', { class: 'ruta-load-head', d: 'M0 0l-4.5-8h9z' }, load);
		const p = svgEl('text', { x: 7, y: -22 }, load);
		p.textContent = 'P';

		if (reduced.matches) {
			// A still drawing: the whole route, without the load
			trail.setAttribute('d', place(Infinity).trail);
			load.setAttribute('opacity', '0');
			return;
		}
		render(0);
	}

	/** Where the load is for a scroll position */
	function place(s: number): Place {
		const first = beams[0];
		if (s <= first.start) return { x: first.from, y: first.y, beam: -1, trail: '', arrived: 0 };
		let d = `M${first.from} ${first.y}`;
		for (let k = 0; k < beams.length; k++) {
			const b = beams[k];
			if (s <= b.end) {
				const x = b.from + (b.to - b.from) * smooth(clamp01((s - b.start) / (b.end - b.start)));
				return { x, y: b.y, beam: k, trail: `${d}H${x}`, arrived: 0 };
			}
			d += `H${b.to}`;
			const last = k === beams.length - 1;
			const nextY = last ? footTop : beams[k + 1].y;
			const nextStart = last ? endScroll : beams[k + 1].start;
			if (s < nextStart) {
				const t = clamp01((s - b.end) / (nextStart - b.end));
				const y = b.y + (nextY - b.y) * t;
				return { x: b.to, y, beam: -1, trail: `${d}V${y}`, arrived: last ? t : 0 };
			}
			d += `V${nextY}`;
		}
		const last = beams[beams.length - 1];
		return { x: last.to, y: footTop, beam: -1, trail: d, arrived: 1 };
	}

	/** Draws the frame for the current scroll; true while a beam is still moving */
	function render(dt: number) {
		if (!beams.length || !trail || !load || !soil) return false;
		const at = place(scrollY);
		const span = right - left;
		let busy = false;

		for (let k = 0; k < beams.length; k++) {
			const b = beams[k];
			const loaded = at.beam === k;
			// A beam at rest without the load has nothing to redraw
			if (!loaded && b.q === 0 && b.v === 0 && b.idle) continue;
			const along = loaded ? (at.x - left) / span : 0;
			// Modal force of P at `along`, normalised so a load at midspan gives q = 1
			const force = loaded ? Math.sin(Math.PI * along) : 0;
			if (dt > 0) {
				const steps = Math.ceil(dt / (1 / 240));
				const h = dt / steps;
				for (let i = 0; i < steps; i++) {
					const acc = OMEGA * OMEGA * (force - b.q) - 2 * ZETA * OMEGA * b.v;
					b.v += acc * h;
					b.q += b.v * h;
				}
			} else {
				b.q = force;
				b.v = 0;
			}
			if (Math.abs(force - b.q) < 0.002 && Math.abs(b.v) < 0.004) {
				b.q = force;
				b.v = 0;
			} else busy = true;

			// Deflected shape, drawn while the beam carries the load or still rings
			if (Math.abs(b.q) > 0.004) {
				let d = `M${left} ${b.y}`;
				for (let i = 1; i <= 48; i++) {
					const xi = i / 48;
					d += `L${(left + span * xi).toFixed(1)} ${(b.y + deflect * b.q * Math.sin(Math.PI * xi)).toFixed(2)}`;
				}
				b.line.setAttribute('d', d);
			} else b.line.removeAttribute('d');

			// Bending moment under the load: M = P·a·b/L, drawn on the tension side
			const ab = along * (1 - along);
			b.idle = !loaded && b.q === 0 && b.v === 0;
			if (loaded && ab > 0.004) {
				const peak = b.y + depth * 4 * ab;
				b.diagram.setAttribute('d', `M${left} ${b.y}L${at.x.toFixed(1)} ${peak.toFixed(1)}L${right} ${b.y}Z`);
				b.value.textContent = `M = ${decimal(ab)} PL`;
				b.value.setAttribute('x', Math.min(right - 48, Math.max(left + 48, at.x)).toFixed(1));
				b.value.setAttribute('y', (peak + 15).toFixed(1));
				b.value.removeAttribute('display');
			} else {
				b.diagram.removeAttribute('d');
				b.value.setAttribute('display', 'none');
			}
		}

		// The load rides the deflected beam, or the column on its way down
		const b = at.beam >= 0 ? beams[at.beam] : null;
		const y = b ? b.y + deflect * b.q * Math.sin((Math.PI * (at.x - left)) / span) : at.y;
		load.setAttribute('transform', `translate(${at.x.toFixed(1)} ${y.toFixed(1)})`);
		trail.setAttribute('d', at.trail);
		soil.setAttribute('opacity', smooth(clamp01((at.arrived - 0.85) / 0.15)).toFixed(3));
		return busy;
	}

	/* -------------------------------------------------------------------- loop */
	let raf = 0;
	let last = 0;
	function frame(now: number) {
		raf = 0;
		const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
		last = now;
		if (render(dt)) raf = requestAnimationFrame(frame);
		else last = 0;
	}
	const wake = () => {
		if (!raf && !reduced.matches) raf = requestAnimationFrame(frame);
	};

	let queued = 0;
	const rebuild = () => {
		cancelAnimationFrame(queued);
		queued = requestAnimationFrame(build);
	};

	addEventListener('scroll', wake, { passive: true });
	addEventListener('resize', rebuild);
	reduced.addEventListener('change', rebuild);
	// Sections change height as images, fonts and the 3D chapters settle, and with the filters
	new ResizeObserver(rebuild).observe(document.body);
	build();
}
