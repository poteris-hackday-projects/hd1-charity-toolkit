<script lang="ts">
	import { onMount, onDestroy, untrack } from 'svelte';
	import {
		countries,
		expenses,
		focuses,
		type Country,
		type Expense,
		type Focus
	} from './programme-conditions.ts';
	import {
		matchProgrammes,
		validateProject,
		type FundingProject
	} from './matching.ts';
	import { opportunityStatus } from './opportunities.ts';
	import type { PlannerData } from './planner.ts';
	import ProgrammeCard from './ProgrammeCard.svelte';
	import LiveFundingCard from './LiveFundingCard.svelte';
	import { parseLiveInput, type LiveFundingResponse } from './live.ts';
	import { combineFundingResults } from './shortlist.ts';
	import { loadSettings } from '#lib/client/settings.js';
	import { projectCountry } from './handoff.ts';
	import {
		buildEvidenceMarkdown,
		downloadText
	} from './export-evidence.ts';
	import {
		areaNeedBlurb,
		readStashedAreaNeed,
		type AreaNeedHandoff
	} from '#lib/area-need.js';
	interface PlannerData {
		liveSearchAvailable: boolean;
		context: FundingContext;
		programmes: Opportunity[];
		now: string;
		suggestedStart: string;
		historyUnavailable: boolean;
		history: { observedThrough: string; matchedPeerIds: string[]; funders: PeerEvidence[] } | null;
	}
	let { data, onChangePeers }: { data: PlannerData; onChangePeers?: () => void } = $props();
	const initial = untrack(() => data);
	let amount = $state<number | undefined>(initial.context.demo ? 8000 : undefined);
	let startDate = $state(initial.suggestedStart);
	let description = $state(initial.context.purpose);
	let focus = $state<Focus>(initial.context.demo ? 'sport' : 'other');
	let expense = $state<Expense>('activities');
	let country = $state<Country>(initial.context.country ?? 'England');
	let area = $state(initial.context.area);
	let countryConfirmed = $state(Boolean(initial.context.country) || initial.context.demo);
	let countrySource = $state<'explicit' | 'inferred' | 'default'>(
		initial.context.country ? 'inferred' : 'default'
	);
	let areaNeed = $state<AreaNeedHandoff | null>(null);
	let needInserted = $state(false);
	let liveResult = $state<LiveFundingResponse | null>(null);
	let liveError = $state('');
	let formError = $state('');
	let controller: AbortController | null = null;
	onDestroy(() => controller?.abort());
	let liveBusy = $state(false);
	let income = $state<number | undefined>(initial.context.annualIncome ?? undefined);
	let submitted = $state<{ project: FundingProject; area: string } | null>(null);
	let filter = $state<'leads' | 'shortlist' | 'check' | 'not-fit'>('leads');
	let limit = $state(5);
	let nowText = $state(initial.now);
	onMount(() => {
		const settings = loadSettings();
		if (!initial.context.country && !initial.context.demo) {
			const fromSettings = projectCountry(settings.defaultCountry);
			country = fromSettings ?? 'England';
			countrySource = fromSettings ? 'inferred' : 'default';
			countryConfirmed = false;
		} else if (initial.context.country && !initial.context.demo) {
			countrySource = 'inferred';
			countryConfirmed = false;
		}
		if (!initial.context.area && !initial.context.demo)
			area = typeof settings.orgPostcode === 'string' ? settings.orgPostcode.slice(0, 120) : '';
		const stashed = readStashedAreaNeed();
		if (stashed) areaNeed = stashed;
		else if (initial.context.needSummary) {
			areaNeed = {
				postcode: '',
				district: null,
				country: initial.context.country ?? null,
				imdDecile: null,
				populationTotal: null,
				under16Pct: null,
				olderPct: null,
				schools: 0,
				care: 0,
				leisure: 0,
				gapHeadline: null,
				summary: initial.context.needSummary
			};
		}
		const update = () => (nowText = new Date().toISOString());
		update();
		const timer = setInterval(update, 60_000);
		return () => clearInterval(timer);
	});

	function confirmCountry() {
		countryConfirmed = true;
		countrySource = 'explicit';
	}

	function insertNeedIntoPurpose() {
		if (!areaNeed || needInserted) return;
		const blurb = areaNeedBlurb(areaNeed);
		description = description.trim()
			? `${description.trim()}\n\n${blurb}`
			: blurb;
		needInserted = true;
	}

	function exportFundersEvidence() {
		const programmes = matches
			.flatMap((item) => (item.kind === 'reviewed' ? [item.match.programme] : []))
			.slice(0, 12);
		const md = buildEvidenceMarkdown({
			title: data.context.name || 'Funding project',
			purpose: description,
			area,
			country,
			amount: amount ?? null,
			peers: data.context.peerIds.map((id) => ({ id, name: id })),
			history: data.history,
			programmes,
			areaBrief: areaNeed
				? {
						postcode: areaNeed.postcode || area,
						radiusMiles: 5,
						centre: {
							lat: 0,
							lng: 0,
							adminDistrict: areaNeed.district,
							region: null,
							country: areaNeed.country,
							lsoa: null,
							lsoaCode: null,
							msoa: null
						},
						need: {
							populationTotal: areaNeed.populationTotal,
							ageBands: [
								...(areaNeed.under16Pct != null
									? [{ label: '0–15', count: 0, pct: areaNeed.under16Pct }]
									: []),
								...(areaNeed.olderPct != null
									? [{ label: '60+', count: 0, pct: areaNeed.olderPct }]
									: [])
							],
							imdDecile: areaNeed.imdDecile,
							imdRank: null,
							incomeDecile: null,
							employmentDecile: null,
							healthDecile: null,
							olderPeopleDecile: null,
							childrenDecile: null,
							areaHectares: null,
							classification: null,
							notes: areaNeed.gapHeadline ? [areaNeed.gapHeadline] : []
						},
						assets: {
							schools: Array.from({ length: areaNeed.schools }, (_, i) => ({
								name: `School ${i + 1}`,
								kind: 'school' as const,
								lat: 0,
								lng: 0,
								distanceMiles: 0
							})),
							care: Array.from({ length: areaNeed.care }, (_, i) => ({
								name: `Care ${i + 1}`,
								kind: 'care' as const,
								lat: 0,
								lng: 0,
								distanceMiles: 0
							})),
							leisure: Array.from({ length: areaNeed.leisure }, (_, i) => ({
								name: `Leisure ${i + 1}`,
								kind: 'leisure' as const,
								lat: 0,
								lng: 0,
								distanceMiles: 0
							})),
							source: 'unavailable',
							note: areaNeed.summary
						},
						generatedAt: new Date().toISOString(),
						sources: ['Peer Finder area brief handoff']
					}
				: null
		});
		downloadText(
			`funding-evidence-${new Date().toISOString().slice(0, 10)}.md`,
			md,
			'text/markdown'
		);
	}
	let now = $derived(new Date(nowText));
	let project: FundingProject = $derived({
		amount: amount ?? 0,
		startDate,
		description,
		focus,
		expense,
		country,
		annualIncome: income ?? null
	});
	let assessment = $derived.by(() => {
		if (!submitted) return { matches: [], error: '' };
		try {
			return {
				matches: matchProgrammes(
					data.programmes,
					submitted.project,
					now,
					data.history?.funders ?? []
				),
				error: ''
			};
		} catch (error) {
			return { matches: [], error: (error as Error).message };
		}
	});
	let matches = $derived(combineFundingResults(assessment.matches, liveResult?.results ?? []));
	let changed = $derived(
		submitted !== null && JSON.stringify(submitted) !== JSON.stringify({ project, area })
	);
	const date = (value: string) =>
		new Date(value).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
	let shortlist = $derived(matches.filter((m) => m.category === 'shortlist'));
	let checks = $derived(matches.filter((m) => m.category === 'check'));
	let excluded = $derived(matches.filter((m) => m.category === 'not-fit'));
	let visible = $derived(
		matches.filter((m) => (filter === 'leads' ? m.category !== 'not-fit' : m.category === filter))
	);
	let open = $derived(data.programmes.filter((p) => opportunityStatus(p, now) === 'open'));
	let openFunders = $derived(new Set(open.map((p) => p.funderId)).size);
	async function compare(event: SubmitEvent) {
		event.preventDefault();
		if (liveBusy) return;
		formError = '';
		let input;
		try {
			validateProject(project, now);
			input = parseLiveInput({ purpose: description, country, area, amount: amount ?? 0 });
		} catch (error) {
			formError = (error as Error).message;
			return;
		}
		controller?.abort();
		const active = new AbortController();
		controller = active;
		submitted = { project: { ...project }, area };
		liveResult = null;
		liveError = '';
		filter = 'leads';
		limit = 5;
		if (!data.liveSearchAvailable) {
			liveError = 'Some funding sources are unavailable. Showing the programmes we can check now.';
			return;
		}
		liveBusy = true;
		try {
			const response = await fetch('/api/funders/live', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(input),
				signal: active.signal
			});
			const result = (await response.json()) as LiveFundingResponse & { error?: string };
			if (!response.ok)
				throw new Error(result.error ?? 'Some funding sources could not be reached.');
			if (!Array.isArray(result.results) || !result.input || typeof result.searchedAt !== 'string')
				throw new Error('Some funding sources returned an unreadable response.');
			if (controller === active) liveResult = result;
		} catch (error) {
			if (!active.signal.aborted) liveError = (error as Error).message;
		} finally {
			if (controller === active) liveBusy = false;
		}
	}
	function switchFilter(value: typeof filter) {
		filter = value;
		limit = 5;
	}
