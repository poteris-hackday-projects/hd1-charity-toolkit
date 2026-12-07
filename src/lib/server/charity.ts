import { RADIUS_OPTIONS, incomeBand, type MapPoint } from '#lib/data/peers.js';
import {
	buildTrusteeGraph,
	parseTrustees,
	type CharityBoard,
	type TrusteeGraph,
	type TrusteePerson
} from '#lib/trustees.js';

export type { MapPoint, TrusteeGraph, TrusteePerson };

export type LiveCharity = {
	id: string;
	name: string;
	number: string;
	description: string;
	income: number | null;
	postcode: string | null;
	tags: string[];
	source: 'opencharities';
	lat?: number | null;
	lng?: number | null;
	area?: string | null;
	website?: string | null;
	href: string;
	trustees?: TrusteePerson[];
};

export type ScoreBreakdown = {
	purpose: number;
	size: number;
	location: number;
	total: number;
};

export type PeerMatch = {
	id: string;
	name: string;
	number: string;
	purpose: string;
	tags: string[];
	sharedTags: string[];
	income: number | null;
	sizeBand: string;
	postcode: string | null;
	lat: number | null;
	lng: number | null;
	area: string | null;
	distanceKm: number | null;
	distanceMiles: number | null;
	score: ScoreBreakdown;
	source: 'opencharities';
	href: string;
	website?: string | null;
	whoHelps?: string[];
	whatDoes?: string[];
	howWorks?: string[];
	classifications?: string[];
	jsonUrl?: string | null;
	trustees?: TrusteePerson[];
};

export type GeoPoint = {
	lat: number;
	lng: number;
	postcode?: string;
	adminDistrict?: string | null;
	region?: string | null;
	/** Nation from postcodes.io (England, Wales, Scotland, …). */
	country?: string | null;
};

export type PeerSearchInput = {
	q?: string;
	number?: string;
	postcode?: string;
	radius?: number;
	incomeMin?: number | null;
	incomeMax?: number | null;
	country?: 'ew' | 'sc' | 'ni';
	hasWebsite?: boolean;
	hasAccounts?: boolean;
	registeredAfter?: number | null;
	sort?: 'match' | 'distance' | 'income';
	excludeSchoolPta?: boolean;
	/** How many scored peers to return (10–28). */
	limit?: number;
};

type OcSearchHit = {
	id: string;
	url: string;
	json_url: string;
	name: string;
	charity_number: string;
	country: string;
	status: string;
	latest_income: number | null;
	postcode: string | null;
	town: string | null;
	about: string | null;
	distance_miles?: number | null;
};

type OcCharity = {
	name?: string;
	display_name?: string;
	charity_number?: string | number;
	activities?: string | null;
	objectives?: string | null;
	charitable_objects?: string | null;
	latest_income?: number | null;
	postcode?: string | null;
	lat?: number | null;
	lng?: number | null;
	website?: string | null;
	main_operating_location?: string | null;
	what_charity_does?: string[] | string | null;
	who_charity_helps?: string[] | string | null;
	how_charity_works?: string[] | string | null;
	classifications?: { type?: string; description?: string }[] | null;
	trustees?: { name?: string; chair?: boolean; appointment?: string | null }[] | null;
};

export type Enrichment = {
	website: string | null;
	activities: string | null;
	whoHelps: string[];
	whatDoes: string[];
	howWorks: string[];
	classifications: string[];
	trustees: TrusteePerson[];
};

