/**
 * The SDS mark as a building. The mark is nine floor bands seen from one corner: four grey
 * tower floors over five blue podium floors with a wing on the left, the podium roof (grey
 * triangle) and a blue slab on the right. Each band is rebuilt as a vertical ribbon in 3D and
 * each solid shape as a horizontal slab, back-projected from the mark's own drawing so that
 * from exactly one camera direction (azimuth 0, elevation VIEW_ELEVATION, orthographic) the
 * model is the mark.
 *
 * Mark coordinates: pixels of the 180 × 180 mark, x right, y down, measured from the artwork.
 */

/** Elevation of the camera that sees the mark (rad) */
export const VIEW_ELEVATION = (35 * Math.PI) / 180;

const TOP0 = 10; // top edge of the highest band
const PERIOD = 15.125; // one floor
const BAND = 7.8; // band thickness
const X_WING = 8; // left end of the podium wing
const X_V = 35.6; // wing corner; the tower bands stop here
const X_L = 69.4; // left end of the flat run
const X_R = 112.5; // right end of the flat run
const X_END = 168.5; // right end of the bands
const SL = 0.85; // slope of the left runs
const SR = 0.8; // slope of the right runs
const GROUND = TOP0 + PERIOD * 8 + BAND; // bottom edge of the lowest band

/** Mark extents, for the final framing */
export const MARK_BOX = { x0: X_WING, x1: X_END, y0: TOP0, y1: GROUND + (SL * (X_L - X_V)) + 0.4 };

const top = (i: number) => TOP0 + PERIOD * i;

export interface MarkPart {
	/** 0 … 8 from the top floor down */
	floor: number;
	color: 'blue' | 'grey';
	/** Triangles: 9 floats each */
	positions: Float32Array;
	normals: Float32Array;
	/** Outline segments: 6 floats each */
	edges: Float32Array;
}

export interface MarkModel {
	parts: MarkPart[];
	/** Corner points of everything, for framing (3 floats each) */
	points: Float32Array;
	/** Centre of the model */
	center: [number, number, number];
}

/**
 * Builds the model in metres. `scale` converts mark pixels to metres; the model sits on the
 * ground (y = 0) and is centred on x and z.
 */
export function buildMark(scale = 0.1): MarkModel {
	const s = Math.sin(VIEW_ELEVATION);
	const c = Math.cos(VIEW_ELEVATION);
	const xc = (X_WING + X_END) / 2;
	// Back-projection of a mark point at a given height: depth from the image row
	const height = (yImg: number) => (GROUND - yImg) / c; // a point on the back line (z = 0)
	const depth = (yImg: number, yTop: number) => (yImg - yTop) / s;
	const P = (x: number, h: number, z: number): [number, number, number] => [(x - xc) * scale, h * scale, z * scale];

	const parts: MarkPart[] = [];
	const points: number[] = [];

	for (let i = 0; i < 9; i++) {
		const yT = top(i);
		const blue = i >= 4;
		const yV = yT + SL * (X_L - X_V);
		// Plan polyline: x and image row of the band's top edge
		const run: [number, number][] = [];
		if (blue) run.push([X_WING, yV - SL * (X_V - X_WING)]);
		// The tower floor that meets the podium roof runs on under it, so the greys join cleanly
		else if (i === 2) run.push([X_V - 2, yV + SL * 2]);
		run.push([X_V, yV], [X_L, yT]);
		// The three lowest floors end at the corner, tucked a little under the blue slab so the
		// two blues meet without a seam
		if (i < 6) run.push([X_R, yT], [X_END, yT + SR * (X_END - X_R)]);
		else if (i === 6) run.push([X_R, yT], [X_R + 3, yT + SR * 3]);
		else run.push([X_R + 3, yT]);

		const hTop = height(yT);
		const hBottom = hTop - BAND / c;
		const pos: number[] = [];
		const nor: number[] = [];
		const edg: number[] = [];
		const plan = run.map(([x, y]) => [x, depth(y, yT)] as const);
		for (let k = 0; k < plan.length - 1; k++) {
			const [x0, z0] = plan[k];
			const [x1, z1] = plan[k + 1];
			const a = P(x0, hTop, z0);
			const b = P(x1, hTop, z1);
			const b2 = P(x1, hBottom, z1);
			const a2 = P(x0, hBottom, z0);
			pos.push(...a, ...b, ...b2, ...a, ...b2, ...a2);
			// Horizontal normal of the segment, facing the viewer of the mark (+z)
			let nx = -(z1 - z0);
			let nz = x1 - x0;
			if (nz < 0) {
				nx = -nx;
				nz = -nz;
			}
			const l = Math.hypot(nx, nz) || 1;
			for (let v = 0; v < 6; v++) nor.push(nx / l, 0, nz / l);
			edg.push(...a, ...b, ...a2, ...b2);
			if (k === 0) edg.push(...a, ...a2);
			edg.push(...b, ...b2);
			points.push(...a, ...a2, ...b, ...b2);
		}
		parts.push({
			floor: i,
			color: blue ? 'blue' : 'grey',
			positions: new Float32Array(pos),
			normals: new Float32Array(nor),
			edges: new Float32Array(edg),
		});
	}

	// Horizontal slabs: the podium roof beside the tower and the blue slab on the right
	const slab = (floor: number, color: 'blue' | 'grey', corners: [number, number][]) => {
		const yT = top(floor);
		const h = height(yT);
		const v = corners.map(([x, y]) => P(x, h, depth(y, yT)));
		const pos = [...v[0], ...v[1], ...v[2]];
		const edg = [...v[0], ...v[1], ...v[1], ...v[2], ...v[2], ...v[0]];
		for (const p of v) points.push(...p);
		parts.push({
			floor,
			color,
			positions: new Float32Array(pos),
			normals: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]),
			edges: new Float32Array(edg),
		});
	};
	// Podium roof, at the top of the first blue floor: bounded by the back line, the tower and
	// the wing (one gap inside it)
	const roofEdge = top(4) + SL * (X_L - X_V) - (PERIOD - BAND);
	slab(4, 'grey', [
		[X_V - (roofEdge - top(4)) / SL, top(4)],
		[X_V, top(4)],
		[X_V, roofEdge],
	]);
	// Blue slab at the third blue floor, down to the bottom of the lowest band
	slab(6, 'blue', [
		[X_R, top(6)],
		[X_R + (GROUND - top(6)) / SR, GROUND],
		[X_R, GROUND],
	]);

	let x0 = Infinity;
	let x1 = -Infinity;
	let y1 = -Infinity;
	let z0 = Infinity;
	let z1 = -Infinity;
	for (let k = 0; k < points.length; k += 3) {
		x0 = Math.min(x0, points[k]);
		x1 = Math.max(x1, points[k]);
		y1 = Math.max(y1, points[k + 1]);
		z0 = Math.min(z0, points[k + 2]);
		z1 = Math.max(z1, points[k + 2]);
	}
	return { parts, points: new Float32Array(points), center: [(x0 + x1) / 2, y1 / 2, (z0 + z1) / 2] };
}
