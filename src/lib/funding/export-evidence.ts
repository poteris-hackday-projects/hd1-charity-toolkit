import type { AreaBrief, GapInsight } from '#lib/area-types.js';
import type { PeerEvidence } from './matching.ts';
import type { Opportunity } from './opportunities.ts';

export type EvidencePeer = {
	id: string;
	name: string;
	number?: string;
	purpose?: string;
	area?: string | null;
	postcode?: string | null;
	income?: number | null;
	distanceMiles?: number | null;
	tags?: string[];
	score?: { total?: number };
	contactRank?: number | null;
	contactReasons?: string[];
};

export type EvidencePackInput = {
	title?: string;
	purpose?: string;
	area?: string;
	country?: string;
	amount?: number | null;
	peers: EvidencePeer[];
	areaBrief?: AreaBrief | null;
	gap?: GapInsight | null;
	history?: { observedThrough?: string; funders: PeerEvidence[] } | null;
	programmes?: Opportunity[];
	generatedAt?: string;
};

function money(n: number | null | undefined) {
	if (n == null || !Number.isFinite(n)) return '—';
	return `£${Math.round(n).toLocaleString('en-GB')}`;
}

export function buildEvidenceMarkdown(input: EvidencePackInput): string {
	const when = input.generatedAt ?? new Date().toISOString();
	const lines: string[] = [
		`# Funding evidence pack`,
		``,
		`Generated: ${when}`,
		input.title ? `Project: ${input.title}` : '',
		input.purpose ? `Purpose: ${input.purpose}` : '',
		input.area ? `Area: ${input.area}` : '',
		input.country ? `Country: ${input.country}` : '',
		input.amount != null ? `Request: ${money(input.amount)}` : '',
		``,
		`## Local need`,
		``
	].filter(Boolean);

	if (input.areaBrief) {
		const n = input.areaBrief.need;
		lines.push(
			`- Postcode: ${input.areaBrief.postcode} (${input.areaBrief.centre.adminDistrict ?? '—'})`,
			`- Population (LSOA): ${n.populationTotal?.toLocaleString('en-GB') ?? '—'}`,
			`- IMD decile: ${n.imdDecile ?? '—'} (1 = most deprived)`,
			`- Income decile: ${n.incomeDecile ?? '—'} · Employment: ${n.employmentDecile ?? '—'} · Health: ${n.healthDecile ?? '—'}`,
			`- Age bands: ${n.ageBands.map((b) => `${b.label} ${b.pct}%`).join('; ') || '—'}`,
			`- Assets nearby: ${input.areaBrief.assets.schools.length} schools, ${input.areaBrief.assets.care.length} care, ${input.areaBrief.assets.leisure.length} leisure`,
			...n.notes.map((note) => `- Note: ${note}`)
		);
	} else {
		lines.push(`- Area brief not available for this export.`);
	}

	if (input.gap) {
		lines.push(``, `## Coverage gap`, ``, `- ${input.gap.headline}`, `- ${input.gap.detail}`);
		if (input.gap.themes.length) lines.push(`- Themes: ${input.gap.themes.join(', ')}`);
	}

	lines.push(``, `## Peer organisations`, ``);
	if (!input.peers.length) lines.push(`- None selected.`);
	for (const peer of input.peers.slice(0, 30)) {
		const contact =
			peer.contactRank != null
				? ` · contact #${peer.contactRank}${peer.contactReasons?.length ? ` (${peer.contactReasons.join(', ')})` : ''}`
				: '';
		lines.push(
			`- **${peer.name}** (#${peer.number ?? peer.id}) · ${peer.area ?? peer.postcode ?? '—'} · ${peer.distanceMiles != null ? `${peer.distanceMiles} mi` : 'distance n/a'} · income ${money(peer.income ?? null)} · match ${peer.score?.total ?? '—'}${contact}`
		);
		if (peer.purpose) lines.push(`  - ${peer.purpose.slice(0, 220)}`);
		if (peer.tags?.length) lines.push(`  - Tags: ${peer.tags.slice(0, 8).join(', ')}`);
	}

	lines.push(``, `## Peer funder evidence`, ``);
	if (!input.history?.funders?.length) {
		lines.push(
			`- No historical peer awards loaded. Import the grant library locally if this is empty.`
		);
	} else {
		lines.push(`- Observed through: ${input.history.observedThrough ?? '—'}`);
		for (const funder of input.history.funders.slice(0, 15)) {
			lines.push(
				`- **${funder.funderName ?? funder.funderId}** — ${funder.peerCount} peer${funder.peerCount === 1 ? '' : 's'}`
			);
			for (const ev of (funder.evidence ?? []).slice(0, 3)) {
				lines.push(
					`  - ${ev.recipient_name}: ${money(ev.amount)} on ${ev.award_date}${ev.source_url ? ` · ${ev.source_url}` : ''}`
				);
			}
		}
	}

	if (input.programmes?.length) {
		lines.push(``, `## Reviewed programmes in view`, ``);
		for (const p of input.programmes.slice(0, 12)) {
			lines.push(`- **${p.title}** (${p.funderName ?? p.funderId}) — ${p.status ?? 'status n/a'}`);
		}
	}

	lines.push(
		``,
		`## Caveats`,
		``,
		`- Public register / open data only. Not an eligibility decision.`,
		`- Peer awards do not prove your organisation can apply.`,
		`- Live web discoveries (if any) still need human confirmation that rounds are open.`,
		`- IMD and population are neighbourhood (LSOA) statistics, not charity caseloads.`
	);

	return lines.join('\n');
}

export function buildEvidenceJson(input: EvidencePackInput) {
	return {
		...input,
		generatedAt: input.generatedAt ?? new Date().toISOString(),
		caveats: [
			'Public data only',
			'Not an eligibility decision',
			'Peer awards ≠ application success'
		]
	};
}

export function downloadText(filename: string, content: string, type = 'text/plain') {
	const blob = new Blob([content], { type });
	const href = URL.createObjectURL(blob);
	const a = document.createElement('a');
	a.href = href;
	a.download = filename;
	a.click();
	URL.revokeObjectURL(href);
}
