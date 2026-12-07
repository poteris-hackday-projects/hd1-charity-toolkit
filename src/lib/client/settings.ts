export type AppSettings = {
	defaultRadius: number;
	defaultCountry: 'ew' | 'sc' | 'ni';
	defaultSort: 'match' | 'distance' | 'income';
	defaultIncomePreset: string;
	defaultRegisteredAfter: '' | '1' | '3' | '5' | '10' | '20';
	excludeSchoolPta: boolean;
	aiBriefEnabled: boolean;
	briefIncludeOrgProfile: boolean;
	exportIncludeOrgMeta: boolean;
	requireWebsite: boolean;
	requireAccounts: boolean;
	mapBasemap: 'modern' | 'osm';
	defaultMapRegion: 'uk' | 'london' | 'manchester' | 'bristol' | 'birmingham';
	mapFlyZoom: number;
	compactFilters: boolean;
	autoOpenTopMatch: boolean;
	compareLimit: number;
	peerResultLimit: number;
	defaultTrusteeMode: 'people' | 'charities';
	orgName: string;
	orgNumber: string;
	orgEmail: string;
	orgPhone: string;
	orgWebsite: string;
	orgPostcode: string;
	contactName: string;
	displayName: string;
};

export const DEFAULT_SETTINGS: AppSettings = {
	defaultRadius: 5,
	defaultCountry: 'ew',
	defaultSort: 'match',
	defaultIncomePreset: 'any',
	defaultRegisteredAfter: '',
	excludeSchoolPta: true,
	aiBriefEnabled: true,
	briefIncludeOrgProfile: true,
	exportIncludeOrgMeta: true,
	requireWebsite: false,
	requireAccounts: false,
	mapBasemap: 'modern',
	defaultMapRegion: 'uk',
	mapFlyZoom: 14,
	compactFilters: true,
	autoOpenTopMatch: true,
	compareLimit: 5, // default compare shortlist size
	peerResultLimit: 20,
	defaultTrusteeMode: 'charities',
	orgName: '',
	orgNumber: '',
	orgEmail: '',
	orgPhone: '',
	orgWebsite: '',
	orgPostcode: '',
	contactName: '',
	displayName: ''
};

const KEY = 'cpf_settings_v1';
const REGISTERED_OPTS = new Set(['', '1', '3', '5', '10', '20']);
const REGION_OPTS = new Set(['uk', 'london', 'manchester', 'bristol', 'birmingham']);

function clampInt(value: unknown, fallback: number, min: number, max: number) {
	const n = Number(value);
	if (!Number.isFinite(n)) return fallback;
	return Math.min(max, Math.max(min, Math.round(n)));
}

export function loadSettings(): AppSettings {
	if (typeof localStorage === 'undefined') return { ...DEFAULT_SETTINGS };
	try {
		const raw = localStorage.getItem(KEY);
		if (!raw) return { ...DEFAULT_SETTINGS };
		const parsed = JSON.parse(raw) as Partial<AppSettings>;
		const radius = Number(parsed.defaultRadius);
		const registered = String(parsed.defaultRegisteredAfter ?? '');
		const region = String(parsed.defaultMapRegion ?? 'uk');
		return {
			...DEFAULT_SETTINGS,
			...parsed,
			defaultRadius: Number.isFinite(radius) ? radius : DEFAULT_SETTINGS.defaultRadius,
			defaultCountry: (['ew', 'sc', 'ni'].includes(parsed.defaultCountry as string)
				? parsed.defaultCountry
				: DEFAULT_SETTINGS.defaultCountry) as AppSettings['defaultCountry'],
			defaultSort: (['match', 'distance', 'income'].includes(parsed.defaultSort as string)
				? parsed.defaultSort
				: DEFAULT_SETTINGS.defaultSort) as AppSettings['defaultSort'],
			defaultRegisteredAfter: (REGISTERED_OPTS.has(registered)
				? registered
				: DEFAULT_SETTINGS.defaultRegisteredAfter) as AppSettings['defaultRegisteredAfter'],
			mapBasemap: parsed.mapBasemap === 'osm' ? 'osm' : 'modern',
			defaultMapRegion: (REGION_OPTS.has(region)
				? region
				: DEFAULT_SETTINGS.defaultMapRegion) as AppSettings['defaultMapRegion'],
			mapFlyZoom: clampInt(parsed.mapFlyZoom, DEFAULT_SETTINGS.mapFlyZoom, 8, 16),
			compareLimit: clampInt(parsed.compareLimit, DEFAULT_SETTINGS.compareLimit, 5, 8),
			peerResultLimit: clampInt(parsed.peerResultLimit, DEFAULT_SETTINGS.peerResultLimit, 10, 28),
			defaultTrusteeMode:
				parsed.defaultTrusteeMode === 'charities' ? 'charities' : 'people'
		};
	} catch {
		return { ...DEFAULT_SETTINGS };
	}
}

export function saveSettings(settings: AppSettings) {
	if (typeof localStorage === 'undefined') return;
	localStorage.setItem(KEY, JSON.stringify(settings));
}

export function resetSettings() {
	if (typeof localStorage === 'undefined') return { ...DEFAULT_SETTINGS };
	localStorage.removeItem(KEY);
	return { ...DEFAULT_SETTINGS };
}

export function slugForFilename(value: string) {
	return value
		.trim()
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, 48);
}
