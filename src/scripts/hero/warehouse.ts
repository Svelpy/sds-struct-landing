/**
 * Line model of the reference project: a 67,5 × 30 m steel warehouse with tapered
 * portal frames every 7,5 m (SDS brochure, p. 78). Builds the drawing segments and
 * runs a plane-frame analysis to get the deformed shape and demand/capacity ratios.
 *
 * Coordinates: x across the span, y up, z along the length, centred on the origin (m).
 */
import { solveFrame, type FrameElement, type FrameModel, type FrameNode } from './frame-solver';

export const SPAN = 30;
export const EAVE = 7;
export const RIDGE = 8.5;
export const BAY = 7.5;
export const FRAMES = 10;
export const LENGTH = BAY * (FRAMES - 1);

const NC = 8; // elements per column
const NR = 10; // elements per rafter (1,5 m each in plan)
const HAUNCH = 4.5; // m, tapered length of the rafter
const END_FRAME_FACTOR = 0.35; // gable frames are braced by the end walls

type V3 = [number, number, number];

export const roofY = (x: number) => EAVE + (RIDGE - EAVE) * ((x <= SPAN / 2 ? x : SPAN - x) / (SPAN / 2));
const colDepth = (y: number) => 0.4 + 0.55 * (y / EAVE);
const rafterDepth = (x: number) => {
	const s = x <= SPAN / 2 ? x : SPAN - x;
	return s < HAUNCH ? 0.95 - 0.4 * (s / HAUNCH) : 0.55;
};
const KNEE_X = 0.95;
const KNEE_Y = roofY(KNEE_X) - rafterDepth(KNEE_X);

const frameZ = (k: number) => k * BAY - LENGTH / 2;
const wx = (x: number) => x - SPAN / 2;

/* ------------------------------------------------------------------ analysis */

function section(d: number, bf: number) {
	const tf = 0.016;
	const tw = 0.008;
	const hw = d - 2 * tf;
	return {
		A: 2 * bf * tf + tw * hw,
		I: 2 * bf * tf * ((d - tf) / 2) ** 2 + (tw * hw ** 3) / 12,
		Z: bf * tf * (d - tf) + (tw * hw * hw) / 4,
	};
}

/** Node index of the analysis model for a roof station p (0 = left eave … 20 = right eave). */
const roofNode = (p: number) => NC + p;
/** Node index for a column station j (0 = base … NC = eave). */
const colNode = (side: 0 | 1, j: number) => (side === 0 ? j : NC + 2 * NR + (NC - j));
const ROOF_STATIONS = 2 * NR;
const stationX = (p: number) => (SPAN / ROOF_STATIONS) * p;

