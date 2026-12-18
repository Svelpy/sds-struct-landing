import {
	BufferAttribute,
	BufferGeometry,
	Color,
	DoubleSide,
	Group,
	LineBasicMaterial,
	LineSegments,
	Mesh,
	PerspectiveCamera,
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
import { clamp01, easeInOut, easeOut, ramp } from '../scrolly';
import { buildJoint, CORE_BOX, type JointLabel, type Piece, type V3 } from './model';

export interface JointView {
	rect: Rect;
	azimuthOffset: number;
}

export interface JointState {
	stage: number;
	stageProgress: number;
	legend: boolean;
	verified: boolean;
}

export interface JointScene {
	/** p: chapter progress, from slightly below 0 (the section scrolling in) to 1 */
	render(p: number, view: JointView): JointState;
	resize(width: number, height: number): void;
	dispose(): void;
	/** Highest stress of the model, as a fraction of the yield stress */
	readonly peak: number;
}

/** Chapter progress where each stage starts: pieces, assembly, analysis, verification. */
export const JOINT_STAGES = [0, 0.26, 0.52, 0.77, 1] as const;
const [, MONTAGE, ANALYSIS, VERIFY] = JOINT_STAGES;

const SHOTS = [
	{ at: -0.12, az: 0.9, el: 0.56, fov: 28, focus: 0 },
	{ at: 0.24, az: 0.66, el: 0.42, fov: 30, focus: 0 },
	{ at: 0.5, az: 0.5, el: 0.3, fov: 30, focus: 0.15 },
	{ at: 0.62, az: 0.4, el: 0.2, fov: 32, focus: 1 },
	{ at: 0.78, az: 0.56, el: 0.26, fov: 32, focus: 1 },
	{ at: 1, az: 0.82, el: 0.4, fov: 28, focus: 0.22 },
] as const;

const css = (name: string, fallback: string) =>
	getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

const vertexShader = /* glsl */ `
	attribute float aStress;
	uniform vec3 uOrigin;
	varying float vStress;
	varying vec3 vNormal;
	varying vec3 vAssembled;
	void main() {
		vStress = aStress;
		vNormal = normalize(normalMatrix * normal);
		vAssembled = position + uOrigin;
		gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
	}`;

const fragmentShader = /* glsl */ `
	uniform vec3 uFace;
	uniform vec3 uR0;
	uniform vec3 uR1;
	uniform vec3 uR2;
	uniform vec3 uR3;
	uniform vec3 uR4;
	uniform float uStress;
	uniform float uSweep;
	uniform vec3 uSeed;
	uniform float uOpacity;
	uniform vec3 uFront;
	varying float vStress;
	varying vec3 vNormal;
	varying vec3 vAssembled;
	vec3 ramp(float s) {
		float x = clamp(s, 0.0, 1.0) * 4.0;
		vec3 c = mix(uR0, uR1, clamp(x, 0.0, 1.0));
		c = mix(c, uR2, clamp(x - 1.0, 0.0, 1.0));
		c = mix(c, uR3, clamp(x - 2.0, 0.0, 1.0));
		return mix(c, uR4, clamp(x - 3.0, 0.0, 1.0));
	}
	void main() {
		vec3 n = normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0);
		float light = 0.56 + 0.44 * clamp(dot(n, normalize(vec3(0.35, 0.7, 0.62))), 0.0, 1.0);
		// The solution spreads out from the tension bolts as a front
		float d = distance(vAssembled, uSeed);
		float inside = 1.0 - smoothstep(uSweep - 0.06, uSweep, d);
		float front = inside * smoothstep(uSweep - 0.06, uSweep, d + 0.03) * step(0.01, uSweep) * step(uSweep, 2.5);
		vec3 c = mix(uFace, ramp(vStress), uStress * inside);
		c = mix(c, uFront, front * 0.7);
		gl_FragColor = vec4(c * light, uOpacity);
		#include <colorspace_fragment>
	}`;

interface Part {
	def: Piece;
	group: Group;
	spinner: Group;
	solid: Mesh;
	material: ShaderMaterial;
	edges: LineSegmentsGeometry;
	edgeCount: number;
	/** Corners of the piece box in its local coordinates, for framing */
	corners: V3[];
	/** Current displacement from the assembled position */
	offset: Vector3;
}

export function createJointScene(canvas: HTMLCanvasElement, labelHost: HTMLElement): JointScene {
	const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
	renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
	renderer.setClearColor(0x000000, 0);

	const scene = new Scene();
	const camera = new PerspectiveCamera(30, 1, 0.01, 100);
	const labels = new CSS2DRenderer();
	labels.domElement.classList.add('joint-labels');
	labelHost.appendChild(labels.domElement);

	const { pieces, labels: labelDefs, seed, probe } = buildJoint();

	/* Two tones: light lines on the navy blueprint, or ink lines on a light sheet
	   (data-tone="light" on the section) */
	const light = Boolean(canvas.closest('[data-tone="light"]'));
	const tone = light
		? { face: '#dfe7ef', front: '#0f65b0', edge: 0x0e2742, edgeMesh: 0x0e2742, xray: 0x0f65b0, mesh: 0x0e2742 }
		: { face: '#16406b', front: '#a9d6ff', edge: 0xd6e8fa, edgeMesh: 0x06182b, xray: 0x8fc2f0, mesh: 0x051526 };

	/* Faces: blueprint navy until the analysis front floods them with the stress colours */
	const shared = {
		uFace: { value: new Color(tone.face) },
		uFront: { value: new Color(tone.front) },
		uR0: { value: new Color(css('--color-ratio-0', '#2f5bd1')) },
		uR1: { value: new Color(css('--color-ratio-1', '#1fb3c9')) },
		uR2: { value: new Color(css('--color-ratio-2', '#33b04a')) },
		uR3: { value: new Color(css('--color-ratio-3', '#f0c02e')) },
		uR4: { value: new Color(css('--color-ratio-4', '#d9392c')) },
		uStress: { value: 0 },
		uSweep: { value: 0 },
		uSeed: { value: new Vector3(...seed) },
	};

	const edgeMaterial = new LineMaterial({ color: tone.edge, linewidth: 1.25, transparent: true, depthWrite: false });
	const xrayMaterial = new LineMaterial({
		color: tone.xray,
		linewidth: 1,
		transparent: true,
		opacity: 0.16,
		depthTest: false,
		depthWrite: false,
	});
	const meshMaterial = new LineBasicMaterial({ color: tone.mesh, transparent: true, opacity: 0, depthWrite: false });
	const edgeLight = new Color(tone.edge);
	const edgeDark = new Color(tone.edgeMesh);

	let peak = 0;
	const parts: Part[] = [];
	const byId = new Map<string, Part>();
	for (const def of pieces) {
		const g = def.geometry;
		for (const s of g.stress) peak = Math.max(peak, s);

		const geometry = new BufferGeometry();
		geometry.setAttribute('position', new BufferAttribute(g.positions, 3));
		geometry.setAttribute('normal', new BufferAttribute(g.normals, 3));
		geometry.setAttribute('aStress', new BufferAttribute(g.stress, 1));
		geometry.setIndex(new BufferAttribute(g.index, 1));
		const material = new ShaderMaterial({
			uniforms: { ...shared, uOrigin: { value: new Vector3(...def.origin) }, uOpacity: { value: 0 } },
			vertexShader,
			fragmentShader,
			side: DoubleSide,
			transparent: true,
			polygonOffset: true,
			polygonOffsetFactor: 1,
			polygonOffsetUnits: 1,
		});
		const solid = new Mesh(geometry, material);

		const edges = new LineSegmentsGeometry();
		edges.setPositions(g.edges);
		const outline = new LineSegments2(edges, edgeMaterial);
		const xray = new LineSegments2(edges, xrayMaterial);
		xray.renderOrder = 10;

		const meshGeometry = new BufferGeometry();
		meshGeometry.setAttribute('position', new BufferAttribute(g.mesh, 3));
		const mesh = new LineSegments(meshGeometry, meshMaterial);
		mesh.renderOrder = 2;

		const spinner = new Group();
		spinner.add(solid, outline, xray, mesh);
		const group = new Group();
		group.add(spinner);
		scene.add(group);

		const corners: V3[] = [];
		for (const x of [g.min[0], g.max[0]])
			for (const y of [g.min[1], g.max[1]]) for (const z of [g.min[2], g.max[2]]) corners.push([x, y, z]);
		const part: Part = {
			def,
			group,
			spinner,
			solid,
			material,
			edges,
			edgeCount: g.edges.length / 6,
			corners,
			offset: new Vector3(),
		};
		parts.push(part);
		byId.set(def.id, part);
	}

	/* Callouts that ride with their pieces */
	type Side = JointLabel['side'] | 'up-end';
	interface Callout {
		el: HTMLElement;
		text: HTMLElement;
		obj: CSS2DObject;
		side: Side;
		shown: Side | '';
		textWidth: number;
	}
	// The anchor sits at the dot: left of the text, right of it, or under its start or end
	const anchors: Record<Side, [number, number]> = { right: [0, 0.5], left: [1, 0.5], up: [0, 1], 'up-end': [1, 1] };
	const setSide = (c: Callout, side: Side) => {
		if (c.shown === side) return;
		c.shown = side;
		c.el.className = `joint-label is-${side}`;
		c.obj.center.set(...anchors[side]);
	};
	const callouts: Callout[] = [];
	for (const l of labelDefs) {
		const part = byId.get(l.piece);
		if (!part) continue;
		const el = document.createElement('span');
		el.innerHTML = `<i aria-hidden="true"></i><span>${l.text}</span>`;
		const obj = new CSS2DObject(el);
		obj.position.set(...l.at);
		part.spinner.add(obj);
		const callout: Callout = { el, text: el.lastElementChild as HTMLElement, obj, side: l.side, shown: '', textWidth: 0 };
		setSide(callout, l.side);
		callouts.push(callout);
	}
	const anchor = new Vector3();

	/** A callout that would run off the screen sits above its point instead */
	function fitCallouts() {
		for (const c of callouts) {
			if (!c.textWidth) c.textWidth = c.text.offsetWidth;
			if (!c.textWidth) continue;
			c.obj.getWorldPosition(anchor).project(camera);
			const x = ((anchor.x + 1) / 2) * width;
			const need = c.textWidth + 48;
			let side: Side = c.side;
			if (side === 'left' && x - need < 4) side = x + c.textWidth + 8 < width ? 'up' : 'up-end';
			else if (side === 'right' && x + need > width - 4) side = x - c.textWidth - 8 > 0 ? 'up-end' : 'up';
			else if (side === 'up' && x + c.textWidth + 8 > width) side = 'up-end';
			setSide(c, side);
		}
	}

	/* Probe on the most stressed point, for the verification */
	const probeEl = document.createElement('span');
	probeEl.className = 'joint-probe';
	probeEl.innerHTML = `<i aria-hidden="true"></i><span>σ máx. = ${peak.toFixed(2).replace('.', ',')} f<sub>y</sub></span>`;
	const probeObj = new CSS2DObject(probeEl);
	probeObj.center.set(0, 1);
	probeObj.position.set(...probe);
	scene.add(probeObj);

	/* Framing */
	const framer = new Framer(parts.length * 8);
	const subject = new Float32Array(parts.length * 24);
	const center = new Vector3();
	const placement: Placement = { distance: 1, sx: 0, sy: 0 };
	const coreMin = new Vector3(...CORE_BOX.min);
	const coreMax = new Vector3(...CORE_BOX.max);
	const coreCenter = coreMin.clone().add(coreMax).multiplyScalar(0.5);

	let width = 1;
	let height = 1;
	function resize(w: number, h: number) {
		width = Math.max(1, w);
		height = Math.max(1, h);
		renderer.setSize(width, height, false);
		labels.setSize(width, height);
		// Fonts and sizes may have changed: measure the callouts again
		for (const c of callouts) c.textWidth = 0;
		edgeMaterial.resolution.set(width, height);
		xrayMaterial.resolution.set(width, height);
	}

	function render(p: number, view: JointView): JointState {
		/* 1 · Pieces: each one is drafted in turn, edges first, then its faces */
		const draft = ramp(p, -0.1, 0.13);
		/* 2 · Montage: the pieces go home in building order; bolts and nuts turn as they go */
		const montage = ramp(p, MONTAGE + 0.01, ANALYSIS - 0.02);
		/* 3 · Analysis: the element mesh, then the stress front sweeps out from the tension bolts */
		const meshIn = ramp(p, ANALYSIS + 0.005, ANALYSIS + 0.06);
		const sweep = easeInOut(ramp(p, ANALYSIS + 0.04, VERIFY - 0.04));

		shared.uStress.value = meshIn;
		shared.uSweep.value = sweep * 2.6;
		meshMaterial.opacity = 0.42 * meshIn;
		edgeMaterial.color.copy(edgeLight).lerp(edgeDark, meshIn * 0.85);
		edgeMaterial.opacity = 1 - 0.35 * meshIn;
		xrayMaterial.opacity = 0.16 * (1 - meshIn);

		let n = 0;
		for (const part of parts) {
			const { def } = part;
			const drawn = clamp01((draft - def.draw * 0.72) / 0.28);
			part.group.visible = drawn > 0;
			part.edges.instanceCount = Math.ceil(part.edgeCount * easeOut(drawn));
			const opacity = clamp01((drawn - 0.4) / 0.6);
			part.material.uniforms.uOpacity.value = opacity;
			part.solid.visible = opacity > 0.002;
			// Half-drawn faces must not hide the edges behind them
			part.material.depthWrite = opacity > 0.6;

			const [a0, a1] = def.assemble;
			const home = a1 > a0 ? easeInOut(clamp01((montage - a0) / (a1 - a0))) : 1;
			const away = 1 - home;
			part.offset.set(def.explode[0] * away, def.explode[1] * away, def.explode[2] * away);
			if (def.follows) {
				const lead = byId.get(def.follows);
				if (lead) part.offset.add(lead.offset);
			}
			part.group.position.set(def.origin[0], def.origin[1], def.origin[2]).add(part.offset);
			part.spinner.rotation.x = def.spin * away;

			for (const c of part.corners) {
				subject[n++] = c[0] + part.group.position.x;
				subject[n++] = c[1] + part.group.position.y;
				subject[n++] = c[2] + part.group.position.z;
			}
		}

		const calloutAlpha = (ramp(p, 0.1, 0.17) * (1 - ramp(p, MONTAGE + 0.01, MONTAGE + 0.06))).toFixed(3);
		for (const c of callouts) c.el.style.opacity = calloutAlpha;
		probeEl.style.opacity = ramp(p, VERIFY + 0.02, VERIFY + 0.06).toFixed(3);

		/* Camera: the subject is the pieces where they are now, pulled into the joint for close-ups */
		const shot = keyedAt(SHOTS, p);
		const focus = shot.a.focus + (shot.b.focus - shot.a.focus) * shot.k;
		let x0 = Infinity;
		let y0 = Infinity;
		let z0 = Infinity;
		let x1 = -Infinity;
		let y1 = -Infinity;
		let z1 = -Infinity;
		for (let i = 0; i < n; i += 3) {
			const x = subject[i];
			const y = subject[i + 1];
			const z = subject[i + 2];
			subject[i] = x + (Math.min(coreMax.x, Math.max(coreMin.x, x)) - x) * focus;
			subject[i + 1] = y + (Math.min(coreMax.y, Math.max(coreMin.y, y)) - y) * focus;
			subject[i + 2] = z + (Math.min(coreMax.z, Math.max(coreMin.z, z)) - z) * focus;
			x0 = Math.min(x0, subject[i]);
			y0 = Math.min(y0, subject[i + 1]);
			z0 = Math.min(z0, subject[i + 2]);
			x1 = Math.max(x1, subject[i]);
			y1 = Math.max(y1, subject[i + 1]);
			z1 = Math.max(z1, subject[i + 2]);
		}
		center.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2).lerp(coreCenter, focus * 0.5);

		const orbit = orbitAt(SHOTS, p);
		orbit.az += view.azimuthOffset;
		const aspect = width / height;
		framer.load(subject.subarray(0, n), center, orbit);
		framer.place(orbit.fov, aspect, view.rect, placement);
		framer.apply(camera, center, orbit.fov, aspect, placement, 8);

		renderer.render(scene, camera);
		if (calloutAlpha !== '0.000') fitCallouts();
		labels.render(scene, camera);

		let stage = 0;
		for (let i = JOINT_STAGES.length - 2; i > 0; i--)
			if (p >= JOINT_STAGES[i]) {
				stage = i;
				break;
			}
		return {
			stage,
			stageProgress: ramp(p, JOINT_STAGES[stage], JOINT_STAGES[stage + 1]),
			legend: p >= ANALYSIS + 0.08,
			verified: p >= VERIFY + 0.03,
		};
	}

	function dispose() {
		for (const part of parts) {
			part.material.dispose();
			part.solid.geometry.dispose();
			part.edges.dispose();
			part.spinner.children.forEach((c) => {
				if (c instanceof LineSegments) c.geometry.dispose();
			});
		}
		edgeMaterial.dispose();
		xrayMaterial.dispose();
		meshMaterial.dispose();
		renderer.dispose();
		labels.domElement.remove();
	}

	return { render, resize, dispose, peak };
}
