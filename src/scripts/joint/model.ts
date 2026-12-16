/**
 * Knee joint of a portal frame, the kind of connection SDS models with finite elements:
 * an I-section column, a haunched rafter welded to an extended end plate, ten high-strength
 * bolts and the column web stiffeners. Everything is built from plates, so each piece can
 * carry an element mesh and a stress value per vertex.
 *
 * Coordinates in metres: column axis on y, rafter rising along +x, z across the flanges.
 * The stress field is illustrative: hot spots where such a joint concentrates stress.
 */

export type V3 = [number, number, number];

export interface PieceGeometry {
	positions: Float32Array;
	normals: Float32Array;
	stress: Float32Array;
	index: Uint32Array;
	/** Outline edges, 6 floats per segment */
	edges: Float32Array;
	/** Element mesh lines, 6 floats per segment */
	mesh: Float32Array;
	/** Axis-aligned box of the piece in its local coordinates */
	min: V3;
	max: V3;
}

export interface Piece {
	id: string;
	geometry: PieceGeometry;
	/** Where the local origin sits when assembled */
	origin: V3;
	/** Offset of the piece in the exploded view */
	explode: V3;
	/** Assembly window within the montage (0 … 1) */
	assemble: [number, number];
	/** Turns about the local x axis while it goes in (bolts and nuts) */
	spin: number;
	/** Order in which the piece is drawn in the first stage (0 … 1) */
	draw: number;
	/** Piece whose motion this one shares on top of its own (the rafter rides on its end plate) */
	follows?: string;
}

export interface JointLabel {
	text: string;
	/** Piece the label rides with, and its position in that piece's local coordinates */
	piece: string;
	at: V3;
	side: 'left' | 'right' | 'up';
}

/* ------------------------------------------------------------------ dimensions */

const COL = { d: 0.42, b: 0.26, tf: 0.02, tw: 0.012, y0: -1.3, y1: 0.86 };
const EP = { t: 0.025, y0: -0.17, y1: 0.8, b: 0.26 };
const RAF = { tf: 0.016, tw: 0.01, b: 0.22, depth: 0.4, haunch: 0.78, haunchLen: 1.05, len: 2.45, slope: 0.1 };
const X_FACE = COL.d / 2; // column flange face
const X0 = X_FACE + EP.t; // end plate outer face, where the rafter starts
const X1 = X0 + RAF.len;
const Y_TOP = 0.66; // rafter top at the end plate
const BOLT_Z = 0.075;
const BOLT_ROWS = [0.735, 0.585, 0.4, 0.16, -0.07];
const ELEMENT = 0.036; // target element size (m)

const yT = (x: number) => Y_TOP + (x - X0) * RAF.slope;
const yB = (x: number) => yT(x) - RAF.depth;
const yH = (x: number) => {
	const xe = X0 + RAF.haunchLen;
	if (x >= xe) return yB(x);
	const k = (x - X0) / RAF.haunchLen;
	return yT(X0) - RAF.haunch + (yB(xe) - (yT(X0) - RAF.haunch)) * k;
};

/* ------------------------------------------------------------------ stress */

const smoothstep = (a: number, b: number, v: number) => {
	const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
	return t * t * (3 - 2 * t);
};

