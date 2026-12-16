import { MathUtils, Matrix4, type PerspectiveCamera, Vector3 } from 'three';
import type { Orbit, Rect } from './framing';

const UP = new Vector3(0, 1, 0);

export interface Placement {
	/** Distance from the subject centre along the view axis */
	distance: number;
	/** Sideways shift of the camera, parallel to the image plane */
	sx: number;
	sy: number;
}

/**
 * Fits a perspective camera so that every subject point projects inside a screen rect.
 * The camera keeps its orbit direction and slides parallel to the image plane, so the
 * subject can sit off-centre (e.g. beside a text column) without changing the view angle.
 */
export class Framer {
	private xs: Float64Array;
	private ys: Float64Array;
	private zs: Float64Array;
	private n = 0;
	readonly back = new Vector3();
	readonly right = new Vector3();
	readonly up = new Vector3();
	private readonly fwd = new Vector3();
	private readonly basis = new Matrix4();

	constructor(capacity = 64) {
		this.xs = new Float64Array(capacity);
		this.ys = new Float64Array(capacity);
		this.zs = new Float64Array(capacity);
	}

	private orient(az: number, el: number) {
		const ce = Math.cos(el);
		this.back.set(Math.sin(az) * ce, Math.sin(el), Math.cos(az) * ce);
		this.fwd.copy(this.back).negate();
		this.right.crossVectors(this.fwd, UP).normalize();
		this.up.crossVectors(this.right, this.fwd);
	}

	/** Projects the subject into the camera basis for this orbit (call before place). */
	load(points: ArrayLike<number>, center: Vector3, orbit: Orbit) {
		this.orient(orbit.az, orbit.el);
		const n = points.length / 3;
		if (n > this.xs.length) {
			this.xs = new Float64Array(n);
			this.ys = new Float64Array(n);
			this.zs = new Float64Array(n);
		}
		const { right: r, up: u, fwd: f } = this;
		for (let i = 0; i < n; i++) {
			const dx = points[i * 3] - center.x;
			const dy = points[i * 3 + 1] - center.y;
			const dz = points[i * 3 + 2] - center.z;
			this.xs[i] = dx * r.x + dy * r.y + dz * r.z;
			this.ys[i] = dx * u.x + dy * u.y + dz * u.z;
			this.zs[i] = dx * f.x + dy * f.y + dz * f.z;
		}
		this.n = n;
	}

	/** Smallest distance (and shift) that keeps the loaded subject inside rect. */
	place(fovDeg: number, aspect: number, rect: Rect, out: Placement = { distance: 1, sx: 0, sy: 0 }) {
		const ty = Math.tan(MathUtils.degToRad(fovDeg) / 2);
		const tx = ty * aspect;
		const { xs, ys, zs, n } = this;
		let zMin = Infinity;
		for (let i = 0; i < n; i++) zMin = Math.min(zMin, zs[i]);

		const solve = (d: number, write: boolean) => {
			let xLo = -Infinity;
			let xHi = Infinity;
			let yLo = -Infinity;
			let yHi = Infinity;
			for (let i = 0; i < n; i++) {
				const depth = d + zs[i];
				const kx = depth * tx;
				const ky = depth * ty;
				// l ≤ (x − sx) / kx ≤ r   ⇔   x − r·kx ≤ sx ≤ x − l·kx
				const a = xs[i] - rect.r * kx;
				const b = xs[i] - rect.l * kx;
				const c = ys[i] - rect.t * ky;
				const e = ys[i] - rect.b * ky;
				if (a > xLo) xLo = a;
				if (b < xHi) xHi = b;
				if (c > yLo) yLo = c;
				if (e < yHi) yHi = e;
			}
			if (write) {
				out.sx = (xLo + xHi) / 2;
				out.sy = (yLo + yHi) / 2;
			}
			return xLo <= xHi && yLo <= yHi;
		};

		let lo = Math.max(1e-3, -zMin + 1e-3);
		let hi = Math.max(lo * 2, 1);
		while (!solve(hi, false) && hi < 1e8) hi *= 2;
		for (let k = 0; k < 36; k++) {
			const mid = Math.sqrt(lo * hi);
			if (solve(mid, false)) hi = mid;
			else lo = mid;
		}
		solve(hi, true);
		out.distance = hi;
		return out;
	}

	/** Positions and orients the camera for a placement computed with the current orbit. */
	apply(camera: PerspectiveCamera, center: Vector3, fovDeg: number, aspect: number, p: Placement, depth: number) {
		camera.position
			.copy(center)
			.addScaledVector(this.back, p.distance)
			.addScaledVector(this.right, p.sx)
			.addScaledVector(this.up, p.sy);
		this.basis.makeBasis(this.right, this.up, this.back);
		camera.quaternion.setFromRotationMatrix(this.basis);
		camera.fov = fovDeg;
		camera.aspect = aspect;
		camera.near = Math.max(0.01, p.distance - depth);
		camera.far = p.distance + depth;
		camera.updateProjectionMatrix();
		camera.updateMatrixWorld();
	}
}