function analyseFrame() {
	const nodes: FrameNode[] = [];
	for (let j = 0; j <= NC; j++) nodes.push({ x: 0, y: (EAVE * j) / NC });
	for (let p = 1; p <= ROOF_STATIONS; p++) nodes.push({ x: stationX(p), y: roofY(stationX(p)) });
	for (let j = NC - 1; j >= 0; j--) nodes.push({ x: SPAN, y: (EAVE * j) / NC });

	const props: { Z: number; A: number }[] = [];
	const elements: FrameElement[] = [];
	for (let m = 0; m < nodes.length - 1; m++) {
		const a = nodes[m];
		const b = nodes[m + 1];
		const isColumn = a.x === b.x;
		const s = isColumn
			? section(colDepth((a.y + b.y) / 2), 0.25)
			: section(rafterDepth((a.x + b.x) / 2), 0.22);
		props.push(s);
		elements.push({ i: m, j: m + 1, A: s.A, I: s.I });
	}

	const loads = new Map<number, [number, number, number]>();
	const add = (node: number, fx: number, fy: number) => {
		const l = loads.get(node) ?? [0, 0, 0];
		l[0] += fx;
		l[1] += fy;
		loads.set(node, l);
	};
	// Dead + live on the roof: 0,8 kN/m² × 7,5 m = 6 kN/m (plan projection), lumped
	const w = 6;
	for (let p = 0; p < ROOF_STATIONS; p++) {
		const half = (w * (SPAN / ROOF_STATIONS)) / 2;
		add(roofNode(p), 0, -half);
		add(roofNode(p + 1), 0, -half);
	}
	// Wind: pressure on the windward wall, suction on the leeward wall (both +x)
	for (let j = 0; j < NC; j++) {
		const h = EAVE / NC;
		add(colNode(0, j), (2.4 * h) / 2, 0);
		add(colNode(0, j + 1), (2.4 * h) / 2, 0);
		add(colNode(1, j), (1.5 * h) / 2, 0);
		add(colNode(1, j + 1), (1.5 * h) / 2, 0);
	}

	const model: FrameModel = {
		nodes,
		elements,
		E: 2.0e8,
		supports: new Map([
			[0, [true, true, false]],
			[nodes.length - 1, [true, true, false]],
		]),
		loads,
	};
	const { displacements, forces } = solveFrame(model);

	const fy = 250e3;
	const raw = forces.map((f, m) => {
		const M = Math.max(Math.abs(f.Mi), Math.abs(f.Mj));
		const { A, Z } = props[m];
		return Math.abs(f.N) / (0.5 * fy * A) + (8 / 9) * (M / (0.9 * fy * Z));
	});
	const maxRaw = Math.max(...raw);
	const elementRatio = raw.map((r) => (0.87 * r) / maxRaw);
	// Ratio at each node: mean of the adjacent elements, for smooth vertex colours
	const nodeRatio = nodes.map((_, n) => {
		const adj = [elementRatio[n - 1], elementRatio[n]].filter((v) => v !== undefined);
		return adj.reduce((s, v) => s + v, 0) / adj.length;
	});

	let maxDisp = 0;
	for (let n = 0; n < nodes.length; n++)
		maxDisp = Math.max(maxDisp, Math.hypot(displacements[n * 3], displacements[n * 3 + 1]));

	return { displacements, nodeRatio, maxDisp };
}

/* ------------------------------------------------------------------ drawing */

export interface SegmentGroup {
	count: number;
	/** 6 floats per segment: start xyz, end xyz (undeformed) */
	positions: Float32Array;
	/** 6 floats per segment: amplified displacement at start and end */
	displacements: Float32Array;
	/** 2 floats per segment: demand/capacity ratio at start and end (-1 = not checked) */
	ratios: Float32Array;
	/** time the segment starts to draw (s) and how long it takes */
	birth: Float32Array;
	grow: Float32Array;
	/** 3 floats per segment: offset the segment slides in from (loads only) */
	offsets: Float32Array;
}

interface Seg {
	a: V3;
	b: V3;
	da?: V3;
	db?: V3;
	ra?: number;
	rb?: number;
	birth: number;
	grow: number;
	offset?: V3;
}

function pack(segs: Seg[]): SegmentGroup {
	segs.sort((s, t) => s.birth - t.birth);
	const n = segs.length;
	const g: SegmentGroup = {
		count: n,
		positions: new Float32Array(n * 6),
		displacements: new Float32Array(n * 6),
		ratios: new Float32Array(n * 2),
		birth: new Float32Array(n),
		grow: new Float32Array(n),
		offsets: new Float32Array(n * 3),
	};
	segs.forEach((s, i) => {
		g.positions.set([...s.a, ...s.b], i * 6);
		g.displacements.set([...(s.da ?? [0, 0, 0]), ...(s.db ?? [0, 0, 0])], i * 6);
		g.ratios.set([s.ra ?? -1, s.rb ?? -1], i * 2);
		g.birth[i] = s.birth;
		g.grow[i] = s.grow;
		g.offsets.set(s.offset ?? [0, 0, 0], i * 3);
	});
	return g;
}

