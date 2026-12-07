import { complete, llmConfigured } from '#lib/server/llm.js';

export type BriefOrg = {
	id: string;
	name: string;
	number: string;
	purpose: string;
	income: number | null;
	distanceMiles: number | null;
	area: string | null;
	tags: string[];
	sharedTags?: string[];
	classifications?: string[];
	whoHelps?: string[];
	score?: { purpose: number; size: number; location: number; total: number };
};

export type PeerBrief = {
	summary: string;
	angles: string[];
	caveats: string[];
	source: 'llm' | 'heuristic';
	modelNote: string;
};

function money(n: number | null) {
	if (n == null) return 'unknown income';
	if (n >= 1_000_000) return `£${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)}m`;
	if (n >= 1_000) return `£${Math.round(n / 1_000)}k`;
	return `£${Math.round(n)}`;
}

function orgLine(o: BriefOrg) {
	const bits = [
		o.name,
		`#${o.number}`,
		money(o.income),
		o.distanceMiles != null ? `${o.distanceMiles} mi` : null,
		o.area,
		o.sharedTags?.length ? `shared: ${o.sharedTags.slice(0, 4).join(', ')}` : null,
		o.classifications?.length ? `class: ${o.classifications.slice(0, 4).join(', ')}` : null
	].filter(Boolean);
	return `- ${bits.join(' · ')}\n  ${o.purpose.slice(0, 280)}`;
}

function heuristicBrief(focus: BriefOrg | null, peers: BriefOrg[], query: string): PeerBrief {
	const shared = [...new Set(peers.flatMap((p) => p.sharedTags ?? p.tags).slice(0, 6))];
	const theme = shared[0] || query || 'this issue';
	const nearest = [...peers].sort(
		(a, b) => (a.distanceMiles ?? 999) - (b.distanceMiles ?? 999)
	)[0];
	const similarSize = focus
		? [...peers]
				.filter((p) => p.income != null && focus.income != null)
				.sort(
					(a, b) =>
						Math.abs((a.income ?? 0) - (focus.income ?? 0)) -
						Math.abs((b.income ?? 0) - (focus.income ?? 0))
				)[0]
		: peers[0];

	const summary = focus
		? `${peers.length} peer${peers.length === 1 ? '' : 's'} look comparable to ${focus.name} on ${theme}${nearest?.area ? ` around ${nearest.area}` : ''}.`
		: peers.length === 1
			? `1 organisation works on ${theme}${nearest?.area ? ` near ${nearest.area}` : ''} at a similar scale.`
			: `${peers.length} organisations work on ${theme}${nearest?.area ? ` near ${nearest.area}` : ''} at a similar scale.`;

	const angles = [
		nearest
			? `Start local with ${nearest.name}${nearest.distanceMiles != null ? ` (${nearest.distanceMiles} mi)` : ''} — shared geography makes joint delivery or referral pathways easier.`
			: `Use proximity as a first filter for referrals and joint outreach.`,
		similarSize
			? `Benchmark operations with ${similarSize.name} (${money(similarSize.income)}) — closest income band for realistic peer learning.`
			: `Compare income bands before proposing joint funding bids.`,
		shared.length
			? `Explore a joint project around ${shared.slice(0, 3).join(', ')} using public register activities only.`
			: `Look for overlapping beneficiary groups before proposing partnership.`
	].slice(0, 3);

	const caveats = [
		'Based on public register text only — verify live programmes before contacting anyone.',
		'HQ postcode distance is not the same as service reach.',
		'LLM key not configured locally — heuristic brief shown. Add OPENROUTER_API_KEY for richer angles.'
	];

	return {
		summary,
		angles,
		caveats,
		source: 'heuristic',
		modelNote: 'Heuristic brief (no LLM key)'
	};
}

function parseJsonBrief(raw: string): Omit<PeerBrief, 'source' | 'modelNote'> | null {
	const match = raw.match(/\{[\s\S]*\}/);
	if (!match) return null;
	try {
		const data = JSON.parse(match[0]) as {
			summary?: string;
			angles?: string[];
			caveats?: string[];
		};
		if (!data.summary || !Array.isArray(data.angles)) return null;
		return {
			summary: String(data.summary).slice(0, 500),
			angles: data.angles.map((a) => String(a).slice(0, 280)).slice(0, 3),
			caveats: (data.caveats ?? [])
				.map((c) => String(c).slice(0, 220))
				.slice(0, 3)
		};
	} catch {
		return null;
	}
}

export type RequesterOrg = {
	name?: string;
	number?: string;
	email?: string;
	postcode?: string;
	contactName?: string;
};

export async function buildPeerBrief(input: {
	focus: BriefOrg | null;
	peers: BriefOrg[];
	query?: string;
	requester?: RequesterOrg | null;
	maxPeers?: number;
}): Promise<PeerBrief> {
	const maxPeers = Math.min(8, Math.max(1, Math.round(input.maxPeers ?? 5)));
	const peers = input.peers.slice(0, maxPeers);
	const query = (input.query ?? '').trim();
	if (!peers.length) {
		return {
			summary: `Select up to ${maxPeers} peers to generate a partnership brief.`,
			angles: [],
			caveats: [],
			source: 'heuristic',
			modelNote: 'No peers selected'
		};
	}

	if (!llmConfigured()) {
		return heuristicBrief(input.focus, peers, query);
	}

	const requesterBits = [
		input.requester?.name,
		input.requester?.number ? `#${input.requester.number}` : null,
		input.requester?.contactName,
		input.requester?.email,
		input.requester?.postcode
	].filter(Boolean);

	const system = `You help UK charity staff find partnership and benchmarking peers.
Use ONLY the public register facts provided. Never invent contact details, trustees, or unpublished programmes.
Be concrete and practical. Return STRICT JSON only:
{"summary":"1-2 sentences","angles":["3 short partnership angles"],"caveats":["up to 3 caveats"]}`;

	const user = [
		query ? `Search theme: ${query}` : null,
		requesterBits.length
			? `Requesting organisation (local profile):\n- ${requesterBits.join(' · ')}`
			: null,
		input.focus ? `Focus charity:\n${orgLine(input.focus)}` : 'No focus charity number set.',
		`Peer shortlist:\n${peers.map(orgLine).join('\n')}`,
		'Write a brief for a charity partnership / benchmarking conversation.'
	]
		.filter(Boolean)
		.join('\n\n');

	try {
		const raw = await complete(
			[
				{ role: 'system', content: system },
				{ role: 'user', content: user }
			],
			{ maxTokens: 650 }
		);
		const parsed = parseJsonBrief(raw);
		if (!parsed || !parsed.angles.length) {
			return heuristicBrief(input.focus, peers, query);
		}
		return {
			...parsed,
			source: 'llm',
			modelNote: 'AI brief from public register text'
		};
	} catch (e) {
		const fallback = heuristicBrief(input.focus, peers, query);
		return {
			...fallback,
			caveats: [
				`AI brief unavailable: ${(e as Error).message.slice(0, 160)}`,
				...fallback.caveats.filter((c) => !c.includes('LLM key'))
			].slice(0, 3),
			modelNote: 'Heuristic brief (LLM error)'
		};
	}
}
