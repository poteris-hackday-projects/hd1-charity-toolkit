<script lang="ts">
	type Child = {
		id: string;
		title: string;
		subtitle: string;
		badges?: { label: string; kind?: 'chair' | 'shared' | 'default' }[];
		href?: string;
	};

	type Props = {
		rootTitle: string;
		rootSubtitle: string;
		rootKind: 'person' | 'org';
		rootBadges?: { label: string; kind?: 'chair' | 'shared' | 'default' }[];
		children: Child[];
		onSelectChild?: (id: string) => void;
		activeChildId?: string | null;
	};

	let {
		rootTitle,
		rootSubtitle,
		rootKind,
		rootBadges = [],
		children,
		onSelectChild,
		activeChildId = null
	}: Props = $props();
</script>

<div class="chart" class:person={rootKind === 'person'} class:org={rootKind === 'org'}>
	<ul class="org-tree">
		<li class="org-root">
			<div class="node root-node" class:person={rootKind === 'person'} class:org={rootKind === 'org'}>
				<span class="node-kind">{rootKind === 'person' ? 'Trustee' : 'Charity'}</span>
				<strong class="node-title">{rootTitle}</strong>
				<span class="node-sub">{rootSubtitle}</span>
				{#if rootBadges.length}
					<div class="node-badges">
						{#each rootBadges as badge}
							<span
								class="badge"
								class:chair={badge.kind === 'chair'}
								class:shared={badge.kind === 'shared'}>{badge.label}</span
							>
						{/each}
					</div>
				{/if}
			</div>

			{#if children.length}
				<ul class="org-children" class:single={children.length === 1}>
					{#each children as child}
						<li>
							<button
								type="button"
								class="node child-node"
								class:on={activeChildId === child.id}
								onclick={() => onSelectChild?.(child.id)}
							>
								<strong class="node-title">{child.title}</strong>
								<span class="node-sub">{child.subtitle}</span>
								{#if child.badges?.length}
									<div class="node-badges">
										{#each child.badges as badge}
											<span
												class="badge"
												class:chair={badge.kind === 'chair'}
												class:shared={badge.kind === 'shared'}>{badge.label}</span
											>
										{/each}
									</div>
								{/if}
							</button>
							{#if child.href}
								<a class="node-link" href={child.href} target="_blank" rel="noreferrer">Profile</a>
							{/if}
						</li>
					{/each}
				</ul>
			{:else}
				<p class="chart-empty muted">No linked organisations in this search set.</p>
			{/if}
		</li>
	</ul>
</div>

<style>
	.chart {
		--line: #b8d0ca;
		--ink: #0f2f2c;
		--mute: #5b736e;
		--accent: #0f766e;
		--surface: #ffffff;
		--branch: #94a3b8;
		padding: 0.35rem 0.15rem 0.5rem;
		overflow-x: auto;
	}

	.org-tree,
	.org-children {
		list-style: none;
		margin: 0;
		padding: 0;
	}

	.org-root {
		display: flex;
		flex-direction: column;
		align-items: center;
	}

	.node {
		display: grid;
		gap: 0.2rem;
		min-width: 11rem;
		max-width: 16rem;
		padding: 0.7rem 0.85rem;
		border: 1px solid var(--line);
		border-radius: 0.65rem;
		background: var(--surface);
		text-align: left;
		box-shadow: 0 6px 18px rgba(22, 101, 52, 0.08);
	}

	.root-node {
		position: relative;
		z-index: 1;
		min-width: min(18rem, 100%);
		max-width: 22rem;
		border-width: 2px;
	}

	.root-node.person {
		border-color: var(--highlight-line);
		background: var(--highlight-soft);
	}

	.root-node.org {
		border-color: var(--accent-line);
		background: var(--surface);
	}

	.node-kind {
		font-size: 0.65rem;
		font-weight: 700;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--accent);
	}

	.node-title {
		font-family: var(--font-serif);
		font-size: 1rem;
		font-weight: 600;
		color: var(--ink);
		line-height: 1.25;
	}

	.node-sub {
		font-size: 0.78rem;
		color: var(--mute);
		line-height: 1.35;
	}

	.node-badges {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem;
		margin-top: 0.25rem;
	}

	.badge {
		display: inline-flex;
		padding: 0.08rem 0.4rem;
		border-radius: 999px;
		font-size: 0.66rem;
		font-weight: 700;
		background: var(--accent-soft);
		color: var(--accent-ink);
	}

	.badge.chair {
		background: var(--highlight-soft);
		color: var(--highlight);
	}

	.badge.shared {
		background: var(--highlight-soft);
		color: var(--highlight);
	}

	/* Vertical drop from root into the children row */
	.org-children {
		display: flex;
		flex-wrap: nowrap;
		justify-content: center;
		align-items: flex-start;
		gap: 0;
		padding-top: 1.15rem;
		position: relative;
	}

	.org-children::before {
		content: '';
		position: absolute;
		top: 0;
		left: 50%;
		width: 2px;
		height: 1.15rem;
		background: var(--branch);
		transform: translateX(-50%);
	}

	.org-children.single::before {
		height: 1.15rem;
	}

	.org-children > li {
		position: relative;
		display: grid;
		justify-items: center;
		gap: 0.35rem;
		flex: 0 0 auto;
		width: 13rem;
		padding: 1.15rem 0.45rem 0;
	}

	/* Horizontal arms + vertical stem into each child (centered on card) */
	.org-children > li::before,
	.org-children > li::after {
		content: '';
		position: absolute;
		top: 0;
		right: 50%;
		border-top: 2px solid var(--branch);
		width: 50%;
		height: 1.15rem;
		box-sizing: border-box;
	}

	.org-children > li::after {
		right: auto;
		left: 50%;
		border-left: 2px solid var(--branch);
	}

	/* No outward arm past the first / last child */
	.org-children > li:first-child::before,
	.org-children > li:last-child::after {
		border: 0 none;
	}

	/* Last child's vertical stem comes from ::before's right edge */
	.org-children > li:last-child::before {
		border-right: 2px solid var(--branch);
		border-radius: 0 0.35rem 0 0;
	}

	.org-children > li:first-child::after {
		border-radius: 0.35rem 0 0 0;
	}

	/* One child: spine only, no side arms */
	.org-children > li:only-child::before {
		border: 0 none;
		width: 2px;
		left: 50%;
		right: auto;
		background: var(--branch);
		transform: translateX(-50%);
		border-radius: 0;
	}

	.org-children > li:only-child::after {
		display: none;
	}

	.child-node {
		width: 100%;
		cursor: pointer;
		font: inherit;
		color: var(--ink);
		background: #ffffff;
		border: 1px solid var(--line);
		transition:
			border-color 140ms ease,
			background 140ms ease,
			color 140ms ease,
			transform 140ms ease,
			box-shadow 140ms ease;
	}

	/* Override global dark button:hover — keep soft teal highlight */
	.child-node:hover,
	.child-node:hover:not(:disabled),
	.child-node.on {
		background: var(--accent-soft);
		border-color: var(--accent-line);
		color: var(--ink);
		transform: translateY(-1px);
		box-shadow: 0 8px 18px rgba(22, 101, 52, 0.1);
	}

	.child-node.on {
		background: var(--accent-soft);
		border-color: var(--accent);
	}

	.child-node:hover .node-title,
	.child-node.on .node-title {
		color: var(--accent-ink);
	}

	.child-node:hover .node-sub,
	.child-node.on .node-sub {
		color: var(--mute);
	}

	.node-link {
		font-size: 0.75rem;
		font-weight: 700;
		color: var(--accent-ink);
	}

	.chart-empty {
		text-align: center;
		margin: 1rem 0 0;
	}

	.muted {
		color: var(--mute);
	}

	@media (max-width: 720px) {
		.org-children {
			flex-direction: column;
			align-items: center;
			padding-top: 1.15rem;
		}

		.org-children > li {
			width: min(100%, 18rem);
			padding-top: 1.15rem;
		}

		.org-children > li::before,
		.org-children > li::after {
			display: none;
		}

		.org-children > li::before {
			content: '';
			display: block;
			position: absolute;
			top: 0;
			left: 50%;
			width: 2px;
			height: 1.15rem;
			border: 0;
			background: var(--branch);
			transform: translateX(-50%);
		}
	}
</style>