/** Illustrative von Mises stress, as a fraction of the yield stress. */
export function stressAt(x: number, y: number, z: number): number {
	const g = (cx: number, cy: number, cz: number, rx: number, ry: number, rz: number) =>
		Math.exp(-(((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 + ((z - cz) / rz) ** 2));
	let s = 0.1;
	// Tension bolts above and below the top flange: plate bending around the holes
	for (const bz of [BOLT_Z, -BOLT_Z]) {
		s += 0.5 * g(X_FACE + 0.01, 0.735, bz, 0.05, 0.05, 0.04);
		s += 0.42 * g(X_FACE + 0.01, 0.585, bz, 0.05, 0.05, 0.04);
	}
	// Column flange and stiffener at the level of the rafter top flange
	s += 0.38 * g(X_FACE - 0.02, Y_TOP - 0.01, 0, 0.06, 0.1, 0.16);
	s += 0.3 * g(0, Y_TOP - 0.01, 0, 0.22, 0.03, 0.14);
	// Haunch flange in compression where it meets the end plate
	s += 0.55 * g(X0 + 0.12, yH(X0 + 0.12), 0, 0.2, 0.06, 0.12);
	s += 0.28 * g(0, yH(X0), 0, 0.22, 0.03, 0.14);
	// Rafter top flange in tension next to the plate
	s += 0.3 * g(X0 + 0.3, Y_TOP - 0.01, 0, 0.32, 0.03, 0.12);
	// Panel zone of the column web: a diagonal shear band between the stiffeners
	if (Math.abs(z) < COL.tw && Math.abs(x) < COL.d / 2 && y > yH(X0) && y < Y_TOP) {
		const u = x / (COL.d / 2);
		const v = (y - (Y_TOP + yH(X0)) / 2) / ((Y_TOP - yH(X0)) / 2);
		s += 0.16 + 0.3 * Math.exp(-((u - v) ** 2) / 0.3);
	}
	// Far from the joint the members are lightly used
	const d = Math.hypot(x - 0.15, (y - 0.3) * 0.9);
	s *= 1 - 0.5 * smoothstep(0.55, 1.7, d);
	return Math.min(0.88, s);
}

/* ------------------------------------------------------------------ builders */

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const norm = (a: V3): V3 => scale(a, 1 / (len(a) || 1));
const lerp3 = (a: V3, b: V3, t: number): V3 => add(a, scale(sub(b, a), t));

class Builder {
	positions: number[] = [];
	normals: number[] = [];
	stress: number[] = [];
	index: number[] = [];
	edges: number[] = [];
	mesh: number[] = [];
	min: V3 = [Infinity, Infinity, Infinity];
	max: V3 = [-Infinity, -Infinity, -Infinity];
	/** Where local coordinates sit when assembled (for the stress lookup) */
	private origin: V3;

	constructor(origin: V3 = [0, 0, 0]) {
		this.origin = origin;
	}

	private vertex(p: V3, n: V3, s?: number) {
		this.positions.push(...p);
		this.normals.push(...n);
		const w = add(p, this.origin);
		this.stress.push(s ?? stressAt(w[0], w[1], w[2]));
		for (let c = 0; c < 3; c++) {
			this.min[c] = Math.min(this.min[c], p[c]);
			this.max[c] = Math.max(this.max[c], p[c]);
		}
		return this.positions.length / 3 - 1;
	}

	/** A bilinear patch a-b-c-d (in order around), split into nu × nv cells facing `out`. */
	patch(a: V3, b: V3, c: V3, d: V3, nu: number, nv: number, out: V3, meshLines: boolean, s?: number) {
		const at = (u: number, v: number) => lerp3(lerp3(a, b, u), lerp3(d, c, u), v);
		const n = norm(out);
		const base = this.positions.length / 3;
		for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) this.vertex(at(i / nu, j / nv), n, s);
		const id = (i: number, j: number) => base + j * (nu + 1) + i;
		// Winding that faces the outward normal
		const flip = dot(cross(sub(b, a), sub(d, a)), n) < 0;
		for (let j = 0; j < nv; j++)
			for (let i = 0; i < nu; i++) {
				const q = [id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j + 1)];
				if (flip) this.index.push(q[0], q[2], q[1], q[0], q[3], q[2]);
				else this.index.push(q[0], q[1], q[2], q[0], q[2], q[3]);
			}
		if (meshLines) {
			for (let i = 0; i <= nu; i++) this.mesh.push(...at(i / nu, 0), ...at(i / nu, 1));
			for (let j = 0; j <= nv; j++) this.mesh.push(...at(0, j / nv), ...at(1, j / nv));
		}
	}

	/** A plate: a planar quad profile extruded by `thick` (a vector). */
	prism(q: [V3, V3, V3, V3], thick: V3, meshLines = true) {
		const top = q.map((p) => add(p, thick)) as [V3, V3, V3, V3];
		const centroid = scale(add(add(q[0], q[1]), add(q[2], q[3])), 0.25);
		const cells = (a: V3, b: V3) => Math.max(1, Math.round(len(sub(b, a)) / ELEMENT));
		const nu = cells(q[0], q[1]);
		const nv = cells(q[0], q[3]);
		const nt = Math.max(1, Math.round(len(thick) / ELEMENT));
		const tn = norm(thick);
		this.patch(q[0], q[1], q[2], q[3], nu, nv, scale(tn, -1), meshLines);
		this.patch(top[0], top[1], top[2], top[3], nu, nv, tn, meshLines);
		for (let e = 0; e < 4; e++) {
			const a = q[e];
			const b = q[(e + 1) % 4];
			let out = norm(cross(sub(b, a), tn));
			const mid = scale(add(a, b), 0.5);
			if (dot(out, sub(mid, centroid)) < 0) out = scale(out, -1);
			this.patch(a, b, add(b, thick), add(a, thick), e % 2 === 0 ? nu : nv, nt, out, meshLines);
			this.edges.push(...a, ...b, ...top[e], ...top[(e + 1) % 4], ...a, ...top[e]);
		}
	}

	/** Axis-aligned box from two corners. */
	box(lo: V3, hi: V3, meshLines = true) {
		this.prism(
			[
				[lo[0], lo[1], lo[2]],
				[hi[0], lo[1], lo[2]],
				[hi[0], hi[1], lo[2]],
				[lo[0], hi[1], lo[2]],
			],
			[0, 0, hi[2] - lo[2]],
			meshLines,
		);
	}

	/** Cylinder or prism along local x, from x0 to x1. Flat sides when `sides` is small (hex). */
	cylinder(x0: number, x1: number, r: number, sides: number, s: number, phase = 0) {
		const ring = (i: number): [number, number] => {
			const a = phase + (i / sides) * Math.PI * 2;
			return [Math.cos(a) * r, Math.sin(a) * r];
		};
		const flat = sides <= 8;
		for (let i = 0; i < sides; i++) {
			const [y0, z0] = ring(i);
			const [y1, z1] = ring(i + 1);
			const a: V3 = [x0, y0, z0];
			const b: V3 = [x0, y1, z1];
			const mid = (phase + ((i + 0.5) / sides) * Math.PI * 2);
			const out: V3 = flat ? [0, Math.cos(mid), Math.sin(mid)] : [0, (y0 + y1) / 2, (z0 + z1) / 2];
			this.patch(a, b, [x1, y1, z1], [x1, y0, z0], 1, 1, out, false, s);
			this.edges.push(x0, y0, z0, x0, y1, z1, x1, y0, z0, x1, y1, z1);
			if (flat) this.edges.push(x0, y0, z0, x1, y0, z0);
			// End caps as thin wedges from the axis
			this.patch([x0, 0, 0], [x0, 0, 0], b, a, 1, 1, [-1, 0, 0], false, s);
			this.patch([x1, 0, 0], [x1, 0, 0], [x1, y1, z1], [x1, y0, z0], 1, 1, [1, 0, 0], false, s);
		}
	}

	build(): PieceGeometry {
		return {
			positions: new Float32Array(this.positions),
			normals: new Float32Array(this.normals),
			stress: new Float32Array(this.stress),
			index: new Uint32Array(this.index),
			edges: new Float32Array(this.edges),
			mesh: new Float32Array(this.mesh),
			min: this.min,
			max: this.max,
		};
	}
}