const TAG_WORDS: Record<string, string[]> = {
	children: ['child', 'children', 'young people', 'youth', 'school', 'pupil'],
	education: ['education', 'learning', 'training', 'school', 'literacy'],
	health: ['health', 'wellbeing', 'medical', 'nhs'],
	'mental-health': ['mental health', 'counselling', 'wellbeing', 'anxiety', 'depression'],
	housing: ['housing', 'homeless', 'tenancy', 'accommodation'],
	homelessness: ['homeless', 'rough sleep', 'hostel'],
	refugees: ['refugee', 'asylum', 'migrant', 'migration'],
	advice: ['advice', 'advocacy', 'information', 'guidance'],
	poverty: ['poverty', 'hardship', 'crisis', 'destitution'],
	food: ['food', 'meal', 'hunger', 'foodbank', 'food bank'],
	community: ['community', 'neighbourhood', 'local'],
	arts: ['art', 'drama', 'theatre', 'creative', 'music'],
	'older-people': ['older', 'ageing', 'elderly', 'pensioner'],
	youth: ['youth', 'teenager', 'young adult'],
	families: ['famil', 'parent', 'carer'],
	benefits: ['benefit', 'universal credit', 'welfare'],
	debt: ['debt', 'money advice'],
	digital: ['digital', 'online', 'computer', 'internet'],
	environment: ['environment', 'climate', 'green', 'surplus'],
	advocacy: ['campaign', 'advocacy', 'policy'],
	local: ['local', 'borough', 'neighbourhood']
};

function inferTags(text: string): string[] {
	const lower = text.toLowerCase();
	return Object.entries(TAG_WORDS)
		.filter(([, words]) => words.some((w) => lower.includes(w)))
		.map(([tag]) => tag);
}

function listText(value: string[] | string | null | undefined) {
	if (!value) return '';
	return Array.isArray(value) ? value.join(' ') : value;
}

/**
 * Drop school PTAs / pre-schools / “friends of school” bodies that appear in the
 * register but are rarely useful peer matches for service charities.
 */
