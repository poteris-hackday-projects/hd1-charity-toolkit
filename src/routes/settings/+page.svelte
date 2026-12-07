<script lang="ts">
	import { goto } from '$app/navigation';
	import { onMount } from 'svelte';
	import { INCOME_PRESETS, MAP_REGIONS, RADIUS_OPTIONS } from '#lib/data/peers.js';
	import {
		DEFAULT_SETTINGS,
		loadSettings,
		resetSettings,
		saveSettings,
		type AppSettings
	} from '#lib/client/settings.js';
	import {
		clearWorkspaces,
		listWorkspaces,
		removeWorkspace,
		setWorkspaceAlert,
		type SavedWorkspace
	} from '#lib/client/workspaces.js';

	let { data } = $props();

	let settings = $state<AppSettings>({ ...DEFAULT_SETTINGS });
	let saved = $state(false);
	let workspaces = $state<SavedWorkspace[]>([]);
	const tab = $derived(String(data.tab || 'workspace'));

	const tabs = [
		{ id: 'workspace', label: 'Workspace', hint: 'Search & map defaults' },
		{ id: 'organisation', label: 'Organisation', hint: 'Your charity profile' },
		{ id: 'account', label: 'Account', hint: 'Admin workspace' },
		{ id: 'privacy', label: 'Privacy', hint: 'Data & storage' }
	] as const;

	function openTab(id: string) {
		if (id === tab) return;
		void goto(`/settings?tab=${encodeURIComponent(id)}`, {
			replace: true,
			reset: false
		});
	}

	onMount(() => {
		const loaded = loadSettings();
		if (data.profile?.displayName && !loaded.displayName) {
			loaded.displayName = data.profile.displayName;
		}
		if (data.profile?.orgName && !loaded.orgName) {
			loaded.orgName = data.profile.orgName;
		}
		if (data.profile?.email && !loaded.orgEmail) {
			loaded.orgEmail = data.profile.email;
		}
		settings = loaded;
		workspaces = listWorkspaces();
	});

	function deleteWorkspace(id: string) {
		removeWorkspace(id);
		workspaces = listWorkspaces();
	}

	function toggleAlert(id: string, enabled: boolean) {
		setWorkspaceAlert(id, enabled);
		workspaces = listWorkspaces();
	}

	function wipeWorkspaces() {
		clearWorkspaces();
		workspaces = [];
	}

	function persist() {
		saveSettings(settings);
		saved = true;
		setTimeout(() => (saved = false), 1600);
	}

	function resetAll() {
		settings = resetSettings();
		saved = true;
		setTimeout(() => (saved = false), 1600);
	}

	function fillFromAccount() {
		if (data.profile?.displayName) settings.displayName = data.profile.displayName;
		if (data.profile?.orgName) settings.orgName = data.profile.orgName;
		if (data.profile?.email) settings.orgEmail = data.profile.email;
	}
</script>

<svelte:head><title>Settings · Charity Peer Finder</title></svelte:head>