const lerp3 = (a: V3, b: V3, t: number): V3 => [
	a[0] + (b[0] - a[0]) * t,
	a[1] + (b[1] - a[1]) * t,
	a[2] + (b[2] - a[2]) * t,
];

/** Pushes a member split into n pieces, interpolating displacement and ratio linearly. */
function pushSplit(
	out: Seg[],
	a: V3,
	b: V3,
	n: number,
	opts: { da: V3; db: V3; ra: number; rb: number; birth: number; grow: number },
) {
	for (let i = 0; i < n; i++) {
		const t0 = i / n;
		const t1 = (i + 1) / n;
		out.push({
			a: lerp3(a, b, t0),
			b: lerp3(a, b, t1),
			da: lerp3(opts.da, opts.db, t0),
			db: lerp3(opts.da, opts.db, t1),
			ra: opts.ra + (opts.rb - opts.ra) * t0,
			rb: opts.ra + (opts.rb - opts.ra) * t1,
			birth: opts.birth + (opts.grow * i) / n,
			grow: opts.grow / n,
		});
	}
}

/** Deterministic small variation, so secondary members don't all read the same. */
const jitter = (i: number) => (Math.sin(i * 12.9898) * 43758.5453) % 1;

export interface SheetLabel {
	text: string;
	position: V3;
	kind: 'dim' | 'dim-v' | 'eje';
}

export interface WarehouseModel {
	axes: SegmentGroup;
	footings: SegmentGroup;
	primary: SegmentGroup;
	/** Wind columns of the end walls: drawn with the frames, left out of the elevation sheet */
	gable: SegmentGroup;
	secondary: SegmentGroup;
	loads: SegmentGroup;
	/** Dimension lines of the frame elevation (last stage) */
	dims: SegmentGroup;
	/** Grid-axis bubbles: label and position */
	bubbles: { label: string; position: V3 }[];
	/** Dimension text and axis bubbles of the elevation sheet */
	sheetLabels: SheetLabel[];
	/** Deformation amplification used for the analysis stage */
	amplification: number;
	/** Extents of everything drawn, for camera framing */
	bounds: { min: V3; max: V3 };
	/** Corners of the drawn extents (rest and deformed), xyz triplets: framing subject */
	hull: Float32Array;
	/** Corners of the structure and its loads only, without the plan axes: closer framing */
	core: Float32Array;
	/** Corners of the elevation sheet, xyz triplets: framing subject for the last stage */
	sheet: Float32Array;
}

