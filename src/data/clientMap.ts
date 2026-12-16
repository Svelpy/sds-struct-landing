/**
 * Dotted map of the Americas with SDS client locations, computed at build time.
 * Nothing here ships to the browser: the page receives plain SVG paths.
 */
import { geoBounds, geoContains, geoMercator } from 'd3-geo';
import type { Feature, FeatureCollection, Geometry } from 'geojson';
import { feature } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import world from 'world-atlas/countries-50m.json';

export type CountryKey = 'bolivia' | 'mexico' | 'argentina' | 'paraguay';

/** ISO 3166-1 numeric ids used by world-atlas */
const ISO: Record<CountryKey, string> = {
	bolivia: '068',
	mexico: '484',
	argentina: '032',
	paraguay: '600',
};

type LonLat = [number, number];

/** Map frame: Mexico to Tierra del Fuego, with ocean on both sides for the labels */
const REGION = { west: -121, east: -24, north: 35, south: -56 };
export const MAP_WIDTH = 600;
const STEP = 8.2; // distance between dots, in map units
const DOT = 3.4; // dot diameter

export const office = { name: 'Santa Cruz de la Sierra', at: [-63.18, -17.78] as LonLat };

/** Client cities, and where each country label sits (in open water) */
const places: {
	key: CountryKey;
	country: string;
	cities: { name: string; at: LonLat }[];
	label: { at: LonLat; side: 'left' | 'right' };
}[] = [
	{
		key: 'bolivia',
		country: 'Bolivia',
		cities: [
			{ name: 'Santa Cruz de la Sierra', at: office.at },
			{ name: 'Oruro', at: [-67.11, -17.97] },
		],
		label: { at: [-81, -12], side: 'left' },
	},
	{
		key: 'paraguay',
		country: 'Paraguay',
		cities: [{ name: 'Asunción', at: [-57.58, -25.26] }],
		label: { at: [-42, -20.5], side: 'right' },
	},
	{
		key: 'argentina',
		country: 'Argentina',
		cities: [{ name: 'Córdoba', at: [-64.18, -31.42] }],
		label: { at: [-80, -35], side: 'left' },
	},
	{
		key: 'mexico',
		country: 'México',
		cities: [{ name: 'Nuevo León', at: [-100.31, 25.67] }],
		label: { at: [-86, 29.5], side: 'right' },
	},
];

const projection = geoMercator().fitWidth(MAP_WIDTH, {
	type: 'MultiPoint',
	coordinates: [
		[REGION.west, REGION.north],
		[REGION.east, REGION.south],
	],
});
const [, top] = projection([REGION.west, REGION.north])!;
const [, bottom] = projection([REGION.west, REGION.south])!;
projection.translate([projection.translate()[0], projection.translate()[1] - top]);
export const MAP_HEIGHT = Math.round(bottom - top);

const px = (p: LonLat) => projection(p)!.map((v) => Math.round(v * 10) / 10) as [number, number];

/* Land dots, grouped by client country */
const topo = world as unknown as Topology<{ countries: GeometryCollection }>;
const countries = (feature(topo, topo.objects.countries) as FeatureCollection<Geometry>).features.map(
	(f: Feature<Geometry>) => ({ f, id: String(f.id ?? ''), b: geoBounds(f) }),
);
const keyById = new Map(Object.entries(ISO).map(([k, id]) => [id, k as CountryKey]));

function countryAt(lonLat: LonLat) {
	const [lon, lat] = lonLat;
	for (const c of countries) {
		const [[w, s], [e, n]] = c.b;
		if (lat < s || lat > n) continue;
		if (w <= e ? lon < w || lon > e : lon < w && lon > e) continue;
		if (geoContains(c.f, lonLat)) return c;
	}
	return null;
}

const dots: Record<CountryKey | 'land', string[]> = { land: [], bolivia: [], mexico: [], argentina: [], paraguay: [] };
let row = 0;
for (let y = STEP / 2; y < MAP_HEIGHT; y += STEP * 0.866, row++) {
	for (let x = (row % 2 ? STEP : STEP / 2); x < MAP_WIDTH; x += STEP) {
		const lonLat = projection.invert!([x, y]) as LonLat;
		const c = countryAt(lonLat);
		if (!c) continue;
		const group = keyById.get(c.id) ?? 'land';
		// A round-capped zero-length segment draws one dot: compact markup for ~2000 dots
		dots[group].push(`M${x.toFixed(1)} ${y.toFixed(1)}h0`);
	}
}
export const dotPaths = Object.fromEntries(Object.entries(dots).map(([k, v]) => [k, v.join('')])) as Record<
	CountryKey | 'land',
	string
>;
export const dotSize = DOT;

/* Arcs from the office to each client city, bowing to the west like a drawn callout */
const origin = px(office.at);
function arc(to: [number, number]) {
	const [x0, y0] = origin;
	const [x1, y1] = to;
	const dx = x1 - x0;
	const dy = y1 - y0;
	const len = Math.hypot(dx, dy);
	const bend = Math.min(0.28 * len, 90);
	// Normal pointing to the left of travel; flip so arcs always bow upward on screen
	let nx = -dy / len;
	let ny = dx / len;
	if (ny > 0) {
		nx = -nx;
		ny = -ny;
	}
	const cx = (x0 + x1) / 2 + nx * bend;
	const cy = (y0 + y1) / 2 + ny * bend;
	return { d: `M${x0} ${y0}Q${cx.toFixed(1)} ${cy.toFixed(1)} ${x1} ${y1}`, len };
}

export const office_px = origin;

export const markers = places.map((p) => {
	const label = px(p.label.at);
	const cities = p.cities.map((c) => ({ ...c, xy: px(c.at), isOffice: c.at === office.at }));
	// Leader: from the city nearest the label, straight to the label's baseline
	const lead = cities.reduce((a, b) => (Math.hypot(b.xy[0] - label[0], b.xy[1] - label[1]) < Math.hypot(a.xy[0] - label[0], a.xy[1] - label[1]) ? b : a));
	return {
		key: p.key,
		country: p.country,
		side: p.label.side,
		label,
		leader: `M${lead.xy[0]} ${lead.xy[1]}L${label[0]} ${label[1]}`,
		cities,
		arcs: cities.filter((c) => !c.isOffice).map((c) => arc(c.xy)),
	};
});