<div class="settings-shell">
	<aside class="side">
		<div class="side-brand">
			<a class="back" href="/">← Workspace</a>
			<h1>Settings</h1>
			<p class="side-user">
				<span class="avatar" aria-hidden="true"
					>{(data.user?.username ?? 'g').slice(0, 1).toUpperCase()}</span
				>
				<span>
					<strong>{settings.displayName.trim() || data.user?.username || 'guest'}</strong>
					<small
						>{data.profile?.orgName || settings.orgName || 'No organisation set'}</small
					>
				</span>
			</p>
		</div>

		<nav class="side-nav" aria-label="Settings sections">
			{#each tabs as t}
				<button
					type="button"
					class:on={tab === t.id}
					onclick={() => openTab(t.id)}
				>
					<span class="nav-label">{t.label}</span>
					<span class="nav-hint">{t.hint}</span>
				</button>
			{/each}
		</nav>
	</aside>

	<main class="main">
		{#if tab === 'workspace'}
			<header class="panel-head">
				<div>
					<h2>Search defaults</h2>
					<p class="lede">
						Applied to quick chips and empty filters. Saved in this browser only.
					</p>
				</div>
			</header>

			<section class="panel">
				<div class="panel-title">
					<h3>Location &amp; ranking</h3>
					<p>Defaults for radius, register, sort, age and income band.</p>
				</div>
				<div class="form-grid four">
					<label class="field"
						>Default radius
						<select bind:value={settings.defaultRadius}>
							{#each RADIUS_OPTIONS as r}
								<option value={r}>{r} miles</option>
							{/each}
						</select>
					</label>
					<label class="field"
						>Default register
						<select bind:value={settings.defaultCountry}>
							<option value="ew">England &amp; Wales</option>
							<option value="sc">Scotland</option>
							<option value="ni">Northern Ireland</option>
						</select>
					</label>
					<label class="field"
						>Default sort
						<select bind:value={settings.defaultSort}>
							<option value="match">Best match</option>
							<option value="distance">Nearest</option>
							<option value="income">Income</option>
						</select>
					</label>
					<label class="field"
						>Default income band
						<select bind:value={settings.defaultIncomePreset}>
							{#each INCOME_PRESETS as preset}
								<option value={preset.id}>{preset.label}</option>
							{/each}
						</select>
					</label>
					<label class="field"
						>Default registered after
						<select bind:value={settings.defaultRegisteredAfter}>
							<option value="">Any age</option>
							<option value="1">Last 1 year</option>
							<option value="3">Last 3 years</option>
							<option value="5">Last 5 years</option>
							<option value="10">Last 10 years</option>
							<option value="20">Last 20 years</option>
						</select>
					</label>
					<label class="field"
						>Peer results
						<select bind:value={settings.peerResultLimit}>
							{#each [10, 12, 15, 20, 24, 28] as n}
								<option value={n}>{n} peers</option>
							{/each}
						</select>
					</label>
					<label class="field"
						>Compare limit
						<select bind:value={settings.compareLimit}>
							{#each [5, 6, 8] as n}
								<option value={n}>{n} peers{n === 5 ? ' (default)' : ''}</option>
							{/each}
						</select>
					</label>
				</div>
			</section>

			<section class="panel">
				<div class="panel-title">
					<h3>Filter preferences</h3>
					<p>Control noise, websites, accounts and panel layout.</p>
				</div>
				<div class="toggle-list">
					<label class="toggle">
						<span class="toggle-copy">
							<strong>Exclude school / PTA / preschool noise</strong>
							<small>Hide Friends of School, PTA and similar register hits</small>
						</span>
						<input type="checkbox" bind:checked={settings.excludeSchoolPta} />
					</label>
					<label class="toggle">
						<span class="toggle-copy">
							<strong>Prefer charities with a website</strong>
							<small>Pass website=1 on search when filters start empty</small>
						</span>
						<input type="checkbox" bind:checked={settings.requireWebsite} />
					</label>
					<label class="toggle">
						<span class="toggle-copy">
							<strong>Prefer charities with filed accounts</strong>
							<small>Prefer organisations that have published accounts</small>
						</span>
						<input type="checkbox" bind:checked={settings.requireAccounts} />
					</label>
					<label class="toggle">
						<span class="toggle-copy">
							<strong>Keep advanced filters collapsed</strong>
							<small>Start with the compact filter bar</small>
						</span>
						<input type="checkbox" bind:checked={settings.compactFilters} />
					</label>
					<label class="toggle">
						<span class="toggle-copy">
							<strong>Auto-show top match under map</strong>
							<small>Select the best peer after each search</small>
						</span>
						<input type="checkbox" bind:checked={settings.autoOpenTopMatch} />
					</label>
					<label class="toggle">
						<span class="toggle-copy">
							<strong>Include organisation in CSV exports</strong>
							<small>Prepend your org profile rows above peer results</small>
						</span>
						<input type="checkbox" bind:checked={settings.exportIncludeOrgMeta} />
					</label>
				</div>
			</section>

			<section class="panel">
				<div class="panel-title">
					<h3>AI &amp; map</h3>
					<p>Partnership briefs, model status and map defaults.</p>
				</div>
				<div class="status-card" class:ready={data.aiReady}>
					<p>
						<strong>{data.aiReady ? 'Configured' : 'Not configured'}</strong>
						<span class="muted"> · model <code>{data.aiModel}</code></span>
					</p>
					<p class="muted">
						{#if data.aiReady}
							API key is present on the server. The key itself is never shown here.
						{:else}
							Add OPENROUTER_API_KEY in the environment to unlock AI briefs.
						{/if}
					</p>
				</div>
				<div class="toggle-list">
					<label class="toggle">
						<span class="toggle-copy">
							<strong>Enable AI partnership briefs</strong>
							<small>Show the brief button on Compare</small>
						</span>
						<input type="checkbox" bind:checked={settings.aiBriefEnabled} />
					</label>
					<label class="toggle">
						<span class="toggle-copy">
							<strong>Include organisation profile in briefs</strong>
							<small>Send your org name/number as requester context</small>
						</span>
						<input type="checkbox" bind:checked={settings.briefIncludeOrgProfile} />
					</label>
				</div>
				<div class="form-grid">
					<label class="field"
						>Map basemap
						<select bind:value={settings.mapBasemap}>
							<option value="modern">Colour streets (Esri)</option>
							<option value="osm">OpenStreetMap</option>
						</select>
					</label>
					<label class="field"
						>Default map region
						<select bind:value={settings.defaultMapRegion}>
							{#each MAP_REGIONS as region}
								<option value={region.id}>{region.label}</option>
							{/each}
						</select>
					</label>
					<label class="field"
						>Fly-to zoom
						<select bind:value={settings.mapFlyZoom}>
							{#each [10, 11, 12, 13, 14, 15] as z}
								<option value={z}>{z}</option>
							{/each}
						</select>
					</label>
				</div>
			</section>

			<section class="panel">
				<div class="panel-title">
					<h3>Saved searches</h3>
					<p>Pinned workspace URLs stored in this browser (up to 12).</p>
				</div>
				{#if workspaces.length}
					<ul class="workspace-list">
						{#each workspaces as ws}
							<li>
								<div>
									<a href={ws.href}>{ws.label}</a>
									<small class="muted"
										>{ws.postcode || 'no postcode'} · {new Date(ws.savedAt).toLocaleString(
											'en-GB'
										)}{#if ws.alertEnabled}
											· alert on{/if}</small
									>
								</div>
								<div class="workspace-actions">
									<button
										type="button"
										class="secondary"
										onclick={() => toggleAlert(ws.id, !ws.alertEnabled)}
										>{ws.alertEnabled ? 'Mute alert' : 'Enable alert'}</button
									>
									<button type="button" class="secondary" onclick={() => deleteWorkspace(ws.id)}
										>Remove</button
									>
								</div>
							</li>
						{/each}
					</ul>
					<p class="muted">
						Alerts are stored as a preference for now — delivery (email/push) is next.
					</p>
					<button type="button" class="secondary" onclick={wipeWorkspaces}>Clear all saved</button>
				{:else}
					<p class="muted">No saved searches yet. Use <strong>Save search</strong> on the workspace.</p>
				{/if}
			</section>
		{:else if tab === 'organisation'}
			<header class="panel-head">
				<div>
					<h2>Charity profile</h2>
					<p class="lede">
						Used as context for searches, exports and your account menu. Stored locally in
						this browser.
					</p>
				</div>
				<button type="button" class="ghost-btn" onclick={fillFromAccount}
					>Fill from account</button
				>
			</header>

			<section class="panel">
				<div class="panel-title">
					<h3>Identity</h3>
					<p>How your organisation appears in the workspace.</p>
				</div>
				<div class="form-grid">
					<label class="field span-2"
						>Organisation name
						<input bind:value={settings.orgName} placeholder="e.g. Local Support Trust" />
					</label>
					<label class="field"
						>Charity number
						<input bind:value={settings.orgNumber} placeholder="220949" />
					</label>
					<label class="field"
						>Display name
						<input bind:value={settings.displayName} placeholder="Shown in the app header" />
					</label>
				</div>
				{#if settings.orgNumber.trim()}
					<p class="org-action">
						<a
							class="accent"
							href={`/?number=${encodeURIComponent(settings.orgNumber.trim())}${settings.orgPostcode.trim() ? `&postcode=${encodeURIComponent(settings.orgPostcode.trim())}` : ''}&radius=${settings.defaultRadius}&size=${settings.defaultIncomePreset}&country=${settings.defaultCountry}&sort=${settings.defaultSort}&limit=${settings.peerResultLimit}`}
							>Search as my charity</a
						>
						<span class="muted">Uses charity number {settings.orgNumber}</span>
					</p>
				{/if}
			</section>

			<section class="panel">
				<div class="panel-title">
					<h3>Contact</h3>
					<p>Optional details for partnership outreach context.</p>
				</div>
				<div class="form-grid">
					<label class="field"
						>Contact name
						<input bind:value={settings.contactName} placeholder="Your name" />
					</label>
					<label class="field"
						>Email
						<input type="email" bind:value={settings.orgEmail} placeholder="you@charity.org" />
					</label>
					<label class="field"
						>Phone
						<input bind:value={settings.orgPhone} placeholder="+44 …" />
					</label>
					<label class="field"
						>Website
						<input bind:value={settings.orgWebsite} placeholder="https://" />
					</label>
				</div>
			</section>

			<section class="panel">
				<div class="panel-title">
					<h3>Location</h3>
					<p>Default postcode used when quick chips run without a location.</p>
				</div>
				<div class="form-grid">
					<label class="field"
						>Postcode
						<input bind:value={settings.orgPostcode} placeholder="E2 7DG" />
					</label>
				</div>
				{#if settings.orgName || settings.orgPostcode}
					<div class="preview">
						<p>
							<strong>{settings.orgName || 'Your organisation'}</strong>
							{#if settings.orgNumber}
								<span class="muted"> · {settings.orgNumber}</span>
							{/if}
						</p>
						<p class="muted">
							{[settings.contactName || settings.displayName, settings.orgEmail, settings.orgPostcode]
								.filter(Boolean)
								.join(' · ') || 'Add contact or postcode details above'}
						</p>
					</div>
				{/if}
			</section>
		{:else if tab === 'account'}
			<header class="panel-head">
				<div>
					<h2>Admin workspace</h2>
					<p class="lede">
						This demo runs as <code>admin</code> with no sign-in. Use Organisation and Workspace
						tabs for your profile and defaults.
					</p>
				</div>
			</header>

			<section class="panel">
				<div class="panel-title">
					<h3>Current workspace</h3>
					<p>Always available — no login required.</p>
				</div>
				<div class="account-card">
					<span class="avatar lg" aria-hidden="true"
						>{(settings.displayName || data.user?.username || 'a').slice(0, 1).toUpperCase()}</span
					>
					<div class="account-meta">
						<strong>{settings.displayName.trim() || data.user?.username || 'admin'}</strong>
						<span>{data.user?.username || 'admin'} · demo admin</span>
					</div>
					<a class="secondary" href="/settings?tab=organisation">Edit organisation</a>
				</div>
				<dl class="facts">
					<div>
						<dt>Organisation</dt>
						<dd>{settings.orgName || data.profile?.orgName || '—'}</dd>
					</div>
					<div>
						<dt>Email</dt>
						<dd>{settings.orgEmail || data.profile?.email || '—'}</dd>
					</div>
					<div>
						<dt>Charity number</dt>
						<dd>{settings.orgNumber || '—'}</dd>
					</div>
				</dl>
			</section>
		{:else}
			<header class="panel-head">
				<div>
					<h2>Data &amp; storage</h2>
					<p class="lede">What this demo stores, and how to clear it.</p>
				</div>
			</header>

			<section class="panel">
				<ul class="bullets">
					<li>Search uses public UK charity register data via OpenCharities — no API key.</li>
					<li>Do not paste confidential personal data into AI briefs.</li>
					<li>Workspace settings and organisation profile are stored in this browser only.</li>
					<li>There is no login or account registration in this demo build.</li>
				</ul>
				<div class="actions-inline">
					<button type="button" class="secondary" onclick={resetAll}>Clear local settings</button>
				</div>
			</section>
		{/if}

		{#if tab === 'workspace' || tab === 'organisation'}
			<footer class="save-bar">
				<p class="muted save-note">
					{#if saved}
						Changes saved in this browser.
					{:else}
						Unsaved changes stay local until you save.
					{/if}
				</p>
				<div class="save-actions">
					<button type="button" class="secondary" onclick={resetAll}>Reset to defaults</button>
					<button type="button" class="accent" onclick={persist}
						>{saved ? 'Saved' : tab === 'organisation' ? 'Save organisation' : 'Save settings'}</button
					>
				</div>
			</footer>
		{/if}
	</main>
</div>

<style>
	.settings-shell {
		min-height: 100vh;
		width: 100%;
		display: grid;
		grid-template-columns: 17.5rem minmax(0, 1fr);
		background: var(--surface);
	}

	.side {
		position: sticky;
		top: 0;
		z-index: 20;
		align-self: start;
		min-height: 100vh;
		display: flex;
		flex-direction: column;
		gap: 1.25rem;
		padding: 1.15rem 0.9rem 1.5rem;
		border-right: 1px solid var(--line);
		background: rgba(255, 255, 255, 0.96);
		backdrop-filter: blur(8px);
	}

	.side-brand {
		display: grid;
		gap: 0.65rem;
		padding: 0.35rem 0.45rem;
	}

	.back {
		width: fit-content;
		font-size: 0.8rem;
		font-weight: 600;
		color: var(--mute);
		text-decoration: none;
	}

	.back:hover {
		color: var(--accent-ink);
	}

	.side h1 {
		margin: 0;
		font-size: 1.55rem;
	}

	.side-user {
		display: flex;
		align-items: center;
		gap: 0.65rem;
		margin: 0;
	}

	.side-user strong {
		display: block;
		font-size: 0.9rem;
	}

	.side-user small {
		display: block;
		color: var(--mute);
		font-size: 0.75rem;
	}

	.avatar {
		width: 2rem;
		height: 2rem;
		border-radius: 999px;
		display: grid;
		place-items: center;
		background: var(--accent);
		color: #fff;
		font-size: 0.85rem;
		font-weight: 700;
		flex-shrink: 0;
	}

	.avatar.lg {
		width: 2.6rem;
		height: 2.6rem;
		font-size: 1rem;
	}

	.side-nav {
		display: grid;
		gap: 0.3rem;
	}

	.side-nav button {
		display: grid;
		gap: 0.1rem;
		text-align: left;
		border: 1px solid transparent;
		background: transparent;
		color: var(--ink-soft);
		border-radius: 0.65rem;
		padding: 0.7rem 0.8rem;
		cursor: pointer;
	}

	.side-nav button:hover {
		background: rgba(22, 101, 52, 0.08);
		color: var(--ink);
	}

	.side-nav button.on {
		background: #fff;
		border-color: var(--line);
		box-shadow: var(--shadow);
		color: var(--accent-ink);
	}

	.nav-label {
		font-size: 0.9rem;
		font-weight: 700;
	}

	.nav-hint {
		font-size: 0.72rem;
		font-weight: 500;
		color: var(--mute);
	}

	.main {
		display: grid;
		align-content: start;
		gap: 1rem;
		padding: 1.25rem 1.5rem 5.5rem;
		min-width: 0;
	}

	.panel-head {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: 0.75rem;
		align-items: end;
		padding: 0.15rem 0.1rem 0.35rem;
	}

	.kicker {
		margin: 0;
		font-size: 0.68rem;
		font-weight: 700;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--accent-ink);
	}

	.panel-head h2 {
		margin: 0.2rem 0;
		font-size: 1.55rem;
	}

	.lede {
		margin: 0;
		max-width: 42rem;
		color: var(--mute);
		font-size: 0.92rem;
	}

	.ghost-btn {
		border: 1px solid var(--line-strong);
		background: #fff;
		color: var(--ink-soft);
		border-radius: var(--radius);
		padding: 0.45rem 0.75rem;
		font: inherit;
		font-size: 0.84rem;
		font-weight: 600;
		cursor: pointer;
	}

	.ghost-btn:hover {
		background: var(--accent-soft);
		color: var(--accent-ink);
	}

	.panel {
		overflow: visible;
		background: #fff;
		border: 1px solid var(--line);
		border-radius: 0.85rem;
		box-shadow: var(--shadow);
		padding: 1.15rem 1.2rem;
		display: grid;
		gap: 1rem;
	}

	.panel-title h3 {
		margin: 0;
		font-size: 1.05rem;
	}

	.panel-title p {
		margin: 0.2rem 0 0;
		color: var(--mute);
		font-size: 0.86rem;
	}

	.form-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 0.85rem 1rem;
	}

	.form-grid.four {
		grid-template-columns: repeat(4, minmax(0, 1fr));
	}

	.span-2 {
		grid-column: span 2;
	}

	.field {
		display: grid;
		gap: 0.35rem;
		font-size: 0.7rem;
		font-weight: 700;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		color: var(--mute);
	}

	.field input,
	.field select {
		position: relative;
		z-index: 1;
		width: 100%;
		text-transform: none;
		letter-spacing: 0;
		font-weight: 500;
		font-size: 0.92rem;
	}

	.status-card {
		padding: 0.85rem 0.95rem;
		border-radius: 0.65rem;
		border: 1px solid var(--line);
		background: var(--surface-2);
		display: grid;
		gap: 0.2rem;
	}

	.status-card.ready {
		border-color: var(--accent-line);
		background: var(--accent-soft);
	}

	.status-card p {
		margin: 0;
	}

	.org-action {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.65rem;
		margin: 0;
	}

	.org-action .accent {
		text-decoration: none;
	}

	.toggle-list {
		display: grid;
		gap: 0.45rem;
	}

	.toggle {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: center;
		gap: 1rem;
		padding: 0.75rem 0.85rem;
		border: 1px solid var(--line);
		border-radius: 0.65rem;
		background: var(--surface-2);
		cursor: pointer;
	}

	.toggle:hover {
		border-color: var(--line-strong);
		background: #f2faf7;
	}

	.toggle-copy {
		display: grid;
		gap: 0.15rem;
		min-width: 0;
	}

	.toggle-copy strong {
		font-size: 0.9rem;
		font-weight: 650;
		color: var(--ink);
		text-transform: none;
		letter-spacing: 0;
	}

	.toggle-copy small {
		color: var(--mute);
		font-size: 0.78rem;
		font-weight: 500;
		line-height: 1.35;
	}

	.toggle input[type='checkbox'] {
		width: 1.1rem;
		height: 1.1rem;
		margin: 0;
		accent-color: var(--accent);
		flex-shrink: 0;
		cursor: pointer;
	}

	.preview {
		padding: 0.85rem 0.95rem;
		border-radius: 0.65rem;
		border: 1px dashed var(--line-strong);
		background: var(--surface-2);
		display: grid;
		gap: 0.2rem;
	}

	.preview p {
		margin: 0;
	}

	.account-card {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.85rem;
		padding: 0.85rem 0.95rem;
		border: 1px solid var(--line);
		border-radius: 0.65rem;
		background: var(--surface-2);
	}

	.account-meta {
		display: grid;
		gap: 0.1rem;
		flex: 1;
		min-width: 8rem;
	}

	.account-meta span {
		color: var(--mute);
		font-size: 0.84rem;
	}

	.facts {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 0.75rem;
		margin: 0;
	}

	.facts div {
		padding: 0.75rem 0.85rem;
		border: 1px solid var(--line);
		border-radius: 0.65rem;
		background: #fff;
	}

	.facts dt {
		margin: 0;
		font-size: 0.68rem;
		font-weight: 700;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--mute);
	}

	.facts dd {
		margin: 0.3rem 0 0;
		font-size: 0.92rem;
		font-weight: 600;
		color: var(--ink);
		word-break: break-word;
	}

	.bullets {
		margin: 0;
		padding-left: 1.15rem;
		display: grid;
		gap: 0.45rem;
		color: var(--ink-soft);
		font-size: 0.92rem;
	}

	.actions-inline,
	.save-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.55rem;
	}

	.save-bar {
		position: sticky;
		bottom: 0.75rem;
		z-index: 30;
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		align-items: center;
		gap: 0.75rem;
		margin-top: 0.35rem;
		padding: 0.85rem 1rem;
		border: 1px solid var(--line);
		border-radius: 0.85rem;
		background: rgba(255, 255, 255, 0.92);
		backdrop-filter: blur(10px);
		box-shadow: 0 10px 30px rgba(24, 24, 27, 0.08);
	}

	.save-note {
		margin: 0;
	}

	.accent,
	.secondary {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		border: 1px solid transparent;
		border-radius: var(--radius);
		padding: 0.55rem 0.95rem;
		font: inherit;
		font-weight: 700;
		cursor: pointer;
		text-decoration: none;
	}

	.accent {
		background: var(--accent);
		color: #fff;
	}

	.accent:hover {
		background: var(--accent-hover);
	}

	.secondary {
		background: #fff;
		border-color: var(--line-strong);
		color: var(--ink-soft);
	}

	.secondary:hover {
		background: var(--accent-soft);
		color: var(--accent-ink);
	}

	.workspace-list {
		list-style: none;
		margin: 0 0 0.75rem;
		padding: 0;
		display: grid;
		gap: 0.55rem;
	}
	.workspace-list li {
		display: flex;
		justify-content: space-between;
		gap: 0.75rem;
		align-items: center;
		padding: 0.65rem 0.75rem;
		border: 1px solid var(--line);
		border-radius: 0.65rem;
		background: #fff;
	}
	.workspace-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
	}
	.workspace-list a {
		font-weight: 700;
		color: var(--accent-ink);
		text-decoration: none;
	}
	.workspace-list small {
		display: block;
		margin-top: 0.2rem;
	}
	.muted {
		color: var(--mute);
		font-size: 0.86rem;
	}

	code {
		font-size: 0.8rem;
		padding: 0.05rem 0.28rem;
		border-radius: 0.25rem;
		background: var(--accent-soft);
		color: var(--accent-ink);
	}

	@media (max-width: 1100px) {
		.form-grid.four {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}

	@media (max-width: 860px) {
		.settings-shell {
			grid-template-columns: 1fr;
		}

		.side {
			border-right: 0;
			border-bottom: 1px solid var(--line);
			padding-bottom: 0.85rem;
		}

		.side-nav {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}

		.main {
			padding: 1rem 1rem 5.5rem;
		}

		.facts {
			grid-template-columns: 1fr;
		}
	}

	@media (max-width: 640px) {
		.form-grid,
		.form-grid.four,
		.side-nav {
			grid-template-columns: 1fr;
		}

		.span-2 {
			grid-column: auto;
		}

		.save-bar {
			align-items: stretch;
		}

		.save-actions {
			width: 100%;
		}

		.save-actions .accent,
		.save-actions .secondary {
			flex: 1;
		}
	}
</style>
