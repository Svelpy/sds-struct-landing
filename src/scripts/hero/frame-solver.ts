/**
 * Plane-frame analysis by the direct stiffness method.
 * Units: kN, m. Three DOFs per node: u (x), v (y), θ (counter-clockwise).
 */

export interface FrameNode {
	x: number;
	y: number;
}

export interface FrameElement {
	i: number;
	j: number;
	/** Area (m²) */
	A: number;
	/** Second moment of area (m⁴) */
	I: number;
}

export interface FrameModel {
	nodes: FrameNode[];
	elements: FrameElement[];
	/** Young's modulus (kN/m²) */
	E: number;
	/** node index → [u, v, θ] restrained */
	supports: Map<number, [boolean, boolean, boolean]>;
	/** node index → [Fx, Fy, Mz] */
	loads: Map<number, [number, number, number]>;
}

export interface ElementForces {
	/** Axial force, tension positive (kN) */
	N: number;
	/** End moments in local axes (kN·m) */
	Mi: number;
	Mj: number;
}

export interface FrameResult {
	/** Global displacements, 3 per node */
	displacements: Float64Array;
	forces: ElementForces[];
}

function geometry(model: FrameModel, el: FrameElement) {
	const a = model.nodes[el.i];
	const b = model.nodes[el.j];
	const dx = b.x - a.x;
	const dy = b.y - a.y;
	const L = Math.hypot(dx, dy);
	return { L, c: dx / L, s: dy / L };
}

/** 6×6 local stiffness matrix, row-major. */
function localStiffness(E: number, A: number, I: number, L: number) {
	const a = (E * A) / L;
	const b = (12 * E * I) / L ** 3;
	const c = (6 * E * I) / L ** 2;
	const d = (4 * E * I) / L;
	const e = (2 * E * I) / L;
	// prettier-ignore
	return [
		 a,  0,  0, -a,  0,  0,
		 0,  b,  c,  0, -b,  c,
		 0,  c,  d,  0, -c,  e,
		-a,  0,  0,  a,  0,  0,
		 0, -b, -c,  0,  b, -c,
		 0,  c,  e,  0, -c,  d,
	];
}

/** global → local: d_local = T · d_global */
function toLocal(c: number, s: number, g: ArrayLike<number>) {
	return [
		c * g[0] + s * g[1],
		-s * g[0] + c * g[1],
		g[2],
		c * g[3] + s * g[4],
		-s * g[3] + c * g[4],
		g[5],
	];
}

export function solveFrame(model: FrameModel): FrameResult {
	const n = model.nodes.length * 3;
	const K = new Float64Array(n * n);
	const F = new Float64Array(n);

	for (const el of model.elements) {
		const { L, c, s } = geometry(model, el);
		const k = localStiffness(model.E, el.A, el.I, L);
		// T (6×6 block-diagonal rotation), kg = Tᵀ k T
		const T = new Float64Array(36);
		for (const o of [0, 3]) {
			T[(o + 0) * 6 + o + 0] = c;
			T[(o + 0) * 6 + o + 1] = s;
			T[(o + 1) * 6 + o + 0] = -s;
			T[(o + 1) * 6 + o + 1] = c;
			T[(o + 2) * 6 + o + 2] = 1;
		}
		const kT = new Float64Array(36);
		for (let r = 0; r < 6; r++)
			for (let col = 0; col < 6; col++) {
				let sum = 0;
				for (let m = 0; m < 6; m++) sum += k[r * 6 + m] * T[m * 6 + col];
				kT[r * 6 + col] = sum;
			}
		const dofs = [el.i * 3, el.i * 3 + 1, el.i * 3 + 2, el.j * 3, el.j * 3 + 1, el.j * 3 + 2];
		for (let r = 0; r < 6; r++)
			for (let col = 0; col < 6; col++) {
				let sum = 0;
				for (let m = 0; m < 6; m++) sum += T[m * 6 + r] * kT[m * 6 + col];
				K[dofs[r] * n + dofs[col]] += sum;
			}
	}

	for (const [node, load] of model.loads) {
		F[node * 3] += load[0];
		F[node * 3 + 1] += load[1];
		F[node * 3 + 2] += load[2];
	}

	for (const [node, fixed] of model.supports) {
		fixed.forEach((isFixed, k) => {
			if (!isFixed) return;
			const d = node * 3 + k;
			for (let m = 0; m < n; m++) {
				K[d * n + m] = 0;
				K[m * n + d] = 0;
			}
			K[d * n + d] = 1;
			F[d] = 0;
		});
	}

	const displacements = gaussSolve(K, F, n);

	const forces = model.elements.map((el) => {
		const { L, c, s } = geometry(model, el);
		const k = localStiffness(model.E, el.A, el.I, L);
		const g = [el.i * 3, el.i * 3 + 1, el.i * 3 + 2, el.j * 3, el.j * 3 + 1, el.j * 3 + 2].map(
			(d) => displacements[d],
		);
		const d = toLocal(c, s, g);
		const f = new Array(6).fill(0);
		for (let r = 0; r < 6; r++) for (let m = 0; m < 6; m++) f[r] += k[r * 6 + m] * d[m];
		return { N: f[3], Mi: f[2], Mj: f[5] };
	});

	return { displacements, forces };
}

/** Dense Gaussian elimination with partial pivoting. K and F are consumed. */
function gaussSolve(K: Float64Array, F: Float64Array, n: number) {
	for (let col = 0; col < n; col++) {
		let pivot = col;
		for (let r = col + 1; r < n; r++)
			if (Math.abs(K[r * n + col]) > Math.abs(K[pivot * n + col])) pivot = r;
		if (pivot !== col) {
			for (let m = 0; m < n; m++) {
				const t = K[col * n + m];
				K[col * n + m] = K[pivot * n + m];
				K[pivot * n + m] = t;
			}
			const t = F[col];
			F[col] = F[pivot];
			F[pivot] = t;
		}
		const p = K[col * n + col];
		if (Math.abs(p) < 1e-14) throw new Error('Singular stiffness matrix');
		for (let r = col + 1; r < n; r++) {
			const factor = K[r * n + col] / p;
			if (factor === 0) continue;
			for (let m = col; m < n; m++) K[r * n + m] -= factor * K[col * n + m];
			F[r] -= factor * F[col];
		}
	}
	const x = new Float64Array(n);
	for (let r = n - 1; r >= 0; r--) {
		let sum = F[r];
		for (let m = r + 1; m < n; m++) sum -= K[r * n + m] * x[m];
		x[r] = sum / K[r * n + r];
	}
	return x;
}
