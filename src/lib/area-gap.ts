import type { AreaBrief, GapInsight } from '#lib/area-types.js';

/** Gap signal: local need themes vs peer coverage. */
export function buildGapInsight(
	brief: AreaBrief | null,
	peers: { tags?: string[]; sharedTags?: string[]; purpose?: string }[],
	searchPurpose = ''
): GapInsight | null {
	if (!brief) return null;
	const peerCount = peers.length;
	const tagBlob = peers
		.flatMap((p) => [...(p.tags ?? []), ...(p.sharedTags ?? []), p.purpose ?? ''])
		.join(' ')
		.toLowerCase();
	const purpose = searchPurpose.toLowerCase();
	const themes: string[] = [];
	const under16 = brief.need.ageBands.find((b) => b.label === '0–15');
	const older = brief.need.ageBands.find((b) => b.label === '60+');
	const deprived = (brief.need.imdDecile ?? 10) <= 3;
	const youthHeavy = (under16?.pct ?? 0) >= 22;
	const ageingHeavy = (older?.pct ?? 0) >= 22;
	const youthCovered = /youth|child|school|young|famil/.test(tagBlob + ' ' + purpose);
	const ageingCovered = /ageing|aging|elder|older|senior|care home|loneliness/.test(
		tagBlob + ' ' + purpose
	);
	const healthCovered = /health|wellbeing|well-being|sport|fitness|mental/.test(
		tagBlob + ' ' + purpose
	);

	if (youthHeavy && !youthCovered) themes.push('youth / families');
	if (ageingHeavy && !ageingCovered) themes.push('older people');
	if ((brief.need.healthDecile ?? 10) <= 3 && !healthCovered) themes.push('health / wellbeing');
	if (deprived && peerCount <= 4) themes.push('high-need neighbourhood coverage');

	if (!themes.length && !deprived && peerCount >= 6) {
		return {
			severity: 'low',
			headline: 'Coverage looks reasonable for this search',
			detail: `${peerCount} peers in ${brief.radiusMiles} mi · IMD decile ${brief.need.imdDecile ?? '—'}.`,
			themes: []
		};
	}
	if (!themes.length && deprived) {
		themes.push('deprivation-linked need');
	}
	if (!themes.length) return null;

	const severity: GapInsight['severity'] =
		deprived && peerCount <= 3 ? 'high' : deprived || themes.length >= 2 ? 'medium' : 'low';

	return {
		severity,
		headline:
			severity === 'high'
				? 'Possible gap: high local need, few nearby peers'
				: 'Possible underserved themes nearby',
		detail: `${brief.centre.adminDistrict ?? brief.postcode}: ${themes.join(', ')}. ${peerCount} peer${peerCount === 1 ? '' : 's'} in ${brief.radiusMiles} mi.`,
		themes
	};
}
