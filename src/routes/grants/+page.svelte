<script lang="ts">
	import FundingOpportunities from '#lib/funding/FundingOpportunities.svelte';
	import FundingShell from '#lib/funding/FundingShell.svelte';
	let { data } = $props();
	const number = (n: number) => n.toLocaleString('en-GB');
	const amount = (n: number, currency: string) =>
		new Intl.NumberFormat('en-GB', {
			style: 'currency',
			currency,
			maximumFractionDigits: 0
		}).format(n);
	function pageLink(page: number) {
		return `/grants?${new URLSearchParams({ tab: 'awards', q: data.q, year: data.library?.query.year ?? '', page: String(page) })}`;
	}
</script>

<svelte:head>
	<title>Grant history · Charity Peer Finder</title>
	<meta
		name="description"
		content="Browse reviewed funding programmes and search published awards by funder, recipient or project."
	/>
</svelte:head>

<FundingShell>
	<div class="grant-library">
		<header>
			<a href="/funders">Find programmes for your project ↗</a>
		</header>
		<section class="intro">
			<p class="eyebrow">THE GRANT LIBRARY</p>
			<h1>More funding to explore.</h1>
			<p>
				Find programmes accepting applications, or see which organisations and projects have
				received funding.
			</p>
		</section>
		<div class="stats">
			<div><strong>{data.openProgrammes}</strong><span>programmes open at last review</span></div>
			<div>
				<strong>{data.openFunders}</strong><span>funders with reviewed open programmes</span>
			</div>
			{#if data.library}
				<div>
					<strong>{number(data.library.meta.statistics.awards)}</strong><span>
						published organisation grants
					</span>
				</div>
				<div>
					<strong>{number(data.library.meta.statistics.funders)}</strong><span>
						grantmakers in the award history
					</span>
				</div>
			{/if}
		</div>
		<nav aria-label="Grant library views">
			<a class:active={data.tab === 'open'} href="/grants">Funding programmes</a>
			<a class:active={data.tab === 'awards'} href="/grants?tab=awards">Past awards</a>
		</nav>
		<form method="GET" action="/grants">
			<input type="hidden" name="tab" value={data.tab} />
			<label class="query">
				{data.tab === 'open'
					? 'Search programmes, funders or eligibility'
					: 'Search projects, funders or recipients'}
				<input
					name="q"
					value={data.q}
					maxlength="160"
					placeholder={data.tab === 'open'
						? 'e.g. children, equipment, heritage'
						: 'e.g. boxing, food, refugee'}
				/>
			</label>
			{#if data.tab === 'open'}
				<label>
					Status<select name="status" value={data.status}>
						<option value="open">Open at last review</option><option value="all">
							All reviewed programmes
						</option><option value="closed">Closed</option><option value="needs-review">
							Needs a fresh check
						</option>
					</select>
				</label>
			{:else}
				<label>
					Award year<input
						name="year"
						type="number"
						min="1900"
						max="2099"
						value={data.library?.query.year ?? ''}
						placeholder="Any year"
					/>
				</label>
			{/if}
			<button type="submit">Search</button>
		</form>
		{#if data.tab === 'open'}
			<p class="note">
				{data.programmes.length} programmes found. Check each programme’s criteria before applying. Reviews
				expire after 14 days; this catalogue covers selected funders.
			</p>
			<div class="programmes">
				{#each data.programmes as programme (programme.id)}
					<article>
						<h2>{programme.funderName ?? programme.funderId}</h2>
						<FundingOpportunities programmes={[programme]} serverTime={data.now} />
						<a
							class="history-link"
							href={`/grants?${new URLSearchParams({ tab: 'awards', q: programme.funderName ?? programme.funderId })}`}
						>
							Search this funder’s past awards ↗
						</a>
					</article>
				{:else}<div class="empty">
						No programmes match these filters. Try a broader keyword or view all reviewed
						programmes.
					</div>{/each}
			</div>
		{:else if data.library}
			<p class="note">
				{number(data.library.total)} matching awards · {number(
					data.library.meta.statistics.recipients
				)} recipient organisations in the full library · observed {data.library.meta
					.observedThrough}.
			</p>
			<p class="note">
				London regional export across all sectors. These awards have already been made; they do not
				mean a programme is accepting applications now.
			</p>
			<div class="awards">
				{#each data.library.awards as award (award.id)}
					<article class="award">
						<div class="award-top">
							<p>{award.funder_name} → {award.recipient_name}</p>
							<strong>{amount(award.amount, award.currency)}</strong>
						</div>
						<h2>{award.title || 'Published grant'}</h2>
						<p class="date">
							Awarded {award.award_date}{award.programme ? ` · ${award.programme}` : ''}
						</p>
						{#if award.description}<details>
								<summary>Project description</summary>
								<p>{award.description}</p>
							</details>{/if}
						<div class="award-links">
							<a href={award.source_url} target="_blank" rel="noreferrer">Grant record ↗</a><span>
								Publisher: {award.publisher}
							</span><span>Licence: {award.licence}</span>
						</div>
					</article>
				{:else}<div class="empty">
						No recorded awards match these filters. This does not mean the organisation has never
						received a grant.
					</div>{/each}
			</div>
			<div class="pagination">
				{#if data.library.query.page > 1}<a href={pageLink(data.library.query.page - 1)}>
						← Previous
					</a>{/if}
				<span>
					Page {data.library.query.page} of {Math.max(
						1,
						Math.ceil(data.library.total / data.library.query.limit)
					)}
				</span>
				{#if data.library.query.page * data.library.query.limit < data.library.total}<a
						href={pageLink(data.library.query.page + 1)}
					>
						Next →
					</a>{/if}
			</div>
			<p class="note">
				{data.library.meta.attribution} <a href={data.library.meta.sourceUrl}>Original export ↗</a>
			</p>
		{:else}
			<div class="empty">
				<p>{data.libraryError}</p>
				<div class="import-help">
					<p><strong>Import the local grant snapshot</strong></p>
					<ol>
						<li>
							<code>python3 scripts/refresh_funder_data.py --output data/snapshots/RUN_ID</code>
						</li>
						<li>
							<code>python3 scripts/import_funder_snapshot.py data/snapshots/RUN_ID --local</code>
						</li>
						<li>Restart <code>pnpm dev</code> and reopen Past awards</li>
					</ol>
					<p class="hint">
						Full steps are in <code>docs/funders.md</code>. Until then, reviewed programmes still
						work on Funders.
					</p>
				</div>
			</div>
		{/if}
		<footer>
			<a href="/funders">Back to Funders</a><span>
				Open programmes and awarded grants are counted separately.
			</span>
		</footer>
	</div>
</FundingShell>

<style>
	.grant-library {
		max-width: 1200px;
		margin: auto;
		padding: 26px 32px 50px;
	}
	a {
		color: #2f6245;
		text-underline-offset: 3px;
	}
	header,
	footer {
		display: flex;
		justify-content: space-between;
		gap: 20px;
		align-items: center;
		padding: 16px 0;
	}
	header a {
		font-size: 14px;
	}
	.intro {
		padding: 48px 0 28px;
	}
	.eyebrow {
		font-size: 11px;
		letter-spacing: 2px;
		font-weight: bold;
	}
	h1 {
		font-family: Georgia, serif;
		font-size: clamp(36px, 5vw, 58px);
		font-weight: 400;
		margin: 14px 0;
	}
	.intro > p:last-child {
		max-width: 650px;
		line-height: 1.7;
		color: #626d62;
	}
	.stats {
		display: flex;
		flex-wrap: wrap;
		gap: 35px;
		padding: 24px 0;
		border-top: 1px solid #dce0d5;
	}
	.stats div {
		display: flex;
		flex-direction: column;
		max-width: 210px;
		gap: 6px;
	}
	.stats strong {
		font:
			34px Georgia,
			serif;
	}
	.stats span,
	.note {
		font-size: 13px;
		color: #626d62;
		line-height: 1.6;
	}
	nav {
		display: flex;
		gap: 24px;
		border-bottom: 1px solid #dce0d5;
		margin: 20px 0;
	}
	nav a {
		padding: 14px 0;
		text-decoration: none;
	}
	nav a.active {
		border-bottom: 3px solid #376345;
		font-weight: 700;
	}
	form {
		display: flex;
		gap: 15px;
		align-items: flex-end;
		padding: 20px 0;
	}
	label {
		display: flex;
		flex-direction: column;
		gap: 8px;
		font-size: 12px;
	}
	.query {
		flex: 1;
	}
	input,
	select {
		min-width: 0;
		padding: 13px;
		font: inherit;
		border: 1px solid #ccd5c7;
		border-radius: 7px;
		background: white;
		color: #263b30;
	}
	button {
		padding: 14px 24px;
		border: 0;
		border-radius: 7px;
		background: #345b3f;
		color: white;
		cursor: pointer;
	}
	.programmes {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 18px;
	}
	article {
		background: #fffef9;
		border: 1px solid #dfe3d7;
		border-radius: 12px;
		padding: 22px;
	}
	h2 {
		font-size: 18px;
		margin: 0;
		line-height: 1.5;
	}
	.history-link {
		display: inline-block;
		margin-top: 18px;
		font-size: 12px;
	}
	.awards {
		display: grid;
		gap: 14px;
	}
	.award-top {
		display: flex;
		gap: 20px;
		justify-content: space-between;
		margin-bottom: 12px;
	}
	.award-top p {
		margin: 0;
		font-size: 13px;
		color: #626d62;
	}
	.award-top strong {
		white-space: nowrap;
		font-size: 20px;
	}
	.date,
	summary {
		font-size: 13px;
		color: #626d62;
	}
	summary {
		cursor: pointer;
	}
	details p {
		font-size: 14px;
		line-height: 1.6;
	}
	.award-links {
		display: flex;
		flex-wrap: wrap;
		gap: 12px;
		margin-top: 15px;
		font-size: 11px;
		color: #626d62;
		overflow-wrap: anywhere;
	}
	.pagination {
		display: flex;
		justify-content: center;
		gap: 24px;
		margin: 30px 0;
		font-size: 14px;
	}
	.empty {
		padding: 35px;
		border: 1px dashed #c7d1bf;
		border-radius: 10px;
		line-height: 1.6;
	}
	.import-help {
		margin-top: 1rem;
		padding: 1rem;
		border-radius: 0.65rem;
		background: #f4faf6;
		border: 1px solid #d7e5df;
	}
	.import-help ol {
		margin: 0.5rem 0;
		padding-left: 1.2rem;
		display: grid;
		gap: 0.35rem;
	}
	.import-help code {
		font-size: 0.82rem;
		word-break: break-word;
	}
	.import-help .hint {
		margin: 0.5rem 0 0;
		font-size: 0.88rem;
		color: #626d62;
	}
	footer {
		margin-top: 45px;
		border-top: 1px solid #dce0d5;
		font-size: 12px;
		color: #626d62;
	}
	@media (max-width: 680px) {
		.grant-library {
			padding: 18px;
		}
		.programmes {
			grid-template-columns: 1fr;
		}
		form {
			flex-wrap: wrap;
		}
		.query {
			flex-basis: 100%;
		}
		header,
		footer {
			align-items: flex-start;
		}
		.award-top {
			flex-direction: column;
			gap: 8px;
		}
	}
</style>
