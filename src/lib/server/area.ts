/** Area brief: local need (ONS/IMD) + nearby assets (OpenStreetMap). Public aggregate data only. */

import type { AreaAsset, AreaBrief } from '#lib/area-types.js';
export type { AreaAsset, AreaBrief, GapInsight } from '#lib/area-types.js';
export { buildGapInsight } from '#lib/area-gap.js';

const OVERPASS_ENDPOINTS = [
	'https://overpass-api.de/api/interpreter',
	'https://overpass.kumi.systems/api/interpreter'
];

function milesBetween(lat1: number, lng1: number, lat2: number, lng2: number) {
	const toRad = (d: number) => (d * Math.PI) / 180;
	const R = 3958.8;
	const dLat = toRad(lat2 - lat1);
	const dLng = toRad(lng2 - lng1);
	const a =
		Math.sin(dLat / 2) ** 2 +
		Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
	return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

async function fetchJson(url: string, init?: RequestInit, timeoutMs = 8000) {
	const ctrl = new AbortController();
	const timer = setTimeout(() => ctrl.abort(), timeoutMs);
	try {
		const res = await fetch(url, {
			...init,
			signal: ctrl.signal,
			headers: {
				accept: 'application/json',
				'user-agent': 'CharityPeerFinder/1.0 (hackday; open-data)',
				...(init?.headers ?? {})
			}
		});
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		return await res.json();
	} finally {
		clearTimeout(timer);
	}
}

type PostcodeResult = {
	postcode: string;
	latitude: number;
	longitude: number;
	admin_district?: string | null;
	region?: string | null;
	country?: string | null;
	lsoa?: string | null;
	msoa?: string | null;
	index_of_multiple_deprivation?: number | null;
	codes?: { lsoa21?: string; lsoa?: string; msoa21?: string };
};

async function lookupPostcode(postcode: string): Promise<PostcodeResult | null> {
	const clean = postcode.replace(/\s+/g, '');
	try {
		const data = (await fetchJson(
			`https://api.postcodes.io/postcodes/${encodeURIComponent(clean)}`,
			{},
			5000
		)) as { result?: PostcodeResult };
		return data.result ?? null;
	} catch {
		return null;
	}
}

type LsoaStats = {
	populationTotal: number | null;
	ageBands: { label: string; count: number; pct: number }[];
	imdDecile: number | null;
	imdRank: number | null;
	incomeDecile: number | null;
	employmentDecile: number | null;
	healthDecile: number | null;
	olderPeopleDecile: number | null;
	childrenDecile: number | null;
	areaHectares: number | null;
	classification: string | null;
	notes: string[];
	sources: string[];
};

function pct(part: number, total: number) {
	if (!total) return 0;
	return Math.round((part / total) * 1000) / 10;
}

async function loadLsoaNeed(
	lsoaCode: string | null,
	imdRankFallback: number | null
): Promise<LsoaStats> {
	const empty: LsoaStats = {
		populationTotal: null,
		ageBands: [],
		imdDecile: imdRankFallback != null ? Math.min(10, Math.max(1, Math.ceil((imdRankFallback / 32844) * 10))) : null,
		imdRank: imdRankFallback,
		incomeDecile: null,
		employmentDecile: null,
		healthDecile: null,
		olderPeopleDecile: null,
		childrenDecile: null,
		areaHectares: null,
		classification: null,
		notes: [],
		sources: ['postcodes.io']
	};
	if (!lsoaCode) {
		empty.notes.push('LSOA code unavailable — deprivation rank only from postcodes.io.');
		return empty;
	}
	try {
		const payload = (await fetchJson(
			`https://findthatpostcode.uk/areas/${encodeURIComponent(lsoaCode)}.json`,
			{},
			7000
		)) as {
			data?: {
				attributes?: {
					arealhect?: number;
					stats?: Record<string, Record<string, number>>;
				};
			};
			included?: { type?: string; attributes?: { name?: string; oac21?: { group?: string } } }[];
		};
		const attrs = payload.data?.attributes ?? {};
		const stats = attrs.stats ?? {};
		const pop = stats.population2022 ?? stats.population2015 ?? {};
		const total = Number(pop.population_total) || 0;
		const under16 = Number(pop.population_0_15) || 0;
		const working = Number(pop.population_workingage ?? pop.population_16_59) || 0;
		const older = Number(pop.population_60_plus) || 0;
		const imd = stats.imd2025 ?? stats.imd2019 ?? {};
		const idaopi = stats.idaopi2025 ?? stats.idaopi2019 ?? {};
		const idaci = stats.idaci2025 ?? stats.idaci2019 ?? {};
		const notes: string[] = [];
		const imdDecile = Number(imd.imd_decile) || empty.imdDecile;
		if (imdDecile != null && imdDecile <= 3) {
			notes.push('This neighbourhood sits in a more deprived IMD decile (1 = most deprived).');
		} else if (imdDecile != null && imdDecile >= 8) {
			notes.push('This neighbourhood sits in a less deprived IMD decile (10 = least deprived).');
		}
		if (total && older / total >= 0.22) {
			notes.push('Above-typical share of residents aged 60+ — ageing / isolation work may fit.');
		}
		if (total && under16 / total >= 0.22) {
			notes.push('Above-typical share of residents under 16 — youth / family services may fit.');
		}
		return {
			populationTotal: total || null,
			ageBands: total
				? [
						{ label: '0–15', count: under16, pct: pct(under16, total) },
						{ label: 'Working age', count: working, pct: pct(working, total) },
						{ label: '60+', count: older, pct: pct(older, total) }
					]
				: [],
			imdDecile,
			imdRank: Number(imd.imd_rank) || imdRankFallback,
			incomeDecile: Number(imd.imd_income_decile) || null,
			employmentDecile: Number(imd.imd_employment_decile) || null,
			healthDecile: Number(imd.imd_health_decile) || null,
			olderPeopleDecile: Number(idaopi.idaopi_decile) || null,
			childrenDecile: Number(idaci.idaci_decile) || null,
			areaHectares: typeof attrs.arealhect === 'number' ? attrs.arealhect : null,
			classification: null,
			notes,
			sources: [
				'postcodes.io',
				'findthatpostcode.uk (ONS / IMD neighbourhood statistics)'
			]
		};
	} catch {
		empty.notes.push('Could not load LSOA statistics; showing postcode-level IMD rank only.');
		return empty;
	}
}

type OsmElement = {
	type: string;
	lat?: number;
	lon?: number;
	center?: { lat: number; lon: number };
	tags?: Record<string, string>;
};

function elementPoint(el: OsmElement): { lat: number; lng: number } | null {
	if (typeof el.lat === 'number' && typeof el.lon === 'number') return { lat: el.lat, lng: el.lon };
	if (el.center && typeof el.center.lat === 'number' && typeof el.center.lon === 'number') {
		return { lat: el.center.lat, lng: el.center.lon };
	}
	return null;
}

function classifyAsset(tags: Record<string, string>): {
	kind: AreaAsset['kind'];
	subtype: string | null;
} | null {
	const amenity = tags.amenity ?? '';
	const leisure = tags.leisure ?? '';
	const social = tags.social_facility ?? '';
	if (amenity === 'school' || amenity === 'college' || amenity === 'kindergarten') {
		return { kind: 'school', subtype: tags.school ?? amenity };
	}
	if (
		amenity === 'nursing_home' ||
		amenity === 'social_facility' ||
		social === 'nursing_home' ||
		social === 'assisted_living' ||
		social === 'group_home'
	) {
		return { kind: 'care', subtype: social || amenity };
	}
	if (
		leisure === 'fitness_centre' ||
		leisure === 'sports_centre' ||
		leisure === 'stadium' ||
		amenity === 'community_centre'
	) {
		return { kind: 'leisure', subtype: leisure || amenity };
	}
	return null;
}

async function loadAssets(
	lat: number,
	lng: number,
	radiusMiles: number
): Promise<AreaBrief['assets']> {
	const radiusM = Math.min(12000, Math.max(400, Math.round(radiusMiles * 1609.34)));
	const query = `
[out:json][timeout:22];
(
  node["amenity"="school"](around:${radiusM},${lat},${lng});
  way["amenity"="school"](around:${radiusM},${lat},${lng});
  node["amenity"="college"](around:${radiusM},${lat},${lng});
  node["amenity"="kindergarten"](around:${radiusM},${lat},${lng});
  node["amenity"="nursing_home"](around:${radiusM},${lat},${lng});
  node["social_facility"~"nursing_home|assisted_living|group_home"](around:${radiusM},${lat},${lng});
  way["amenity"="nursing_home"](around:${radiusM},${lat},${lng});
  node["leisure"="fitness_centre"](around:${radiusM},${lat},${lng});
  node["leisure"="sports_centre"](around:${radiusM},${lat},${lng});
  node["amenity"="community_centre"](around:${radiusM},${lat},${lng});
);
out center tags 40;
`.trim();

	for (const endpoint of OVERPASS_ENDPOINTS) {
		try {
			const data = (await fetchJson(
				endpoint,
				{
					method: 'POST',
					headers: { 'content-type': 'application/x-www-form-urlencoded' },
					body: `data=${encodeURIComponent(query)}`
				},
				24000
			)) as { elements?: OsmElement[] };

			const seen = new Set<string>();
			const schools: AreaAsset[] = [];
			const care: AreaAsset[] = [];
			const leisure: AreaAsset[] = [];

			for (const el of data.elements ?? []) {
				const tags = el.tags ?? {};
				const name = (tags.name || tags['name:en'] || '').trim();
				if (!name) continue;
				const point = elementPoint(el);
				if (!point) continue;
				const classified = classifyAsset(tags);
				if (!classified) continue;
				const key = `${classified.kind}:${name.toLowerCase()}`;
				if (seen.has(key)) continue;
				seen.add(key);
				const asset: AreaAsset = {
					name,
					kind: classified.kind,
					lat: point.lat,
					lng: point.lng,
					distanceMiles: Math.round(milesBetween(lat, lng, point.lat, point.lng) * 10) / 10,
					subtype: classified.subtype
				};
				if (classified.kind === 'school') schools.push(asset);
				else if (classified.kind === 'care') care.push(asset);
				else leisure.push(asset);
			}

			const sortDist = (a: AreaAsset, b: AreaAsset) => a.distanceMiles - b.distanceMiles;
			schools.sort(sortDist);
			care.sort(sortDist);
			leisure.sort(sortDist);

			return {
				schools: schools.slice(0, 12),
				care: care.slice(0, 12),
				leisure: leisure.slice(0, 12),
				source: 'overpass',
				note: null
			};
		} catch {
			/* try next endpoint */
		}
	}

	// Fallback when Overpass is rate-limited: Nominatim place search near the centre.
	try {
		const delta = radiusMiles / 69; // rough degrees
		const viewbox = `${lng - delta},${lat + delta},${lng + delta},${lat - delta}`;
		const queries: { q: string; kind: AreaAsset['kind'] }[] = [
			{ q: 'school', kind: 'school' },
			{ q: 'nursing home', kind: 'care' },
			{ q: 'sports centre', kind: 'leisure' }
		];
		const schools: AreaAsset[] = [];
		const care: AreaAsset[] = [];
		const leisure: AreaAsset[] = [];
		for (const query of queries) {
			const url =
				`https://nominatim.openstreetmap.org/search?format=json&limit=8&bounded=1` +
				`&viewbox=${encodeURIComponent(viewbox)}` +
				`&q=${encodeURIComponent(query.q)}`;
			const rows = (await fetchJson(url, {}, 9000)) as {
				display_name?: string;
				lat?: string;
				lon?: string;
				type?: string;
				class?: string;
			}[];
			if (!Array.isArray(rows)) continue;
			for (const row of rows) {
				const name = (row.display_name ?? '').split(',')[0]?.trim();
				const alat = Number(row.lat);
				const alng = Number(row.lon);
				if (!name || !Number.isFinite(alat) || !Number.isFinite(alng)) continue;
				const asset: AreaAsset = {
					name,
					kind: query.kind,
					lat: alat,
					lng: alng,
					distanceMiles: Math.round(milesBetween(lat, lng, alat, alng) * 10) / 10,
					subtype: row.type ?? row.class ?? query.q
				};
				if (query.kind === 'school') schools.push(asset);
				else if (query.kind === 'care') care.push(asset);
				else leisure.push(asset);
			}
			// Be polite to Nominatim.
			await new Promise((r) => setTimeout(r, 1100));
		}
		if (schools.length || care.length || leisure.length) {
			return {
				schools: schools.slice(0, 8),
				care: care.slice(0, 8),
				leisure: leisure.slice(0, 8),
				source: 'nominatim',
				note: 'Assets from OpenStreetMap Nominatim fallback (Overpass unavailable).'
			};
		}
	} catch {
		/* ignore */
	}

	return {
		schools: [],
		care: [],
		leisure: [],
		source: 'unavailable',
		note: 'OpenStreetMap asset lookup timed out — need stats still shown.'
	};
}

export async function buildAreaBrief(
	postcode: string,
	radiusMiles = 5
): Promise<AreaBrief | null> {
	const clean = postcode.trim();
	if (!clean || clean.length > 12) return null;
	const radius = Math.min(25, Math.max(1, Math.round(Number(radiusMiles) || 5)));
	const pc = await lookupPostcode(clean);
	if (!pc) return null;

	const lsoaCode = pc.codes?.lsoa21 || pc.codes?.lsoa || null;
	const [need, assets] = await Promise.all([
		loadLsoaNeed(lsoaCode, pc.index_of_multiple_deprivation ?? null),
		loadAssets(pc.latitude, pc.longitude, radius)
	]);

	return {
		postcode: pc.postcode,
		radiusMiles: radius,
		centre: {
			lat: pc.latitude,
			lng: pc.longitude,
			adminDistrict: pc.admin_district ?? null,
			region: pc.region ?? null,
			country: pc.country ?? null,
			lsoa: pc.lsoa ?? null,
			lsoaCode,
			msoa: pc.msoa ?? null
		},
		need: {
			populationTotal: need.populationTotal,
			ageBands: need.ageBands,
			imdDecile: need.imdDecile,
			imdRank: need.imdRank,
			incomeDecile: need.incomeDecile,
			employmentDecile: need.employmentDecile,
			healthDecile: need.healthDecile,
			olderPeopleDecile: need.olderPeopleDecile,
			childrenDecile: need.childrenDecile,
			areaHectares: need.areaHectares,
			classification: need.classification,
			notes: need.notes
		},
		assets,
		generatedAt: new Date().toISOString(),
		sources: [
			...need.sources,
			assets.source === 'overpass'
				? 'OpenStreetMap via Overpass API'
				: assets.source === 'nominatim'
					? 'OpenStreetMap via Nominatim'
					: 'OpenStreetMap (unavailable)'
		]
	};
}
