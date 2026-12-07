import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { fundingContext, fundingLink } from '../src/lib/funding/handoff.ts';
import { parseFunderRequest, recommendFunders } from '../src/lib/server/funders.ts';
import { plannerProjectKey } from '../src/lib/funding/planner.ts';

test('changing selected peers preserves the funding project; a new search resets it', () => {
	const context = fundingContext(
		new URLSearchParams('charityId=ew/302947&purpose=football&peer=ew/303145')
	);
	const original = plannerProjectKey(context);
	assert.equal(plannerProjectKey({ ...context, peerIds: ['GB-CHC-1202180'] }), original);
	assert.notEqual(plannerProjectKey({ ...context, charityId: 'GB-CHC-303145' }), original);
	assert.notEqual(plannerProjectKey({ ...context, purpose: 'food bank' }), original);
	assert.notEqual(plannerProjectKey({ ...context, area: 'Manchester' }), original);
});

test('new workspace passes canonical peer IDs, project context and the original search', () => {
	const back = '/?q=football&postcode=BR1+5SG&country=ew';
	const link = fundingLink(
		{ id: 'ew/302947', name: 'Youth club', income: 59178 },
		[{ id: 'ew/302947' }, { id: 'ew/303145' }, { id: 'GB-CHC-303145' }],
		'Youth football',
		{ area: 'Bromley, BR1 5SG', country: 'England', returnTo: back }
	);
	const context = fundingContext(new URL(link, 'https://example.org').searchParams);
	assert.equal(context.charityId, 'GB-CHC-302947');
	assert.deepEqual(context.peerIds, ['GB-CHC-303145']);
	assert.equal(context.purpose, 'Youth football');
	assert.equal(context.annualIncome, 59178);
	assert.equal(context.area, 'Bromley, BR1 5SG');
	assert.equal(context.country, 'England');
	assert.equal(context.backHref, back);
});

test('register mappings preserve zeroes and never confuse countries or self peers', () => {
	assert.deepEqual(
		parseFunderRequest({
			charityId: 'sc/SC000123',
			peerIds: ['GB-SC-SC000123', 'sc/SC000456', 'ni/100001', 'ew/100001']
		}),
		{
			charityId: 'GB-SC-SC000123',
			peerIds: ['GB-SC-SC000456', 'GB-NIC-100001', 'GB-CHC-100001']
		}
	);
	assert.throws(() => parseFunderRequest({ charityId: 'ew/302947', peerIds: ['GB-CHC-302947'] }));
	assert.equal(fundingContext(new URLSearchParams('country=sc')).country, 'Scotland');
	assert.equal(fundingContext(new URLSearchParams('country=ni')).country, 'Northern Ireland');
	assert.equal(fundingContext(new URLSearchParams('country=ew')).country, undefined);
	assert.equal(
		fundingContext(new URLSearchParams('country=ew&area=Cardiff, CF10 1EP')).country,
		'Wales'
	);
	assert.equal(
		fundingContext(new URLSearchParams('country=ew&area=Hackney, E2 7DG')).country,
		'England'
	);
	assert.equal(fundingContext(new URLSearchParams('country=Wales')).country, 'Wales');
});

test('handoff does not turn untrusted return links into external navigation', () => {
	for (const value of [
		'https://attacker.org',
		'//attacker.org',
		'/\\attacker.org',
		'/settings',
		'/?x=1\nLocation: evil'
	])
		assert.equal(fundingContext(new URLSearchParams({ returnTo: value })).backHref, '/');
	assert.equal(
		fundingContext(new URLSearchParams({ area: 'x'.repeat(500), country: 'Mars' })).area.length,
		120
	);
});

test('OpenCharities peers join historical awards and preserve existing-funder exclusion', async () => {
	const sql = new DatabaseSync(':memory:');
	sql.exec(`CREATE TABLE grant_library_meta(key TEXT, value TEXT);
		CREATE TABLE grant_library_0123456789abcdef(id TEXT, recipient_id TEXT, recipient_name TEXT, funder_id TEXT, funder_name TEXT, award_date TEXT, currency TEXT, amount REAL);
		INSERT INTO grant_library_0123456789abcdef VALUES
		('1','GB-CHC-302947','Target','old','Old funder','2020-01-01','GBP',100),
		('2','GB-CHC-303145','Peer','old','Old funder','2026-01-01','GBP',100),
		('3','GB-CHC-303145','Peer','new','New funder','2026-01-01','GBP',200);`);
	sql.prepare('INSERT INTO grant_library_meta VALUES (?,?)').run(
		'active',
		JSON.stringify({
			table: 'grant_library_0123456789abcdef',
			observedThrough: '2026-12-04',
			attribution: 'Test'
		})
	);
	const db = {
		prepare(query: string) {
			let values: (string | number)[] = [];
			return {
				bind(...args: (string | number)[]) {
					values = args;
					return this;
				},
				async first() {
					return sql.prepare(query).get(...values) ?? null;
				},
				async all() {
					return { results: sql.prepare(query).all(...values) };
				}
			};
		}
	} as unknown as D1Database;
	try {
		const result = await recommendFunders(
			db,
			{ charityId: 'ew/302947', peerIds: ['ew/303145', 'GB-CHC-303145'] },
			[],
			new Date('2026-12-04')
		);
		assert.deepEqual(result?.matchedPeerIds, ['GB-CHC-303145']);
		assert.deepEqual(
			result?.funders.map((f) => [f.funderId, f.peerCount]),
			[['new', 1]]
		);
	} finally {
		sql.close();
	}
});
