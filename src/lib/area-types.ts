/** Shared area-brief types (safe for client + server). */

export type AreaAsset = {
	name: string;
	kind: 'school' | 'care' | 'leisure';
	lat: number;
	lng: number;
	distanceMiles: number;
	subtype?: string | null;
};

export type AreaBrief = {
	postcode: string;
	radiusMiles: number;
	centre: {
		lat: number;
		lng: number;
		adminDistrict: string | null;
		region: string | null;
		country: string | null;
		lsoa: string | null;
		lsoaCode: string | null;
		msoa: string | null;
	};
	need: {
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
	};
	assets: {
		schools: AreaAsset[];
		care: AreaAsset[];
		leisure: AreaAsset[];
		source: 'overpass' | 'nominatim' | 'unavailable';
		note: string | null;
	};
	generatedAt: string;
	sources: string[];
};

export type GapInsight = {
	severity: 'high' | 'medium' | 'low';
	headline: string;
	detail: string;
	themes: string[];
};