export function buildWarehouse(targetDeflection = 3): WarehouseModel {
	const { displacements, nodeRatio, maxDisp } = analyseFrame();
	const amplification = targetDeflection / maxDisp;

	const frameFactor = (k: number) => (k === 0 || k === FRAMES - 1 ? END_FRAME_FACTOR : 1);
	const disp = (k: number, node: number): V3 => {
		const f = amplification * frameFactor(k);
		return [displacements[node * 3] * f, displacements[node * 3 + 1] * f, 0];
	};
	const ratio = (k: number, node: number) => nodeRatio[node] * (frameFactor(k) === 1 ? 1 : 0.6);

	const P = (x: number, y: number, z: number): V3 => [wx(x), y, z];

	/* Axes (static, fade in) */
	const axes: Seg[] = [];
	const ext = 6;
	for (const x of [0, SPAN])
		axes.push({ a: P(x, 0, -LENGTH / 2 - ext), b: P(x, 0, LENGTH / 2 + ext), birth: 0, grow: 0 });
	for (let k = 0; k < FRAMES; k++)
		axes.push({ a: P(-ext, 0, frameZ(k)), b: P(SPAN + ext, 0, frameZ(k)), birth: 0, grow: 0 });

	const bubbles: WarehouseModel['bubbles'] = [
		{ label: 'A', position: P(0, 0, LENGTH / 2 + ext + 1.4) },
		{ label: 'B', position: P(SPAN, 0, LENGTH / 2 + ext + 1.4) },
		...Array.from({ length: FRAMES }, (_, k) => ({
			label: String(k + 1),
			position: P(-ext - 1.4, 0, frameZ(k)),
		})),
	];

	/* Footings: box outlines below ground */
	const footings: Seg[] = [];
	const box = (cx: number, cz: number, size: number, depth: number, birth: number) => {
		const h = size / 2;
		const c: V3[] = [
			[cx - h, 0, cz - h],
			[cx + h, 0, cz - h],
			[cx + h, 0, cz + h],
			[cx - h, 0, cz + h],
		];
		const lo = c.map(([x, , z]): V3 => [x, -depth, z]);
		for (let i = 0; i < 4; i++) {
			const j = (i + 1) % 4;
			footings.push({ a: c[i], b: c[j], birth, grow: 0.3 });
			footings.push({ a: lo[i], b: lo[j], birth, grow: 0.3 });
			footings.push({ a: c[i], b: lo[i], birth, grow: 0.3 });
		}
	};
	for (let k = 0; k < FRAMES; k++) {
		const b = 0.35 + k * 0.05;
		box(wx(0.2), frameZ(k), 1.6, 0.5, b);
		box(wx(SPAN - 0.2), frameZ(k), 1.6, 0.5, b + 0.02);
	}
	const GABLE_X = [7.5, 15, 22.5];
	for (const k of [0, FRAMES - 1]) for (const x of GABLE_X) box(wx(x), frameZ(k), 1, 0.4, 0.9);

	/* Primary: tapered portal frames (both flanges) and gable columns */
	const primary: Seg[] = [];
	for (let k = 0; k < FRAMES; k++) {
		const z = frameZ(k);
		const colStart = 0.9 + k * 0.13;
		const colGrow = 0.55;
		const rafterStart = colStart + colGrow;
		const rafterGrow = 0.6;

		for (const side of [0, 1] as const) {
			const X = (x: number) => (side === 0 ? x : SPAN - x);
			// Column: outer flange vertical, inner flange tapered up to the knee
			for (let j = 0; j < NC; j++) {
				const y0 = (EAVE * j) / NC;
				const y1 = (EAVE * (j + 1)) / NC;
				const n0 = colNode(side, j);
				const n1 = colNode(side, j + 1);
				const common = {
					da: disp(k, n0),
					db: disp(k, n1),
					ra: ratio(k, n0),
					rb: ratio(k, n1),
					birth: colStart + (colGrow * j) / NC,
					grow: colGrow / NC,
				};
				primary.push({ a: P(X(0), y0, z), b: P(X(0), y1, z), ...common });
				const yi0 = (KNEE_Y * j) / NC;
				const yi1 = (KNEE_Y * (j + 1)) / NC;
				primary.push({
					a: P(X(colDepth(0) + ((KNEE_X - colDepth(0)) * j) / NC), yi0, z),
					b: P(X(colDepth(0) + ((KNEE_X - colDepth(0)) * (j + 1)) / NC), yi1, z),
					...common,
				});
			}
			// Base plate and knee stiffener
			primary.push({
				a: P(X(0), 0, z),
				b: P(X(colDepth(0)), 0, z),
				da: [0, 0, 0],
				db: [0, 0, 0],
				ra: ratio(k, colNode(side, 0)),
				rb: ratio(k, colNode(side, 0)),
				birth: colStart,
				grow: 0.1,
			});
			primary.push({
				a: P(X(0), KNEE_Y, z),
				b: P(X(KNEE_X), KNEE_Y, z),
				da: disp(k, colNode(side, NC)),
				db: disp(k, colNode(side, NC)),
				ra: ratio(k, colNode(side, NC)),
				rb: ratio(k, colNode(side, NC)),
				birth: rafterStart,
				grow: 0.1,
			});
			// Rafter: top flange along the roof, bottom flange tapered over the haunch
			for (let p = 0; p < NR; p++) {
				const x0 = stationX(p);
				const x1 = stationX(p + 1);
				const n0 = side === 0 ? roofNode(p) : roofNode(ROOF_STATIONS - p);
				const n1 = side === 0 ? roofNode(p + 1) : roofNode(ROOF_STATIONS - p - 1);
				const common = {
					da: disp(k, n0),
					db: disp(k, n1),
					ra: ratio(k, n0),
					rb: ratio(k, n1),
					birth: rafterStart + (rafterGrow * p) / NR,
					grow: rafterGrow / NR,
				};
				primary.push({ a: P(X(x0), roofY(x0), z), b: P(X(x1), roofY(x1), z), ...common });
				const bx0 = Math.max(x0, KNEE_X);
				primary.push({
					a: P(X(bx0), roofY(bx0) - rafterDepth(bx0), z),
					b: P(X(x1), roofY(x1) - rafterDepth(x1), z),
					...common,
				});
			}
		}
		// Ridge splice
		primary.push({
			a: P(SPAN / 2, RIDGE - rafterDepth(SPAN / 2), z),
			b: P(SPAN / 2, RIDGE, z),
			da: disp(k, roofNode(NR)),
			db: disp(k, roofNode(NR)),
			ra: ratio(k, roofNode(NR)),
			rb: ratio(k, roofNode(NR)),
			birth: rafterStart + rafterGrow,
			grow: 0.1,
		});
	}
	// Gable (wind) columns on the end walls
	const gable: Seg[] = [];
	GABLE_X.forEach((x, i) => {
		for (const k of [0, FRAMES - 1]) {
			const p = Math.round(x / stationX(1));
			pushSplit(gable, P(x, 0, frameZ(k)), P(x, roofY(x) - rafterDepth(x), frameZ(k)), 4, {
				da: [0, 0, 0],
				db: disp(k, roofNode(p)),
				ra: 0.32,
				rb: 0.5 + 0.06 * jitter(i + k),
				birth: 3 + i * 0.08 + (k ? 0.12 : 0),
				grow: 0.5,
			});
		}
	});

	/* Secondary: purlins, girts, bracing (one piece per bay so they follow the frames) */
	const secondary: Seg[] = [];
	for (let p = 0; p <= ROOF_STATIONS; p++) {
		const x = stationX(p);
		const edge = p === 0 || p === ROOF_STATIONS || p === NR ? 0.06 : 0;
		for (let b = 0; b < FRAMES - 1; b++) {
			const endBay = b === 0 || b === FRAMES - 2 ? 0.08 : 0;
			const r = 0.42 + edge + endBay + 0.05 * jitter(p * 31 + b);
			secondary.push({
				a: P(x, roofY(x) + 0.12, frameZ(b)),
				b: P(x, roofY(x) + 0.12, frameZ(b + 1)),
				da: disp(b, roofNode(p)),
				db: disp(b + 1, roofNode(p)),
				ra: r,
				rb: r,
				birth: 3.15 + Math.abs(p - NR) * 0.03 + b * 0.055,
				grow: 0.07,
			});
		}
	}
	for (const side of [0, 1] as const) {
		const x = side === 0 ? -0.1 : SPAN + 0.1;
		[2, 4, 6].forEach((j, level) => {
			for (let b = 0; b < FRAMES - 1; b++) {
				const r = (side === 0 ? 0.4 : 0.32) + 0.05 * jitter(j * 7 + b + side * 50);
				secondary.push({
					a: P(x, (EAVE * j) / NC, frameZ(b)),
					b: P(x, (EAVE * j) / NC, frameZ(b + 1)),
					da: disp(b, colNode(side, j)),
					db: disp(b + 1, colNode(side, j)),
					ra: r,
					rb: r,
					birth: 3.55 + level * 0.1 + side * 0.15 + b * 0.05,
					grow: 0.07,
				});
			}
		});
	}
	for (const [ka, kb] of [
		[0, 1],
		[FRAMES - 2, FRAMES - 1],
	]) {
		let i = 0;
		// Roof X-bracing, two panels per slope
		for (const [p0, p1] of [
			[0, 5],
			[5, 10],
			[10, 15],
			[15, 20],
		]) {
			const at = (k: number, p: number) => P(stationX(p), roofY(stationX(p)) + 0.06, frameZ(k));
			for (const [k0, k1] of [
				[ka, kb],
				[kb, ka],
			]) {
				pushSplit(secondary, at(k0, p0), at(k1, p1), 3, {
					da: disp(k0, roofNode(p0)),
					db: disp(k1, roofNode(p1)),
					ra: 0.38,
					rb: 0.38,
					birth: 4.35 + i++ * 0.04,
					grow: 0.4,
				});
			}
		}
		// Wall X-bracing
		for (const side of [0, 1] as const) {
			const x = side === 0 ? 0 : SPAN;
			for (const [k0, k1] of [
				[ka, kb],
				[kb, ka],
			]) {
				pushSplit(secondary, P(x, 0, frameZ(k0)), P(x, EAVE, frameZ(k1)), 3, {
					da: [0, 0, 0],
					db: disp(k1, colNode(side, NC)),
					ra: 0.3,
					rb: 0.46,
					birth: 4.5 + i++ * 0.04,
					grow: 0.4,
				});
			}
		}
	}

	/* Loads: gravity arrows on the roof, wind arrows on the windward wall */
	const loads: Seg[] = [];
	const arrow = (tip: V3, dir: V3, len: number, side: V3, birth: number, offset: V3) => {
		const tail: V3 = [tip[0] - dir[0] * len, tip[1] - dir[1] * len, tip[2] - dir[2] * len];
		const head = 0.55;
		const wing = 0.3;
		const h1: V3 = [
			tip[0] - dir[0] * head + side[0] * wing,
			tip[1] - dir[1] * head + side[1] * wing,
			tip[2] - dir[2] * head + side[2] * wing,
		];
		const h2: V3 = [
			tip[0] - dir[0] * head - side[0] * wing,
			tip[1] - dir[1] * head - side[1] * wing,
			tip[2] - dir[2] * head - side[2] * wing,
		];
		for (const [a, b] of [
			[tail, tip],
			[h1, tip],
			[h2, tip],
		] as [V3, V3][])
			loads.push({ a, b, birth, grow: 0.45, offset });
	};
	for (let k = 0; k < FRAMES; k++) {
		[1.5, 4.5, 7.5, 10.5, 13.5, 16.5, 19.5, 22.5, 25.5, 28.5].forEach((x, i) => {
			arrow(P(x, roofY(x) + 0.25, frameZ(k)), [0, -1, 0], 2.2, [1, 0, 0], 5.5 + k * 0.07 + i * 0.012, [0, 2.4, 0]);
		});
		[1.75, 3.5, 5.25].forEach((y, i) => {
			arrow(P(-0.3, y, frameZ(k)), [1, 0, 0], 2.4, [0, 1, 0], 6.35 + k * 0.05 + i * 0.04, [-2.4, 0, 0]);
		});
	}

	/* Elevation sheet: dimension lines in front of the nearest frame, drawn in the last stage */
	const dims: Seg[] = [];
	const zf = LENGTH / 2 + 1;
	const S = (x: number, y: number): V3 => P(x, y, zf);
	const line = (a: V3, b: V3, birth: number, grow: number) => dims.push({ a, b, birth, grow });
	const tick = (x: number, y: number, birth: number) =>
		line(S(x - 0.42, y - 0.42), S(x + 0.42, y + 0.42), birth, 0.12);
	const DIM_Y = -2.4;
	const AXIS_Y = -5.3;
	const LEFT_X = -3.4;
	const RIGHT_X = SPAN + 3.4;
	const t0 = 14.3;
	// Axis lines down to the bubbles, and extension lines
	for (const x of [0, SPAN]) line(S(x, -0.8), S(x, AXIS_Y + 0.75), t0, 0.4);
	line(S(-0.9, 0), S(LEFT_X - 0.6, 0), t0 + 0.05, 0.3);
	line(S(-0.9, EAVE), S(LEFT_X - 0.6, EAVE), t0 + 0.1, 0.3);
	line(S(SPAN + 0.9, 0), S(RIGHT_X + 0.6, 0), t0 + 0.05, 0.3);
	line(S(SPAN / 2 + 1, RIDGE), S(RIGHT_X + 0.6, RIDGE), t0 + 0.1, 0.55);
	// Dimension lines
	line(S(0, DIM_Y), S(SPAN, DIM_Y), t0 + 0.4, 0.55);
	line(S(LEFT_X, 0), S(LEFT_X, EAVE), t0 + 0.55, 0.4);
	line(S(RIGHT_X, 0), S(RIGHT_X, RIDGE), t0 + 0.65, 0.45);
	// Architectural ticks where dimension and extension lines cross
	for (const x of [0, SPAN]) tick(x, DIM_Y, t0 + 1);
	for (const y of [0, EAVE]) tick(LEFT_X, y, t0 + 1.05);
	for (const y of [0, RIDGE]) tick(RIGHT_X, y, t0 + 1.1);

	const fmt = (v: number) => v.toFixed(2).replace('.', ',');
	const sheetLabels: SheetLabel[] = [
		{ text: fmt(SPAN), position: S(SPAN / 2, DIM_Y), kind: 'dim' },
		{ text: fmt(EAVE), position: S(LEFT_X, EAVE / 2), kind: 'dim-v' },
		{ text: fmt(RIDGE), position: S(RIGHT_X, RIDGE / 2), kind: 'dim-v' },
		{ text: 'A', position: S(0, AXIS_Y), kind: 'eje' },
		{ text: 'B', position: S(SPAN, AXIS_Y), kind: 'eje' },
	];

	const extents = (segs: Seg[], points: V3[] = []) => {
		const lo: V3 = [Infinity, Infinity, Infinity];
		const hi: V3 = [-Infinity, -Infinity, -Infinity];
		const grow = (p: V3) => {
			for (let c = 0; c < 3; c++) {
				lo[c] = Math.min(lo[c], p[c]);
				hi[c] = Math.max(hi[c], p[c]);
			}
		};
		for (const s of segs) {
			grow(s.a);
			grow(s.b);
			if (s.da) grow([s.a[0] + s.da[0], s.a[1] + s.da[1], s.a[2] + s.da[2]]);
		}
		points.forEach(grow);
		return { lo, hi };
	};
	const structure = [footings, primary, gable, secondary, loads].flat();
	const { lo: min, hi: max } = extents(
		[...axes, ...structure],
		bubbles.map((b) => b.position),
	);
	const core = extents(structure);

	const corners = (lo: V3, hi: V3) => {
		const out: number[] = [];
		for (const x of [lo[0], hi[0]]) for (const y of [lo[1], hi[1]]) for (const z of [lo[2], hi[2]]) out.push(x, y, z);
		return new Float32Array(out);
	};

	return {
		axes: pack(axes),
		footings: pack(footings),
		primary: pack(primary),
		gable: pack(gable),
		secondary: pack(secondary),
		loads: pack(loads),
		dims: pack(dims),
		bubbles,
		sheetLabels,
		amplification,
		bounds: { min, max },
		hull: corners(min, max),
		core: corners(core.lo, core.hi),
		// As wide as the plan axes, so the flattened model fits the sheet with even margins
		sheet: corners([wx(-7.5), AXIS_Y - 1, zf], [wx(SPAN + 7.5), RIDGE + 0.9, zf]),
	};
}