</script>

<div class="funders-page">
	<header class="funders-hero">
		<div>
			<p class="eyebrow">
				<span class="tiny-star" aria-hidden="true">✳</span> A LITTLE CLARITY. MORE POSSIBILITY.
			</p>
			<h1>A clearer route to<br /><em>your next grant.</em></h1>
			<p class="hero-description">
				Find programmes that fit your plans. Understand the conditions, see the connections, and
				know what to check next.
			</p>
		</div>
		<div class="hero-aside">
			<span class="aside-label">BUILT ON EVIDENCE</span>
			<p>Your project. <br />The right questions. <br />A considered shortlist.</p>
			<div class="aside-proof">
				<span class="proof-dot"></span>
				{open.length} reviewed open programmes · {openFunders} funders
			</div>
		</div>
	</header>
	<nav class="funding-tabs" aria-label="Funding tools">
		<span class="current">Find programmes <span>01</span></span><a
			href="/grants"
		>
			Explore grant history <span>02</span>
		</a>
	</nav>
	{#if data.context.demo}<div class="context-note">
			<span class="context-tag">EXAMPLE</span>
			<p>
				A sample project for <strong>{data.context.name}</strong>. The charity and grant records are
				real; the project brief is illustrative.
			</p>
			<a href="/funders">Start your own →</a>
		</div>
	{:else if data.context.peerIds.length || data.context.name}<div class="context-note">
			<span class="context-tag">YOUR WORKSPACE</span>
			<p>
				{#if data.context.name}<strong>{data.context.name}</strong> ·
				{/if}{data.context.peerIds.length} peers from your search.
			</p>
			{#if onChangePeers}
				<button type="button" class="context-action" onclick={onChangePeers}>Change peers →</button>
			{:else}<a href={data.context.backHref}>Change peers →</a>{/if}
		</div>{/if}
	<div class="planner-layout">
		<aside class="project-panel">
			<div class="panel-title">
				<span class="step-circle">1</span>
				<div>
					<p class="eyebrow">START WITH YOUR PLANS</p>
					<h2>What needs funding?</h2>
				</div>
			</div>
			<form onsubmit={compare}>
				<label for="project-purpose">Purpose <span>In your own words</span></label>
				<textarea
					id="project-purpose"
					rows="4"
					required
					minlength="3"
					maxlength="2000"
					placeholder="e.g. Free football sessions for young people, helping them stay active and build confidence."
					aria-describedby="purpose-hint"
					bind:value={description}></textarea>
				<small id="purpose-hint" class="purpose-hint">
					What do you do, and who benefits? Describe the activities you want to fund.
				</small>
				<label for="grant-amount">Grant amount requested <span>GBP · total request</span></label>
				<div class="money-input">
					<span aria-hidden="true">£</span><input
						id="grant-amount"
						type="number"
						min="0.01"
						max="100000000"
						step="0.01"
						placeholder="8,000"
						required
						bind:value={amount}
					/>
				</div>
				<label for="project-focus">Project focus</label><select
					id="project-focus"
					bind:value={focus}
				>
					{#each Object.entries(focuses) as [key, label]}<option value={key}>{label}</option>{/each}
				</select>
				<label for="project-expense">What will the grant pay for?</label><select
					id="project-expense"
					bind:value={expense}
				>
					{#each Object.entries(expenses) as [key, label]}<option value={key}>
							{label}
						</option>{/each}
				</select>
				<label for="project-start">When would the project start?</label><input
					id="project-start"
					type="date"
					min={nowText.slice(0, 10)}
					required
					bind:value={startDate}
				/>
				<label for="project-country">Where will the project take place?</label><select
					id="project-country"
					bind:value={country}
					onchange={() => {
						countryConfirmed = true;
						countrySource = 'explicit';
					}}
				>
					{#each countries as name}<option>{name}</option>{/each}
				</select>
				{#if !countryConfirmed}
					<div class="country-confirm" role="status">
						<p>
							{#if countrySource === 'inferred'}
								We inferred <strong>{country}</strong> from the peer search location. Confirm it
								before treating programme country checks as reliable — England &amp; Wales share a
								register.
							{:else}
								Country defaulted to <strong>{country}</strong>. Confirm where the project will run
								(especially for Wales vs England).
							{/if}
						</p>
						<button type="button" class="confirm-country" onclick={confirmCountry}
							>Confirm {country}</button
						>
					</div>
				{/if}
				<label for="project-area">Town or region <span>optional</span></label>
				<input id="project-area" maxlength="120" placeholder="e.g. East London" bind:value={area} />
				<details class="extra-details">
					<summary>Organisation size <span>optional</span></summary>
					<div>
						<label for="annual-income">Annual organisation income (£)</label><input
							id="annual-income"
							type="number"
							min="0"
							step="0.01"
							placeholder="Leave blank if unknown"
							bind:value={income}
						/>
					</div>
				</details>
				<button class="compare-button" type="submit" disabled={liveBusy}>
					{liveBusy ? 'Finding funding…' : 'Find funding'} <span aria-hidden="true">→</span>
				</button>
				<p class="purpose-hint">
					We use your purpose, amount and location to find relevant programmes, including searching
					the web.
				</p>
				{#if formError}<p class="search-notice" role="alert">{formError}</p>{/if}
			</form>
			{#if areaNeed}
				<div class="need-context">
					<span class="peer-symbol" aria-hidden="true">◎</span>
					<div>
						<strong>Local need from Area Brief</strong>
						<p>{areaNeed.summary}</p>
						{#if areaNeed.gapHeadline}
							<p class="need-gap">{areaNeed.gapHeadline}</p>
						{/if}
						<button
							type="button"
							class="evidence-export"
							onclick={insertNeedIntoPurpose}
							disabled={needInserted}
						>
							{needInserted ? 'Need added to purpose' : 'Add need evidence to purpose'}
						</button>
					</div>
				</div>
			{/if}
			<div class="peer-context">
				<span class="peer-symbol" aria-hidden="true">↗</span>
				<div>
					{#if data.history}<strong>
							{data.history.matchedPeerIds.length} of {data.context.peerIds.length} peers have grant records
						</strong>
						<p>
							We use these connections alongside programme checks. History observed {data.history
								.observedThrough}.
						</p>
						<button type="button" class="evidence-export" onclick={exportFundersEvidence}
							>Download evidence pack</button
						>
					{:else if data.historyUnavailable}<strong>Peer funding history is unavailable</strong>
						<p>
							Import the local grant snapshot to unlock peer award evidence (see docs/funders.md), or
							continue with programme conditions only.
						</p>
						<button type="button" class="evidence-export" onclick={exportFundersEvidence}
							>Download evidence pack</button
						>
					{:else}<strong>Add context from your peers</strong>
						<p>See which funds have supported similar organisations.</p>
						{#if onChangePeers}
							<button type="button" class="context-action" onclick={onChangePeers}>Choose peers →</button>
						{:else}<a href={data.context.backHref}>Start in Peer Finder →</a>{/if}{/if}
				</div>
			</div>
		</aside>
		<section class="recommendations" aria-label="Programme recommendations">
			{#if !submitted}<div class="welcome-card">
					<div class="welcome-visual" aria-hidden="true">
						<span class="visual-line"></span><span class="visual-node">£</span><span
							class="visual-label label-a"
						>
							Your plans
						</span><span class="visual-label label-b">Evidence</span><span
							class="visual-label label-c"
						>
							Next steps
						</span>
					</div>
					<p class="eyebrow">LESS GUESSWORK. A USEFUL NEXT STEP.</p>
					<h2>Start with your project.<br />Find a place to begin.</h2>
					<p>
						Tell us what needs funding. We’ll bring together relevant programmes, check the
						conditions we know and show what to confirm before applying.
					</p>
					<a class="demo-link" href="/funders?demo=youth-club">
						Try a youth sport project · £8,000 <span>↗</span>
					</a>
					<div class="welcome-steps">
						<div>
							<span>01</span><strong>Check the fit</strong>
							<p>Amount, purpose, costs and timing.</p>
						</div>
						<div>
							<span>02</span><strong>Follow the evidence</strong>
							<p>Real awards to your peers.</p>
						</div>
						<div>
							<span>03</span><strong>Take the next step</strong>
							<p>Official guidance, ready to review.</p>
						</div>
					</div>
				</div>
			{:else if assessment.error}<div class="form-message" role="alert">
					<h2>A quick detail to check</h2>
					<p>{assessment.error}</p>
				</div>
			{:else}
				<div class="results-heading">
					<div>
						<p class="eyebrow">YOUR FUNDING SHORTLIST</p>
						<h2>A few places to begin.</h2>
					</div>
					<span class="result-total">{shortlist.length + checks.length} leads</span>
				</div>
				<p class="results-explainer">
					One shortlist for your project. Programmes with checked conditions appear alongside new
					opportunities. Each card shows what we know and what needs confirming.
				</p>
				<div class="search-summary">
					<p>
						“{submitted.project.description}” · {submitted.area
							? `${submitted.area}, `
							: ''}{submitted.project.country} · £{submitted.project.amount.toLocaleString('en-GB')} requested
					</p>
					{#if liveResult}<span>
							{liveResult.cache === 'fresh'
								? 'Sources searched'
								: liveResult.cache === 'cached'
									? 'Saved source search from'
									: 'Earlier source search from'}
							{date(liveResult.searchedAt)}
						</span>{/if}
				</div>
				{#if changed}<p class="search-notice" role="status">
						Your plans changed. Choose Find funding to update this shortlist.
					</p>{/if}
				{#if liveBusy}<p class="search-progress" role="status">
						Finding more opportunities… You can explore these matches while we check other sources.
					</p>{/if}
				{#if liveError}<p class="search-notice" role="status">
						{liveError} The available matches are shown below. Choose Find funding to try again.
					</p>{/if}
				{#if liveResult?.notice}<p class="search-notice">{liveResult.notice}</p>{/if}

				<div class="result-filters" role="group" aria-label="Filter programme results">
					<button
						class:active={filter === 'leads'}
						aria-pressed={filter === 'leads'}
						onclick={() => switchFilter('leads')}
					>
						All leads <span>{shortlist.length + checks.length}</span>
					</button>
					<button
						class:active={filter === 'shortlist'}
						aria-pressed={filter === 'shortlist'}
						onclick={() => switchFilter('shortlist')}
					>
						Worth exploring <span>{shortlist.length}</span>
					</button>
					<button
						class:active={filter === 'check'}
						aria-pressed={filter === 'check'}
						onclick={() => switchFilter('check')}
					>
						To check <span>{checks.length}</span>
					</button>
					<button
						class:active={filter === 'not-fit'}
						aria-pressed={filter === 'not-fit'}
						onclick={() => switchFilter('not-fit')}
					>
						Not a fit <span>{excluded.length}</span>
					</button>
				</div>
				<p class="sr-only" aria-live="polite">
					{shortlist.length} programmes worth exploring, {checks.length} need further checks, {excluded.length}
					have a mismatch.
				</p>
				<div class="programme-list">
					{#each visible.slice(0, limit) as item (item.id)}
						{#if item.kind === 'reviewed'}<ProgrammeCard
								match={item.match}
								source={item.source}
							/>{:else}<LiveFundingCard lead={item.lead} />{/if}
					{:else}<div class="form-message">
							<h3>
								{filter === 'shortlist'
									? 'No checked fits yet'
									: filter === 'not-fit'
										? 'No confirmed mismatches'
										: 'No opportunities in this view'}
							</h3>
							<p>
								{filter === 'shortlist'
									? 'Explore “To check” for opportunities whose conditions still need confirming.'
									: 'Try a broader purpose or location, then choose Find funding again.'}
							</p>
						</div>{/each}
				</div>
				{#if visible.length > limit}<button class="show-more" onclick={() => (limit += 5)}>
						Show more programmes <span>{visible.length - limit} remaining ↓</span>
					</button>{/if}
				<div class="results-footnote">
					<span aria-hidden="true">◈</span>
					<p>
						Checked conditions and past support help you judge fit. New source pages may describe
						closed rounds or several programmes. Confirm current eligibility before applying; these
						are leads, not predictions of success.
					</p>
				</div>
			{/if}
		</section>
	</div>
</div>

<style>
	.eyebrow {
		margin: 0;
		text-transform: uppercase;
		font-weight: 700;
		color: var(--accent-ink);
	}
	.search-summary {
		padding: 13px 16px;
		background: #edf3e6;
		border: 1px solid #d7e2cd;
		border-radius: 10px;
		margin-bottom: 18px;
		overflow-wrap: anywhere;
	}
	.search-summary p {
		font-size: 12px;
		line-height: 1.7;
		margin: 0;
	}
	.search-summary span {
		display: block;
		font-size: 10px;
		color: var(--mute);
		margin-top: 6px;
	}
	.search-notice,
	.search-progress {
		padding: 12px 15px;
		border: 1px solid #e4d9b9;
		border-radius: 8px;
		background: #faf6e9;
		font-size: 12px;
		line-height: 1.7;
		color: #796335;
	}
	.search-progress {
		background: #edf3e6;
		color: #46643b;
		border-color: #d7e2cd;
	}

	.purpose-hint {
		display: block;
		font-size: 11px;
		line-height: 1.6;
		color: var(--mute);
		margin: 7px 0 15px;
	}
	form select {
		min-height: 42px;
		appearance: none;
		padding-right: 30px;
		background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' fill='none' stroke='%235d7056' stroke-width='1.5'%3E%3Cpath d='m4 6 4 4 4-4'/%3E%3C/svg%3E");
		background-repeat: no-repeat;
		background-position: right 10px center;
	}
	.funders-page {
		padding: 9px 0 20px;
	}
	.funders-hero {
		display: grid;
		grid-template-columns: 1.5fr 1fr;
		align-items: center;
		gap: 56px;
		padding: 20px 0 38px;
	}
	.tiny-star {
		font-size: 18px;
		margin-right: 7px;
		color: #7d8b40;
	}
	.funders-hero h1 {
		font-size: clamp(2.7rem, 5vw, 4rem);
		line-height: 1.06;
		margin: 17px 0 19px;
		letter-spacing: -0.045em;
	}
	.funders-hero h1 em {
		font-style: normal;
		color: #52714c;
	}
	.hero-description {
		font-size: 15px;
		line-height: 1.75;
		max-width: 440px;
		color: var(--mute);
		margin: 0;
	}
	.hero-aside {
		border-left: 1px solid #cfdbce;
		padding: 10px 0 10px 38px;
		justify-self: end;
	}
	.aside-label {
		font-size: 10px;
		letter-spacing: 0.13em;
		font-weight: 700;
		color: #718063;
	}
	.hero-aside > p {
		font-family: 'Newsreader', Georgia, serif;
		font-size: 23px;
		line-height: 1.4;
		margin: 16px 0 22px;
	}
	.aside-proof {
		font-size: 10px;
		color: var(--mute);
		display: flex;
		align-items: center;
		gap: 7px;
	}
	.proof-dot {
		width: 6px;
		height: 6px;
		border-radius: 50%;
		background: #75915c;
	}
	.funding-tabs {
		display: flex;
		gap: 28px;
		border-bottom: 1px solid #cddacb;
		margin-bottom: 25px;
	}
	.funding-tabs > a,
	.funding-tabs > .current {
		text-decoration: none;
		padding: 14px 0;
		border-radius: 0;
		font-size: 13px;
		font-weight: 600;
		color: var(--mute);
		background: none;
		box-shadow: none;
	}
	.funding-tabs .current {
		border-bottom: 2px solid var(--accent-ink);
		color: var(--accent-ink);
	}
	.funding-tabs > a span,
	.funding-tabs > .current span {
		font-size: 9px;
		opacity: 0.55;
		margin-left: 12px;
	}
	.context-note {
		display: flex;
		align-items: center;
		gap: 15px;
		border: 1px solid #d9e2d3;
		background: #f1f5e9;
		border-radius: 10px;
		padding: 13px 17px;
		margin-bottom: 24px;
		font-size: 11px;
	}
	.context-note p {
		flex: 1;
		margin: 0;
		line-height: 1.6;
	}
	.context-tag {
		font-size: 9px;
		letter-spacing: 0.1em;
		font-weight: 700;
		color: #657248;
	}
	.context-note a {
		font-size: 11px;
		white-space: nowrap;
		font-weight: 600;
	}
	.context-action {
		padding: 0;
		border: 0;
		background: transparent;
		color: var(--accent-ink);
		font-size: 12px;
		text-decoration: underline;
		white-space: nowrap;
	}
	.planner-layout {
		display: grid;
		grid-template-columns: 320px minmax(0, 1fr);
		align-items: start;
		gap: 32px;
	}
	.project-panel {
		padding: 24px;
		background: #fffdf7;
		border: 1px solid #e1e3d4;
		border-radius: 18px;
		box-shadow: 0 4px 22px #4b593505;
	}
	.panel-title {
		display: flex;
		align-items: center;
		gap: 12px;
		margin-bottom: 25px;
	}
	.panel-title .eyebrow {
		font-size: 9px;
		letter-spacing: 0.09em;
	}
	.panel-title h2 {
		font-size: 1.25rem;
		margin-top: 5px;
	}
	.step-circle {
		display: grid;
		place-items: center;
		width: 30px;
		height: 30px;
		border: 1px solid #d8dfc7;
		border-radius: 50%;
		color: #768449;
		font-family: 'Newsreader', Georgia, serif;
		font-size: 15px;
	}
	form label {
		font-size: 11px;
		margin: 17px 0 7px;
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		gap: 6px;
	}
	form label:first-child {
		margin-top: 0;
	}
	form label > span {
		font-size: 9px;
		font-weight: 400;
		color: #788173;
	}
	form input,
	form select,
	form textarea {
		font-size: 12px;
		border-radius: 8px;
		padding: 11px 12px;
		border-color: #dce1d6;
	}
	form input[type='date'] {
		min-width: 0;
		min-height: 42px;
	}
	.money-input {
		position: relative;
	}
	.money-input > span {
		position: absolute;
		left: 14px;
		top: 10px;
		font-size: 22px;
		color: #6c7860;
	}
	.money-input input {
		font-size: 25px;
		font-family: 'Newsreader', Georgia, serif;
		padding: 10px 14px 10px 34px;
		height: 55px;
	}
	form textarea {
		font-family: inherit;
		width: 100%;
		color: var(--ink);
		background: var(--surface-strong);
		border: 1px solid var(--line-strong);
		resize: vertical;
		min-height: 85px;
	}
	.extra-details {
		margin-top: 19px;
		padding-top: 15px;
		border-top: 1px solid #e7e9df;
	}
	.extra-details summary {
		font-size: 11px;
		cursor: pointer;
		color: #566349;
	}
	.extra-details summary > span {
		font-size: 9px;
		color: #7a8373;
		margin-left: 5px;
	}
	.extra-details > div {
		padding-top: 13px;
	}
	.compare-button {
		display: flex;
		justify-content: space-between;
		width: 100%;
		margin-top: 24px;
		padding: 13px 15px;
		font-size: 12px;
		border-radius: 9px;
		background: var(--accent);
	}
	.peer-context {
		border-top: 1px solid #e2e7d8;
		margin-top: 25px;
		padding-top: 18px;
		display: flex;
		gap: 9px;
	}
	.peer-symbol {
		font-size: 20px;
		color: #8c9a68;
	}
	.peer-context strong {
		font-size: 11px;
		font-weight: 600;
	}
	.peer-context p {
		font-size: 10px;
		color: #78816e;
		line-height: 1.6;
		margin: 5px 0;
	}
	.need-context {
		display: flex;
		gap: 0.65rem;
		margin: 0 0 0.85rem;
		padding: 0.75rem 0.85rem;
		border-radius: 0.75rem;
		border: 1px solid #d7e5df;
		background: #f4f8f7;
	}
	.need-context strong {
		display: block;
		margin-bottom: 0.25rem;
	}
	.need-context p {
		margin: 0;
		font-size: 0.86rem;
		line-height: 1.4;
		color: #334155;
	}
	.need-gap {
		margin-top: 0.35rem !important;
		font-weight: 650;
	}
	.country-confirm {
		margin: 0.35rem 0 0.75rem;
		padding: 0.65rem 0.75rem;
		border-radius: 0.65rem;
		border: 1px solid #fde68a;
		background: #fffbeb;
		display: grid;
		gap: 0.45rem;
	}
	.country-confirm p {
		margin: 0;
		font-size: 0.86rem;
		line-height: 1.4;
	}
	.confirm-country,
	.evidence-export {
		appearance: none;
		border: 1px solid #fdba74;
		background: #fff;
		color: #9a3412;
		font: inherit;
		font-size: 0.82rem;
		font-weight: 700;
		border-radius: 999px;
		padding: 0.35rem 0.7rem;
		cursor: pointer;
		width: fit-content;
	}
	.evidence-export {
		margin-top: 0.45rem;
		border-color: #99f6e4;
		color: #0f766e;
	}
	.peer-context a {
		font-size: 10px;
		font-weight: 700;
	}
	.recommendations {
		min-width: 0;
	}
	.welcome-card {
		border: 1px solid #dae3d7;
		background: linear-gradient(145deg, #fff 10%, #f7faf2);
		border-radius: 20px;
		min-height: 650px;
		padding: 45px 35px;
		text-align: center;
	}
	.welcome-card > .eyebrow {
		font-size: 9px;
		color: #819169;
		letter-spacing: 0.11em;
	}
	.welcome-card h2 {
		font-size: clamp(1.8rem, 3vw, 2.25rem);
		line-height: 1.2;
		margin: 17px 0;
	}
	.welcome-card > p:not(.eyebrow) {
		font-size: 13px;
		color: var(--mute);
		max-width: 380px;
		margin: 0 auto;
		line-height: 1.8;
	}
	.demo-link {
		display: inline-flex;
		gap: 15px;
		align-items: center;
		text-decoration: none;
		font-size: 12px;
		font-weight: 600;
		border: 1px solid #ccd9be;
		border-radius: 8px;
		padding: 12px 17px;
		margin-top: 26px;
		background: #f5f7ed;
	}
	.demo-link:hover {
		background: #eaf0dd;
	}
	.welcome-steps {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		text-align: left;
		border-top: 1px solid #e1e8da;
		padding-top: 25px;
		margin-top: 40px;
		gap: 20px;
	}
	.welcome-steps span {
		color: #a3ad8f;
		font-size: 10px;
		display: block;
		margin-bottom: 9px;
	}
	.welcome-steps strong {
		font-size: 11px;
	}
	.welcome-steps p {
		font-size: 10px;
		color: #79836d;
		line-height: 1.6;
		margin: 5px 0;
	}
	.welcome-visual {
		height: 154px;
		width: 260px;
		margin: 0 auto 20px;
		position: relative;
	}
	.visual-line {
		position: absolute;
		inset: 10px 30px 10px;
		border: 1px dashed #c8d6b4;
		border-radius: 50%;
		transform: rotate(-23deg);
	}
	.visual-node {
		display: grid;
		place-items: center;
		position: absolute;
		left: 100px;
		top: 45px;
		width: 60px;
		height: 60px;
		background: #e9f0db;
		border: 6px solid #f4f7ec;
		border-radius: 50%;
		font-size: 25px;
		font-family: 'Newsreader', Georgia, serif;
		color: #638346;
	}
	.visual-label {
		position: absolute;
		font-size: 10px;
		border: 1px solid #dae3cf;
		background: white;
		padding: 7px 12px;
		border-radius: 6px;
		box-shadow: 0 4px 10px #33461a05;
	}
	.label-a {
		top: 10px;
		left: 2px;
	}
	.label-b {
		top: 45px;
		right: 0;
	}
	.label-c {
		bottom: 0;
		left: 42px;
	}
	.results-heading {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 15px;
		margin: 4px 0 12px;
	}
	.results-heading .eyebrow {
		font-size: 9px;
		letter-spacing: 0.12em;
		margin-bottom: 8px;
	}
	.results-heading h2 {
		font-size: 1.8rem;
		line-height: 1.2;
	}
	.result-total {
		font-size: 10px;
		border: 1px solid #d5dfce;
		padding: 5px 10px;
		border-radius: 6px;
		color: #6b7b5a;
		white-space: nowrap;
	}
	.results-explainer {
		font-size: 12px;
		color: var(--mute);
		line-height: 1.7;
		margin: 0 0 20px;
		max-width: 510px;
	}
	.result-filters {
		display: flex;
		gap: 5px;
		margin-bottom: 20px;
		flex-wrap: wrap;
	}
	.result-filters button {
		padding: 8px 10px;
		font-size: 10px;
		border-radius: 7px;
		background: transparent;
		border: 1px solid #d9e2d4;
		color: #617255;
		font-weight: 500;
	}
	.result-filters button.active {
		background: var(--accent-ink);
		color: #fff;
		border-color: #294d36;
	}
	.result-filters button span {
		margin-left: 6px;
		font-size: 9px;
		opacity: 0.7;
	}
	.programme-list {
		display: grid;
		gap: 18px;
	}
	.show-more {
		display: flex;
		width: 100%;
		justify-content: space-between;
		margin-top: 20px;
		background: transparent;
		border: 1px solid #d5dfce;
		color: #47613b;
		font-size: 12px;
		padding: 14px 17px;
	}
	.show-more:hover {
		background: #e8efdf;
	}
	.show-more span {
		font-size: 10px;
		font-weight: 400;
	}
	.form-message {
		border: 1px solid #e1e6d7;
		background: #fffdf7;
		padding: 30px;
		border-radius: 16px;
	}
	.form-message h2,
	.form-message h3 {
		font-size: 1.3rem;
	}
	.form-message p {
		font-size: 13px;
		color: var(--mute);
		line-height: 1.7;
	}
	.results-footnote {
		display: flex;
		gap: 12px;
		align-items: flex-start;
		margin-top: 23px;
		color: #849071;
	}
	.results-footnote p {
		margin: 0;
		font-size: 10px;
		line-height: 1.7;
	}
	.results-footnote > span {
		font-size: 17px;
	}
	.sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		padding: 0;
		margin: -1px;
		overflow: hidden;
		clip: rect(0, 0, 0, 0);
		white-space: nowrap;
		border: 0;
	}
	@media (max-width: 960px) {
		.planner-layout {
			grid-template-columns: 285px minmax(0, 1fr);
			gap: 20px;
		}
		.project-panel {
			padding: 20px;
		}
		.funders-hero {
			gap: 30px;
		}
		.hero-aside {
			padding-left: 24px;
		}
		.welcome-card {
			padding: 32px 24px;
		}
		.welcome-steps {
			gap: 12px;
		}
	}
	@media (max-width: 760px) {
		.funders-hero {
			grid-template-columns: 1fr;
			padding-top: 12px;
			gap: 22px;
		}
		.hero-aside {
			justify-self: stretch;
			padding: 15px 0;
			border-left: 0;
			border-top: 1px solid #d4dfcd;
		}
		.hero-aside > p {
			font-size: 17px;
			margin: 8px 0 12px;
		}
		.hero-aside > p br {
			display: none;
		}
		.hero-aside > p br::after {
			content: ' ';
		}
		.planner-layout {
			grid-template-columns: 1fr;
		}
		.project-panel {
			padding: 24px;
		}
		.context-note {
			align-items: flex-start;
			flex-wrap: wrap;
			gap: 9px;
		}
		.context-note p {
			flex-basis: 75%;
		}
		.context-note a {
			margin-left: auto;
		}
		.welcome-card {
			min-height: 0;
		}
		.funding-tabs {
			gap: 25px;
		}
		.funding-tabs > a,
		.funding-tabs > .current {
			font-size: 12px;
		}
		.funding-tabs > a span,
		.funding-tabs > .current span {
			margin-left: 5px;
		}
		.results-heading {
			margin-top: 12px;
		}
		.welcome-steps {
			grid-template-columns: 1fr;
			gap: 17px;
		}
		.welcome-steps span {
			margin-bottom: 3px;
		}
		.result-filters button {
			font-size: 11px;
		}
	}
	@media (max-width: 760px) {
		:global(.shell:has(.funders-page) > .topbar) {
			position: static;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		* {
			scroll-behavior: auto;
			transition: none;
		}
	}
</style>
