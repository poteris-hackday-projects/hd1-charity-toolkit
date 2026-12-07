import type { AreaBrief, GapInsight } from '#lib/area-types.js';

export type AreaNeedHandoff = {
	postcode: string;
	district: string | null;
	country: string | null;
	imdDecile: number | null;
	populationTotal: number | null;
	under16Pct: number | null;
	olderPct: number | null;
	schools: number;
	care: number;
	leisure: number;
	gapHeadline: string | null;
	summary: string;
};

const STORAGE_KEY = 'cpf_area_need_v1';

export function compactAreaNeed(
	brief: AreaBrief | null,
	gap: GapInsight | null = null
): AreaNeedHandoff | null {
	if (!brief) return null;
	const under16 = brief.need.ageBands.find((b) => b.label === '0–15')?.pct ?? null;
	const older = brief.need.ageBands.find((b) => b.label === '60+')?.pct ?? null;
	const parts = [
		brief.centre.adminDistrict || brief.postcode,
		brief.need.imdDecile != null ? `IMD ${brief.need.imdDecile}` : null,
		brief.need.populationTotal != null
			? `pop ${brief.need.populationTotal.toLocaleString('en-GB')}`
			: null,
		under16 != null ? `0–15 ${under16}%` : null,
		older != null ? `60+ ${older}%` : null,
		`${brief.assets.schools.length} schools`,
		`${brief.assets.care.length} care`,
		`${brief.assets.leisure.length} leisure`
	].filter(Boolean);
	return {
		postcode: brief.postcode,
		district: brief.centre.adminDistrict,
		country: brief.centre.country,
		imdDecile: brief.need.imdDecile,
		populationTotal: brief.need.populationTotal,
		under16Pct: under16,
		olderPct: older,
		schools: brief.assets.schools.length,
		care: brief.assets.care.length,
		leisure: brief.assets.leisure.length,
		gapHeadline: gap && gap.severity !== 'low' ? gap.headline : null,
		summary: parts.join(' · ').slice(0, 280)
	};
}

export function stashAreaNeed(need: AreaNeedHandoff | null) {
	if (typeof sessionStorage === 'undefined') return;
	if (!need) {
		sessionStorage.removeItem(STORAGE_KEY);
		return;
	}
	sessionStorage.setItem(STORAGE_KEY, JSON.stringify(need));
}

export function readStashedAreaNeed(): AreaNeedHandoff | null {
	if (typeof sessionStorage === 'undefined') return null;
	try {
		const raw = sessionStorage.getItem(STORAGE_KEY);
		if (!raw) return null;
		const parsed = JSON.parse(raw) as AreaNeedHandoff;
		if (!parsed?.summary || typeof parsed.summary !== 'string') return null;
		return parsed;
	} catch {
		return null;
	}
}

/** Short paragraph charities can paste into funding applications. */
export function areaNeedBlurb(need: AreaNeedHandoff): string {
	const bits = [
		`Local evidence for ${need.district || need.postcode}`,
		need.imdDecile != null ? `IMD decile ${need.imdDecile} (1 = most deprived)` : null,
		need.populationTotal != null
			? `neighbourhood population ${need.populationTotal.toLocaleString('en-GB')}`
			: null,
		need.under16Pct != null ? `${need.under16Pct}% aged 0–15` : null,
		need.olderPct != null ? `${need.olderPct}% aged 60+` : null,
		`nearby assets include ${need.schools} schools, ${need.care} care settings and ${need.leisure} leisure sites`
	].filter(Boolean);
	const base = bits.join('; ') + '.';
	return need.gapHeadline ? `${base} ${need.gapHeadline}.` : base;
}
