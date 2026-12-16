/**
 * Screen regions and keyframed camera orbits. Pure helpers, free of three.js, so the page
 * scripts can use them before the 3D scenes load.
 */

/** A region of the screen in normalised device coordinates (-1 … 1, y up). */
export interface Rect {
	l: number;
	r: number;
	b: number;
	t: number;
}

/** Camera direction around the subject: azimuth and elevation (rad), vertical field of view (deg). */
export interface Orbit {
	az: number;
	el: number;
	fov: number;
}

export const lerpRect = (a: Rect, b: Rect, k: number): Rect => ({
	l: a.l + (b.l - a.l) * k,
	r: a.r + (b.r - a.r) * k,
	b: a.b + (b.b - a.b) * k,
	t: a.t + (b.t - a.t) * k,
});

export function lerpOrbit(a: Orbit, b: Orbit, k: number): Orbit {
	return {
		az: a.az + (b.az - a.az) * k,
		el: a.el + (b.el - a.el) * k,
		// The field of view changes perceptually in ratios: interpolate it in log space
		fov: Math.exp(Math.log(a.fov) + (Math.log(b.fov) - Math.log(a.fov)) * k),
	};
}

/** The two keys around `at` and the eased position between them. */
export function keyedAt<T extends { at: number }>(keys: readonly T[], at: number): { a: T; b: T; k: number } {
	if (at <= keys[0].at) return { a: keys[0], b: keys[0], k: 0 };
	for (let i = 0; i < keys.length - 1; i++) {
		const a = keys[i];
		const b = keys[i + 1];
		if (at <= b.at) {
			const k = (at - a.at) / (b.at - a.at);
			return { a, b, k: k * k * (3 - 2 * k) };
		}
	}
	const last = keys[keys.length - 1];
	return { a: last, b: last, k: 0 };
}

/** Keyframed orbit: piecewise, eased between consecutive keys. */
export function orbitAt<T extends Orbit & { at: number }>(keys: readonly T[], at: number): Orbit {
	const { a, b, k } = keyedAt(keys, at);
	return lerpOrbit(a, b, k);
}
