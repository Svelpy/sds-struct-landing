import { BufferAttribute, BufferGeometry, Color, DoubleSide, Mesh, PerspectiveCamera, Scene, ShaderMaterial, Vector3, WebGLRenderer } from 'three';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { Framer, type Placement } from '../framer';
import { orbitAt, type Rect } from '../framing';
import { clamp01, easeOut, ramp } from '../scrolly';
import { buildMark, VIEW_ELEVATION } from './mark';

export interface FinaleView {
	rect: Rect;
	azimuthOffset: number;
}

export interface FinaleScene {
	/** p: chapter progress 0 … 1. Returns how far the view has locked onto the mark (0 … 1). */
	render(p: number, view: FinaleView): number;
	resize(width: number, height: number): void;
	dispose(): void;
}

/** Where the camera reaches the mark's own view */
export const LOCK_AT = 0.8;

const SHOTS = [
	{ at: -0.12, az: -0.66, el: 0.68, fov: 30 },
	{ at: 0.3, az: -0.5, el: 0.64, fov: 30 },
	{ at: 0.56, az: -0.24, el: 0.6, fov: 27 },
	{ at: LOCK_AT, az: 0, el: VIEW_ELEVATION, fov: 0.6 },
	{ at: 1, az: 0, el: VIEW_ELEVATION, fov: 0.6 },
] as const;

const css = (name: string, fallback: string) =>
	getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

const vertexShader = /* glsl */ `
	varying vec3 vNormal;
	void main() {
		vNormal = normalize(normalMatrix * normal);
		gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
	}`;

const fragmentShader = /* glsl */ `
	uniform vec3 uColor;
	uniform vec3 uPaper;
	uniform float uFill;
	uniform float uShade;
	uniform float uOpacity;
	varying vec3 vNormal;
	void main() {
		vec3 n = normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0);
		float light = 0.7 + 0.3 * clamp(dot(n, normalize(vec3(-0.35, 0.75, 0.55))), 0.0, 1.0);
		vec3 c = mix(uPaper, uColor, uFill) * mix(1.0, light, uShade);
		gl_FragColor = vec4(c, uOpacity);
		#include <colorspace_fragment>
	}`;

export function createFinaleScene(canvas: HTMLCanvasElement): FinaleScene {
	const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
	renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
	renderer.setClearColor(0x000000, 0);
	const scene = new Scene();
	const camera = new PerspectiveCamera(30, 1, 0.1, 100);

	const model = buildMark();
	const colors = {
		blue: new Color(css('--color-sds-blue', '#0f65b0')),
		grey: new Color(css('--color-sds-grey', '#9d9d9d')),
	};
	// Faces start as the sheet itself, so the drafting phase reads as a hidden-line drawing
	const paper = new Color(css('--color-paper', '#f3f6f9'));
	const ink = new LineMaterial({ color: new Color(css('--color-ink', '#0e2742')), linewidth: 1.2, transparent: true });

	const parts = model.parts.map((part) => {
		const geometry = new BufferGeometry();
		geometry.setAttribute('position', new BufferAttribute(part.positions, 3));
		geometry.setAttribute('normal', new BufferAttribute(part.normals, 3));
		const material = new ShaderMaterial({
			uniforms: {
				uColor: { value: colors[part.color] },
				uPaper: { value: paper },
				uFill: { value: 0 },
				uShade: { value: 1 },
				uOpacity: { value: 0 },
			},
			vertexShader,
			fragmentShader,
			side: DoubleSide,
			transparent: true,
			polygonOffset: true,
			polygonOffsetFactor: 1,
			polygonOffsetUnits: 1,
		});
		const mesh = new Mesh(geometry, material);
		const edges = new LineSegmentsGeometry();
		edges.setPositions(part.edges);
		const outline = new LineSegments2(edges, ink);
		outline.renderOrder = 2;
		scene.add(mesh, outline);
		return { part, mesh, material, edges, outline, count: part.edges.length / 6 };
	});

	const framer = new Framer(model.points.length / 3);
	const center = new Vector3(...model.center);
	const placement: Placement = { distance: 1, sx: 0, sy: 0 };

	let width = 1;
	let height = 1;
	function resize(w: number, h: number) {
		width = Math.max(1, w);
		height = Math.max(1, h);
		renderer.setSize(width, height, false);
		ink.resolution.set(width, height);
	}

	function render(p: number, view: FinaleView) {
		// The view locks onto the mark: the drawing gives way to flat brand colour
		const lock = ramp(p, 0.6, LOCK_AT);
		ink.opacity = 1 - lock;
		for (const { part, mesh, material, edges, outline, count } of parts) {
			// Floors are drafted from the ground up, then filled in the same order
			const order = 8 - part.floor;
			const drawn = ramp(p, -0.1 + order * 0.035, 0.02 + order * 0.035);
			const fill = ramp(p, 0.3 + order * 0.014, 0.38 + order * 0.014);
			edges.instanceCount = Math.ceil(count * easeOut(drawn));
			outline.visible = drawn > 0 && lock < 1;
			material.uniforms.uFill.value = fill;
			material.uniforms.uShade.value = 1 - lock;
			const opacity = clamp01((drawn - 0.5) / 0.5);
			material.uniforms.uOpacity.value = opacity;
			mesh.visible = opacity > 0.002;
			material.depthWrite = opacity > 0.6;
		}

		const orbit = orbitAt(SHOTS, p);
		// Idle drift and drag fade out as the view locks: the mark must land exactly
		orbit.az += view.azimuthOffset * (1 - lock);
		const aspect = width / height;
		framer.load(model.points, center, orbit);
		framer.place(orbit.fov, aspect, view.rect, placement);
		framer.apply(camera, center, orbit.fov, aspect, placement, 60);
		renderer.render(scene, camera);
		return lock;
	}

	function dispose() {
		for (const { mesh, material, edges } of parts) {
			mesh.geometry.dispose();
			material.dispose();
			edges.dispose();
		}
		ink.dispose();
		renderer.dispose();
	}

	return { render, resize, dispose };
}
