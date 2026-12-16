/** Stages of the hero sequence (seconds). Everything on screen is a pure function of t. */
export const STAGES = [
	{ start: 0, end: 5.4 }, // Estructuración: axes, footings, frames, purlins, bracing
	{ start: 5.4, end: 7.9 }, // Cargas: gravity and wind arrows
	{ start: 7.9, end: 10.9 }, // Análisis: amplified deformed shape over the undeformed ghost
	{ start: 10.9, end: 13.4 }, // Verificación: back to shape, coloured by demand/capacity
	{ start: 13.4, end: 16.4 }, // Planos: the model flattens into the dimensioned frame elevation
] as const;

export const TOTAL = STAGES[STAGES.length - 1].end;

export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const easeInOut = (v: number) => (v < 0.5 ? 4 * v * v * v : 1 - (-2 * v + 2) ** 3 / 2);
export const easeOut = (v: number) => 1 - (1 - v) ** 3;

/** 0 → 1 between a and b */
const ramp = (t: number, a: number, b: number) => clamp01((t - a) / (b - a));

export function stageAt(t: number) {
	for (let i = STAGES.length - 1; i >= 0; i--) if (t >= STAGES[i].start) return i;
	return 0;
}

export function stageProgress(t: number, i: number) {
	return ramp(t, STAGES[i].start, STAGES[i].end);
}

export interface VisualState {
	axesOpacity: number;
	/** Plan grid bubbles (A, B, 1 … 10) */
	bubbleOpacity: number;
	loadsOpacity: number;
	ghostOpacity: number;
	/** 0 = undeformed, 1 = full amplified deformation */
	deform: number;
	/** neutral → analysis blue */
	blueMix: number;
	/** → demand/capacity ratio colours */
	ratioMix: number;
	/** → drawing sheet: one ink colour, secondary members and ground grid fade */
	sheetMix: number;
	/** Dimension text and elevation bubbles of the sheet */
	sheetLabels: number;
	legend: boolean;
	titleBlock: boolean;
}

export function stateAt(t: number): VisualState {
	const [, , analysis, verification, sheet] = STAGES;
	const deformIn = easeInOut(ramp(t, analysis.start + 0.2, analysis.start + 1.8));
	const deformOut = easeInOut(ramp(t, verification.start, verification.start + 1.3));
	const sheetMix = easeInOut(ramp(t, sheet.start + 0.2, sheet.start + 1.5));
	const axesIn = easeOut(ramp(t, 0, 0.9));
	// Looking down the length of the building, the plan bubbles would pile up: dim them
	const alongLength = ramp(t, analysis.start, analysis.start + 0.8) * (1 - ramp(t, verification.start, verification.start + 0.8));
	return {
		axesOpacity: axesIn * (1 - 0.7 * sheetMix),
		bubbleOpacity: axesIn * (1 - 0.85 * alongLength) * (1 - ramp(t, sheet.start, sheet.start + 0.6)),
		loadsOpacity:
			(1 - 0.78 * ramp(t, analysis.start + 0.2, analysis.start + 1)) *
			(1 - ramp(t, verification.start, verification.start + 0.7)),
		ghostOpacity:
			ramp(t, analysis.start + 0.1, analysis.start + 0.7) *
			(1 - ramp(t, verification.start + 0.3, verification.start + 1.2)),
		deform: deformIn * (1 - deformOut),
		blueMix: ramp(t, analysis.start + 0.1, analysis.start + 0.9),
		ratioMix: easeInOut(ramp(t, verification.start + 0.1, verification.start + 1.4)),
		sheetMix,
		sheetLabels: ramp(t, sheet.start + 1.6, sheet.start + 2.2),
		legend: t >= verification.start + 0.4 && t < sheet.start + 0.5,
		titleBlock: t >= sheet.start + 1.4,
	};
}
