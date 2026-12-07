import { opportunityStatus, type Opportunity } from './opportunities.ts';
import { purposeOverlap } from './purpose.ts';
import {
	countries,
	expenses,
	focuses,
	type Country,
	type Expense,
	type Focus
} from './programme-conditions.ts';

export interface FundingProject {
	amount: number;
	startDate: string;
	description: string;
	focus: Focus;
	expense: Expense;
	country: Country;
	annualIncome: number | null;
}
export type Check = {
	key: string;
	label: string;
	status: 'pass' | 'fail' | 'unknown';
	detail: string;
};
export interface PeerEvidence {
	funderId: string;
	funderName?: string;
	peerCount: number;
	evidence: { recipient_name: string; amount: number; award_date: string; source_url: string }[];
}
const money = (n: number) =>
	new Intl.NumberFormat('en-GB', {
		style: 'currency',
		currency: 'GBP',
		maximumFractionDigits: 0
	}).format(n);
const validDate = (date: string) =>
	/^\d{4}-\d{2}-\d{2}$/.test(date) &&
	Number.isFinite(Date.parse(date)) &&
	new Date(date).toISOString().slice(0, 10) === date;

export function validateProject(project: FundingProject, now: Date) {
	if (!Number.isFinite(project.amount) || project.amount <= 0 || project.amount > 100_000_000)
		throw new Error('Enter a grant request between £0.01 and £100 million.');
	if (!validDate(project.startDate) || project.startDate < now.toISOString().slice(0, 10))
		throw new Error('Choose today or a future project start date.');
	if (
		!(project.focus in focuses) ||
		!(project.expense in expenses) ||
		!countries.includes(project.country)
	)
		throw new Error('Choose the project focus, expense and location.');
	if (typeof project.description !== 'string' || project.description.length > 2000)
		throw new Error('Keep your purpose under 2,000 characters.');
	if (
		project.annualIncome !== null &&
		(!Number.isFinite(project.annualIncome) || project.annualIncome < 0)
	)
		throw new Error('Enter a valid annual income or leave it blank.');
}

