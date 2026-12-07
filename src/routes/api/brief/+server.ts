import { json } from '@sveltejs/kit';
import { buildPeerBrief, type BriefOrg, type RequesterOrg } from '#lib/server/brief.js';
import { llmConfigured, llmModelLabel } from '#lib/server/llm.js';

function asOrg(value: unknown): BriefOrg | null {
	if (!value || typeof value !== 'object') return null;
	const o = value as Record<string, unknown>;
	if (typeof o.name !== 'string' || typeof o.number !== 'string') return null;
	return {
		id: String(o.id ?? o.number),
		name: o.name,
		number: o.number,
		purpose: typeof o.purpose === 'string' ? o.purpose : '',
		income: typeof o.income === 'number' ? o.income : null,
		distanceMiles: typeof o.distanceMiles === 'number' ? o.distanceMiles : null,
		area: typeof o.area === 'string' ? o.area : null,
		tags: Array.isArray(o.tags) ? o.tags.map(String).slice(0, 12) : [],
		sharedTags: Array.isArray(o.sharedTags) ? o.sharedTags.map(String).slice(0, 8) : [],
		classifications: Array.isArray(o.classifications)
			? o.classifications.map(String).slice(0, 10)
			: [],
		whoHelps: Array.isArray(o.whoHelps) ? o.whoHelps.map(String).slice(0, 8) : [],
		score:
			o.score && typeof o.score === 'object'
				? {
						purpose: Number((o.score as Record<string, unknown>).purpose) || 0,
						size: Number((o.score as Record<string, unknown>).size) || 0,
						location: Number((o.score as Record<string, unknown>).location) || 0,
						total: Number((o.score as Record<string, unknown>).total) || 0
					}
				: undefined
	};
}

function asRequester(value: unknown): RequesterOrg | null {
	if (!value || typeof value !== 'object') return null;
	const o = value as Record<string, unknown>;
	const name = typeof o.name === 'string' ? o.name.trim() : '';
	const number = typeof o.number === 'string' ? o.number.trim() : '';
	if (!name && !number) return null;
	return {
		name: name || undefined,
		number: number || undefined,
		email: typeof o.email === 'string' ? o.email.trim() : undefined,
		postcode: typeof o.postcode === 'string' ? o.postcode.trim() : undefined,
		contactName: typeof o.contactName === 'string' ? o.contactName.trim() : undefined
	};
}

export async function POST({ request }) {
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Invalid JSON' }, { status: 400 });
	}

	const payload = body as {
		focus?: unknown;
		peers?: unknown;
		query?: unknown;
		requester?: unknown;
		maxPeers?: unknown;
	};
	const maxPeers = Math.min(
		8,
		Math.max(1, Math.round(typeof payload.maxPeers === 'number' ? payload.maxPeers : 5))
	);
	const peers = Array.isArray(payload.peers)
		? payload.peers
				.map(asOrg)
				.filter((p): p is BriefOrg => Boolean(p))
				.slice(0, maxPeers)
		: [];
	if (!peers.length) {
		return json({ error: `Select 1–${maxPeers} peers first` }, { status: 400 });
	}

	const brief = await buildPeerBrief({
		focus: asOrg(payload.focus),
		peers,
		query: typeof payload.query === 'string' ? payload.query : '',
		requester: asRequester(payload.requester),
		maxPeers
	});

	return json({
		brief,
		llmConfigured: llmConfigured(),
		model: llmModelLabel()
	});
}

export async function GET() {
	return json({ llmConfigured: llmConfigured(), model: llmModelLabel() });
}
