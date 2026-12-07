import assert from 'node:assert/strict';
import test from 'node:test';
import { rankContacts } from '../src/lib/contact-rank.ts';
import { compactAreaNeed } from '../src/lib/area-need.ts';
import type { AreaBrief } from '../src/lib/area-types.ts';
import { fundingLink, fundingContext } from '../src/lib/funding/handoff.ts';

test('contact ranking prefers nearby peers with websites and shared trustees', () => {
	const ranks = rankContacts(
		[
			{
				id: 'a',
				distanceMiles: 12,
				website: null,
				score: { size: 5, total: 40 }
			},
			{
				id: 'b',
				distanceMiles: 1.2,
				website: 'https://example.org',
				score: { size: 28, total: 80 }
			}
		],
		{ sharedTrusteeIds: new Set(['b']) }
	);
	assert.equal(ranks[0].id, 'b');
	assert.equal(ranks[0].rank, 1);
	assert.ok(ranks[0].reasons.includes('Shared trustee'));
	assert.ok(ranks[0].score > ranks[1].score);
});

test('funding handoff carries area need summary', () => {
	const link = fundingLink(null, [{ id: 'ew/1' }], 'youth', {
		area: 'Hackney',
		country: 'England',
		needSummary: 'Hackney · IMD 4 · pop 1,481 · 8 schools'
	});
	const ctx = fundingContext(new URL(link, 'https://example.org').searchParams);
	assert.equal(ctx.needSummary, 'Hackney · IMD 4 · pop 1,481 · 8 schools');
});

test('compact area need builds a funding-ready summary', () => {
	const brief: AreaBrief = {
		postcode: 'E2 7DG',
		radiusMiles: 5,
		centre: {
			lat: 51.5,
			lng: -0.07,
			adminDistrict: 'Tower Hamlets',
			region: 'London',
			country: 'England',
			lsoa: 'x',
			lsoaCode: 'E01004315',
			msoa: 'y'
		},
		need: {
			populationTotal: 1620,
			ageBands: [
				{ label: '0–15', count: 245, pct: 15.1 },
				{ label: 'Working age', count: 1200, pct: 74 },
				{ label: '60+', count: 175, pct: 10.8 }
			],
			imdDecile: 3,
			imdRank: 1000,
			incomeDecile: 4,
			employmentDecile: 4,
			healthDecile: 3,
			olderPeopleDecile: 2,
			childrenDecile: 3,
			areaHectares: 10,
			classification: null,
			notes: []
		},
		assets: {
			schools: [{ name: 'A', kind: 'school', lat: 0, lng: 0, distanceMiles: 1 }],
			care: [],
			leisure: [
				{ name: 'G', kind: 'leisure', lat: 0, lng: 0, distanceMiles: 1 },
				{ name: 'H', kind: 'leisure', lat: 0, lng: 0, distanceMiles: 2 }
			],
			source: 'nominatim',
			note: null
		},
		generatedAt: '2026-12-07T00:00:00.000Z',
		sources: ['test']
	};
	const need = compactAreaNeed(brief, {
		severity: 'medium',
		headline: 'Possible underserved themes nearby',
		detail: 'detail',
		themes: ['youth']
	});
	assert.ok(need);
	assert.match(need.summary, /Tower Hamlets/);
	assert.match(need.summary, /IMD 3/);
	assert.equal(need.gapHeadline, 'Possible underserved themes nearby');
});
