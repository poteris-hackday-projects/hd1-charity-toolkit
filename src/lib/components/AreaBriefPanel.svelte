<script lang="ts">
	import type { AreaBrief, GapInsight } from '#lib/area-types.js';

	let {
		brief = null,
		gap = null,
		busy = false,
		error = null
	}: {
		brief: AreaBrief | null;
		gap: GapInsight | null;
		busy?: boolean;
		error?: string | null;
	} = $props();
</script>

<aside class="area-brief" aria-label="Area information">
	<div class="area-head">
		<p class="kicker">Area brief</p>
		<h2>Local need &amp; assets</h2>
		<p class="lede muted">
			Neighbourhood stats and nearby partners for better charity decisions.
		</p>
	</div>

	{#if busy}
		<p class="muted loading">Loading area profile…</p>
	{:else if error}
		<p class="error" role="alert">{error}</p>
	{:else if !brief}
		<p class="muted">Search with a postcode to see population, deprivation and local assets.</p>
	{:else}
		<p class="place">
			<span class="place-main">{brief.centre.adminDistrict ?? brief.postcode}</span>
			<span class="place-meta muted"
				>{brief.postcode}
				· {brief.centre.country ?? 'UK'}
				· {brief.radiusMiles} mi radius</span
			>
		</p>

		{#if gap && gap.severity !== 'low'}
			<div class="gap" class:high={gap.severity === 'high'} class:medium={gap.severity === 'medium'}>
				<p class="gap-title">{gap.headline}</p>
				<p class="muted gap-detail">{gap.detail}</p>
				{#if gap.themes.length}
					<div class="theme-tags">
						{#each gap.themes as theme}
							<span class="theme">{theme}</span>
						{/each}
					</div>
				{/if}
			</div>
		{:else if gap}
			<p class="coverage muted">{gap.headline} — {gap.detail}</p>
		{/if}

		<div class="stats">
			<div class="stat">
				<span class="label">Population</span>
				<strong>{brief.need.populationTotal?.toLocaleString('en-GB') ?? '—'}</strong>
				<small class="muted">LSOA neighbourhood</small>
			</div>
			<div class="stat">
				<span class="label">IMD decile</span>
				<strong>{brief.need.imdDecile ?? '—'}</strong>
				<small class="muted">1 = most deprived</small>
			</div>
			<div class="stat">
				<span class="label">Income</span>
				<strong>{brief.need.incomeDecile ?? '—'}</strong>
				<small class="muted">decile</small>
			</div>
			<div class="stat">
				<span class="label">Health</span>
				<strong>{brief.need.healthDecile ?? '—'}</strong>
				<small class="muted">decile</small>
			</div>
		</div>

		{#if brief.need.ageBands.length}
			<div class="ages">
				<p class="label">Age mix</p>
				<ul>
					{#each brief.need.ageBands as band}
						<li>
							<span class="age-label">{band.label}</span>
							<span class="bar" aria-hidden="true">
								<i style="width: {Math.min(100, band.pct)}%"></i>
							</span>
							<span class="age-pct">{band.pct}%</span>
						</li>
					{/each}
				</ul>
			</div>
		{/if}

		{#if brief.need.notes.length}
			<ul class="notes">
				{#each brief.need.notes as note}
					<li>{note}</li>
				{/each}
			</ul>
		{/if}

		<div class="assets">
			{#each [
				{ title: 'Schools', items: brief.assets.schools },
				{ title: 'Care / older', items: brief.assets.care },
				{ title: 'Leisure / gym', items: brief.assets.leisure }
			] as col}
				<div class="asset-col">
					<h3>
						{col.title}
						<span>{col.items.length}</span>
					</h3>
					{#if col.items.length}
						<ul>
							{#each col.items.slice(0, 5) as item}
								<li title="{item.name} · {item.distanceMiles} mi">
									<span class="asset-name">{item.name}</span>
									<span class="asset-dist">{item.distanceMiles} mi</span>
								</li>
							{/each}
						</ul>
					{:else}
						<p class="muted empty-assets">None found in radius</p>
					{/if}
				</div>
			{/each}
		</div>

		{#if brief.assets.note}
			<p class="footnote muted">
				{brief.assets.source === 'nominatim'
					? 'Nearby places via OpenStreetMap (Nominatim).'
					: brief.assets.note}
			</p>
		{/if}
		<p class="footnote muted sources">Sources: {brief.sources.join(' · ')}</p>
	{/if}
</aside>

<style>
	.area-brief {
		margin-top: 0.85rem;
		padding: 1rem 1.05rem 1.1rem;
		border: 1px solid var(--line, #d7e5df);
		border-radius: var(--radius-lg, 0.9rem);
		background: linear-gradient(180deg, #f7fcfa 0%, #eef8f4 100%);
		min-width: 0;
	}

	.area-head h2 {
		margin: 0.12rem 0 0.3rem;
		font-size: 1.08rem;
		letter-spacing: -0.01em;
		line-height: 1.2;
	}

	.lede {
		margin: 0;
		font-size: 0.86rem;
		line-height: 1.4;
		max-width: 36rem;
	}

	.kicker {
		margin: 0;
		font-size: 0.7rem;
		font-weight: 700;
		letter-spacing: 0.07em;
		text-transform: uppercase;
		color: var(--mute, #64748b);
	}

	.muted {
		color: var(--mute, #64748b);
	}

	.place {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0.35rem 0.55rem;
		margin: 0.85rem 0 0.55rem;
		font-size: 0.92rem;
		line-height: 1.35;
	}

	.place-main {
		font-weight: 750;
		color: var(--ink, #0f2f2c);
	}

	.place-meta {
		font-size: 0.84rem;
	}

	.gap {
		padding: 0.65rem 0.75rem;
		border-radius: 0.65rem;
		border: 1px solid #fed7aa;
		background: #fff7ed;
		margin-bottom: 0.75rem;
	}

	.gap.high {
		border-color: #fecaca;
		background: #fef2f2;
	}

	.gap.medium {
		border-color: #fde68a;
		background: #fffbeb;
	}

	.gap-title {
		margin: 0 0 0.2rem;
		font-weight: 700;
		font-size: 0.9rem;
	}

	.gap-detail {
		margin: 0;
		font-size: 0.82rem;
		line-height: 1.35;
	}

	.coverage {
		margin: 0 0 0.75rem;
		font-size: 0.84rem;
		line-height: 1.4;
	}

	.theme-tags {
		display: flex;
		flex-wrap: wrap;
		gap: 0.35rem;
		margin-top: 0.45rem;
	}

	.theme {
		font-size: 0.72rem;
		font-weight: 700;
		padding: 0.18rem 0.45rem;
		border-radius: 999px;
		background: #ffedd5;
		color: #9a3412;
	}

	.stats {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		gap: 0.5rem;
	}

	.stat {
		min-width: 0;
		padding: 0.6rem 0.6rem 0.65rem;
		border-radius: 0.6rem;
		background: #fff;
		border: 1px solid var(--line, #d7e5df);
	}

	.stat .label,
	.ages .label {
		display: block;
		font-size: 0.64rem;
		font-weight: 700;
		letter-spacing: 0.05em;
		text-transform: uppercase;
		color: var(--mute, #64748b);
		margin: 0 0 0.3rem;
	}

	.stat strong {
		display: block;
		font-size: 1.2rem;
		line-height: 1.1;
		font-variant-numeric: tabular-nums;
		letter-spacing: -0.02em;
	}

	.stat small {
		display: block;
		margin-top: 0.28rem;
		font-size: 0.68rem;
		line-height: 1.25;
	}

	.ages {
		margin-top: 0.85rem;
	}

	.ages ul {
		list-style: none;
		margin: 0.4rem 0 0;
		padding: 0;
		display: grid;
		gap: 0.42rem;
	}

	.ages li {
		display: grid;
		grid-template-columns: 6.75rem minmax(0, 1fr) 3.25rem;
		gap: 0.55rem;
		align-items: center;
		font-size: 0.82rem;
		min-width: 0;
	}

	.age-label {
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		color: var(--ink-soft, #334155);
		font-weight: 600;
	}

	.age-pct {
		text-align: right;
		font-weight: 750;
		font-variant-numeric: tabular-nums;
		color: var(--ink, #0f2f2c);
	}

	.bar {
		display: block;
		height: 0.38rem;
		border-radius: 999px;
		background: #e2e8f0;
		overflow: hidden;
		min-width: 0;
	}

	.bar i {
		display: block;
		height: 100%;
		border-radius: inherit;
		background: #0f5f59;
	}

	.notes {
		margin: 0.75rem 0 0;
		padding-left: 1.1rem;
		display: grid;
		gap: 0.28rem;
		font-size: 0.84rem;
		color: var(--ink-soft, #334155);
		line-height: 1.35;
	}

	.assets {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 0.55rem;
		margin-top: 0.95rem;
	}

	.asset-col {
		min-width: 0;
		padding: 0.65rem 0.7rem 0.75rem;
		border-radius: 0.6rem;
		background: #fff;
		border: 1px solid var(--line, #d7e5df);
	}

	.asset-col h3 {
		margin: 0 0 0.55rem;
		font-size: 0.8rem;
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		gap: 0.35rem;
		line-height: 1.2;
	}

	.asset-col h3 span {
		color: var(--mute, #64748b);
		font-variant-numeric: tabular-nums;
		font-weight: 700;
	}

	.asset-col ul {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 0.42rem;
	}

	.asset-col li {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: baseline;
		gap: 0.55rem;
		font-size: 0.76rem;
		line-height: 1.3;
		min-width: 0;
	}

	.asset-name {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		color: var(--ink-soft, #334155);
	}

	.asset-dist {
		flex-shrink: 0;
		white-space: nowrap;
		font-variant-numeric: tabular-nums;
		font-size: 0.72rem;
		font-weight: 650;
		color: var(--mute, #64748b);
	}

	.empty-assets {
		margin: 0;
		font-size: 0.74rem;
	}

	.footnote {
		margin: 0.55rem 0 0;
		font-size: 0.72rem;
		line-height: 1.4;
	}

	.sources {
		margin-top: 0.35rem;
		word-break: break-word;
	}

	.loading {
		margin: 0.75rem 0 0;
	}

	.error {
		margin: 0.75rem 0 0;
		color: #b91c1c;
		font-weight: 600;
	}

	@media (max-width: 1100px) {
		.ages li {
			grid-template-columns: 5.75rem minmax(0, 1fr) 3rem;
		}
	}

	@media (max-width: 900px) {
		.stats,
		.assets {
			grid-template-columns: 1fr 1fr;
		}
	}

	@media (max-width: 560px) {
		.stats,
		.assets {
			grid-template-columns: 1fr;
		}

		.ages li {
			grid-template-columns: 5.5rem minmax(0, 1fr) 2.85rem;
			gap: 0.4rem;
		}
	}
</style>
