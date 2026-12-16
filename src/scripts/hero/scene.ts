import {
	AdditiveBlending,
	Color,
	InterleavedBufferAttribute,
	Mesh,
	PerspectiveCamera,
	PlaneGeometry,
	Scene,
	ShaderMaterial,
	Vector3,
	WebGLRenderer,
} from 'three';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { CSS2DObject, CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { Framer, type Placement } from '../framer';
import { keyedAt, orbitAt, type Rect } from '../framing';
import { clamp01, easeOut, stateAt } from './timeline';
import { buildWarehouse, type SegmentGroup } from './warehouse';

export interface HeroView {
	/** Screen region the model is framed into (normalised device coordinates) */
	rect: Rect;
	/** Extra orbit from the idle drift and mouse drag (rad) */
	azimuthOffset: number;
	elevationOffset: number;
}

export interface HeroScene {
	/** Draw the scene at sequence time t (s). */
	render(t: number, view: HeroView): void;
	resize(width: number, height: number): void;
	dispose(): void;
	amplification: number;
}

/**
 * Camera path, keyed to the sequence time: plan view while the axes are set out, an
 * axonometric as the frames rise, low over the windward wall for the loads, down the
 * length of the building for the analysis (every frame sways together), aerial for the
 * verification, then a dolly zoom that flattens the model into the frame elevation.
 */
const SHOTS = [
	{ at: 0, az: -2.62, el: 1.16, fov: 24, core: 0 },
	{ at: 1.2, az: -2.56, el: 1.08, fov: 25, core: 0 },
	{ at: 4.4, az: -2.34, el: 0.47, fov: 30, core: 0 },
	{ at: 5.4, az: -2.28, el: 0.44, fov: 30, core: 0.25 },
	{ at: 6.6, az: -1.98, el: 0.25, fov: 36, core: 0.8 },
	{ at: 7.9, az: -2.04, el: 0.23, fov: 36, core: 0.8 },
	{ at: 9.0, az: -2.88, el: 0.15, fov: 40, core: 1 },
	{ at: 10.9, az: -2.97, el: 0.17, fov: 40, core: 1 },
	{ at: 12.0, az: -1.62, el: 0.62, fov: 30, core: 0.35 },
	{ at: 13.4, az: -1.44, el: 0.58, fov: 30, core: 0.35 },
	{ at: 14.9, az: 0, el: 0, fov: 0.6, core: 0 },
] as const;

/** Blueprint ink on the navy stage */
const INK = {
	axes: '#5b86b3',
	footing: '#7393b4',
	primary: '#eaf4ff',
	gable: '#bcd6f0',
	secondary: '#7fb0e0',
	ghost: '#46698f',
	analysis: '#79c6ff',
	load: '#ffb547',
	sheet: '#f2f8ff',
	dims: '#9fcaf3',
	grid: '#4f86c0',
};

const css = (name: string, fallback: string) =>
	getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

export function createHeroScene(canvas: HTMLCanvasElement, labelHost: HTMLElement): HeroScene {
	const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
	renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
	renderer.setClearColor(0x000000, 0);

	const scene = new Scene();
	const camera = new PerspectiveCamera(30, 1, 0.1, 1000);
	const labels = new CSS2DRenderer();
	labels.domElement.classList.add('hero-labels');
	labelHost.appendChild(labels.domElement);

	const model = buildWarehouse();

	const color = {
		axes: new Color(INK.axes),
		footing: new Color(INK.footing),
		primary: new Color(INK.primary),
		gable: new Color(INK.gable),
		secondary: new Color(INK.secondary),
		ghost: new Color(INK.ghost),
		analysis: new Color(INK.analysis),
		load: new Color(INK.load),
		sheet: new Color(INK.sheet),
		dims: new Color(INK.dims),
	};
	const rampColors = [0, 1, 2, 3, 4].map((i) => new Color(css(`--color-ratio-${i}`, '#33b04a')));
	const tmp = new Color();
	const tmpRatio = new Color();
	const ratioColor = (r: number, out: Color) => {
		const x = clamp01(r) * (rampColors.length - 1);
		const i = Math.min(rampColors.length - 2, Math.floor(x));
		return out.copy(rampColors[i]).lerp(rampColors[i + 1], x - i);
	};

	/* Ground: an engineering grid that fades out with distance */
	const grid = new ShaderMaterial({
		transparent: true,
		depthWrite: false,
		depthTest: false,
		uniforms: {
			uColor: { value: new Color(INK.grid) },
			uOpacity: { value: 0 },
			uCell: { value: 2.5 },
			uRadius: { value: 92 },
		},
		vertexShader: /* glsl */ `
			varying vec2 vXZ;
			void main() {
				vec4 w = modelMatrix * vec4(position, 1.0);
				vXZ = w.xz;
				gl_Position = projectionMatrix * viewMatrix * w;
			}`,
		fragmentShader: /* glsl */ `
			uniform vec3 uColor;
			uniform float uOpacity;
			uniform float uCell;
			uniform float uRadius;
			varying vec2 vXZ;
			float lines(vec2 p, float cell) {
				vec2 q = p / cell;
				vec2 g = abs(fract(q - 0.5) - 0.5) / max(fwidth(q), vec2(1e-4));
				return 1.0 - min(min(g.x, g.y), 1.0);
			}
			void main() {
				float minor = lines(vXZ, uCell);
				float major = lines(vXZ, uCell * 4.0);
				float fade = 1.0 - smoothstep(uRadius * 0.3, uRadius, length(vXZ * vec2(1.25, 0.8)));
				float a = (minor * 0.32 + major * 0.75) * fade * uOpacity;
				if (a < 0.004) discard;
				gl_FragColor = vec4(uColor, a);
			}`,
	});
	const ground = new Mesh(new PlaneGeometry(260, 260), grid);
	ground.rotation.x = -Math.PI / 2;
	ground.position.y = -0.02;
	ground.renderOrder = -10;
	ground.frustumCulled = false;
	scene.add(ground);

	interface Layer {
		group: SegmentGroup;
		geometry: LineSegmentsGeometry;
		material: LineMaterial;
		mesh: LineSegments2;
		pos: Float32Array;
		col: Float32Array;
		base: Color;
		width: number;
	}

	const layers: Layer[] = [];
	const extraMaterials: LineMaterial[] = [];
	function layer(group: SegmentGroup, base: Color, width: number, order: number, dashed = false): Layer {
		const geometry = new LineSegmentsGeometry();
		const pos = new Float32Array(group.positions);
		const col = new Float32Array(group.count * 6);
		for (let i = 0; i < group.count * 2; i++) col.set([base.r, base.g, base.b], i * 3);
		geometry.setPositions(pos);
		geometry.setColors(col);
		const material = new LineMaterial({
			linewidth: width,
			vertexColors: true,
			transparent: true,
			depthTest: false,
			depthWrite: false,
			dashed,
			dashSize: 1.1,
			gapSize: 0.55,
		});
		const mesh = new LineSegments2(geometry, material);
		if (dashed) mesh.computeLineDistances();
		mesh.frustumCulled = false;
		mesh.renderOrder = order;
		scene.add(mesh);
		const l = { group, geometry, material, mesh, pos, col, base, width };
		layers.push(l);
		return l;
	}

	const axes = layer(model.axes, color.axes, 1, 0, true);
	const footings = layer(model.footings, color.footing, 1, 1);
	const ghost = layer(mergeGroups(model.primary, model.secondary), color.ghost, 1, 2);
	const secondary = layer(model.secondary, color.secondary, 1.1, 3);
	const gable = layer(model.gable, color.gable, 1.4, 4);
	const primary = layer(model.primary, color.primary, 1.8, 5);
	const loads = layer(model.loads, color.load, 1.5, 7);
	const dims = layer(model.dims, color.dims, 1.1, 8);

	// Soft glow under the frames: same geometry, wide translucent additive lines
	const glowMaterial = new LineMaterial({
		linewidth: 7,
		vertexColors: true,
		transparent: true,
		opacity: 0.1,
		depthTest: false,
		depthWrite: false,
		blending: AdditiveBlending,
	});
	extraMaterials.push(glowMaterial);
	const glow = new LineSegments2(primary.geometry, glowMaterial);
	glow.frustumCulled = false;
	glow.renderOrder = 4.5;
	scene.add(glow);

	/* Labels: plan bubbles, and the dimension text of the elevation sheet */
	const bubbleEls: HTMLElement[] = [];
	for (const b of model.bubbles) {
		const el = document.createElement('span');
		el.className = 'hero-eje';
		el.textContent = b.label;
		const obj = new CSS2DObject(el);
		obj.position.set(...b.position);
		scene.add(obj);
		bubbleEls.push(el);
	}
	const sheetEls: HTMLElement[] = [];
	for (const s of model.sheetLabels) {
		const el = document.createElement('span');
		el.className = s.kind === 'eje' ? 'hero-eje is-sheet' : `hero-dim${s.kind === 'dim-v' ? ' is-v' : ''}`;
		el.textContent = s.text;
		const inner = document.createElement('span');
		inner.append(el);
		const obj = new CSS2DObject(inner);
		obj.position.set(...s.position);
		scene.add(obj);
		sheetEls.push(inner);
	}

	/* Framing subjects: the whole model, then the elevation sheet */
	const { min, max } = model.bounds;
	const hullCenter = new Vector3((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
	const sheetCenter = new Vector3();
	for (let i = 0; i < 8; i++)
		sheetCenter.add(new Vector3(model.sheet[i * 3], model.sheet[i * 3 + 1], model.sheet[i * 3 + 2]));
	sheetCenter.multiplyScalar(1 / 8);
	// The sheet corners start clamped inside the model's box and move out to their place,
	// so the framing widens smoothly from the model to the sheet without clipping either
	const subject = new Float32Array(48);
	subject.set(model.hull);
	const sheetFrom = new Float32Array(24);
	for (let i = 0; i < 24; i++) {
		const c = i % 3;
		sheetFrom[i] = Math.min(max[c], Math.max(min[c], model.sheet[i]));
	}
	const center = new Vector3();
	const framer = new Framer(16);
	const placement: Placement = { distance: 1, sx: 0, sy: 0 };

	let width = 1;
	let height = 1;
	let lineScale = 1;
	function resize(w: number, h: number) {
		width = Math.max(1, w);
		height = Math.max(1, h);
		renderer.setSize(width, height, false);
		labels.setSize(width, height);
		lineScale = width < 640 ? 0.8 : 1; // narrow screens: thinner lines keep the drawing legible
		for (const l of layers) {
			l.material.resolution.set(width, height);
			l.material.linewidth = l.width * lineScale;
		}
		glowMaterial.resolution.set(width, height);
		glowMaterial.linewidth = 7 * lineScale;
	}

	function markDirty(l: Layer) {
		(l.geometry.attributes.instanceStart as InterleavedBufferAttribute).data.needsUpdate = true;
		(l.geometry.attributes.instanceColorStart as InterleavedBufferAttribute).data.needsUpdate = true;
	}

	/** Reveal segments by birth time, apply deformation and colour mixes. */
	function updateMembers(l: Layer, t: number, deform: number, blueMix: number, ratioMix: number, sheetMix: number) {
		const { group, pos, col, base } = l;
		const P = group.positions;
		const D = group.displacements;
		let drawn = group.count;
		for (let i = 0; i < group.count; i++) {
			const birth = group.birth[i];
			if (t <= birth) {
				drawn = i;
				break;
			}
			const grow = group.grow[i];
			const p = grow > 0 ? clamp01((t - birth) / grow) : 1;
			const o = i * 6;
			for (let c = 0; c < 3; c++) {
				const a = P[o + c] + D[o + c] * deform;
				const b = P[o + 3 + c] + D[o + 3 + c] * deform;
				pos[o + c] = a;
				pos[o + 3 + c] = a + (b - a) * p;
			}
			for (let e = 0; e < 2; e++) {
				const r = group.ratios[i * 2 + e];
				tmp.copy(base);
				if (blueMix > 0) tmp.lerp(color.analysis, blueMix);
				if (r >= 0 && ratioMix > 0) tmp.lerp(ratioColor(r, tmpRatio), ratioMix);
				if (sheetMix > 0) tmp.lerp(color.sheet, sheetMix);
				col[o + e * 3] = tmp.r;
				col[o + e * 3 + 1] = tmp.g;
				col[o + e * 3 + 2] = tmp.b;
			}
		}
		l.geometry.instanceCount = drawn;
		markDirty(l);
	}

	function updateLoads(t: number) {
		const { group, pos } = loads;
		const P = group.positions;
		let drawn = group.count;
		for (let i = 0; i < group.count; i++) {
			const birth = group.birth[i];
			if (t <= birth) {
				drawn = i;
				break;
			}
			const k = 1 - easeOut(clamp01((t - birth) / group.grow[i]));
			const o = i * 6;
			for (let c = 0; c < 3; c++) {
				const off = group.offsets[i * 3 + c] * k;
				pos[o + c] = P[o + c] + off;
				pos[o + 3 + c] = P[o + 3 + c] + off;
			}
		}
		loads.geometry.instanceCount = drawn;
		markDirty(loads);
	}

	function render(t: number, view: HeroView) {
		const s = stateAt(t);

		axes.material.opacity = s.axesOpacity * 0.85;
		grid.uniforms.uOpacity.value = 0.55 * s.axesOpacity * (1 - s.sheetMix);

		updateMembers(footings, t, 0, 0, 0, s.sheetMix * 0.6);
		updateMembers(secondary, t, s.deform, s.blueMix, s.ratioMix, 0);
		updateMembers(gable, t, s.deform, s.blueMix, s.ratioMix, 0);
		updateMembers(primary, t, s.deform, s.blueMix, s.ratioMix, s.sheetMix);
		secondary.material.opacity = 1 - 0.85 * s.sheetMix;
		gable.material.opacity = 1 - s.sheetMix;
		// Ten frames overlap on the sheet: their additive glow would bead at the joints
		glowMaterial.opacity = 0.1 * (1 - s.sheetMix);
		glow.visible = s.sheetMix < 0.99;
		// A drawing is crisper than the model: thinner frame lines on the sheet
		primary.material.linewidth = primary.width * lineScale * (1 - 0.32 * s.sheetMix);

		ghost.mesh.visible = s.ghostOpacity > 0.01;
		ghost.material.opacity = s.ghostOpacity;

		loads.mesh.visible = s.loadsOpacity > 0.01;
		loads.material.opacity = s.loadsOpacity;
		updateLoads(t);

		dims.mesh.visible = s.sheetMix > 0.01;
		updateMembers(dims, t, 0, 0, 0, 0);

		const bubbleAlpha = String(s.bubbleOpacity);
		for (const el of bubbleEls) el.style.opacity = bubbleAlpha;
		const sheetAlpha = String(s.sheetLabels);
		for (const el of sheetEls) el.style.opacity = sheetAlpha;

		/* Camera: keyed orbit, plus drift and drag while the model is still in 3D */
		const orbit = { ...orbitAt(SHOTS, t) };
		const free = 1 - s.sheetMix;
		orbit.az += view.azimuthOffset * free;
		orbit.el += view.elevationOffset * free;

		const k = s.sheetMix;
		const shot = keyedAt(SHOTS, t);
		const core = shot.a.core + (shot.b.core - shot.a.core) * shot.k;
		for (let i = 0; i < 24; i++) {
			subject[i] = model.hull[i] + (model.core[i] - model.hull[i]) * core;
			subject[24 + i] = sheetFrom[i] + (model.sheet[i] - sheetFrom[i]) * k;
		}
		center.copy(hullCenter).lerp(sheetCenter, k);
		const aspect = width / height;
		framer.load(subject, center, orbit);
		framer.place(orbit.fov, aspect, view.rect, placement);
		framer.apply(camera, center, orbit.fov, aspect, placement, 240);

		renderer.render(scene, camera);
		labels.render(scene, camera);
	}

	function dispose() {
		for (const l of layers) {
			l.geometry.dispose();
			l.material.dispose();
		}
		for (const m of extraMaterials) m.dispose();
		ground.geometry.dispose();
		grid.dispose();
		renderer.dispose();
		labels.domElement.remove();
	}

	return { render, resize, dispose, amplification: model.amplification };
}

function mergeGroups(a: SegmentGroup, b: SegmentGroup): SegmentGroup {
	const cat = (x: Float32Array, y: Float32Array) => {
		const out = new Float32Array(x.length + y.length);
		out.set(x);
		out.set(y, x.length);
		return out;
	};
	return {
		count: a.count + b.count,
		positions: cat(a.positions, b.positions),
		displacements: new Float32Array((a.count + b.count) * 6),
		ratios: new Float32Array((a.count + b.count) * 2).fill(-1),
		birth: new Float32Array(a.count + b.count),
		grow: new Float32Array(a.count + b.count),
		offsets: new Float32Array((a.count + b.count) * 3),
	};
}
