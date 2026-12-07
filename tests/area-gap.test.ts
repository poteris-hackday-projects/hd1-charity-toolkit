import assert from 'node:assert/strict';
import test from 'node:test';
import { buildGapInsight } from '../src/lib/area-gap.ts';
import type { AreaBrief } from '../src/lib/area-types.ts';

function brief(partial: Partial<AreaBrief['need']> & { adminDistrict?: string } = {}): AreaBrief {
	const { adminDistrict, ...need } = partial;
	return {
		postcode: 'E2 7DG',
		radiusMiles: 5,
		centre: {
			lat: 51.5,
			lng: -0.07,
			adminDistrict: adminDistrict ?? 'Tower Hamlets',
			region: 'London',
			country: 'England',
			lsoa: 'Tower Hamlets 006C',
			lsoaCode: 'E01004315',
			msoa: 'Tower Hamlets 006'
		},
		need: {
			populationTotal: 1600,
			ageBands: [
				{ label: '0–15', count: 400, pct: 25 },
				{ label: 'Working age', count: 900, pct: 56 },
				{ label: '60+', count: 300, pct: 19 }
			],
			imdDecile: 2,
			imdRank: 5000,
			incomeDecile: 2,
			employmentDecile: 3,
			healthDecile: 2,
			olderPeopleDecile: 1,
			childrenDecile: 2,
			areaHectares: 10,
			classification: null,
			notes: [],
			...need
		},
		assets: {
			schools: [],
			care: [],
			leisure: [],
			source: 'unavailable',
			note: null
		},
		generatedAt: '2026-12-07T00:00:00.000Z',
		sources: ['test']
	};
}

test('gap finder flags youth need when peers omit youth themes', () => {
	const gap = buildGapInsight(brief(), [{ purpose: 'homelessness support', tags: ['housing'] }], '');
	assert.ok(gap);
	assert.equal(gap.severity, 'high');
	assert.ok(gap.themes.some((t) => t.includes('youth') || t.includes('high-need')));
});

test('gap finder is calm when peers already cover youth in a denser set', () => {
	const peers = Array.from({ length: 8 }, () => ({
		purpose: 'youth club football',
		tags: ['youth', 'sport']
	}));
	const gap = buildGapInsight(
		brief({
			imdDecile: 8,
			incomeDecile: 8,
			healthDecile: 8,
			ageBands: [
				{ label: '0–15', count: 200, pct: 12 },
				{ label: 'Working age', count: 1200, pct: 75 },
				{ label: '60+', count: 200, pct: 13 }
			]
		}),
		peers,
		'youth'
	);
	assert.ok(gap);
	assert.equal(gap.severity, 'low');
});