export function assessProgramme(
	programme: Opportunity,
	project: FundingProject,
	now: Date,
	peer?: PeerEvidence
) {
	const checks: Check[] = [];
	const add = (key: string, label: string, status: Check['status'], detail: string) =>
		checks.push({ key, label, status, detail });
	const status = opportunityStatus(programme, now);
	const fresh = status !== 'needs-review';
	const rules = programme.conditions;
	add(
		'availability',
		'Applications',
		status === 'open' ? 'pass' : status === 'closed' || status === 'upcoming' ? 'fail' : 'unknown',
		status === 'open'
			? `Open at the last review (${programme.reviewedAt}).`
			: status === 'closed'
				? 'This programme is closed at the latest recorded check.'
				: status === 'upcoming'
					? 'Applications have not opened yet.'
					: 'Check the current application window.'
	);
	// Once review expires, previous limits cannot establish either a match or a rejection.
	const amount = fresh ? rules?.amount : undefined;
	if (!amount || amount.basis !== 'total') {
		add(
			'amount',
			'Your request',
			'unknown',
			amount?.basis === 'annual'
				? `${programme.amount}. Confirm the annual split of your total request.`
				: amount?.basis === 'typical'
					? `${programme.amount}. This is typical funding, not a hard limit.`
					: 'Confirm the current grant range with the funder.'
		);
	} else {
		const low = amount.min !== undefined && project.amount < amount.min;
		const high =
			amount.max !== undefined &&
			(amount.maxExclusive ? project.amount >= amount.max : project.amount > amount.max);
		add(
			'amount',
			'Your request',
			low || high ? 'fail' : 'pass',
			low
				? `Minimum request: ${money(amount.min!)}.`
				: high
					? `Request must be ${amount.maxExclusive ? 'under' : 'no more than'} ${money(amount.max!)}.`
					: `${money(project.amount)} fits the checked amount limits. ${programme.amount}.`
		);
	}
	const location = fresh ? rules?.countries : undefined;
	add(
		'location',
		'Project location',
		location ? (location.includes(project.country) ? 'pass' : 'fail') : 'unknown',
		location
			? location.includes(project.country)
				? `${project.country} is within the country coverage; check any local restrictions.`
				: `Country coverage: ${location.join(', ')}.`
			: 'Confirm eligible locations and any borough restrictions.'
	);
	const excluded = fresh && rules?.excludedExpenses?.includes(project.expense);
	const allowed = fresh && rules?.allowedExpenses?.includes(project.expense);
	add(
		'expense',
		'Use of funds',
		excluded ? 'fail' : allowed ? 'pass' : 'unknown',
		excluded
			? `${expenses[project.expense]} are excluded by this programme.`
			: allowed
				? `${expenses[project.expense]} are an allowed cost category; project-specific restrictions still apply.`
				: 'Confirm that this programme covers these costs.'
	);
	const focus = fresh && rules?.focus?.includes(project.focus);
	add(
		'focus',
		'Project focus',
		focus ? 'pass' : 'unknown',
		focus
			? `Your selected focus overlaps with the programme remit: ${focuses[project.focus].toLowerCase()}.`
			: rules?.focus && fresh
				? `Explain the connection to ${rules.focus.map((f) => focuses[f].toLowerCase()).join(' / ')}.`
				: 'Check the programme priorities against your project.'
	);
	const days = Math.floor(
		(Date.parse(`${project.startDate}T00:00:00Z`) - Date.parse(now.toISOString().slice(0, 10))) /
			86_400_000
	);
	if (fresh && rules?.leadDays !== undefined) {
		const enough = days >= rules.leadDays;
		add(
			'timing',
			'Start date',
			enough ? 'pass' : rules.leadKind === 'minimum' ? 'fail' : 'unknown',
			enough
				? `${days} days until your project: allows the published ${rules.leadDays}-day lead time. Apply promptly; a decision is not guaranteed.`
				: rules.leadKind === 'minimum'
					? `Apply at least ${rules.leadDays} days before starting; your project is ${days} days away.`
					: `Allow around ${rules.leadDays} days for a decision; your project starts in ${days} days. Discuss timing with the funder.`
		);
	} else
		add(
			'timing',
			'Start date',
			'unknown',
			'Confirm decision times and whether work can start before an award.'
		);
	let incomeMax = rules?.incomeMax;
	let exclusive = rules?.incomeMaxExclusive;
	if (rules?.smallGrant && project.amount <= rules.smallGrant.requestMax) {
		incomeMax = rules.smallGrant.incomeMaxExclusive;
		exclusive = true;
	}
	if (fresh && (rules?.incomeMin !== undefined || incomeMax !== undefined)) {
		const income = project.annualIncome;
		const tooLow = income !== null && rules?.incomeMin !== undefined && income < rules.incomeMin;
		const tooHigh =
			income !== null &&
			incomeMax !== undefined &&
			(exclusive ? income >= incomeMax : income > incomeMax);
		add(
			'income',
			'Organisation size',
			income === null ? 'unknown' : tooLow || tooHigh ? 'fail' : 'pass',
			income === null
				? 'Add annual income to check the organisation-size requirement.'
				: tooLow
					? `Annual income must be at least ${money(rules!.incomeMin!)}.`
					: tooHigh
						? `Annual income must be ${exclusive ? 'under' : 'no more than'} ${money(incomeMax!)}.`
						: `Reported income of ${money(income)} fits the checked size limits.`
		);
	}
	add('remaining', 'Before applying', 'unknown', rules?.toConfirm ?? programme.eligibility);
	const blocked = checks.some((c) => c.status === 'fail');
	const checkedFit = checks.filter((c) => c.key !== 'remaining').every((c) => c.status === 'pass');
	const category: 'not-fit' | 'shortlist' | 'check' = blocked
		? 'not-fit'
		: status === 'open' && checkedFit
			? 'shortlist'
			: 'check';
	return {
		programme,
		purpose: purposeOverlap(project.description, programme),
		checks,
		category,
		peer: peer ?? null,
		currentStatus: status,
		passed: checks.filter((c) => c.status === 'pass').length,
		unknown: checks.filter((c) => c.status === 'unknown').length
	};
}

export function matchProgrammes(
	programmes: Opportunity[],
	project: FundingProject,
	now: Date,
	evidence: PeerEvidence[] = []
) {
	validateProject(project, now);
	const byFunder = new Map(evidence.map((p) => [p.funderId, p]));
	const rank = { shortlist: 0, check: 1, 'not-fit': 2 };
	return programmes
		.map((p) => assessProgramme(p, project, now, byFunder.get(p.funderId)))
		.sort(
			(a, b) =>
				rank[a.category] - rank[b.category] ||
				Number(b.currentStatus === 'open') - Number(a.currentStatus === 'open') ||
				b.purpose.score - a.purpose.score ||
				b.passed - a.passed ||
				(b.peer?.peerCount ?? 0) - (a.peer?.peerCount ?? 0) ||
				a.programme.id.localeCompare(b.programme.id)
		);
}
export type ProgrammeMatch = ReturnType<typeof assessProgramme>;