/* ------------------------------------------------------------------ pieces */

export function buildJoint(): { pieces: Piece[]; labels: JointLabel[]; seed: V3; probe: V3 } {
	const pieces: Piece[] = [];
	const piece = (
		id: string,
		make: (b: Builder) => void,
		opts: Partial<Omit<Piece, 'id' | 'geometry'>> & { explode: V3; assemble: [number, number]; draw: number },
	) => {
		const origin = opts.origin ?? [0, 0, 0];
		const b = new Builder(origin);
		make(b);
		pieces.push({ id, geometry: b.build(), origin, spin: 0, ...opts });
	};

	const { d, b: bf, tf, tw, y0, y1 } = COL;

	piece(
		'column',
		(b) => {
			b.box([-d / 2, y0, -bf / 2], [-d / 2 + tf, y1, bf / 2]);
			b.box([d / 2 - tf, y0, -bf / 2], [d / 2, y1, bf / 2]);
			b.box([-d / 2 + tf, y0, -tw / 2], [d / 2 - tf, y1, tw / 2]);
		},
		{ explode: [0, 0, 0], assemble: [0, 0], draw: 0 },
	);

	piece('cap', (b) => b.box([-d / 2, y1, -bf / 2], [d / 2, y1 + 0.02, bf / 2]), {
		explode: [0, 0.5, 0],
		assemble: [0.08, 0.3],
		draw: 0.18,
	});

	// Web stiffeners at the levels of the rafter flanges, both sides of the web
	const stiffY = [Y_TOP - RAF.tf / 2, yH(X0) + RAF.tf / 2];
	stiffY.forEach((ys, level) => {
		for (const side of [1, -1]) {
			const z0 = side > 0 ? tw / 2 : -bf / 2 + 0.012;
			const z1 = side > 0 ? bf / 2 - 0.012 : -tw / 2;
			piece(
				`stiffener-${level}-${side > 0 ? 'a' : 'b'}`,
				(b) => b.box([-d / 2 + tf, ys - 0.007, z0], [d / 2 - tf, ys + 0.007, z1]),
				{
					explode: [0, 0, 0.5 * side],
					assemble: [0 + level * 0.06, 0.24 + level * 0.06],
					draw: 0.24 + level * 0.04,
				},
			);
		}
	});

	piece('endplate', (b) => b.box([X_FACE, EP.y0, -EP.b / 2], [X0, EP.y1, EP.b / 2]), {
		explode: [0.55, 0, 0],
		assemble: [0.3, 0.5],
		draw: 0.36,
	});

	// Rafter: top flange, haunch and constant-depth web, haunch flange and bottom flange
	piece(
		'rafter',
		(b) => {
			const xe = X0 + RAF.haunchLen;
			const zf = RAF.b / 2;
			const zw = RAF.tw / 2;
			const P = (x: number, y: number, z: number): V3 => [x, y, z];
			b.prism([P(X0, yT(X0) - RAF.tf, -zf), P(X1, yT(X1) - RAF.tf, -zf), P(X1, yT(X1), -zf), P(X0, yT(X0), -zf)], [0, 0, 2 * zf]);
			b.prism(
				[P(X0, yH(X0) + RAF.tf, -zw), P(xe, yB(xe) + RAF.tf, -zw), P(xe, yT(xe) - RAF.tf, -zw), P(X0, yT(X0) - RAF.tf, -zw)],
				[0, 0, 2 * zw],
			);
			b.prism(
				[P(xe, yB(xe) + RAF.tf, -zw), P(X1, yB(X1) + RAF.tf, -zw), P(X1, yT(X1) - RAF.tf, -zw), P(xe, yT(xe) - RAF.tf, -zw)],
				[0, 0, 2 * zw],
			);
			b.prism([P(X0, yH(X0), -zf), P(xe, yB(xe), -zf), P(xe, yB(xe) + RAF.tf, -zf), P(X0, yH(X0) + RAF.tf, -zf)], [0, 0, 2 * zf]);
			b.prism([P(xe, yB(xe), -zf), P(X1, yB(X1), -zf), P(X1, yB(X1) + RAF.tf, -zf), P(xe, yB(xe) + RAF.tf, -zf)], [0, 0, 2 * zf]);
		},
		// First it closes onto its end plate (the shop weld), then both go onto the column
		{ explode: [0.5, 0, 0], assemble: [0.16, 0.3], draw: 0.48, follows: 'endplate' },
	);

	// Bolts: head, washer and shank; the nut and its washer go on from inside the column
	const boltStress = [0.78, 0.7, 0.42, 0.34, 0.3];
	let k = 0;
	BOLT_ROWS.forEach((by, row) => {
		for (const bz of [BOLT_Z, -BOLT_Z]) {
			const origin: V3 = [0, by, bz];
			const s = boltStress[row];
			const start = 0.52 + k * 0.024;
			piece(
				`bolt-${k}`,
				(b) => {
					b.cylinder(X_FACE - 0.058, X0 + 0.004, 0.01, 14, s);
					b.cylinder(X0, X0 + 0.004, 0.02, 16, s * 0.9);
					b.cylinder(X0 + 0.004, X0 + 0.018, 0.0185, 6, s * 0.75, Math.PI / 6);
				},
				{ origin, explode: [0.62, 0, 0], assemble: [start, start + 0.16], spin: Math.PI * 6, draw: 0.62 + k * 0.012 },
			);
			piece(
				`nut-${k}`,
				(b) => {
					b.cylinder(X_FACE - tf - 0.004, X_FACE - tf, 0.02, 16, s * 0.9);
					b.cylinder(X_FACE - tf - 0.02, X_FACE - tf - 0.004, 0.0185, 6, s, Math.PI / 6);
				},
				{
					origin,
					explode: [-0.1, 0, 0.42 * Math.sign(bz)],
					assemble: [start + 0.12, start + 0.26],
					spin: -Math.PI * 4,
					draw: 0.66 + k * 0.012,
				},
			);
			k++;
		}
	});

	const labels: JointLabel[] = [
		{ text: 'Columna', piece: 'column', at: [-d / 2, -0.75, bf / 2], side: 'left' },
		{ text: 'Placa de tapa', piece: 'cap', at: [-d / 2, y1 + 0.02, 0], side: 'left' },
		{ text: 'Rigidizadores', piece: 'stiffener-0-a', at: [-0.1, Y_TOP, bf / 2 - 0.012], side: 'left' },
		{ text: 'Placa de extremo y pernos', piece: 'endplate', at: [X0, EP.y1, EP.b / 2], side: 'right' },
		{ text: 'Viga con cartela', piece: 'rafter', at: [X0 + 1.7, yT(X0 + 1.7), -RAF.b / 2], side: 'up' },
	];

	return {
		pieces,
		labels,
		seed: [X_FACE, Y_TOP, 0],
		// Where the column flange meets the upper stiffener: the highest stress of the joint
		probe: [X_FACE - tf, Y_TOP, bf / 2 - 0.012],
	};
}

/** Box around the connection itself, for the close-up framing of the analysis. */
export const CORE_BOX = { min: [-0.3, -0.32, -0.2] as V3, max: [0.95, 0.92, 0.2] as V3 };