const SCHOOL_PTA_NOISE =
	/\b(?:p\.?\s*t\.?\s*a\.?|parent[- ]?teacher|parents['’]? (?:and|&) teachers?|parents? and school association|friends of .{0,60}\bschool\b|school (?:pta|association|fund|friends)|pre[- ]?school|preschool|nursery school|infant school|junior school|primary school|secondary school|high school|grammar school|school governors|governors of .{0,60}\bschool\b|playgroup association|parent association|academy (?:trust|school)|free school)\b/i;

export function isSchoolOrPtaNoise(name: string, about?: string | null) {
	return SCHOOL_PTA_NOISE.test(`${name} ${about ?? ''}`);
}

function asList(value: string[] | string | null | undefined): string[] {
	if (!value) return [];
	if (Array.isArray(value)) return value.map((v) => String(v).trim()).filter(Boolean);
	return String(value)
		.split(/[,;·|]/)
		.map((v) => v.trim())
		.filter(Boolean);
}

function normaliseWebsite(url: string | null | undefined) {
	if (!url) return null;
	const trimmed = url.trim();
	if (!trimmed) return null;
	if (/^https?:\/\//i.test(trimmed)) return trimmed;
	return `https://${trimmed.replace(/^\/+/, '')}`;
}

function descriptionFromOrg(org: OcCharity) {
	return (
		org.activities ||
		org.objectives ||
		org.charitable_objects ||
		[
			listText(org.what_charity_does),
			listText(org.who_charity_helps),
			listText(org.how_charity_works)
		]
			.filter(Boolean)
			.join(' · ') ||
		''
	);
}

function enrichmentFromOrg(org: OcCharity): Enrichment {
	return {
		website: normaliseWebsite(org.website),
		activities: org.activities || org.objectives || org.charitable_objects || null,
		whoHelps: asList(org.who_charity_helps),
		whatDoes: asList(org.what_charity_does),
		howWorks: asList(org.how_charity_works),
		classifications: (org.classifications ?? [])
			.map((c) => c.description?.trim())
			.filter((d): d is string => Boolean(d))
			.slice(0, 12),
		trustees: parseTrustees(org.trustees)
	};
}

async function enrichFromJsonUrl(jsonUrl: string): Promise<Enrichment | null> {
	try {
		const res = await fetchWithTimeout(jsonUrl, {}, 3500);
		if (!res.ok) return null;
		const org = (await res.json()) as OcCharity;
		return enrichmentFromOrg(org);
	} catch {
		return null;
	}
}

/** Parallel detail fetch for top hits — websites, classifications, trustees. */
async function enrichHits(
	hits: OcSearchHit[],
	limit = 20
): Promise<Map<string, Enrichment>> {
	const out = new Map<string, Enrichment>();
	const slice = hits.slice(0, limit);
	await Promise.all(
		slice.map(async (hit) => {
			if (!hit.json_url) return;
			const enriched = await enrichFromJsonUrl(hit.json_url);
			if (enriched) out.set(hit.id, enriched);
		})
	);
	return out;
}

async function fetchWithTimeout(url: string, init: RequestInit = {}, ms = 8000) {
	const ctrl = new AbortController();
	const timer = setTimeout(() => ctrl.abort(), ms);
	try {
		const headers = new Headers(init.headers);
		if (!headers.has('user-agent')) {
			headers.set('user-agent', 'CharityPeerFinder/1.0 (hackday; open-data)');
		}
		return await fetch(url, { ...init, headers, signal: ctrl.signal });
	} finally {
		clearTimeout(timer);
	}
}

export async function geocode(postcode: string): Promise<GeoPoint | null> {
	const clean = postcode.replace(/\s+/g, '');
	try {
		const res = await fetchWithTimeout(
			`https://api.postcodes.io/postcodes/${encodeURIComponent(clean)}`,
			{},
			4000
		);
		if (!res.ok) return null;
		const data = (await res.json()) as {
			result?: {
				latitude: number;
				longitude: number;
				postcode?: string;
				admin_district?: string | null;
				region?: string | null;
				country?: string | null;
			};
		};
		if (!data.result) return null;
		return {
			lat: data.result.latitude,
			lng: data.result.longitude,
			postcode: data.result.postcode,
			adminDistrict: data.result.admin_district ?? null,
			region: data.result.region ?? null,
			country: data.result.country ?? null
		};
	} catch {
		return null;
	}
}

/** One request for many HQ postcodes → map dots without N+1 latency. */
async function bulkGeocode(postcodes: string[]): Promise<Map<string, GeoPoint>> {
	const unique = [...new Set(postcodes.map((p) => p.trim()).filter(Boolean))].slice(0, 40);
	const out = new Map<string, GeoPoint>();
	if (!unique.length) return out;
	try {
		const res = await fetchWithTimeout(
			'https://api.postcodes.io/postcodes',
			{
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ postcodes: unique })
			},
			5000
		);
		if (!res.ok) return out;
		const data = (await res.json()) as {
			result?: {
				query: string;
				result: {
					latitude: number;
					longitude: number;
					postcode: string;
					admin_district?: string | null;
					region?: string | null;
					country?: string | null;
				} | null;
			}[];
		};
		for (const row of data.result ?? []) {
			if (!row.result) continue;
			const point: GeoPoint = {
				lat: row.result.latitude,
				lng: row.result.longitude,
				postcode: row.result.postcode,
				adminDistrict: row.result.admin_district ?? null,
				region: row.result.region ?? null,
				country: row.result.country ?? null
			};
			out.set(row.query.replace(/\s+/g, '').toUpperCase(), point);
			out.set(row.result.postcode.replace(/\s+/g, '').toUpperCase(), point);
		}
	} catch {
		/* ignore */
	}
	return out;
}

function ocHref(country: string, number: string) {
	return `https://opencharities.uk/${country.toLowerCase()}/${number}`;
}

export async function lookupByNumber(
	number: string,
	country: 'ew' | 'sc' | 'ni' = 'ew'
): Promise<LiveCharity | null> {
	const clean = number.replace(/\D/g, '');
	if (!clean && country === 'ew') return null;
	const id = country === 'sc' ? number.toUpperCase() : clean || number;
	try {
		const res = await fetchWithTimeout(`https://opencharities.uk/${country}/${id}.json`, {}, 5000);
		if (!res.ok) return null;
		const org = (await res.json()) as OcCharity;
		const name = org.display_name || org.name || `Charity ${id}`;
		const description = descriptionFromOrg(org);
		const enriched = enrichmentFromOrg(org);
		const tagSource = `${name} ${description} ${enriched.classifications.join(' ')} ${enriched.whoHelps.join(' ')}`;
		return {
			id: `${country}/${org.charity_number ?? id}`,
			name,
			number: String(org.charity_number ?? id),
			description,
			income: org.latest_income ?? null,
			postcode: org.postcode ?? null,
			tags: inferTags(tagSource),
			source: 'opencharities',
			lat: org.lat ?? null,
			lng: org.lng ?? null,
			area: org.main_operating_location ?? null,
			website: enriched.website,
			href: ocHref(country, String(org.charity_number ?? id)),
			trustees: enriched.trustees
		};
	} catch {
		return null;
	}
}

async function searchOpenCharities(input: {
	q: string;
	postcode?: string;
	radius: number;
	incomeMin?: number | null;
	incomeMax?: number | null;
	country: string;
	hasWebsite?: boolean;
	hasAccounts?: boolean;
	registeredAfter?: number | null;
}): Promise<{ results: OcSearchHit[]; count: number; error: string | null }> {
	const params = new URLSearchParams();
	if (input.q) params.set('q', input.q);
	params.set('country', input.country);
	params.set('status', 'active');
	if (input.postcode) {
		params.set('postcode', input.postcode);
		params.set('radius', String(input.radius));
	}
	if (input.incomeMin != null) params.set('income_min', String(input.incomeMin));
	if (input.incomeMax != null) params.set('income_max', String(input.incomeMax));
	if (input.hasWebsite) params.set('has_website', '1');
	if (input.hasAccounts) params.set('has_accounts', '1');
	if (input.registeredAfter != null) {
		// OpenCharities expects a calendar year (this year minus 1/3/5/10/20).
		const year = new Date().getFullYear() - input.registeredAfter;
		params.set('registered_after', String(year));
	}

	try {
		const res = await fetchWithTimeout(
			`https://opencharities.uk/search.json?${params}`,
			{},
			9000
		);
		if (!res.ok) return { results: [], count: 0, error: `Search failed (${res.status})` };
		const data = (await res.json()) as {
			results?: OcSearchHit[];
			count?: number;
			error?: string | null;
		};
		return {
			results: data.results ?? [],
			count: data.count ?? 0,
			error: data.error ?? null
		};
	} catch {
		return { results: [], count: 0, error: 'OpenCharities search timed out — try a tighter radius.' };
	}
}

function purposeScore(focusTags: string[], text: string, shared: string[]) {
	const peerTags = inferTags(text);
	if (!focusTags.length) return Math.min(36, 10 + shared.length * 4 + peerTags.length);
	const overlap = focusTags.filter((t) => peerTags.includes(t) || text.toLowerCase().includes(t));
	const base = (overlap.length / Math.max(focusTags.length, 1)) * 32 + shared.length * 2.5;
	return Math.min(36, Math.round(base));
}

function sizeScore(focusIncome: number | null, peerIncome: number | null) {
	if (focusIncome == null || peerIncome == null) return 12;
	const diff = Math.abs(Math.log10(focusIncome + 1) - Math.log10(peerIncome + 1));
	return Math.round(Math.max(0, 30 - diff * 12));
}

function locationScore(distanceMiles: number | null) {
	if (distanceMiles == null) return 8;
	if (distanceMiles <= 1) return 30;
	if (distanceMiles <= 3) return 24;
	if (distanceMiles <= 5) return 20;
	if (distanceMiles <= 10) return 14;
	if (distanceMiles <= 25) return 8;
	return 2;
}

function milesBetween(lat1: number, lng1: number, lat2: number, lng2: number) {
	const toRad = (d: number) => (d * Math.PI) / 180;
	const dLat = toRad(lat2 - lat1);
	const dLng = toRad(lng2 - lng1);
	const a =
		Math.sin(dLat / 2) ** 2 +
		Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
	const km = 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(a)));
	return Math.round((km / 1.60934) * 10) / 10;
}

export async function findPeers(input: PeerSearchInput): Promise<{
	focus: LiveCharity | null;
	peers: PeerMatch[];
	origin: GeoPoint | null;
	mapPoints: MapPoint[];
	note: string;
	tagsUsed: string[];
	totalCount: number;
	searchError: string | null;
	elapsedMs: number;
	trusteeGraph: TrusteeGraph;
}> {
	const started = Date.now();
	const country = input.country ?? 'ew';
	const radius = RADIUS_OPTIONS.includes(input.radius as (typeof RADIUS_OPTIONS)[number])
		? (input.radius as number)
		: 5;
	const sort = input.sort ?? 'match';
	const excludeSchoolPta = input.excludeSchoolPta !== false;
	const peerLimit = Math.min(28, Math.max(10, Math.round(input.limit ?? 20)));

	const focus = input.number ? await lookupByNumber(input.number, country) : null;

	const purposeText = (input.q || focus?.description || focus?.name || '').trim();
	const tags = [...new Set([...(focus?.tags ?? []), ...inferTags(purposeText)])];
	const postcode = (input.postcode || focus?.postcode || '').trim();

	const searchQ =
		purposeText ||
		tags.slice(0, 3).join(' ') ||
		(focus ? focus.name.split(/\s+/).slice(0, 3).join(' ') : '');

	// Parallel: geo origin + OpenCharities search (has distance + income built-in)
	const [origin, search] = await Promise.all([
		postcode ? geocode(postcode) : Promise.resolve(null),
		searchQ || postcode
			? searchOpenCharities({
					q: searchQ,
					postcode: postcode || undefined,
					radius,
					incomeMin: input.incomeMin,
					incomeMax: input.incomeMax,
					country,
					hasWebsite: input.hasWebsite,
					hasAccounts: input.hasAccounts,
					registeredAfter: input.registeredAfter
				})
			: Promise.resolve({ results: [] as OcSearchHit[], count: 0, error: null })
	]);

	// Attach focus coords from OpenCharities or origin
	let focusResolved = focus;
	if (focusResolved && (focusResolved.lat == null || focusResolved.lng == null)) {
		if (origin && focusResolved.postcode === postcode) {
			focusResolved = {
				...focusResolved,
				lat: origin.lat,
				lng: origin.lng,
				area: origin.adminDistrict || focusResolved.area
			};
		}
	}

	const focusNumber = focusResolved?.number;
	// Prefer real service peers — drop school PTA / preschool noise before enriching.
	const hits = search.results
		.filter((h) => h.charity_number !== focusNumber)
		.filter((h) => (excludeSchoolPta ? !isSchoolOrPtaNoise(h.name, h.about) : true))
		.slice(0, Math.max(peerLimit, Math.min(28, peerLimit + 8)));

	const [geoMap, enrichMap] = await Promise.all([
		bulkGeocode(hits.map((h) => h.postcode).filter((p): p is string => Boolean(p))),
		enrichHits(hits, peerLimit)
	]);

	const focusIncome = focusResolved?.income ?? null;

	let peers: PeerMatch[] = hits.map((hit) => {
		const enriched = enrichMap.get(hit.id);
		const purposeText =
			enriched?.activities ||
			hit.about ||
			[
				...(enriched?.whatDoes ?? []),
				...(enriched?.whoHelps ?? []),
				...(enriched?.howWorks ?? []),
				...(enriched?.classifications ?? [])
			].join(' ') ||
			'Registered charity';
		const text = `${hit.name} ${purposeText} ${(enriched?.classifications ?? []).join(' ')}`;
		const peerTags = inferTags(text);
		const sharedTags = tags.length
			? tags.filter((t) => peerTags.includes(t) || text.toLowerCase().includes(t))
			: peerTags.slice(0, 4);
		const key = hit.postcode?.replace(/\s+/g, '').toUpperCase() ?? '';
		const geo = key ? geoMap.get(key) : undefined;
		const lat = geo?.lat ?? null;
		const lng = geo?.lng ?? null;
		let distanceMiles = hit.distance_miles ?? null;
		if (
			distanceMiles == null &&
			origin &&
			lat != null &&
			lng != null &&
			Number.isFinite(lat) &&
			Number.isFinite(lng)
		) {
			distanceMiles = milesBetween(origin.lat, origin.lng, lat, lng);
		}
		const distanceKm =
			distanceMiles == null ? null : Math.round(distanceMiles * 1.60934 * 10) / 10;
		const purpose = purposeScore(tags, text, sharedTags);
		const size = sizeScore(focusIncome, hit.latest_income);
		const location = locationScore(distanceMiles);
		return {
			id: hit.id,
			name: hit.name,
			number: hit.charity_number,
			purpose: purposeText.slice(0, 420),
			tags: peerTags,
			sharedTags,
			income: hit.latest_income,
			sizeBand: hit.latest_income == null ? 'Unknown size' : incomeBand(hit.latest_income),
			postcode: hit.postcode,
			lat,
			lng,
			area: hit.town || geo?.adminDistrict || null,
			distanceKm,
			distanceMiles,
			score: { purpose, size, location, total: purpose + size + location },
			source: 'opencharities' as const,
			href: hit.url,
			website: enriched?.website ?? null,
			whoHelps: enriched?.whoHelps ?? [],
			whatDoes: enriched?.whatDoes ?? [],
			howWorks: enriched?.howWorks ?? [],
			classifications: enriched?.classifications ?? [],
			jsonUrl: hit.json_url ?? null,
			trustees: enriched?.trustees ?? []
		};
	});

	if (sort === 'distance') {
		peers.sort(
			(a, b) =>
				(a.distanceMiles ?? Number.POSITIVE_INFINITY) -
					(b.distanceMiles ?? Number.POSITIVE_INFINITY) || b.score.total - a.score.total
		);
	} else if (sort === 'income') {
		peers.sort((a, b) => {
			const ai = a.income;
			const bi = b.income;
			if (ai == null && bi == null) return b.score.total - a.score.total;
			if (ai == null) return 1;
			if (bi == null) return -1;
			return bi - ai || b.score.total - a.score.total;
		});
	} else {
		peers.sort((a, b) => b.score.total - a.score.total);
	}
	peers = peers.slice(0, peerLimit);

	const mapPoints: MapPoint[] = [];
	if (origin) {
		mapPoints.push({
			id: 'origin',
			kind: 'origin',
			name: origin.adminDistrict
				? `Search centre · ${origin.adminDistrict}`
				: `Postcode · ${origin.postcode ?? postcode}`,
			lat: origin.lat,
			lng: origin.lng,
			postcode: origin.postcode ?? postcode
		});
	}
	if (focusResolved?.lat != null && focusResolved.lng != null) {
		mapPoints.push({
			id: focusResolved.id,
			kind: 'focus',
			name: focusResolved.name,
			lat: focusResolved.lat,
			lng: focusResolved.lng,
			postcode: focusResolved.postcode,
			purpose: focusResolved.description,
			tags: focusResolved.tags,
			number: focusResolved.number,
			href: focusResolved.href
		});
	}
	for (const peer of peers) {
		if (peer.lat == null || peer.lng == null) continue;
		mapPoints.push({
			id: peer.id,
			kind: 'peer',
			name: peer.name,
			lat: peer.lat,
			lng: peer.lng,
			score: peer.score.total,
			distanceKm: peer.distanceKm,
			postcode: peer.postcode,
			purpose: peer.purpose,
			area: peer.area ?? undefined,
			tags: peer.tags,
			sizeBand: peer.sizeBand,
			number: peer.number,
			href: peer.href
		});
	}

	const place = origin?.adminDistrict || postcode;
	const note = focusResolved
		? `Peers like ${focusResolved.name}${place ? ` near ${place}` : ''} · OpenCharities register search (${radius} mi)`
		: searchQ
			? `Peers for “${searchQ}”${place ? ` near ${place}` : ''} · ${search.count} register hits`
			: 'Add a purpose, charity number or postcode to search the register.';

	const boards: CharityBoard[] = [];
	if (focusResolved) {
		boards.push({
			id: focusResolved.id,
			name: focusResolved.name,
			number: focusResolved.number,
			href: focusResolved.href,
			trustees: focusResolved.trustees ?? []
		});
	}
	for (const peer of peers) {
		boards.push({
			id: peer.id,
			name: peer.name,
			number: peer.number,
			href: peer.href,
			trustees: peer.trustees ?? []
		});
	}
	const trusteeGraph = buildTrusteeGraph(boards, {
		keepBoardIds: focusResolved ? [focusResolved.id] : []
	});

	return {
		focus: focusResolved,
		peers,
		origin,
		mapPoints,
		note,
		tagsUsed: tags,
		totalCount: search.count,
		searchError: search.error,
		elapsedMs: Date.now() - started,
		trusteeGraph
	};
}
