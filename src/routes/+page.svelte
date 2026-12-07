<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { onMount, untrack } from 'svelte';
	import { fundingLink } from '#lib/funding/handoff.ts';
	import WorkspaceFunders from '#lib/funding/WorkspaceFunders.svelte';
	import {
		buildEvidenceMarkdown,
		downloadText,
		type EvidencePackInput
	} from '#lib/funding/export-evidence.ts';
	import PeerMap from '#lib/components/PeerMap.svelte';
	import TrusteeChart from '#lib/components/TrusteeChart.svelte';
	import AreaBriefPanel from '#lib/components/AreaBriefPanel.svelte';
	import {
		assess,
		complementsBetween,
		detectServices,
		score as partnershipScore,
		LEVELS,
		SERVICES,
		type CriterionKey,
		type Level
	} from '#lib/collaborate/match.ts';
	import {
		DEFAULT_SETTINGS,
		loadSettings,
		saveSettings,
		slugForFilename,
		type AppSettings
	} from '#lib/client/settings.js';
	import {
		listWorkspaces,
		removeWorkspace,
		saveWorkspace,
		type SavedWorkspace
	} from '#lib/client/workspaces.js';
	import { detectCurrentLocation } from '#lib/client/location.js';
	import {
		INCOME_PRESETS,
		PURPOSE_CHIPS,
		RADIUS_OPTIONS,
		filterPurposeSuggestions
	} from '#lib/data/peers.js';
	import { sharedTrusteesBetween, trusteeIdFromName, type TrusteeNode } from '#lib/trustees.js';
	import { place } from '#lib/place/state.svelte.js';
	import { aboutSections, detailSections } from '#lib/place/registry.js';
	import { buildPlaceContext, toCharityRef } from '#lib/place/shell/context.js';
	import { mountPlaceShell } from '#lib/place/shell/shell.svelte.js';
	import { placeEntries } from '#lib/place/shell/url.js';
	import PlacePanel from '#lib/place/shell/PlacePanel.svelte';
	import PlaceDetailSections from '#lib/place/shell/PlaceDetailSections.svelte';
	import PlaceAboutSections from '#lib/place/shell/PlaceAboutSections.svelte';
	import type { AreaBrief, GapInsight } from '#lib/area-types.js';
	import { buildGapInsight } from '#lib/area-gap.js';
	import { compactAreaNeed, stashAreaNeed } from '#lib/area-need.js';
	import { rankContacts } from '#lib/contact-rank.js';
	import { openPartnerPackPrint } from '#lib/partner-pack.js';

	let { data } = $props();

	let view = $state<'workspace' | 'compare' | 'trustees' | 'about' | 'funders'>('workspace');
	let fundersOpened = $state(false);
	function openFunders() {
		fundersOpened = true;
		view = 'funders';
	}
	let selected = $state<string[]>([]);
	let activeId = $state<string | null>(null);
	let areaBrief = $state<AreaBrief | null>(null);
	let areaGap = $state<GapInsight | null>(null);
	let areaBusy = $state(false);
	let areaError = $state<string | null>(null);
	let savedWorkspaces = $state<SavedWorkspace[]>([]);
	let workspaceSavedNote = $state<string | null>(null);
	let busy = $state(false);
	let hoverPeerId = $state<string | null>(null);
	let limitNote = $state('');
	let copied = $state(false);
	let addressCopied = $state(false);
	let filtersOpen = $state(false);
	let accountMenuOpen = $state(false);
	let purposeQuery = $state('');
	let purposeSuggestOpen = $state(false);
	let purposeHighlight = $state(-1);
	let postcodeQuery = $state('');
	let sortQuery = $state<'match' | 'distance' | 'income' | 'contact'>('match');
	let partnerPackNote = $state<string | null>(null);
	let radiusQuery = $state(DEFAULT_SETTINGS.defaultRadius);
	let incomeQuery = $state(DEFAULT_SETTINGS.defaultIncomePreset);
	let locating = $state(false);
	let locateError = $state<string | null>(null);
	let locateLabel = $state<string | null>(null);
	let trusteeMode = $state<'people' | 'charities'>('charities');
	// Trustee names are public register data but still personal data: hidden until asked for.
	let showTrusteeNames = $state(false);
	function trusteeLabel(name: string, index?: number) {
		if (showTrusteeNames) return name;
		return index == null ? 'A shared trustee' : `Trustee ${index + 1}`;
	}
	let trusteeQuery = $state('');
	const REGISTERED_OPTIONS = [
		{ id: '', label: 'Any age' },
		{ id: '1', label: 'Last 1 year' },
		{ id: '3', label: 'Last 3 years' },
		{ id: '5', label: 'Last 5 years' },
		{ id: '10', label: 'Last 10 years' },
		{ id: '20', label: 'Last 20 years' }
	] as const;
	let briefBusy = $state(false);
	let briefError = $state<string | null>(null);
	let brief = $state<{
		summary: string;
		angles: string[];
		caveats: string[];
		source: 'llm' | 'heuristic';
		modelNote: string;
	} | null>(null);
	let mapRef = $state<{ flyToPoint?: (lat: number, lng: number, zoom?: number) => void } | null>(
		null
	);
	let settings = $state<AppSettings>({ ...DEFAULT_SETTINGS });
	let trusteePick = $state<'list' | 'person' | 'board'>('list');
	let selectedTrusteeId = $state<string | null>(null);
	let selectedBoardId = $state<string | null>(null);
	let trusteeLookup = $state('');
	let trusteeLookupBusy = $state(false);
	let trusteeLookupError = $state<string | null>(null);
	let lookupBoard = $state<{
		id: string;
		name: string;
		number: string;
		href: string;
		trustees: { name: string; chair: boolean; appointment: string | null }[];
	} | null>(null);

	function peerAddress(peer: { area?: string | null; postcode?: string | null }) {
		return [peer.area, peer.postcode].filter((part) => Boolean(part && String(part).trim())).join(', ');
	}

	const filters = $derived(data.filters);
	const peers = $derived(data.peers ?? []);
	const trusteeGraph = $derived(data.trusteeGraph ?? { trustees: [], boards: [], sharedCount: 0 });
	const trusteeOverlapIds = $derived.by(() => {
		const ids = new Set<string>();
		for (const person of trusteeGraph.trustees) {
			if (person.charities.length < 2) continue;
			for (const c of person.charities) ids.add(c.id);
		}
		return ids;
	});
	const contactRanks = $derived(rankContacts(peers, { sharedTrusteeIds: trusteeOverlapIds }));
	const contactRankById = $derived(new Map(contactRanks.map((r) => [r.id, r])));
	/** Client reorder so Best match / Nearest / Income / Contact apply immediately. */
	const sortedPeers = $derived.by(() => {
		const list = [...peers];
		if (sortQuery === 'distance') {
			list.sort(
				(a, b) =>
					(a.distanceMiles ?? Number.POSITIVE_INFINITY) -
						(b.distanceMiles ?? Number.POSITIVE_INFINITY) || b.score.total - a.score.total
			);
		} else if (sortQuery === 'income') {
			list.sort((a, b) => {
				if (a.income == null && b.income == null) return b.score.total - a.score.total;
				if (a.income == null) return 1;
				if (b.income == null) return -1;
				return b.income - a.income || b.score.total - a.score.total;
			});
		} else if (sortQuery === 'contact') {
			list.sort((a, b) => {
				const ra = contactRankById.get(a.id)?.score ?? 0;
				const rb = contactRankById.get(b.id)?.score ?? 0;
				return rb - ra || b.score.total - a.score.total;
			});
		} else {
			list.sort((a, b) => b.score.total - a.score.total);
		}
		return list;
	});
	const comparePeers = $derived(
		selected
			.map((id) => sortedPeers.find((p) => p.id === id))
			.filter((p): p is (typeof sortedPeers)[number] => Boolean(p))
	);
	const fundingPeers = $derived(comparePeers.length ? comparePeers : sortedPeers);
	const areaNeed = $derived(compactAreaNeed(areaBrief, areaGap));
	const fundersHref = $derived(
		fundingLink(
			data.focus,
			fundingPeers,
			filters.q || data.focus?.description || '',
			{
				area: [data.origin?.adminDistrict, filters.postcode].filter(Boolean).join(', '),
				country: data.origin?.country || filters.country,
				returnTo: `${page.url.pathname}${page.url.search}`,
				needSummary: areaNeed?.summary ?? null
			}
		)
	);
	const activePeer = $derived(sortedPeers.find((p) => p.id === activeId) ?? null);
	const mapSpotlight = $derived(
		activePeer ??
			(data.focus
				? {
						id: data.focus.id,
						name: data.focus.name,
						number: data.focus.number,
						purpose: data.focus.description,
						area: data.focus.area ?? null,
						postcode: data.focus.postcode ?? null,
						income: data.focus.income,
						distanceMiles: null as number | null,
						score: null as { total: number } | null,
						href: data.focus.href,
						website: data.focus.website
					}
				: null) ??
			sortedPeers[0] ??
			null
	);
	const spotlightAddress = $derived(
		mapSpotlight
			? peerAddress({
					area: mapSpotlight.area,
					postcode: 'postcode' in mapSpotlight ? (mapSpotlight.postcode as string | null) : null
				})
			: ''
	);
	const spotlightIsPeer = $derived(
		Boolean(mapSpotlight && sortedPeers.some((p) => p.id === mapSpotlight.id))
	);
	const selectedTrustee = $derived(
		trusteeGraph.trustees.find((t: TrusteeNode) => t.id === selectedTrusteeId) ?? null
	);
	const selectedBoard = $derived(
		trusteeGraph.boards.find((b) => b.id === selectedBoardId) ?? lookupBoard
	);
	const compareSharedTrustees = $derived(
		sharedTrusteesBetween(
			trusteeGraph,
			comparePeers.map((p) => p.id)
		)
	);
	/** Peer ids that share a trustee with another selected/compare peer. */
	const overlapPeerIds = $derived.by(() => {
		const ids = new Set<string>();
		for (const person of compareSharedTrustees) {
			for (const c of person.charities) {
				if (selected.includes(c.id)) ids.add(c.id);
			}
		}
		return ids;
	});
	const userName = $derived(data.user?.username ?? page.data.user?.username ?? null);
	const displayLabel = $derived(settings.displayName.trim() || userName);
	const filteredTrustees = $derived(
		trusteeGraph.trustees.filter((t: TrusteeNode) => {
			const q = trusteeQuery.trim().toLowerCase();
			if (!q) return true;
			return (
				t.name.toLowerCase().includes(q) ||
				t.charities.some(
					(c) => c.name.toLowerCase().includes(q) || c.number.toLowerCase().includes(q)
				)
			);
		})
	);
	const focusBoardId = $derived(data.focus?.id ?? null);
	/** Selected peer, else search focus charity — shown first in Trustees. */
	const currentCharityId = $derived(
		(activeId && trusteeGraph.boards.some((b) => b.id === activeId) ? activeId : null) ??
			(focusBoardId && trusteeGraph.boards.some((b) => b.id === focusBoardId)
				? focusBoardId
				: null)
	);
	const filteredBoards = $derived(
		trusteeGraph.boards
			.filter((b) => {
				const q = trusteeQuery.trim().toLowerCase();
				if (!q) return true;
				return (
					b.name.toLowerCase().includes(q) ||
					b.number.toLowerCase().includes(q)
				);
			})
			.sort((a, b) => {
				const aCur = a.id === currentCharityId || a.id === focusBoardId ? 0 : 1;
				const bCur = b.id === currentCharityId || b.id === focusBoardId ? 0 : 1;
				if (aCur !== bCur) return aCur - bCur;
				if (a.id === focusBoardId) return -1;
				if (b.id === focusBoardId) return 1;
				return 0;
			})
	);
	const peerById = $derived(new Map(peers.map((p) => [p.id, p])));
	const yourText = $derived(
		[data.focus?.description, ...(data.focus?.tags ?? []), filters.q].filter(Boolean).join(' ')
	);
	const yourServices = $derived(detectServices(yourText));
	let matchOverrides = $state<Record<string, Level>>({});
	function partnership(peer: (typeof peers)[number]) {
		const base = assess(
			{ text: yourText },
			{
				text: [peer.purpose, ...(peer.sharedTags ?? []), ...(peer.classifications ?? [])].join(' '),
				distanceMiles: peer.distanceMiles,
				purposeFitPct: matchPct(peer.score.purpose, 36)
			}
		);
		const criteria = base.map((c) => {
			const o = matchOverrides[`${peer.id}:${c.key}`];
			return o === undefined ? c : { ...c, value: o, edited: true };
		});
		return { criteria, total: partnershipScore(criteria) };
	}
	function setLevel(peerId: string, key: CriterionKey, value: Level) {
		matchOverrides = { ...matchOverrides, [`${peerId}:${key}`]: value };
	}
	function resetMatch(peerId: string) {
		matchOverrides = Object.fromEntries(
			Object.entries(matchOverrides).filter(([k]) => !k.startsWith(`${peerId}:`))
		);
	}
	const purposeSuggestions = $derived(filterPurposeSuggestions(purposeQuery, 8));

	// Place (off unless ?place=1 or the Place toggle): URL sync, shared context, boundary layer.
	mountPlaceShell(() =>
		buildPlaceContext({
			focus: data.focus,
			peers: sortedPeers,
			origin: data.origin,
			query: filters.q,
			radiusMiles: data.idle ? null : filters.radius
		})
	);
	/** The charity shown in the selected-peer card, for Place detail sections. */
	const placeCharity = $derived.by(() => {
		if (!mapSpotlight) return null;
		const peer = sortedPeers.find((p) => p.id === mapSpotlight.id);
		if (peer) return toCharityRef(peer);
		return data.focus?.id === mapSpotlight.id ? toCharityRef(data.focus) : null;
	});
	const placeFormFields = $derived(
		placeEntries({ enabled: place.enabled, mode: place.mode, params: place.params })
	);

	onMount(() => {
		const loaded = loadSettings();
		settings = loaded;
		filtersOpen = !loaded.compactFilters;
		trusteeMode = 'charities';
		purposeQuery = filters.q ?? '';
		postcodeQuery = filters.postcode || loaded.orgPostcode || '';
		sortQuery = (filters.sort as typeof sortQuery) || loaded.defaultSort;
		radiusQuery = filters.radius ?? loaded.defaultRadius;
		incomeQuery = filters.incomePreset || loaded.defaultIncomePreset;
		savedWorkspaces = listWorkspaces();
		if (!filters.postcode) {
			void useCurrentLocation({ silent: true, persist: !loaded.orgPostcode });
		}
	});

	$effect(() => {
		const pc = filters.postcode || postcodeQuery.trim();
		const radius = filters.radius ?? settings.defaultRadius;
		if (!pc || data.idle) {
			areaBrief = null;
			areaGap = null;
			areaError = null;
			areaBusy = false;
			return;
		}
		let cancelled = false;
		areaBusy = true;
		areaError = null;
		const qs = new URLSearchParams({
			postcode: pc,
			radius: String(radius)
		});
		void fetch(`/api/area-brief?${qs}`)
			.then(async (res) => {
				const payload = (await res.json()) as {
					brief?: AreaBrief;
					error?: string;
				};
				if (cancelled) return;
				if (!res.ok) {
					areaBrief = null;
					areaGap = null;
					areaError = payload.error || 'Could not load area brief';
					return;
				}
				areaBrief = payload.brief ?? null;
			})
			.catch(() => {
				if (cancelled) return;
				areaBrief = null;
				areaGap = null;
				areaError = 'Could not load area brief';
			})
			.finally(() => {
				if (!cancelled) areaBusy = false;
			});
		return () => {
			cancelled = true;
		};
	});

	$effect(() => {
		areaGap = buildGapInsight(
			areaBrief,
			sortedPeers.map((p) => ({
				tags: p.tags,
				sharedTags: p.sharedTags,
				purpose: p.purpose
			})),
			filters.q ?? ''
		);
	});

	$effect(() => {
		stashAreaNeed(areaNeed);
	});

	function pinWorkspace() {
		const href = `${page.url.pathname}${page.url.search}` || '/';
		if (data.idle || href === '/') {
			workspaceSavedNote = 'Run a search first';
			setTimeout(() => (workspaceSavedNote = null), 1600);
			return;
		}
		const entry = saveWorkspace({
			label: [filters.q, filters.postcode].filter(Boolean).join(' · ') || 'Saved search',
			href,
			selectedPeerIds: selected,
			purpose: filters.q ?? '',
			postcode: filters.postcode ?? '',
			alertEnabled: false
		});
		savedWorkspaces = listWorkspaces();
		workspaceSavedNote = `Saved “${entry.label}”`;
		setTimeout(() => (workspaceSavedNote = null), 1800);
	}

	function deleteWorkspace(id: string) {
		removeWorkspace(id);
		savedWorkspaces = listWorkspaces();
	}

	function prepareFundersHandoff() {
		stashAreaNeed(areaNeed);
	}

	function exportEvidencePack() {
		const packPeers = (comparePeers.length ? comparePeers : sortedPeers).slice(0, 30);
		const pack: EvidencePackInput = {
			title: settings.orgName || data.focus?.name || 'Charity Peer Finder project',
			purpose: filters.q || data.focus?.description || '',
			area: [data.origin?.adminDistrict, filters.postcode].filter(Boolean).join(', '),
			country: data.origin?.country || undefined,
			peers: packPeers.map((p) => {
				const contact = contactRankById.get(p.id);
				return {
					id: p.id,
					name: p.name,
					number: p.number,
					purpose: p.purpose,
					area: p.area,
					postcode: p.postcode,
					income: p.income,
					distanceMiles: p.distanceMiles,
					tags: p.tags,
					score: p.score,
					contactRank: contact?.rank ?? null,
					contactReasons: contact?.reasons ?? []
				};
			}),
			areaBrief,
			gap: areaGap
		};
		const md = buildEvidenceMarkdown(pack);
		const stamp = new Date().toISOString().slice(0, 10);
		downloadText(
			`evidence-pack-${slugForFilename(filters.postcode || 'area') || 'area'}-${stamp}.md`,
			md,
			'text/markdown'
		);
	}

	function exportPartnerPack() {
		try {
			const packPeers = (comparePeers.length ? comparePeers : sortedPeers.slice(0, 10)).slice(
				0,
				12
			);
			openPartnerPackPrint({
				title: settings.orgName || data.focus?.name || 'Partner shortlist',
				purpose: filters.q || data.focus?.description || '',
				postcode: filters.postcode ?? '',
				area: data.origin?.adminDistrict ?? '',
				peers: packPeers.map((p) => {
					const contact = contactRankById.get(p.id);
					return {
						name: p.name,
						number: p.number,
						purpose: p.purpose,
						area: p.area,
						postcode: p.postcode,
						income: p.income,
						distanceMiles: p.distanceMiles,
						website: p.website,
						score: p.score,
						contactRank: contact?.rank ?? null,
						contactReasons: contact?.reasons ?? []
					};
				}),
				sharedTrustees: compareSharedTrustees.map((person) => ({
					name: person.name,
					charities: person.charities
						.filter((c) => selected.includes(c.id) || packPeers.some((p) => p.id === c.id))
						.map((c) => c.name)
				})),
				areaBrief,
				gap: areaGap
			});
			partnerPackNote = 'Partner pack opened';
			setTimeout(() => (partnerPackNote = null), 1600);
		} catch (e) {
			partnerPackNote = (e as Error).message || 'Could not open partner pack';
			setTimeout(() => (partnerPackNote = null), 2400);
		}
	}

	$effect(() => {
		purposeQuery = filters.q ?? '';
		if (filters.postcode) postcodeQuery = filters.postcode;
		sortQuery = (filters.sort as typeof sortQuery) || settings.defaultSort;
		radiusQuery = filters.radius ?? settings.defaultRadius;
		incomeQuery = filters.incomePreset || settings.defaultIncomePreset;
	});

	async function useCurrentLocation(opts?: { silent?: boolean; persist?: boolean }) {
		if (locating) return;
		locating = true;
		locateError = null;
		try {
			const loc = await detectCurrentLocation();
			postcodeQuery = loc.postcode;
			locateLabel = loc.adminDistrict || loc.postcode;
			if (opts?.persist !== false) {
				settings = { ...settings, orgPostcode: loc.postcode };
				saveSettings(settings);
			}
		} catch (e) {
			if (!opts?.silent) {
				locateError = (e as Error).message || 'Could not detect your location';
			}
		} finally {
			locating = false;
		}
	}

	function onDocClick(e: MouseEvent) {
		const t = e.target as HTMLElement | null;
		if (!t?.closest?.('.account-menu')) accountMenuOpen = false;
		if (!t?.closest?.('.purpose-wrap')) {
			purposeSuggestOpen = false;
			purposeHighlight = -1;
		}
	}

	function pickPurposeSuggestion(value: string) {
		purposeQuery = value;
		purposeSuggestOpen = false;
		purposeHighlight = -1;
		applyChip(value);
	}

	function onPurposeKeydown(e: KeyboardEvent) {
		if (!purposeSuggestOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
			purposeSuggestOpen = true;
		}
		if (!purposeSuggestOpen || !purposeSuggestions.length) {
			if (e.key === 'Escape') purposeSuggestOpen = false;
			return;
		}
		if (e.key === 'ArrowDown') {
			e.preventDefault();
			purposeHighlight = (purposeHighlight + 1) % purposeSuggestions.length;
		} else if (e.key === 'ArrowUp') {
			e.preventDefault();
			purposeHighlight =
				purposeHighlight <= 0 ? purposeSuggestions.length - 1 : purposeHighlight - 1;
		} else if (e.key === 'Enter' && purposeHighlight >= 0) {
			e.preventDefault();
			pickPurposeSuggestion(purposeSuggestions[purposeHighlight]!);
		} else if (e.key === 'Escape') {
			purposeSuggestOpen = false;
			purposeHighlight = -1;
		}
	}

	function buildSearchParams(overrides: Record<string, string | null | undefined> = {}) {
		const sp = new URLSearchParams(page.url.searchParams.toString());
		for (const [key, value] of Object.entries(overrides)) {
			if (value == null || value === '') sp.delete(key);
			else sp.set(key, value);
		}
		sp.set('radius', String(settings.defaultRadius));
		sp.set('country', settings.defaultCountry);
		sp.set('sort', settings.defaultSort);
		sp.set('size', settings.defaultIncomePreset || 'any');
		sp.set('limit', String(settings.peerResultLimit));
		if (settings.defaultRegisteredAfter) sp.set('registered', settings.defaultRegisteredAfter);
		else if (!('registered' in overrides)) sp.delete('registered');
		if (settings.requireWebsite) sp.set('website', '1');
		else sp.delete('website');
		if (settings.requireAccounts) sp.set('accounts', '1');
		else sp.delete('accounts');
		if (!settings.excludeSchoolPta) sp.set('schools', '1');
		else sp.delete('schools');
		return sp;
	}

	function applyChip(chip: string) {
		const sp = buildSearchParams({
			q: chip,
			postcode:
				page.url.searchParams.get('postcode') ||
				postcodeQuery.trim() ||
				settings.orgPostcode.trim() ||
				''
		});
		busy = true;
		goto(`/?${sp}`, { invalidateAll: true }).finally(() => (busy = false));
	}

	function searchAsMyCharity() {
		const number = settings.orgNumber.trim();
		if (!number) {
			goto('/settings?tab=organisation');
			return;
		}
		const sp = buildSearchParams({
			number,
			postcode: settings.orgPostcode.trim() || page.url.searchParams.get('postcode') || '',
			q: purposeQuery.trim() || page.url.searchParams.get('q') || ''
		});
		busy = true;
		goto(`/?${sp}`, { invalidateAll: true }).finally(() => (busy = false));
	}

	async function lookupTrustees() {
		const number = trusteeLookup.trim();
		if (!number || trusteeLookupBusy) return;
		trusteeLookupBusy = true;
		trusteeLookupError = null;
		try {
			const country = filters.country ?? settings.defaultCountry;
			const res = await fetch(
				`/api/trustees?number=${encodeURIComponent(number)}&country=${country}`
			);
			const payload = (await res.json()) as {
				board?: typeof lookupBoard;
				error?: string;
			};
			if (!res.ok || !payload.board) throw new Error(payload.error || 'Lookup failed');
			lookupBoard = payload.board;
			selectedBoardId = payload.board.id;
			trusteePick = 'board';
			view = 'trustees';
		} catch (e) {
			trusteeLookupError = (e as Error).message || 'Lookup failed';
		} finally {
			trusteeLookupBusy = false;
		}
	}

	function openTrustee(id: string) {
		if (view === 'trustees' && trusteePick === 'person' && selectedTrusteeId === id) {
			selectedTrusteeId = null;
			trusteePick = 'list';
			return;
		}
		selectedTrusteeId = id;
		trusteePick = 'person';
		view = 'trustees';
	}

	function openBoard(id: string) {
		if (view === 'trustees' && trusteePick === 'board' && selectedBoardId === id) {
			selectedBoardId = null;
			lookupBoard = null;
			trusteePick = 'list';
			return;
		}
		selectedBoardId = id;
		lookupBoard = null;
		trusteePick = 'board';
		view = 'trustees';
	}

	/** Jump from a matched peer’s board insight into the full trustee chart. */
	function openPeerBoard(id: string) {
		const peer = peerById.get(id);
		const inGraph = trusteeGraph.boards.some((b) => b.id === id);
		if (!inGraph && peer) {
			lookupBoard = {
				id: peer.id,
				name: peer.name,
				number: peer.number,
				href: peer.href,
				trustees: peer.trustees ?? []
			};
		} else {
			lookupBoard = null;
		}
		selectedBoardId = id;
		selectedTrusteeId = null;
		trusteePick = 'board';
		trusteeMode = 'charities';
		view = 'trustees';
		queueMicrotask(() =>
			document.getElementById('trustee-chart')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
		);
	}

	/** Open Trustees on the current search/selected charity so it appears immediately. */
	function showTrustees() {
		view = 'trustees';
		if (!currentCharityId) return;
		selectedBoardId = currentCharityId;
		lookupBoard = null;
		trusteePick = 'board';
		trusteeMode = 'charities';
	}

	function selectPeer(id: string) {
		activeId = id;
		view = 'workspace';
		const peer = peers.find((p) => p.id === id);
		const focus = data.focus?.id === id ? data.focus : null;
		const lat = peer?.lat ?? focus?.lat;
		const lng = peer?.lng ?? focus?.lng;
		if (lat != null && lng != null) mapRef?.flyToPoint?.(lat, lng, settings.mapFlyZoom);
		queueMicrotask(() =>
			document
				.getElementById(`peer-${id}`)
				?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
		);
	}

	function toggleCompare(id: string) {
		const limit = settings.compareLimit;
		limitNote = '';
		if (selected.includes(id)) selected = selected.filter((x) => x !== id);
		else if (selected.length < limit) selected = [...selected, id];
		else {
			limitNote = `Your shortlist is full (${limit}). Remove one to add another.`;
			setTimeout(() => (limitNote = ''), 4000);
		}
		brief = null;
		briefError = null;
	}

	async function copyText(value: string, kind: 'link' | 'address' = 'link') {
		if (!value) return;
		try {
			await navigator.clipboard.writeText(value);
			if (kind === 'address') {
				addressCopied = true;
				setTimeout(() => (addressCopied = false), 1600);
			} else {
				copied = true;
				setTimeout(() => (copied = false), 1600);
			}
		} catch {
			/* ignore */
		}
	}

	function siteHref(url: string | null | undefined) {
		if (!url) return null;
		return /^https?:\/\//i.test(url) ? url : `https://${url}`;
	}

	async function generateBrief() {
		if (!comparePeers.length || briefBusy || !settings.aiBriefEnabled) return;
		briefBusy = true;
		briefError = null;
		try {
			const res = await fetch('/api/brief', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					query: filters.q,
					maxPeers: settings.compareLimit,
					requester:
						settings.briefIncludeOrgProfile && (settings.orgName || settings.orgNumber)
							? {
									name: settings.orgName || undefined,
									number: settings.orgNumber || undefined,
									email: settings.orgEmail || undefined,
									postcode: settings.orgPostcode || undefined,
									contactName: settings.contactName || undefined
								}
							: null,
					focus: data.focus
						? {
								id: data.focus.id,
								name: data.focus.name,
								number: data.focus.number,
								purpose: data.focus.description,
								income: data.focus.income,
								distanceMiles: null,
								area: data.focus.area,
								tags: data.focus.tags,
								website: data.focus.website
							}
						: null,
					peers: comparePeers.map((p) => ({
						id: p.id,
						name: p.name,
						number: p.number,
						purpose: p.purpose,
						income: p.income,
						distanceMiles: p.distanceMiles,
						area: p.area,
						tags: p.tags,
						sharedTags: p.sharedTags,
						classifications: p.classifications,
						whoHelps: p.whoHelps,
						score: p.score
					}))
				})
			});
			const payload = (await res.json()) as {
				brief?: typeof brief;
				error?: string;
			};
			if (!res.ok || !payload.brief) {
				throw new Error(payload.error || 'Brief failed');
			}
			brief = payload.brief;
		} catch (e) {
			briefError = (e as Error).message || 'Could not generate brief';
		} finally {
			briefBusy = false;
		}
	}

	function matchPct(value: number, max: number) {
		return Math.round(Math.max(0, Math.min(100, (value / max) * 100)));
	}

	function money(n: number | null | undefined) {
		if (n == null) return '—';
		if (n >= 1_000_000) return `£${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)}m`;
		if (n >= 1_000) return `£${Math.round(n / 1_000)}k`;
		return `£${Math.round(n).toLocaleString('en-GB')}`;
	}

	function exportCsv() {
		const peerRows = [
			[
				'rank',
				'name',
				'charity_number',
				'income_gbp',
				'size_band',
				'distance_miles',
				'area',
				'postcode',
				'purpose',
				'shared_tags',
				'score_purpose',
				'score_size',
				'score_location',
				'score_total',
				'website',
				'profile_url'
			],
			...sortedPeers.map((p, i) => [
				String(i + 1),
				p.name,
				p.number,
				p.income == null ? '' : String(p.income),
				p.sizeBand,
				p.distanceMiles == null ? '' : String(p.distanceMiles),
				p.area ?? '',
				p.postcode ?? '',
				p.purpose,
				(p.sharedTags ?? []).join('; '),
				String(p.score.purpose),
				String(p.score.size),
				String(p.score.location),
				String(p.score.total),
				siteHref(p.website) ?? '',
				p.href
			])
		];
		const metaRows =
			settings.exportIncludeOrgMeta && (settings.orgName || settings.orgNumber)
				? [
						['meta', 'organisation_name', settings.orgName],
						['meta', 'organisation_number', settings.orgNumber],
						['meta', 'contact_name', settings.contactName],
						['meta', 'email', settings.orgEmail],
						['meta', 'phone', settings.orgPhone],
						['meta', 'website', settings.orgWebsite],
						['meta', 'postcode', settings.orgPostcode],
						['meta', 'search_query', filters.q ?? ''],
						['meta', 'exported_at', new Date().toISOString()],
						[]
					]
				: [];
		const rows = [...metaRows, ...peerRows];
		const csv = rows
			.map((r) => r.map((c) => `"${String(c).replaceAll('"', '""')}"`).join(','))
			.join('\r\n');
		const slug =
			slugForFilename(settings.orgName) ||
			slugForFilename(settings.orgPostcode) ||
			slugForFilename(filters.postcode ?? '') ||
			'peers';
		const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' });
		const a = document.createElement('a');
		a.href = URL.createObjectURL(blob);
		a.download = `charity-peer-finder-${slug}.csv`;
		a.click();
		URL.revokeObjectURL(a.href);
	}

	async function copyLink() {
		await copyText(page.url.href, 'link');
	}

	$effect(() => {
		data.elapsedMs;
		busy = false;
	});

	$effect(() => {
		const list = sortedPeers;
		void data.elapsedMs;
		// Don't reset shortlist when location/settings saves rewrite `settings`.
		const preferTop = untrack(() => settings.autoOpenTopMatch);
		activeId = preferTop && list[0] ? list[0].id : null;
		// Default compare shortlist: top N under the active sort
		const limit = untrack(() => settings.compareLimit);
		selected = list.slice(0, limit).map((p) => p.id);
		brief = null;
		briefError = null;
	});
</script>

<svelte:head><title>Charity Peer Finder</title></svelte:head>
<svelte:window onclick={onDocClick} />

<div class="app">
	<header class="top">
		<div class="brand">
			<a
				class="wordmark"
				href="/"
				title="Find similar organisations by purpose, size and location"
				>Charity Peer Finder</a
			>
		</div>
		<div class="top-toolbar">
			<nav class="top-nav" aria-label="Views">
				<button
					type="button"
					class="ghost"
					class:on={view === 'workspace'}
					onclick={() => (view = 'workspace')}>Workspace</button
				>
				<a class="funder-link" href={fundersHref} onclick={prepareFundersHandoff}>Funders</a>
				<button
					type="button"
					class="ghost"
					class:on={view === 'compare'}
					onclick={() => (view = 'compare')}
					>Compare{selected.length ? ` · ${selected.length}` : ''}</button
				>
				<button
					type="button"
					class="ghost"
					class:on={view === 'trustees'}
					onclick={showTrustees}
					>Trustees{trusteeGraph.sharedCount ? ` · ${trusteeGraph.sharedCount}` : ''}</button
				>
				<button
					type="button"
					class="ghost"
					class:on={view === 'about'}
					onclick={() => (view = 'about')}>Sources</button
				>
			</nav>
			<div class="top-actions">
				<button type="button" class="secondary" onclick={pinWorkspace} disabled={data.idle}
					>{workspaceSavedNote ?? 'Save'}</button
				>
				<button type="button" class="secondary" onclick={copyLink} disabled={data.idle}
					>{copied ? 'Copied' : 'Share'}</button
				>
				<button type="button" class="secondary" onclick={exportCsv} disabled={!peers.length}
					>CSV</button
				>
				<button
					type="button"
					class="secondary"
					onclick={exportEvidencePack}
					disabled={data.idle && !areaBrief}
					>Evidence</button
				>
				<button
					type="button"
					class="secondary"
					onclick={exportPartnerPack}
					disabled={!peers.length}
					>{partnerPackNote ?? 'PDF'}</button
				>
				{#if userName}
					<div class="account-menu">
						<button
							type="button"
							class="account-trigger"
							aria-haspopup="menu"
							aria-expanded={accountMenuOpen}
							onclick={(e) => {
								e.stopPropagation();
								accountMenuOpen = !accountMenuOpen;
							}}
						>
							<span class="account-avatar" aria-hidden="true"
								>{(displayLabel ?? userName).slice(0, 1).toUpperCase()}</span
							>
							<span class="account-name">{displayLabel}</span>
							<span class="account-caret" aria-hidden="true">▾</span>
						</button>
						{#if accountMenuOpen}
							<div class="account-dropdown" role="menu">
								<div class="account-dropdown-head">
									<span class="account-avatar lg" aria-hidden="true"
										>{(displayLabel ?? userName).slice(0, 1).toUpperCase()}</span
									>
									<div>
										<strong>{displayLabel}</strong>
										<p class="muted">
											{userName}{#if settings.orgName} · {settings.orgName}{/if}
										</p>
									</div>
								</div>
								<a
									href="/settings"
									role="menuitem"
									class="menu-link"
									onclick={() => (accountMenuOpen = false)}>Settings</a
								>
								<button
									type="button"
									role="menuitem"
									onclick={() => {
										accountMenuOpen = false;
										view = 'about';
									}}>Sources &amp; APIs</button
								>
							</div>
						{/if}
					</div>
				{/if}
			</div>
		</div>
	</header>

	<section class="search-panel" class:expanded={filtersOpen} hidden={view === 'funders'}>
		<form
			class="filter-form compact"
			method="GET"
			action="/"
			onsubmit={() => {
				busy = true;
			}}
		>
			<input type="hidden" name="limit" value={settings.peerResultLimit} />
			{#each placeFormFields as [name, value] (name)}
				<input type="hidden" {name} {value} />
			{/each}
			{#if !filtersOpen}
				<input type="hidden" name="country" value={filters.country ?? settings.defaultCountry} />
				{#if (data.idle ? settings.defaultRegisteredAfter : filters.registeredAfter) }
					<input
						type="hidden"
						name="registered"
						value={data.idle ? settings.defaultRegisteredAfter : filters.registeredAfter}
					/>
				{/if}
				{#if filters.hasWebsite || (data.idle && settings.requireWebsite)}
					<input type="hidden" name="website" value="1" />
				{/if}
				{#if filters.hasAccounts || (data.idle && settings.requireAccounts)}
					<input type="hidden" name="accounts" value="1" />
				{/if}
				{#if data.idle ? !settings.excludeSchoolPta : !filters.excludeSchoolPta}
					<input type="hidden" name="schools" value="1" />
				{/if}
			{/if}

			<div class="filter-bar">
				<input
					class="number-input"
					name="number"
					value={filters.number || (data.idle ? settings.orgNumber : '')}
					placeholder="Charity no."
					aria-label="Charity number"
				/>
				<div class="purpose-wrap">
					<input
						class="purpose-input"
						name="q"
						bind:value={purposeQuery}
						placeholder="Search purpose — e.g. refugees, food poverty"
						aria-label="Purpose search"
						role="combobox"
						aria-autocomplete="list"
						aria-expanded={purposeSuggestOpen && purposeSuggestions.length > 0}
						aria-controls="purpose-suggestions"
						autocomplete="off"
						onfocus={() => {
							purposeSuggestOpen = true;
							purposeHighlight = -1;
						}}
						oninput={() => {
							purposeSuggestOpen = true;
							purposeHighlight = -1;
						}}
						onkeydown={onPurposeKeydown}
					/>
					{#if purposeSuggestOpen && purposeSuggestions.length}
						<ul
							id="purpose-suggestions"
							class="purpose-suggest"
							role="listbox"
							aria-label="Purpose suggestions"
						>
							{#each purposeSuggestions as suggestion, i}
								<li role="option" aria-selected={purposeHighlight === i}>
									<button
										type="button"
										class="purpose-option"
										class:on={purposeHighlight === i}
										onmousedown={(e) => e.preventDefault()}
										onclick={() => pickPurposeSuggestion(suggestion)}
										onmouseenter={() => (purposeHighlight = i)}
									>
										{suggestion}
									</button>
								</li>
							{/each}
						</ul>
					{/if}
				</div>
				<div class="postcode-wrap">
					<input
						class="postcode-input"
						name="postcode"
						bind:value={postcodeQuery}
						placeholder={locating ? 'Detecting…' : 'Postcode'}
						aria-label="Postcode"
					/>
					<button
						type="button"
						class="locate-btn"
						onclick={() => useCurrentLocation({ persist: true })}
						disabled={locating}
						title="Use my current location"
						aria-label="Use my current location"
					>
						{locating ? '…' : 'Near me'}
					</button>
				</div>
				<select class="sort-input" name="sort" aria-label="Sort by" bind:value={sortQuery}>
					<option value="match">Best match</option>
					<option value="contact">Contact first</option>
					<option value="distance">Nearest</option>
					<option value="income">Highest income</option>
				</select>
				<select class="radius-input" name="radius" aria-label="Miles" bind:value={radiusQuery}>
					{#each RADIUS_OPTIONS as r}
						<option value={r}>{r} mi</option>
					{/each}
				</select>
				<select class="income-input" name="size" aria-label="Amount" bind:value={incomeQuery}>
					{#each INCOME_PRESETS as preset}
						<option value={preset.id}>{preset.label}</option>
					{/each}
				</select>
				<button class="accent search-btn" disabled={busy}
					>{busy ? 'Searching…' : 'Search'}</button
				>
				<button
					type="button"
					class="ghost more-btn"
					class:on={filtersOpen}
					onclick={() => (filtersOpen = !filtersOpen)}
					aria-expanded={filtersOpen}
				>
					{filtersOpen ? 'Less' : 'More'}
				</button>
			</div>

			{#if !data.idle || locateLabel || locateError}
				<p class="search-meta muted">
					{#if !data.idle}
						{peers.length} peers
						{#if data.totalCount}· {data.totalCount.toLocaleString('en-GB')} hits{/if}
						{#if data.elapsedMs}· {data.elapsedMs} ms{/if}
						{#if data.origin?.adminDistrict}· {data.origin.adminDistrict}{/if}
						· sorted by {sortQuery === 'distance'
							? 'nearest'
							: sortQuery === 'income'
								? 'highest income'
								: sortQuery === 'contact'
									? 'who to contact first'
									: 'best match'}
					{:else if locateLabel}
						Location · {locateLabel}
					{/if}
					{#if locateError}
						<span class="locate-error"> · {locateError}</span>
					{/if}
				</p>
			{/if}

			{#if filtersOpen}
				<div class="filter-options">
					<label class="field"
						>Register
						<select name="country">
							<option
								value="ew"
								selected={(filters.country ?? settings.defaultCountry) === 'ew'}
								>England &amp; Wales</option
							>
							<option
								value="sc"
								selected={(filters.country ?? settings.defaultCountry) === 'sc'}
								>Scotland</option
							>
							<option
								value="ni"
								selected={(filters.country ?? settings.defaultCountry) === 'ni'}
								>Northern Ireland</option
							>
						</select>
					</label>
					<label class="field"
						>Registered
						<select name="registered">
							{#each REGISTERED_OPTIONS as opt}
								<option
									value={opt.id}
									selected={(data.idle
										? settings.defaultRegisteredAfter
										: String(filters.registeredAfter ?? '')) === opt.id}>{opt.label}</option
								>
							{/each}
						</select>
					</label>
					<label class="website">
						<input
							type="checkbox"
							name="website"
							value="1"
							checked={data.idle ? settings.requireWebsite : filters.hasWebsite}
						/>
						Has website
					</label>
					<label class="website">
						<input
							type="checkbox"
							name="accounts"
							value="1"
							checked={data.idle ? settings.requireAccounts : filters.hasAccounts}
						/>
						Has accounts
					</label>
					<label class="website">
						<input
							type="checkbox"
							name="schools"
							value="1"
							checked={data.idle ? !settings.excludeSchoolPta : !filters.excludeSchoolPta}
						/>
						Include schools / PTA
					</label>
				</div>

				<div class="suggestions">
					<span class="muted">Quick:</span>
					{#each PURPOSE_CHIPS as chip}
						<button type="button" class="suggest" onclick={() => applyChip(chip)}>{chip}</button>
					{/each}
					<button
						type="button"
						class="suggest"
						onclick={searchAsMyCharity}
						title={settings.orgNumber.trim()
							? `Search using ${settings.orgNumber}`
							: 'Set your charity number in Settings → Organisation'}
						>Search as my charity</button
					>
					<a
						class="suggest-link"
						href="/?q=refugees+crisis&number=220949&postcode=E2+7DG&radius=5&size=any&country=ew&sort=match"
						onclick={() => (busy = true)}>Red Cross · E2</a
					>
					<a
						class="suggest-link"
						href="/?q=homelessness&postcode=M1+1AE&radius=10&size=any&country=ew&sort=match"
						onclick={() => (busy = true)}>Homelessness · Manchester</a
					>
				</div>
			{/if}
		</form>
	</section>

	{#if data.searchError && view !== 'funders'}
		<p class="error banner" role="alert">{data.searchError}</p>
	{/if}

	{#if fundersOpened}
		<section class="workspace-funders" hidden={view !== 'funders'} aria-label="Funders">
			<WorkspaceFunders
				href={fundersHref}
				active={view === 'funders'}
				onChangePeers={() => (view = 'workspace')}
				partners={comparePeers.map((p) => ({ name: p.name, purpose: p.purpose ?? '', income: p.income ?? null }))}
			/>
		</section>
	{/if}

	{#snippet fundingNextStep()}
		<aside class="funding-next" aria-label="Find funding for your work">
			<div>
								<h2>See who could support your work</h2>
				<p class="muted">
					Explore funding programmes for {data.focus ? data.focus.name : 'your purpose'}
					{#if fundingPeers.length} and see who has supported similar charities.{:else}.{/if}
				</p>
				{#if fundingPeers.length}
					<p class="funding-selection">
						Using {fundingPeers.length} {comparePeers.length ? 'selected' : 'matching'}
						peer{fundingPeers.length === 1 ? '' : 's'} · {fundingPeers.slice(0, 3).map((p) => p.name).join(' · ')}
						{#if fundingPeers.length > 3} + {fundingPeers.length - 3} more{/if}
					</p>
				{/if}
			</div>
			<button type="button" class="accent" onclick={openFunders}>Explore funders →</button>
		</aside>
	{/snippet}

	{#if view === 'about'}
		<section class="panel about">
			<div class="panel-head">
				<div>
					<h1>How this app works</h1>
					<p class="lede">
						Public UK register data end-to-end: search, score peers, map them, inspect trustees, and
						optionally draft a partnership brief.
					</p>
				</div>
			</div>

			<div class="about-grid sources-grid">
				<article>
					<h2>OpenCharities</h2>
					<p class="muted">
						Primary charity API — no key. Search returns up to 25 hits/page; detail JSON includes
						trustees, income, classifications and location.
					</p>
					<ul class="api-list">
						<li>
							Search:
							<a
								href="https://opencharities.uk/search.json?q=youth&amp;country=ew&amp;status=active&amp;postcode=E2%207DG&amp;radius=10"
								target="_blank"
								rel="noreferrer">/search.json</a
							>
						</li>
						<li>
							Detail:
							<a href="https://opencharities.uk/ew/220949.json" target="_blank" rel="noreferrer"
								>/ew/220949.json</a
							>
						</li>
						<li>Params: <code>q</code>, <code>country</code>, <code>status</code>, <code>postcode</code>, <code>radius</code>, <code>income_min</code>, <code>income_max</code>, <code>has_website</code></li>
						<li>Fields used: name, latest_income, postcode, about, trustees, website, what/who/how, classifications</li>
					</ul>
					<a href="https://opencharities.uk/data" target="_blank" rel="noreferrer">Docs</a>
				</article>
				<article>
					<h2>postcodes.io</h2>
					<p class="muted">Geocodes focus postcode and bulk-resolves peer HQs for the map.</p>
					<ul class="api-list">
						<li><code>GET /postcodes/&#123;postcode&#125;</code></li>
						<li><code>POST /postcodes</code> bulk</li>
					</ul>
					<a href="https://postcodes.io/" target="_blank" rel="noreferrer">postcodes.io</a>
				</article>
				<article>
					<h2>OpenRouter LLM</h2>
					<p class="muted">
						Optional AI briefs on Collaborate via <code>/api/brief</code>. Public register text only
						{data.aiReady ? ' — key configured.' : ' — add OPENROUTER_API_KEY for live AI.'}
					</p>
					<a href="https://openrouter.ai/models" target="_blank" rel="noreferrer">Models</a>
				</article>
				<article>
					<h2>Map tiles</h2>
					<p class="muted">Esri World Street Map (no key). OpenStreetMap fallback if Esri fails.</p>
				</article>
				<article>
					<h2>School / PTA filter</h2>
					<p class="muted">
						Drops PTA, Friends of … School, preschool/nursery school, governors and similar noise
						before peers are shown. Toggle in
						<a href="/settings">Settings</a>
						(<code>schools=1</code> keeps them).
					</p>
				</article>
				<article>
					<h2>Excel workbook</h2>
					<p class="muted">
						Seed peers, sample register rows, field dictionary and exclusion notes:
						<code>data/Charity-Peer-Finder-Data.xlsx</code>
					</p>
				</article>
			</div>

			<section class="flow-block">
				<h2>Request flow</h2>
				<ol class="flow-steps">
					<li>Filters → OpenCharities <code>search.json</code> (+ optional charity detail).</li>
					<li>School/PTA noise filtered; top hits enriched from <code>.json</code> (trustees included).</li>
					<li>postcodes.io places peers on the map; purpose/size/location scores rank the list.</li>
					<li>Trustee graph links people ↔ charities in this result set (many-to-many).</li>
					<li>Collaborate can call OpenRouter for a partnership brief.</li>
				</ol>
				<p class="muted" style="margin-top:0.85rem">
					Workspace defaults, organisation profile and registration live on the
					<a href="/settings">Settings</a> page.
				</p>
			</section>
			{#if place.enabled && aboutSections.length}
				<PlaceAboutSections sections={aboutSections} />
			{/if}
		</section>
	{:else if view === 'trustees'}
		<section class="panel trustees-panel">
			<div class="panel-head trustees-head">
				<div>
					<div class="trustees-title-row">
						<h1>Trustee hierarchy</h1>
						<p class="muted trustees-stats">
							{trusteeGraph.trustees.length} people · {trusteeGraph.boards.length} boards ·
							{trusteeGraph.sharedCount} shared
						</p>
					</div>
				</div>
				<form
					class="trustee-lookup tight"
					onsubmit={(e) => {
						e.preventDefault();
						lookupTrustees();
					}}
				>
					<input
						bind:value={trusteeLookup}
						placeholder="Charity no."
						inputmode="numeric"
						aria-label="Lookup charity number"
					/>
					<button class="accent" disabled={trusteeLookupBusy}>
						{trusteeLookupBusy ? '…' : 'Load'}
					</button>
				</form>
			</div>
			{#if trusteeLookupError}
				<p class="error banner" role="alert">{trusteeLookupError}</p>
			{/if}

			{#if !trusteeGraph.boards.length && !lookupBoard}
				<div class="empty">
					<p>
						Search with a charity number (or select a peer) so the current charity and its board
						appear here.
					</p>
					<button type="button" class="secondary" onclick={() => (view = 'workspace')}
						>Back to workspace</button
					>
				</div>
			{:else}
				<div class="trustee-layout">
					<aside class="trustee-tree-col">
						<div class="trustee-toolbar">
							<label class="names-toggle">
								<input type="checkbox" bind:checked={showTrusteeNames} />
								<span>Show trustee names</span>
							</label>
							<p class="names-note muted">
								Names come from the public register. Shared trustees are matched by name, so two
								different people with the same name can look like one.
							</p>
							<input
								class="trustee-filter"
								bind:value={trusteeQuery}
								placeholder="Filter charity name or number…"
								aria-label="Filter charities"
							/>
						</div>

						{#if trusteeMode === 'people'}
							<ul class="tree">
								{#each filteredTrustees as person}
									<li class="tree-node" class:open={selectedTrusteeId === person.id}>
										<button
											type="button"
											class="tree-parent"
											class:shared={person.charities.length > 1}
											class:on={selectedTrusteeId === person.id && trusteePick === 'person'}
											onclick={() => openTrustee(person.id)}
										>
											<span class="tree-chevron" aria-hidden="true"
												></span
											>
											<span class="tree-title">{person.name}</span>
											{#if person.chairSomewhere}<span class="badge chair">Chair</span>{/if}
											{#if person.charities.length > 1}<span class="badge shared"
													>{person.charities.length} orgs</span
												>{:else}<span class="badge">{person.charities.length}</span>{/if}
										</button>
										{#if selectedTrusteeId === person.id}
											<ul class="tree-children">
												{#each person.charities as charity}
													<li>
														<button
															type="button"
															class="tree-child"
															class:on={selectedBoardId === charity.id &&
																trusteePick === 'board'}
															onclick={() => openBoard(charity.id)}
														>
															<span class="tree-title">{charity.name}</span>
															<span class="muted">#{charity.number}</span>
															{#if charity.id === focusBoardId}
																<span class="badge focus-badge">Current</span>
															{/if}
															{#if charity.chair}<span class="badge chair">Chair here</span>{/if}
														</button>
													</li>
												{/each}
											</ul>
										{/if}
									</li>
								{:else}
									<li class="muted empty-inline">No people match this filter.</li>
								{/each}
							</ul>
						{:else}
							<ul class="tree">
								{#each filteredBoards as board}
									<li class="tree-node" class:open={selectedBoardId === board.id}>
										<button
											type="button"
											class="tree-parent org"
											class:on={selectedBoardId === board.id && trusteePick === 'board'}
											class:focus-org={board.id === focusBoardId}
											onclick={() => openBoard(board.id)}
										>
											<span class="tree-chevron" aria-hidden="true"
												></span
											>
											<span class="tree-title">{board.name}</span>
											{#if board.id === focusBoardId}
												<span class="badge focus-badge">Current</span>
											{:else if board.id === currentCharityId}
												<span class="badge focus-badge">Selected</span>
											{/if}
											<span class="badge">{board.trustees.length}</span>
										</button>
										{#if selectedBoardId === board.id}
											<ul class="tree-children">
												{#each board.trustees as person, i}
													{@const tid = trusteeIdFromName(person.name)}
													{@const node = trusteeGraph.trustees.find((t) => t.id === tid)}
													<li>
														<button
															type="button"
															class="tree-child"
															class:on={selectedTrusteeId === tid && trusteePick === 'person'}
															onclick={() => openTrustee(tid)}
														>
															<span class="tree-title">{trusteeLabel(person.name, i)}</span>
															{#if person.chair}<span class="badge chair">Chair</span>{/if}
															{#if node && node.charities.length > 1}
																<span class="badge shared" title="Matched by name"
																	>+{node.charities.length - 1} other</span
																>
															{/if}
															{#if person.appointment}
																<span class="muted">{person.appointment}</span>
															{/if}
														</button>
													</li>
												{/each}
											</ul>
										{/if}
									</li>
								{:else}
									<li class="muted empty-inline">No charities match this filter.</li>
								{/each}
							</ul>
						{/if}
					</aside>

					<div class="trustee-detail" id="trustee-chart">
						{#if trusteePick === 'person' && selectedTrustee}
							<div class="chart-head">
								<h2>Trustee → charities</h2>
								<p class="muted detail-lede">
									{trusteeLabel(selectedTrustee.name)} links to {selectedTrustee.charities.length} organisation{selectedTrustee
										.charities.length === 1
										? ''
										: 's'} below by name match, which may join different people with the same name. Click a charity card to open its board.
								</p>
							</div>
							<TrusteeChart
								rootKind="person"
								rootTitle={trusteeLabel(selectedTrustee.name)}
								rootSubtitle={`${selectedTrustee.charities.length} linked charities in this search`}
								rootBadges={[
									...(selectedTrustee.chairSomewhere
										? [{ label: 'Chair', kind: 'chair' as const }]
										: []),
									...(selectedTrustee.charities.length > 1
										? [{ label: 'Multi-board', kind: 'shared' as const }]
										: [])
								]}
								activeChildId={selectedBoardId}
								children={selectedTrustee.charities.map((charity) => {
									const peer = peerById.get(charity.id);
									const focus = data.focus?.id === charity.id ? data.focus : null;
									return {
										id: charity.id,
										title: charity.name,
										subtitle: [
											`#${charity.number}`,
											peer?.area ?? focus?.area,
											peer?.income != null
												? money(peer.income)
												: focus?.income != null
													? money(focus.income)
													: null
										]
											.filter(Boolean)
											.join(' · '),
										badges: [
											...(charity.id === focusBoardId
												? [{ label: 'Current', kind: 'shared' as const }]
												: []),
											...(charity.chair
												? [{ label: 'Chair here', kind: 'chair' as const }]
												: [])
										],
										href: charity.href
									};
								})}
								onSelectChild={openBoard}
							/>
						{:else if trusteePick === 'board' && selectedBoard}
							{@const peer = peerById.get(selectedBoard.id)}
							{@const focus =
								data.focus?.id === selectedBoard.id ? data.focus : null}
							<div class="chart-head">
								<h2>Charity → trustees</h2>
								<p class="muted detail-lede">
									Board for {selectedBoard.name}. Click a trustee to see other charities matched to the same name.
								</p>
								{#if peer?.purpose || focus?.description}
									<p class="muted clamp-purpose"
										>{(peer?.purpose ?? focus?.description ?? '').slice(0, 160)}</p
									>
								{/if}
							</div>
							<TrusteeChart
								rootKind="org"
								rootTitle={selectedBoard.name}
								rootSubtitle={[
									`#${selectedBoard.number}`,
									`${selectedBoard.trustees.length} trustees`,
									peer?.area ?? focus?.area,
									peer?.sizeBand
								]
									.filter(Boolean)
									.join(' · ')}
								rootBadges={[
									...(selectedBoard.id === focusBoardId
										? [{ label: 'Current charity', kind: 'shared' as const }]
										: [{ label: 'Board', kind: 'default' as const }])
								]}
								activeChildId={selectedTrusteeId}
								children={selectedBoard.trustees.map((person, i) => {
									const tid = trusteeIdFromName(person.name);
									const node = trusteeGraph.trustees.find((t) => t.id === tid);
									return {
										id: tid,
										title: trusteeLabel(person.name, i),
										subtitle: [
											person.appointment ? `Appointed ${person.appointment}` : null,
											node && node.charities.length > 1
												? `Also on ${node.charities.length - 1} other board${node.charities.length - 1 === 1 ? '' : 's'}`
												: null
										]
											.filter(Boolean)
											.join(' · '),
										badges: [
											...(person.chair ? [{ label: 'Chair', kind: 'chair' as const }] : []),
											...(node && node.charities.length > 1
												? [
														{
															label: `${node.charities.length} orgs`,
															kind: 'shared' as const
														}
													]
												: [])
										]
									};
								})}
								onSelectChild={openTrustee}
							/>
						{:else}
							<div class="chart-head">
								<h2>Pick a charity</h2>
								<p class="muted detail-lede">
									Pick a charity on the left to chart its board. Possible shared trustees, matched
									by name, are listed first.
								</p>
							</div>
							{#if trusteeGraph.sharedCount}
								<div class="overlap-charts">
									{#each filteredTrustees.filter((t) => t.charities.length > 1).slice(0, 3) as person}
										<button
											type="button"
											class="overlap-preview"
											onclick={() => openTrustee(person.id)}
										>
											<span class="muted">Possible shared trustee</span>
											<strong>{trusteeLabel(person.name)}</strong>
											<span class="muted">{person.charities.length} charities</span>
											<span class="mini-branch" aria-hidden="true">
												<span class="mini-root"></span>
												<span class="mini-line"></span>
												<span class="mini-kids">
													{#each person.charities.slice(0, 4) as _}
														<span class="mini-kid"></span>
													{/each}
												</span>
											</span>
										</button>
									{/each}
								</div>
							{:else}
								<p class="shared-callout">
									No multi-board trustees in this set yet. Open any charity from the left to chart
									its full board.
								</p>
							{/if}
						{/if}
					</div>
				</div>
			{/if}
		</section>
	{:else if view === 'compare'}
		<section class="panel compare">
			{@render fundingNextStep()}
			<div class="panel-head">
				<div>
					<h1>Side-by-side peers</h1>
					<p class="muted">
						Select up to {settings.compareLimit} organisations (top {settings.compareLimit} selected by
						default), then generate a partnership brief from public register text.
					</p>
				</div>
				{#if comparePeers.length && settings.aiBriefEnabled}
					<button type="button" class="accent" onclick={generateBrief} disabled={briefBusy}>
						{briefBusy ? 'Writing brief…' : data.aiReady ? 'Generate AI brief' : 'Generate brief'}
					</button>
				{/if}
			</div>
			{#if comparePeers.length === 0}
				<div class="empty">
					<p>No organisations selected yet.</p>
					<button type="button" class="secondary" onclick={() => (view = 'workspace')}
						>Back to workspace</button
					>
				</div>
			{:else}
				{#if compareSharedTrustees.length}
					<div class="shared-trustees alert">
						<p class="kicker">Trustee overlap alert</p>
						<p class="overlap-lead">
							<strong
								>{compareSharedTrustees.length} shared trustee{compareSharedTrustees.length === 1
									? ''
									: 's'}</strong
							>
							across your compare shortlist — useful for partnership intros and conflict checks.
						</p>
						<ul>
							{#each compareSharedTrustees as person}
								<li>
									<button type="button" class="linkish" onclick={() => openTrustee(person.id)}
										>{trusteeLabel(person.name)}</button
									>
									<span class="muted"
										>· {person.charities
											.filter((c) => selected.includes(c.id))
											.map((c) => c.name)
											.join(' · ')}</span
									>
								</li>
							{/each}
						</ul>
					</div>
				{:else if comparePeers.length >= 2}
					<p class="muted overlap-none">
						No shared trustees detected across the current shortlist.
					</p>
				{/if}
				{#if !settings.aiBriefEnabled}
					<p class="brief-hint muted">AI briefs are disabled in Settings.</p>
				{/if}
				{#if briefError}
					<p class="error banner" role="alert">{briefError}</p>
				{/if}
				{#if brief}
					<article class="brief" class:llm={brief.source === 'llm'}>
						<div class="brief-head">
							<span class="muted">{brief.modelNote}</span>
						</div>
						<p class="brief-summary">{brief.summary}</p>
						{#if brief.angles.length}
							<ol class="brief-angles">
								{#each brief.angles as angle}
									<li>{angle}</li>
								{/each}
							</ol>
						{/if}
						{#if brief.caveats.length}
							<ul class="brief-caveats">
								{#each brief.caveats as caveat}
									<li>{caveat}</li>
								{/each}
							</ul>
						{/if}
					</article>
				{:else}
					<p class="brief-hint muted">
						{data.aiReady
							? 'Ready for an AI partnership brief when you are.'
							: 'Works without a key (heuristic). Add OPENROUTER_API_KEY locally for richer AI angles.'}
					</p>
				{/if}

				<section class="complements" aria-labelledby="complements-title">
					<h2 id="complements-title">Complementary services</h2>
					<p class="muted">
						Similarity tells you what charities share. Complementarity shows what you could do
						together. Pairs come from a fixed table of services that work well side by side.
					</p>
					{#if !yourServices.length}
						<p class="muted">
							Search with a purpose or a charity number so we can tell which services you offer.
						</p>
					{:else}
						<p class="your-services">
							<span class="muted">You offer</span>
							{#each yourServices as s}<span class="tag">{SERVICES[s].label}</span>{/each}
						</p>
						<ul class="complement-list">
							{#each comparePeers as peer}
								{@const comps = complementsBetween(
									yourServices,
									detectServices(
										[peer.purpose, ...(peer.sharedTags ?? []), ...(peer.classifications ?? [])].join(' ')
									)
								)}
								{#each comps as c}
									<li>
										<span class="comp-pair"
											>{SERVICES[c.mine].label} <span aria-hidden="true">+</span>
											<strong>{SERVICES[c.theirs].label}</strong></span
										>
										<span class="comp-arrow" aria-hidden="true">→</span>
										<span class="comp-collab">{c.collaboration}</span>
										<span class="muted comp-with">with {peer.name}</span>
									</li>
								{/each}
							{:else}
								<li class="muted">No complementary pairs yet.</li>
							{/each}
						</ul>
					{/if}
				</section>

				<div class="compare-grid" style="--cols: {comparePeers.length}">
					{#each comparePeers as peer}
						{@const pm = partnership(peer)}
						<article class="compare-card">
							<h2>{peer.name}</h2>
							<p class="muted">#{peer.number}</p>
							<section class="pmatch" aria-label="Partnership match with {peer.name}">
								<div class="pmatch-head">
									<span>Partnership match</span>
									<strong class="pmatch-score">{pm.total}<small>/100</small></strong>
								</div>
								<ul class="pmatch-list">
									{#each pm.criteria as c}
										<li>
											<div class="pmatch-row">
												<span class="pmatch-label"
													>{c.label} <small class="muted">{Math.round(c.weight * 100)}%</small></span
												>
												<div class="seg" role="radiogroup" aria-label={c.label}>
													{#each LEVELS as l}
														<button
															type="button"
															role="radio"
															aria-checked={c.value === l.value}
															class:on={c.value === l.value}
															onclick={() => setLevel(peer.id, c.key, l.value)}>{l.label}</button
														>
													{/each}
												</div>
											</div>
											<p class="pmatch-reason muted">{c.reason}</p>
										</li>
									{/each}
								</ul>
								<div class="pmatch-foot">
									<button type="button" class="linkish" onclick={() => resetMatch(peer.id)}
										>Reset</button
									>
									<p class="muted">
										Rule-based estimate, not the chance a partnership will work. Community need is
										illustrative until Place data is connected.
									</p>
								</div>
							</section>
							<table>
								<tbody>
									<tr><th>Income</th><td>{money(peer.income)}</td></tr>
									<tr><th>Size band</th><td>{peer.sizeBand}</td></tr>
									<tr><th>Distance</th><td>{peer.distanceMiles ?? '—'} mi</td></tr>
									<tr><th>Area</th><td>{peer.area ?? peer.postcode ?? '—'}</td></tr>
									<tr><th>Match</th><td>{peer.score.total}</td></tr>
									<tr><th>Purpose fit</th><td>{matchPct(peer.score.purpose, 36)}%</td></tr>
									<tr><th>Size fit</th><td>{matchPct(peer.score.size, 30)}%</td></tr>
									<tr><th>Location fit</th><td>{matchPct(peer.score.location, 30)}%</td></tr>
								</tbody>
							</table>
							<p class="muted purpose">{peer.purpose}</p>
							{#if peer.sharedTags?.length}
								<div class="tags">
									{#each peer.sharedTags.slice(0, 5) as tag}
										<span class="tag accent">{tag}</span>
									{/each}
								</div>
							{/if}
							{#if peer.classifications?.length}
								<div class="tags">
									{#each peer.classifications.slice(0, 4) as c}
										<span class="tag">{c}</span>
									{/each}
								</div>
							{/if}
							<div class="row-actions">
								<button
									type="button"
									class="act act-compare on"
									onclick={() => toggleCompare(peer.id)}>Remove</button
								>
								<a class="act-link" href={peer.href} target="_blank" rel="noreferrer">Profile</a>
								{#if siteHref(peer.website)}
									<a
										class="act-link"
										href={siteHref(peer.website)!}
										target="_blank"
										rel="noreferrer">Website</a
									>
								{/if}
							</div>
						</article>
					{/each}
				</div>
			{/if}
		</section>
	{:else if view === 'workspace' && (!data.idle || place.enabled)}
		<section class="workspace" class:loading={busy} aria-busy={busy}>
			{#if data.focus}
				<article class="focus focus-compact">
					<div class="focus-copy">
						<h1>{data.focus.name}</h1>
						<div class="tags">
							<span class="tag">#{data.focus.number}</span>
							{#if data.focus.income != null}
								<span class="tag">{money(data.focus.income)}</span>
							{/if}
							{#if data.focus.postcode}<span class="tag">{data.focus.postcode}</span>{/if}
							{#each data.focus.tags.slice(0, 3) as tag}
								<span class="tag accent">{tag}</span>
							{/each}
						</div>
					</div>
					<div class="focus-actions">
						<button type="button" class="btn secondary" onclick={showTrustees}
							>Trustees</button
						>
						{#if data.focus.href}
							<a class="btn secondary" href={data.focus.href} target="_blank" rel="noreferrer"
								>Profile</a
							>
						{/if}
					</div>
				</article>
			{/if}

			{#if areaGap && areaGap.severity !== 'low'}
				<div
					class="gap-banner"
					class:high={areaGap.severity === 'high'}
					class:medium={areaGap.severity === 'medium'}
				>
					<strong>{areaGap.headline}</strong>
					<span class="muted">{areaGap.detail}</span>
				</div>
			{/if}

			{#if savedWorkspaces.length}
				<details class="saved-fold workspace-tools">
					<summary>Saved searches ({savedWorkspaces.length})</summary>
					<ul>
						{#each savedWorkspaces.slice(0, 6) as ws}
							<li>
								<a href={ws.href}>{ws.label}</a>
								<button
									type="button"
									class="ghost tiny-btn"
									onclick={() => deleteWorkspace(ws.id)}>Remove</button
								>
							</li>
						{/each}
					</ul>
				</details>
			{/if}

			<div class="split" class:with-place={place.enabled}>
				<div class="map-col">
					<div class="col-head">
						<h2>Map</h2>
						<div class="col-head-tools">
							<p class="muted">
								{data.mapPoints.filter((p) => p.kind === 'peer').length} on map
								{#if selected.length}· {selected.length} shortlisted{/if}
							</p>
							<button
								type="button"
								class="place-toggle"
								role="switch"
								aria-checked={place.enabled}
								title="Show area context: boundaries, needs and local provision"
								onclick={() => (place.enabled = !place.enabled)}
								><i class="place-toggle-dot" aria-hidden="true"></i>Place</button
							>
						</div>
					</div>
					<div class="map-stage">
						<PeerMap
							bind:this={mapRef}
							points={data.mapPoints}
							{activeId}
							hoverId={hoverPeerId}
							preferredBasemap={settings.mapBasemap}
							preferredRegion={settings.defaultMapRegion}
							onSelect={selectPeer}
							placeLayers={place.enabled ? place.visibleLayers : []}
						/>
					</div>

					<aside class="map-dock" aria-label="Selected peer">
						<div class="dock-card inspect-dock">
							{#if mapSpotlight}
								<div class="dock-main">
									<div class="dock-text">
										<p class="kicker"
											>{activePeer
												? 'Selected'
												: data.focus && !activePeer
													? 'Focus charity'
													: 'Top match'}</p
										>
										<strong class="dock-title">{mapSpotlight.name}</strong>
										<p class="muted dock-meta">
											#{mapSpotlight.number}
											{#if mapSpotlight.distanceMiles != null}
												· {mapSpotlight.distanceMiles} mi{/if}
											{#if mapSpotlight.income != null}· {money(mapSpotlight.income)}{/if}
											{#if mapSpotlight.score}· match {mapSpotlight.score.total}{/if}
										</p>
									</div>
									<div class="dock-side">
										{#if spotlightAddress}
											<button
												type="button"
												class="dock-address"
												title="Click to copy address"
												onclick={() => copyText(spotlightAddress, 'address')}
											>
												<span>{spotlightAddress}</span>
												<em>{addressCopied ? 'Copied' : 'Copy'}</em>
											</button>
										{/if}
										<div class="dock-actions">
											{#if spotlightIsPeer}
												<button
													type="button"
													class="act act-compare"
													class:on={selected.includes(mapSpotlight.id)}
													onclick={() => toggleCompare(mapSpotlight.id)}
													>{selected.includes(mapSpotlight.id) ? 'In compare' : 'Compare'}</button
												>
											{/if}
											{#if mapSpotlight.href}
												<a
													class="act-link"
													href={mapSpotlight.href}
													target="_blank"
													rel="noreferrer">Profile</a
												>
											{/if}
										</div>
									</div>
								</div>
								{#if place.enabled && detailSections.length && placeCharity}
									<PlaceDetailSections sections={detailSections} charity={placeCharity} />
								{/if}
							{:else}
								<p class="muted">No peers to inspect yet.</p>
							{/if}
						</div>
					</aside>
				</div>

				<div class="list-col">
					<div class="col-head">
						<div>
							<h2>Matched peers</h2>
							<p class="muted">{data.note}</p>
						</div>
					</div>

					{#if !sortedPeers.length}
						<div class="empty">
							<p>
								{data.idle
									? 'Matched peers appear here after a search.'
									: 'No peers match these filters. Try a wider radius, any income band, or broader purpose words.'}
							</p>
						</div>
					{:else}
						<ul class="peer-list">
							{#each sortedPeers as peer, i}
								{@const contact = contactRankById.get(peer.id)}
								{@const chair = (peer.trustees ?? []).find((t) => t.chair)}
								{@const trusteeCount = peer.trustees?.length ?? 0}
								<li>
									<div
										class="peer"
										class:active={activeId === peer.id}
										class:picked={selected.includes(peer.id)}
										class:overlap={overlapPeerIds.has(peer.id)}
										id="peer-{peer.id}"
									>
										<button
											type="button"
											class="peer-select"
											aria-pressed={activeId === peer.id}
											aria-label={`Show ${peer.name} on map`}
											onclick={() => selectPeer(peer.id)}
										>
											<span class="peer-rank">{String(i + 1).padStart(2, '0')}</span>
											<span class="peer-body">
												<span class="peer-title-row">
													<span class="peer-name">{peer.name}</span>
													<span class="score" title="Match score">{peer.score.total}</span>
												</span>
												<span class="peer-meta-line">
													<span class="tag">{peer.sizeBand}</span>
													{#if peer.distanceMiles != null}
														<span class="tag">{peer.distanceMiles} mi</span>
													{/if}
													{#if peerAddress(peer)}
														<span class="tag address-tag" title={peerAddress(peer)}
															>{peerAddress(peer)}</span
														>
													{/if}
													{#each (peer.sharedTags ?? []).slice(0, 2) as tag}
														<span class="tag accent">{tag}</span>
													{/each}
													{#if overlapPeerIds.has(peer.id)}
														<span class="overlap-badge">Shared trustee</span>
													{/if}
												</span>
											</span>
										</button>
										<span class="peer-insights" aria-label="Partnership signals">
											{#if peer.income != null}
												<span class="insight">
													<span class="insight-label">Income</span>
													<strong>{money(peer.income)}</strong>
													{#if data.focus?.income != null}
														<em
															>{peer.income >= data.focus.income ? '+' : ''}{Math.round(
																((peer.income - data.focus.income) /
																	Math.max(data.focus.income, 1)) *
																	100
															)}% vs yours</em
														>
													{/if}
												</span>
											{/if}
											{#if contact}
												<span class="insight" title={contact.reasons.join(' · ')}>
													<span class="insight-label">Contact</span>
													<strong>#{contact.rank}</strong>
													<em
														>{contact.reasons.slice(0, 2).join(' · ') || 'Worth a hello'}</em
													>
												</span>
											{/if}
											{#if trusteeCount}
												<button
													type="button"
													class="insight insight-board"
													title="Open trustee chart with all {trusteeCount} names"
													onclick={() => openPeerBoard(peer.id)}
												>
													<span class="insight-label">Board</span>
													<strong>{trusteeCount} trustees</strong>
													<em>{chair ? `Chair ${chair.name}` : 'View full chart'}</em>
												</button>
											{:else if siteHref(peer.website)}
												<span class="insight">
													<span class="insight-label">Reach</span>
													<strong>Website live</strong>
													<em>Public contact path</em>
												</span>
											{/if}
										</span>
										<div class="row-actions">
											{#if peerAddress(peer)}
												<button
													type="button"
													class="act act-address"
													title={peerAddress(peer)}
													onclick={() => copyText(peerAddress(peer), 'address')}
													>Copy address</button
												>
											{/if}
											<button
												type="button"
												class="act act-compare"
												class:on={selected.includes(peer.id)}
												onclick={() => toggleCompare(peer.id)}
											>
												{selected.includes(peer.id) ? 'In compare' : 'Compare'}
											</button>
											<a class="act-link" href={peer.href} target="_blank" rel="noreferrer"
												>Profile</a
											>
											{#if siteHref(peer.website)}
												<a
													class="act-link"
													href={siteHref(peer.website)!}
													target="_blank"
													rel="noreferrer">Web</a
												>
											{/if}
										</div>
									</div>
								</li>
							{/each}
						</ul>
					{/if}
				</div>

				{#if place.enabled}
					<div class="place-col">
						<PlacePanel />
					</div>
				{/if}
			</div>

			<details class="area-fold" open={Boolean(areaBrief) || areaBusy || Boolean(areaError)}>
				<summary>
					Area brief
					{#if areaBrief}
						· {areaBrief.centre.adminDistrict ?? areaBrief.postcode}
						{#if areaBrief.need.imdDecile != null}
							· IMD {areaBrief.need.imdDecile}{/if}
					{:else if areaBusy}
						· loading…
					{:else if areaError}
						· unavailable
					{/if}
				</summary>
				<AreaBriefPanel brief={areaBrief} gap={areaGap} busy={areaBusy} error={areaError} />
			</details>
		</section>
	{:else if view === 'workspace'}
		<section class="start" aria-labelledby="start-title">
			<div class="start-intro">
				<h2 id="start-title">Find charities like yours</h2>
				<p class="muted">
					Describe what a charity does and where it works. You get similar organisations ranked by
					purpose, size and distance, on a map, ready to shortlist as possible partners.
				</p>
			</div>
			<ol class="start-steps">
				<li><span class="step-n">1</span><div><strong>Search</strong><span class="muted">Purpose in plain words, plus a postcode or charity number.</span></div></li>
				<li><span class="step-n">2</span><div><strong>Scan the matches</strong><span class="muted">Each peer shows how well purpose, size and location fit.</span></div></li>
				<li><span class="step-n">3</span><div><strong>Collaborate</strong><span class="muted">Shortlist peers, see how well each could partner with you and which services complement yours.</span></div></li>
			</ol>
			<div class="start-examples">
				<p class="muted">Try an example</p>
				<div class="example-row">
					<a class="example" onclick={() => (busy = true)} href="?q=food+poverty&postcode=E1+6AN">Food poverty · Whitechapel</a>
					<a class="example" onclick={() => (busy = true)} href="?q=refugees&postcode=N7+8DB">Refugee support · Islington</a>
					<a class="example" onclick={() => (busy = true)} href="?q=youth+mental+health&postcode=SE5+8AF">Youth mental health · Camberwell</a>
					<a class="example" onclick={() => (busy = true)} href="?q=older+people+loneliness&postcode=W12+7RJ">Loneliness in later life · Shepherd's Bush</a>
				</div>
			</div>
		</section>
	{/if}

	{#if limitNote}
		<p class="limit-note" role="status">{limitNote}</p>
	{/if}

	<footer class="foot">
		<p>
			Public register data via
			<a href="https://opencharities.uk/data" target="_blank" rel="noreferrer">OpenCharities</a>
			· map geocodes via postcodes.io · trustee names hidden unless you choose to show them
		</p>
	</footer>
</div>

<style>
	.app {
		min-height: 100vh;
		display: grid;
		grid-template-rows: auto auto 1fr auto;
		width: min(1760px, calc(100% - 1rem));
		margin: 0 auto;
		padding: 0.35rem 0 0.45rem;
		gap: 0.35rem;
	}

	.top {
		position: sticky;
		top: 0.25rem;
		z-index: 5000;
		display: flex;
		flex-wrap: nowrap;
		align-items: center;
		justify-content: flex-start;
		gap: 0.55rem 0.75rem;
		padding: 0.35rem 0.55rem;
		background: linear-gradient(135deg, #f7fcfa 0%, #eaf7f2 55%, #f3faf7 100%);
		border: 1px solid var(--line);
		border-radius: var(--radius);
		box-shadow: var(--shadow);
		animation: fade-up 420ms var(--ease) both;
	}

	.brand {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		min-width: 0;
		flex: none;
	}

	.wordmark {
		font-size: 1.05rem;
		text-decoration: none;
		color: var(--ink);
		white-space: nowrap;
	}

	.top-toolbar {
		display: flex;
		flex: 1;
		align-items: center;
		justify-content: space-between;
		gap: 0.4rem 0.65rem;
		min-width: 0;
		flex-wrap: wrap;
	}

	.top-nav {
		display: flex;
		flex-wrap: nowrap;
		gap: 0.08rem;
		padding: 0.1rem;
		background: rgba(15, 47, 44, 0.04);
		border-radius: var(--radius);
		border: 1px solid var(--line);
	}

	.top-nav .ghost {
		padding: 0.28rem 0.55rem;
		font-size: 0.78rem;
	}

	.funder-link {
		padding: 0.28rem 0.55rem;
		border: 1px solid transparent;
		border-radius: var(--radius);
		font-size: 0.78rem;
		font-weight: 500;
		color: var(--ink-soft);
		text-decoration: none;
		white-space: nowrap;
	}
	.funder-link:hover {
		background: rgba(15, 47, 44, 0.05);
		color: var(--ink);
	}

	.top-nav .ghost.on {
		background: var(--surface-strong);
		color: var(--ink);
		border: 1px solid var(--line-strong);
		box-shadow: 0 1px 2px rgba(15, 47, 44, 0.06);
	[hidden] { display: none !important; }
	.workspace-funders { padding: 0 0.5rem; }
	.funding-next {
		display: flex;
		align-items: center;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: 1rem;
		padding: 0.85rem 1.1rem;
		border: 1px solid var(--accent-line);
		border-radius: var(--radius-lg);
		background: var(--accent-soft);
	}
	.funding-next > div { flex: 1 1 320px; }
	.funding-next h2 { margin: 0 0 0.25rem; font-size: 1.15rem; }
	.funding-next p { margin: 0; }
	.funding-next .funding-selection { margin-top: 0.6rem; font-size: 0.75rem; color: var(--accent-ink); }
	.compare > .funding-next { margin-bottom: 1rem; }

	}

	.top-actions {
		display: flex;
		align-items: center;
		gap: 0.28rem;
		margin-left: auto;
		flex-wrap: nowrap;
	}

	.top-actions .secondary {
		padding: 0.28rem 0.5rem;
		font-size: 0.74rem;
		white-space: nowrap;
	}

	.account-menu {
		position: relative;
		z-index: 5100;
		margin-left: 0.1rem;
	}

	.account-trigger {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		padding: 0.12rem 0.4rem 0.12rem 0.18rem;
		border: 1px solid var(--line-strong);
		border-radius: 999px;
		background: #fff;
		color: var(--ink);
		font: inherit;
		font-size: 0.76rem;
		font-weight: 700;
		cursor: pointer;
	}

	.account-trigger:hover,
	.account-trigger[aria-expanded='true'] {
		border-color: var(--line-strong);
		background: #f7faf9;
		box-shadow: 0 0 0 3px rgba(15, 47, 44, 0.06);
	}

	.account-avatar {
		display: grid;
		place-items: center;
		width: 1.35rem;
		height: 1.35rem;
		border-radius: 999px;
		background: var(--accent);
		color: #fff;
		font-size: 0.68rem;
		font-weight: 700;
	}

	.account-avatar.lg {
		width: 2.1rem;
		height: 2.1rem;
		font-size: 0.9rem;
	}

	.account-caret {
		color: var(--mute);
		font-size: 0.7rem;
	}

	.account-dropdown {
		position: absolute;
		right: 0;
		top: calc(100% + 0.4rem);
		width: min(16.5rem, calc(100vw - 2rem));
		padding: 0.35rem;
		border: 1px solid var(--line);
		border-radius: var(--radius-lg);
		background: #fff;
		box-shadow: 0 16px 40px rgba(24, 24, 27, 0.18);
		z-index: 5200;
		animation: fade-up 180ms var(--ease) both;
	}

	.account-dropdown-head {
		display: flex;
		gap: 0.55rem;
		align-items: center;
		padding: 0.55rem 0.55rem 0.65rem;
		border-bottom: 1px solid var(--line);
		margin-bottom: 0.25rem;
	}

	.account-dropdown-head strong {
		display: block;
		font-size: 0.92rem;
	}

	.account-dropdown-head .muted {
		margin: 0.1rem 0 0;
		font-size: 0.75rem;
	}

	.account-dropdown .menu-link {
		width: 100%;
		display: block;
		text-align: left;
		border: 0;
		background: transparent;
		padding: 0.55rem 0.65rem;
		border-radius: var(--radius);
		font: inherit;
		font-size: 0.86rem;
		font-weight: 600;
		color: var(--ink-soft);
		cursor: pointer;
		text-decoration: none;
		box-sizing: border-box;
	}

	.account-dropdown .menu-link:hover {
		background: #f3f7f6;
		color: var(--ink);
	}

	.search-panel {
		position: sticky;
		top: 3.15rem;
		z-index: 4000;
		overflow: visible;
		background: #fff;
		border: 1px solid var(--line);
		border-radius: var(--radius);
		padding: 0.35rem 0.5rem;
		box-shadow: var(--shadow);
		animation: fade-up 480ms var(--ease) both;
	}

	.search-panel.expanded {
		padding-bottom: 0.5rem;
		overflow: visible;
	}

	.filter-form.compact,
	.filter-bar,
	.filter-options,
	.suggestions {
		overflow: visible;
	}

	.kicker {
		margin: 0;
		font-size: 0.68rem;
		font-weight: 700;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--accent-ink);
	}

	.filter-form.compact {
		display: grid;
		gap: 0.28rem;
		margin: 0;
	}

	.filter-bar {
		display: grid;
		grid-template-columns:
			5.4rem
			minmax(8rem, 1.5fr)
			minmax(7rem, 9rem)
			minmax(6.2rem, 7.2rem)
			auto
			minmax(5.8rem, 7rem)
			auto
			auto;
		gap: 0.3rem;
		align-items: center;
	}

	.postcode-wrap {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		gap: 0.2rem;
		min-width: 0;
		align-items: center;
	}

	.locate-btn {
		appearance: none;
		border: 1px solid var(--line-strong);
		background: #fff;
		color: var(--accent-ink);
		border-radius: var(--radius);
		padding: 0.28rem 0.4rem;
		font: inherit;
		font-size: 0.68rem;
		font-weight: 700;
		white-space: nowrap;
		cursor: pointer;
	}

	.locate-btn:hover:not(:disabled) {
		background: #f3f7f6;
		border-color: var(--line-strong);
	}

	.locate-error {
		color: var(--danger);
		font-weight: 600;
	}

	.purpose-wrap {
		position: relative;
		z-index: 4100;
		min-width: 0;
		overflow: visible;
	}

	.purpose-input,
	.number-input,
	.postcode-input,
	.radius-input,
	.income-input {
		margin: 0;
		padding: 0.32rem 0.45rem;
		font-size: 0.8rem;
	}

	.postcode-wrap .postcode-input {
		width: 100%;
		min-width: 0;
	}

	.purpose-wrap .purpose-input {
		width: 100%;
	}

	.purpose-suggest {
		position: absolute;
		left: 0;
		right: 0;
		top: calc(100% + 0.28rem);
		z-index: 4200;
		margin: 0;
		padding: 0.3rem;
		list-style: none;
		border: 1px solid var(--line);
		border-radius: var(--radius);
		background: #fff;
		box-shadow: 0 16px 36px rgba(24, 24, 27, 0.18);
		max-height: 16rem;
		overflow: auto;
	}

	.filter-bar select,
	.filter-options select {
		position: relative;
		z-index: 1;
	}

	.purpose-option {
		width: 100%;
		display: block;
		text-align: left;
		border: 0;
		background: transparent;
		border-radius: 0.4rem;
		padding: 0.5rem 0.6rem;
		font: inherit;
		font-size: 0.86rem;
		font-weight: 600;
		color: var(--ink-soft);
		cursor: pointer;
	}

	.purpose-option:hover,
	.purpose-option.on {
		background: #f3f7f6;
		color: var(--ink);
	}

	.filter-bar .radius-input,
	.filter-bar .income-input,
	.filter-bar .sort-input {
		width: auto;
		min-width: 0;
		max-width: 100%;
		appearance: none;
		-webkit-appearance: none;
		padding: 0.32rem 1.4rem 0.32rem 0.45rem;
		font-size: 0.78rem;
		background-color: var(--surface-strong);
		background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8' viewBox='0 0 12 8'%3E%3Cpath fill='%235b736e' d='M1.1 1.2 6 6.1l4.9-4.9 1.1 1.1L6 8.3.0 2.3z'/%3E%3C/svg%3E");
		background-repeat: no-repeat;
		background-position: right 0.4rem center;
		background-size: 0.6rem;
	}

	.filter-bar .radius-input {
		min-width: 4rem;
	}

	.filter-bar .sort-input {
		min-width: 5.8rem;
	}

	.search-meta {
		margin: 0;
		font-size: 0.72rem;
		line-height: 1.25;
	}

	.filter-options {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		gap: 0.45rem 0.5rem;
		align-items: end;
		padding: 0.55rem 0.6rem;
		border: 1px solid var(--line);
		border-radius: var(--radius);
		background: rgba(255, 255, 255, 0.55);
	}

	.search-btn {
		min-width: 4.4rem;
		padding: 0.32rem 0.7rem;
		font-size: 0.8rem;
	}

	.more-btn {
		padding: 0.28rem 0.5rem;
		font-size: 0.74rem;
	}

	.more-btn.on {
		background: var(--accent-soft);
		color: var(--accent-ink);
	}


	.website {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		font-size: 0.84rem;
		font-weight: 600;
		color: var(--ink-soft);
		padding-bottom: 0.45rem;
		white-space: nowrap;
	}

	.website input {
		width: auto;
		accent-color: var(--accent);
	}

	.suggestions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.3rem;
		margin: 0;
		padding-top: 0.35rem;
		border-top: 1px solid var(--line);
	}

	.suggest,
	.suggest-link {
		appearance: none;
		border: 1px solid var(--line);
		background: var(--surface-strong);
		color: var(--ink-soft);
		font: inherit;
		font-size: 0.78rem;
		font-weight: 600;
		padding: 0.28rem 0.55rem;
		border-radius: 0.35rem;
		cursor: pointer;
		text-decoration: none;
	}

	.suggest:hover,
	.suggest-link:hover {
		border-color: var(--line-strong);
		color: var(--ink);
		background: #f3f7f6;
	}

	.banner {
		margin: 0;
		padding: 0.7rem 0.9rem;
		border-radius: var(--radius);
		background: #fef2f2;
		border: 1px solid #fecaca;
	}

	.panel,
	.workspace {
		animation: fade-up 500ms var(--ease) both;
	}

	.lede {
		margin: 0;
		color: var(--ink-soft);
		max-width: 42rem;
		font-size: 1.02rem;
	}

	.focus {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: 0.85rem 1rem;
		padding: 1rem 1.1rem;
		margin-bottom: 0.85rem;
		background: var(--focus-soft);
		border: 1px solid var(--highlight-line);
		border-radius: var(--radius-lg);
	}

	.focus.focus-compact {
		gap: 0.45rem 0.75rem;
		padding: 0.45rem 0.7rem;
		margin-bottom: 0.45rem;
		align-items: center;
	}

	.focus h1 {
		font-size: 1.35rem;
		margin: 0.2rem 0 0.4rem;
	}

	.focus.focus-compact h1 {
		font-size: 1.05rem;
		margin: 0.05rem 0 0.2rem;
	}

	.focus.focus-compact .tags {
		margin-top: 0.15rem;
	}

	.workspace-tools {
		margin-bottom: 0.3rem;
	}

	.saved-fold {
		font-size: 0.78rem;
	}

	.saved-fold summary {
		cursor: pointer;
		font-weight: 700;
		color: var(--ink-soft);
	}

	.saved-fold ul {
		list-style: none;
		margin: 0.35rem 0 0;
		padding: 0;
		display: grid;
		gap: 0.25rem;
	}

	.area-fold {
		margin-top: 0.55rem;
		border: 1px solid var(--line);
		border-radius: var(--radius-lg);
		background: linear-gradient(180deg, #f7fcfa 0%, #eef8f4 100%);
		padding: 0.55rem 0.7rem 0.65rem;
		min-width: 0;
		box-shadow: var(--shadow);
	}

	.area-fold summary {
		cursor: pointer;
		font-size: 0.86rem;
		font-weight: 700;
		color: var(--ink);
		list-style: none;
		display: flex;
		align-items: center;
		gap: 0.35rem;
	}

	.area-fold summary::before {
		content: '▸';
		color: var(--mute);
		font-size: 0.75rem;
	}

	.area-fold[open] summary::before {
		content: '▾';
	}

	.area-fold summary::-webkit-details-marker {
		display: none;
	}

	.area-fold[open] summary {
		margin-bottom: 0.45rem;
		padding-bottom: 0.4rem;
		border-bottom: 1px solid var(--line);
	}

	.area-fold :global(.area-brief) {
		margin-top: 0;
		border: 0;
		padding: 0.15rem 0 0;
		background: transparent;
		box-shadow: none;
	}

	.area-fold :global(.area-head) {
		display: none;
	}

	.clamp {
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
		margin: 0;
		max-width: 56rem;
	}

	.tags {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem;
		margin-top: 0.28rem;
	}

	.address-tag {
		max-width: 14rem;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.address-tag.copyable {
		appearance: none;
		font: inherit;
		cursor: pointer;
		border: 1px dashed #94a3b8;
		background: #f8fafc;
	}

	.address-tag.copyable:hover {
		border-color: var(--accent);
		background: #ecfeff;
	}

	.peer-meta-line {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.22rem;
		margin-top: 0.22rem;
	}

	.peer-insights {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 0.22rem;
		margin-top: 0.3rem;
	}

	.insight {
		display: grid;
		gap: 0.08rem;
		min-width: 0;
		padding: 0.22rem 0.32rem;
		border: 1px solid var(--line);
		border-radius: 0.35rem;
		background: #f8fafc;
	}

	.insight-label {
		font-size: 0.58rem;
		font-weight: 700;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		color: var(--mute);
	}

	.insight strong {
		font-size: 0.74rem;
		font-weight: 750;
		color: var(--ink);
		line-height: 1.2;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.insight em {
		font-style: normal;
		font-size: 0.64rem;
		font-weight: 600;
		color: var(--ink-soft);
		line-height: 1.25;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	button.insight {
		appearance: none;
		font: inherit;
		text-align: left;
		cursor: pointer;
		width: 100%;
	}

	.insight-board {
		border-color: #99f6e4;
		background: #f0fdfa;
	}

	.insight-board:hover,
	.insight-board:hover:not(:disabled),
	.insight-board:focus-visible {
		border-color: #2dd4bf;
		background: #ccfbf1;
		color: inherit;
		outline: none;
		transform: none;
		box-shadow: none;
	}

	.insight-board strong {
		color: #115e59;
	}

	.split {
		position: relative;
		z-index: 0;
		display: grid;
		grid-template-columns: minmax(360px, 0.95fr) minmax(440px, 1.2fr);
		gap: 0.65rem;
		align-items: stretch;
		min-height: calc(100vh - 8.5rem);
		height: calc(100vh - 8.5rem);
	}

	.map-col,
	.list-col {
		background: var(--surface);
		border: 1px solid var(--line);
		border-radius: var(--radius-lg);
		padding: 0.55rem 0.6rem;
		box-shadow: var(--shadow);
		min-width: 0;
		min-height: 0;
	}

	.map-col {
		display: grid;
		grid-template-rows: auto minmax(0, 1fr) auto;
		gap: 0.4rem;
		background: linear-gradient(180deg, #f5fbf9 0%, #eaf6f2 100%);
		overflow: hidden;
	}

	.map-stage {
		min-height: 280px;
		height: auto;
		max-height: none;
		display: flex;
		flex-direction: column;
		min-width: 0;
	}

	.map-stage :global(.peer-map-wrap) {
		flex: 1;
		height: 100%;
		min-height: 0;
	}

	.map-stage :global(.peer-map-frame) {
		min-height: 0;
	}

	.map-dock {
		display: grid;
		gap: 0.5rem;
	}

	.dock-card {
		padding: 0.45rem 0.55rem;
		border: 1px solid var(--line);
		border-radius: var(--radius);
		background: var(--surface);
		min-width: 0;
	}

	.dock-card.inspect-dock {
		background: var(--surface);
		border-color: var(--line);
	}

	.dock-main {
		display: grid;
		grid-template-columns: minmax(0, 1.1fr) minmax(0, 0.9fr);
		gap: 0.45rem 0.65rem;
		align-items: start;
	}

	.dock-title {
		display: block;
		font-family: 'Newsreader', Georgia, serif;
		font-size: 0.95rem;
		margin: 0.05rem 0 0.12rem;
		line-height: 1.2;
	}

	.dock-meta {
		margin: 0;
		font-size: 0.74rem;
	}

	.dock-side {
		display: grid;
		gap: 0.3rem;
		min-width: 0;
	}

	.dock-address {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.45rem;
		width: 100%;
		margin: 0;
		padding: 0.28rem 0.4rem;
		border: 1px dashed #94a3b8;
		border-radius: 0.35rem;
		background: #f8fafc;
		color: var(--ink);
		font: inherit;
		font-size: 0.76rem;
		font-weight: 600;
		text-align: left;
		cursor: pointer;
	}

	.dock-address span {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.dock-address em {
		flex: none;
		font-style: normal;
		font-size: 0.64rem;
		font-weight: 750;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		color: var(--ink-soft);
	}

	.dock-address:hover,
	.dock-address:focus-visible {
		border-color: var(--accent);
		background: #ecfeff;
		outline: none;
	}

	.dock-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.3rem;
		margin-top: 0;
		align-items: center;
	}

	.list-col {
		background: linear-gradient(180deg, #f8fcfa 0%, #eef7f3 100%);
		max-height: none;
		height: 100%;
		overflow: auto;
		display: flex;
		flex-direction: column;
	}

	.col-head {
		display: flex;
		justify-content: space-between;
		gap: 0.75rem;
		margin-bottom: 0.35rem;
		flex: none;
	}

	.col-head h2 {
		font-size: 1rem;
	}

	.col-head .muted {
		margin: 0.1rem 0 0;
		font-size: 0.78rem;
	}

	/* Place (only visible parts: the toggle, and the panel column while Place is on) */
	.col-head-tools {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: flex-end;
		gap: 0.35rem 0.6rem;
	}

	.place-toggle {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		padding: 0.28rem 0.65rem 0.28rem 0.5rem;
		border-radius: 999px;
		border: 1px solid var(--line-strong);
		background: var(--surface-strong);
		color: var(--ink-soft);
		font-size: 0.76rem;
		font-weight: 650;
	}

	.place-toggle:hover:not(:disabled) {
		background: var(--accent-soft);
		color: var(--accent-ink);
		border-color: #99f6e4;
	}

	.place-toggle[aria-checked='true'] {
		background: var(--accent-soft);
		color: var(--accent-ink);
		border-color: #5eead4;
	}

	.place-toggle-dot {
		width: 0.5rem;
		height: 0.5rem;
		border-radius: 999px;
		background: var(--line-strong);
		transition: background 140ms var(--ease);
	}

	.place-toggle[aria-checked='true'] .place-toggle-dot {
		background: var(--accent);
	}

	.place-col {
		background: linear-gradient(180deg, #f8fcfa 0%, #eef7f3 100%);
		border: 1px solid var(--line);
		border-radius: var(--radius-lg);
		padding: 0.85rem;
		box-shadow: var(--shadow);
		min-width: 0;
	}

	/* Medium screens: Place sits under the peers list, the map spans both rows. The list stops
	   being sticky so it cannot slide over the panel (it keeps its own scroll). */
	.split.with-place .map-col {
		grid-row: span 2;
	}

	.split.with-place .list-col {
		position: static;
	}

	.split.with-place .place-col {
		grid-column: 2;
	}

	/* Wide screens: three columns, map | peers | Place. */
	@media (min-width: 1400px) {
		.split.with-place {
			grid-template-columns: minmax(0, 1.05fr) minmax(0, 0.85fr) minmax(0, 0.8fr);
		}

		.split.with-place .map-col {
			grid-row: auto;
		}

		.split.with-place .list-col {
			position: sticky;
		}

		.split.with-place .place-col {
			grid-column: auto;
			position: sticky;
			top: 0.65rem;
			max-height: calc(100vh - 7.5rem);
			overflow: auto;
		}
	}

	/* Small screens: one column, Place right after the map it controls. */
	@media (max-width: 980px) {
		.split.with-place .map-col {
			grid-row: auto;
		}

		.split.with-place .place-col {
			grid-column: auto;
			order: 1;
		}

		.split.with-place .list-col {
			order: 2;
		}
	}

	.peer-list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 0.28rem;
		flex: 1;
		min-height: 0;
	}

	.peer {
		padding: 0.38rem 0.45rem 0.4rem 0.48rem;
		border: 1px solid var(--line);
		border-radius: 0.55rem;
		background: #fff;
		box-shadow: none;
		transition:
			border-color 140ms var(--ease),
			background 140ms var(--ease),
			box-shadow 140ms var(--ease);
	}

	.peer:hover {
		border-color: #c9d2cf;
		background: #f6f7f7;
		box-shadow: 0 4px 14px rgba(15, 47, 44, 0.05);
	}

	.peer.active {
		border-color: #c9d2cf;
		background: #f3f4f4;
		box-shadow:
			inset 3px 0 0 var(--accent),
			0 1px 2px rgba(15, 47, 44, 0.04);
	}

	.peer.picked {
		border-color: #e8c48a;
		background: #fffcf5;
		box-shadow: inset 3px 0 0 #c2410c;
	}

	.peer.active.picked {
		border-color: #c9d2cf;
		background: #f3f4f4;
		box-shadow:
			inset 3px 0 0 var(--accent),
			0 1px 2px rgba(15, 47, 44, 0.04);
	}

	.peer.overlap:not(.active):not(.picked) {
		box-shadow: inset 3px 0 0 #b45309;
	}

	.overlap-badge {
		display: inline-flex;
		margin-top: 0;
		padding: 0.08rem 0.32rem;
		border-radius: 999px;
		background: #ffedd5;
		color: #9a3412;
		font-size: 0.6rem;
		font-weight: 700;
		width: fit-content;
	}

	.contact-badge {
		display: inline-flex;
		flex-wrap: nowrap;
		gap: 0.2rem;
		margin-top: 0;
		padding: 0.08rem 0.32rem;
		border-radius: 999px;
		background: #eef3f2;
		border: 1px solid var(--line);
		color: var(--ink-soft);
		font-size: 0.6rem;
		font-weight: 700;
		width: fit-content;
		max-width: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.contact-badge.top {
		background: #f3f7f6;
		border-color: #c5d9d4;
		color: var(--accent-ink);
	}

	.gap-banner {
		display: grid;
		gap: 0.2rem;
		margin: 0 0 0.75rem;
		padding: 0.7rem 0.85rem;
		border-radius: 0.7rem;
		border: 1px solid #fed7aa;
		background: #fff7ed;
	}

	.gap-banner.high {
		border-color: #fecaca;
		background: #fef2f2;
	}

	.gap-banner.medium {
		border-color: #fde68a;
		background: #fffbeb;
	}

	.saved-row {
		margin: 0 0 0.75rem;
		padding: 0.65rem 0.75rem;
		border: 1px solid var(--line);
		border-radius: 0.7rem;
		background: #fff;
	}

	.saved-row ul {
		list-style: none;
		margin: 0.35rem 0 0;
		padding: 0;
		display: flex;
		flex-wrap: wrap;
		gap: 0.45rem;
	}

	.saved-row li {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		padding: 0.25rem 0.45rem;
		border-radius: 999px;
		background: #f3f7f6;
		border: 1px solid var(--line);
		font-size: 0.8rem;
	}

	.saved-row a {
		color: var(--accent-ink);
		font-weight: 650;
		text-decoration: none;
	}

	.tiny-btn {
		font-size: 0.7rem !important;
		padding: 0.1rem 0.35rem !important;
	}

	.shared-trustees.alert {
		border-color: #fdba74;
		background: linear-gradient(180deg, #fff7ed 0%, #ffedd5 100%);
	}

	.overlap-lead {
		margin: 0.15rem 0 0.45rem;
		font-size: 0.92rem;
	}

	.overlap-none {
		margin: 0 0 0.75rem;
	}

	.peer-select {
		display: grid;
		grid-template-columns: 1.6rem 1fr;
		gap: 0.35rem;
		width: 100%;
		margin: 0;
		padding: 0;
		border: 0;
		border-radius: 0;
		background: transparent;
		box-shadow: none;
		text-align: left;
		font: inherit;
		font-weight: inherit;
		color: inherit;
		cursor: pointer;
	}

	/* Kill global button:hover dark-green wash on peer cards */
	.peer-select:hover:not(:disabled),
	.peer-select:focus:not(:disabled),
	.peer-select:active:not(:disabled) {
		background: transparent;
		color: inherit;
		border-color: transparent;
		box-shadow: none;
		transform: none;
	}

	.peer-select:focus-visible {
		outline: 2px solid var(--ink-soft);
		outline-offset: 2px;
		border-radius: 0.4rem;
	}

	.peer-body {
		display: grid;
		min-width: 0;
	}

	.peer-rank {
		font-size: 0.75rem;
		font-weight: 700;
		color: var(--mute);
		padding-top: 0.2rem;
		font-variant-numeric: tabular-nums;
	}

	.peer-title-row {
		display: flex;
		justify-content: space-between;
		gap: 0.5rem;
		align-items: start;
	}

	.peer-name {
		font-size: 0.88rem;
		font-family: 'Plus Jakarta Sans', sans-serif;
		font-weight: 700;
		letter-spacing: -0.01em;
		line-height: 1.2;
	}

	.score {
		font-size: 0.7rem;
		font-weight: 700;
		color: var(--ink-soft);
		background: #eef3f2;
		border: 1px solid var(--line);
		border-radius: 0.3rem;
		padding: 0.06rem 0.28rem;
		font-variant-numeric: tabular-nums;
	}

	.purpose {
		margin: 0.35rem 0 0;
		font-size: 0.82rem;
		line-height: 1.35;
	}

	.row-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem;
		align-items: center;
		margin-top: 0.28rem;
		padding-top: 0.28rem;
		border-top: 1px solid var(--line);
	}

	button.act {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		appearance: none;
		font: inherit;
		font-size: 0.72rem;
		font-weight: 700;
		letter-spacing: 0.01em;
		padding: 0.28rem 0.55rem;
		border-radius: 999px;
		border: 1px solid transparent;
		cursor: pointer;
		line-height: 1.2;
		box-shadow: none;
		transition:
			background 140ms var(--ease),
			border-color 140ms var(--ease),
			color 140ms var(--ease),
			box-shadow 140ms var(--ease);
	}

	.act-address {
		background: #f8fafc;
		color: var(--ink-soft);
		border-color: #cbd5e1;
	}

	.act-address:hover:not(:disabled) {
		background: #ecfeff;
		border-color: #67e8f9;
		color: var(--ink);
	}

	button.act:hover:not(:disabled) {
		/* keep variant colours — override global ink hover */
		transform: none;
	}

	.act-compare {
		background: var(--surface);
		color: var(--ink-soft);
		border-color: var(--line-strong);
	}

	.act-compare:hover:not(:disabled) {
		background: var(--surface-2);
		border-color: var(--line-strong);
		color: var(--ink);
	}

	.act-compare.on {
		background: var(--accent-soft);
		border-color: var(--accent-line);
		color: var(--accent-ink);
	}

	.act-compare.on:hover:not(:disabled) {
		background: var(--accent-soft);
		border-color: var(--accent);
		color: var(--accent-ink);
	}

	.act-link {
		font-size: 0.78rem;
		font-weight: 650;
		color: var(--ink-soft);
		text-decoration: none;
		padding: 0.35rem 0.45rem;
		border-radius: 0.35rem;
	}

	.act-link:hover {
		color: var(--accent-ink);
		background: var(--accent-soft);
	}

	.panel-head {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: 0.85rem;
		align-items: end;
		margin-bottom: 1rem;
	}

	.panel-head h1 {
		font-size: 1.6rem;
		margin: 0.2rem 0 0.35rem;
	}

	.focus-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
	}

	.brief-hint {
		margin: 0 0 0.85rem;
	}

	.brief {
		margin: 0 0 1rem;
		padding: 0.95rem 1rem;
		border-radius: var(--radius-lg);
		border: 1px solid var(--line);
		background: #f7faf9;
	}

	.brief.llm {
		border-color: var(--line-strong);
		background: #f3f7f6;
	}

	.brief-head {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: 0.4rem 1rem;
		align-items: baseline;
		margin-bottom: 0.45rem;
	}

	.brief-summary {
		margin: 0 0 0.65rem;
		font-size: 1.02rem;
		color: var(--ink);
		line-height: 1.45;
	}

	.brief-angles {
		margin: 0 0 0.65rem;
		padding-left: 1.15rem;
		display: grid;
		gap: 0.35rem;
		color: var(--ink-soft);
		font-size: 0.92rem;
	}

	.brief-caveats {
		margin: 0;
		padding-left: 1.1rem;
		display: grid;
		gap: 0.25rem;
		color: var(--mute);
		font-size: 0.8rem;
	}

	.about {
		padding: 1.25rem 1.2rem;
		background: var(--surface);
		border: 1px solid var(--line);
		border-radius: var(--radius-lg);
		box-shadow: var(--shadow);
	}

	.compare {
		padding: 1.25rem 1.2rem;
		background: var(--highlight-soft);
		border: 1px solid var(--highlight-line);
		border-radius: var(--radius-lg);
		box-shadow: var(--shadow);
	}

	.about-grid {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 0.75rem;
		margin-top: 1rem;
	}

	.about-grid article {
		padding: 0.9rem;
		border: 1px solid var(--line);
		border-radius: var(--radius);
		background: var(--surface);
	}

	.about-grid article:nth-child(2) {
		background: var(--surface);
	}

	.about-grid article:nth-child(3) {
		background: var(--highlight-soft);
	}

	.about-grid h2 {
		font-size: 1.05rem;
		margin-bottom: 0.35rem;
	}

	.empty {
		padding: 1.5rem 1rem;
		text-align: center;
		color: var(--mute);
		border: 1px dashed var(--line-strong);
		border-radius: var(--radius);
		display: grid;
		gap: 0.75rem;
		justify-items: center;
	}

	.compare-grid {
		display: grid;
		grid-template-columns: repeat(var(--cols), minmax(0, 1fr));
		gap: 0.75rem;
	}

	.compare-card {
		padding: 0.95rem;
		border: 1px solid var(--line);
		border-radius: var(--radius);
		background: var(--highlight-soft);
	}

	.compare-card h2 {
		font-size: 1.1rem;
	}

	.compare-card table {
		width: 100%;
		border-collapse: collapse;
		margin: 0.7rem 0;
		font-size: 0.86rem;
	}

	.compare-card th {
		text-align: left;
		font-weight: 600;
		color: var(--mute);
		padding: 0.28rem 0;
		border-bottom: 1px solid var(--line);
	}

	.compare-card td {
		text-align: right;
		font-weight: 700;
		padding: 0.28rem 0;
		border-bottom: 1px solid var(--line);
		font-variant-numeric: tabular-nums;
	}

	.foot {
		padding: 0.35rem 0.25rem 0;
		color: var(--mute);
		font-size: 0.78rem;
	}

	.foot p {
		margin: 0;
	}

	.sources-grid {
		grid-template-columns: repeat(3, minmax(0, 1fr));
	}

	.api-list {
		margin: 0.55rem 0 0.75rem;
		padding-left: 1.1rem;
		color: var(--ink-soft);
		font-size: 0.86rem;
	}

	.api-list code {
		font-size: 0.78rem;
		padding: 0.05rem 0.28rem;
		border-radius: 0.25rem;
		background: var(--accent-soft);
		color: var(--accent-ink);
	}

	.flow-block {
		margin-top: 1.25rem;
		padding: 1rem 1.1rem;
		border: 1px solid var(--line);
		border-radius: var(--radius-lg);
		background: var(--surface);
	}

	.flow-steps {
		margin: 0.55rem 0 0;
		padding-left: 1.15rem;
		color: var(--ink-soft);
		font-size: 0.92rem;
	}

	.trustees-head {
		align-items: end;
	}

	.trustees-title-row {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0.45rem 0.85rem;
	}

	.trustees-title-row h1 {
		margin: 0.15rem 0 0;
	}

	.trustees-stats {
		margin: 0;
		font-size: 0.88rem;
	}

	.trustee-lookup.tight {
		display: grid;
		grid-template-columns: 8.5rem auto;
		gap: 0.4rem;
		align-items: center;
		margin: 0;
	}

	.trustee-lookup.tight input {
		padding: 0.4rem 0.55rem;
		font-size: 0.86rem;
	}

	.trustee-layout {
		display: grid;
		grid-template-columns: 1.05fr 1.1fr;
		gap: 0.75rem;
		align-items: start;
		margin-top: 0.75rem;
	}

	.trustee-tree-col,
	.trustee-detail {
		border: 1px solid var(--line);
		border-radius: var(--radius-lg);
		padding: 0.9rem 0.85rem 1rem;
		box-shadow: var(--shadow);
		min-width: 0;
	}

	.trustee-tree-col {
		background: var(--surface);
	}

	.trustee-detail {
		background: var(--surface);
	}

	.chart-head {
		margin-bottom: 0.85rem;
		text-align: center;
	}

	.chart-head h2 {
		font-size: 1.25rem;
		margin: 0.2rem 0 0.35rem;
	}

	.clamp-purpose {
		max-width: 42rem;
		margin: 0.35rem auto 0;
		font-size: 0.84rem;
	}

	.overlap-charts {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(11rem, 1fr));
		gap: 0.65rem;
	}

	.overlap-preview {
		display: grid;
		gap: 0.2rem;
		justify-items: center;
		text-align: center;
		padding: 0.85rem 0.7rem;
		border: 1px solid var(--line);
		border-radius: var(--radius-lg);
		background: #fff;
		cursor: pointer;
		font: inherit;
		color: inherit;
		transition:
			border-color 140ms var(--ease),
			transform 140ms var(--ease);
	}

	.overlap-preview:hover {
		border-color: var(--highlight-line);
		transform: translateY(-2px);
	}

	.mini-branch {
		display: grid;
		justify-items: center;
		gap: 0.2rem;
		margin-top: 0.55rem;
		width: 100%;
	}

	.mini-root {
		width: 2.4rem;
		height: 0.55rem;
		border-radius: 999px;
		background: var(--highlight-line);
	}

	.mini-line {
		width: 2px;
		height: 0.55rem;
		background: var(--line);
	}

	.mini-kids {
		display: flex;
		justify-content: center;
		gap: 0.35rem;
		width: 100%;
		padding-top: 0.2rem;
		border-top: 2px solid var(--line);
	}

	.mini-kid {
		width: 1.5rem;
		height: 0.45rem;
		border-radius: 999px;
		background: #b8d0ca;
	}

	.trustee-toolbar {
		display: grid;
		gap: 0.45rem;
		margin-bottom: 0.65rem;
	}




	.trustee-filter {
		padding: 0.4rem 0.55rem;
		font-size: 0.84rem;
	}

	.tree {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 0.25rem;
		max-height: min(62vh, 34rem);
		overflow: auto;
	}

	.tree-node {
		border: 1px solid var(--line);
		border-radius: var(--radius);
		background: #fff;
		overflow: hidden;
	}

	.tree-node.open {
		border-color: var(--line-strong);
		box-shadow: 0 0 0 1px rgba(15, 47, 44, 0.06);
	}

	.tree-parent,
	.tree-child {
		width: 100%;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.3rem 0.45rem;
		text-align: left;
		border: 0;
		background: transparent;
		padding: 0.5rem 0.55rem;
		cursor: pointer;
		font: inherit;
		color: inherit;
	}

	.tree-parent:hover,
	.tree-child:hover {
		background: #f3f7f6;
	}

	.tree-parent.on,
	.tree-child.on {
		background: #eef3f2;
		box-shadow: inset 3px 0 0 var(--accent);
	}

	.tree-parent.shared {
		background: var(--accent);
	}

	.tree-chevron {
		width: 0.9rem;
		color: var(--mute);
		font-size: 0.75rem;
	}

	.tree-title {
		font-weight: 700;
		font-size: 0.86rem;
		flex: 1;
		min-width: 8rem;
	}

	.tree-children {
		list-style: none;
		margin: 0;
		padding: 0 0 0.3rem 1.15rem;
		border-top: 1px dashed var(--line);
		background: var(--accent-soft);
	}

	.tree-child {
		padding: 0.4rem 0.45rem;
		border-radius: 0.35rem;
	}

	.badge {
		display: inline-flex;
		align-items: center;
		padding: 0.1rem 0.4rem;
		border-radius: 999px;
		font-size: 0.68rem;
		font-weight: 700;
		background: var(--accent-soft);
		color: var(--accent-ink);
		white-space: nowrap;
	}

	.badge.chair {
		background: var(--highlight-soft);
		color: var(--highlight);
	}

	.badge.shared {
		background: var(--highlight-soft);
		color: var(--highlight);
	}

	.badge.focus-badge {
		background: var(--focus-soft, #dbeafe);
		color: var(--focus, #1d4ed8);
	}

	.tree-parent.focus-org {
		box-shadow: inset 3px 0 0 var(--focus, #1d4ed8);
	}

	.detail-lede {
		margin: 0 0 0.75rem;
		font-size: 0.9rem;
	}

	.empty-inline {
		padding: 0.75rem;
	}

	.linkish {
		appearance: none;
		border: 0;
		background: none;
		padding: 0;
		font: inherit;
		font-weight: 700;
		color: var(--accent-ink);
		cursor: pointer;
		text-decoration: underline;
		text-underline-offset: 0.15em;
	}

	.shared-callout,
	.shared-trustees {
		margin-top: 0.85rem;
		padding: 0.85rem 1rem;
		border-radius: var(--radius);
		border: 1px solid var(--highlight-line);
		background: var(--focus-soft);
	}

	.shared-trustees ul {
		margin: 0.45rem 0 0;
		padding-left: 1.1rem;
	}

	@media (max-width: 980px) {
		.split,
		.about-grid,
		.sources-grid,
		.trustee-layout,
		.filter-bar,
		.filter-options {
			grid-template-columns: 1fr;
		}

		.split {
			height: auto;
			min-height: 0;
		}

		.filter-bar {
			grid-template-columns: 1fr 1fr;
		}

		.number-input {
			grid-column: 1 / -1;
		}

		.purpose-wrap {
			grid-column: 1 / -1;
		}

		.postcode-wrap {
			grid-column: 1 / -1;
		}

		.sort-input,
		.radius-input,
		.income-input {
			grid-column: span 1;
		}

		.map-col,
		.list-col {
			position: static;
			max-height: none;
			height: auto;
		}

		.map-col {
			grid-template-rows: auto minmax(240px, 42vh) auto;
		}

		.map-stage {
			height: 42vh;
			max-height: 420px;
		}

		.dock-main {
			grid-template-columns: 1fr;
		}

		.compare-grid {
			grid-template-columns: 1fr;
		}

		.top-actions {
			margin-left: 0;
		}
	}

	@media (max-width: 520px) {
		.peer-insights {
			grid-template-columns: 1fr;
		}

		.trustee-lookup.tight {
			grid-template-columns: 1fr auto;
			width: 100%;
		}

		.top-nav {
			order: 3;
			width: 100%;
		}
		.top-nav .ghost {
			flex: 1 0 auto;
		}
	}

	.names-toggle {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		font-size: 0.9rem;
		font-weight: 500;
		cursor: pointer;
	}
	.names-toggle input {
		accent-color: var(--accent);
		width: 1rem;
		height: 1rem;
	}
	.names-note {
		margin: 0.25rem 0 0.75rem;
		font-size: 0.8rem;
		line-height: 1.45;
	}
	.dock-label {
		margin: 0 0 0.2rem;
		font-size: 0.78rem;
		font-weight: 500;
	}
	.tree-chevron {
		display: inline-block;
		width: 0.4rem;
		height: 0.4rem;
		border-right: 1.5px solid var(--mute);
		border-bottom: 1.5px solid var(--mute);
		transform: rotate(-45deg);
		transition: transform 160ms var(--ease);
	}
	.tree-node.open > .tree-parent .tree-chevron {
		transform: rotate(45deg);
	}
	.chev.down {
		display: inline-block;
		width: 0.45rem;
		height: 0.45rem;
		border-right: 1.5px solid currentColor;
		border-bottom: 1.5px solid currentColor;
		transform: translateY(-2px) rotate(45deg);
	}
	:global(main) {
		overflow-x: clip;
	}
	@media (max-width: 980px) {
		.app .top,
		.app .search-panel {
			position: static;
		}
	}
	.start {
		display: grid;
		align-content: start;
		gap: 1.5rem;
		padding: 2rem clamp(1rem, 4vw, 2.5rem);
		background: var(--surface);
		border: 1px solid var(--line);
		border-radius: var(--radius-lg);
	}
	.start-intro h2 {
		font-size: clamp(1.5rem, 2.4vw, 2rem);
		margin-bottom: 0.4rem;
	}
	.start-intro p {
		max-width: 60ch;
		margin: 0;
	}
	.start-steps {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
		gap: 0.75rem;
	}
	.start-steps li {
		display: flex;
		gap: 0.75rem;
		padding: 0.9rem 1rem;
		border-radius: var(--radius);
		background: var(--surface-2);
	}
	.start-steps li:nth-child(1) { background: var(--fit-purpose-soft); }
	.start-steps li:nth-child(2) { background: var(--fit-size-soft); }
	.start-steps li:nth-child(3) { background: var(--fit-location-soft); }
	.start-steps div {
		display: grid;
		align-content: start;
		gap: 0.15rem;
		font-size: 0.9rem;
	}
	.step-n {
		flex: none;
		display: grid;
		place-items: center;
		width: 1.6rem;
		height: 1.6rem;
		border-radius: 50%;
		background: var(--accent);
		color: #fff;
		font-size: 0.8rem;
		font-weight: 700;
	}
	.start-steps li:nth-child(2) .step-n { background: var(--fit-size); }
	.start-steps li:nth-child(3) .step-n { background: var(--fit-location); }
	.start-examples > p {
		margin: 0 0 0.5rem;
		font-size: 0.85rem;
	}
	.example-row {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}
	.example {
		padding: 0.45rem 0.8rem;
		border: 1px solid var(--accent-line);
		border-radius: 999px;
		background: var(--surface);
		color: var(--accent-ink);
		font-size: 0.875rem;
		font-weight: 500;
		text-decoration: none;
		transition: background 150ms var(--ease), border-color 150ms var(--ease);
	}
	.example:hover {
		background: var(--accent-soft);
		border-color: var(--accent);
	}
	.example:focus-visible {
		outline: 2px solid var(--focus);
		outline-offset: 2px;
	}
	.workspace.loading {
		opacity: 0.55;
		pointer-events: none;
		transition: opacity 200ms var(--ease);
	}
	@media (prefers-reduced-motion: reduce) {
		.workspace.loading {
			transition: none;
		}
	}
	.complements {
		display: grid;
		gap: 0.6rem;
		padding: 1rem 1.1rem;
		margin: 1rem 0;
		background: var(--surface);
		border: 1px solid var(--line);
		border-radius: var(--radius-lg);
	}
	.complements h2 {
		font-size: 1.15rem;
		margin: 0;
	}
	.complements > p {
		margin: 0;
		max-width: 70ch;
	}
	.your-services {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.35rem;
		margin: 0;
	}
	.complement-list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 0.4rem;
	}
	.complement-list li {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0.4rem 0.6rem;
		padding: 0.55rem 0.75rem;
		border-radius: var(--radius);
		background: var(--fit-size-soft);
	}
	.comp-arrow {
		color: var(--mute);
	}
	.comp-collab {
		font-weight: 600;
		color: var(--fit-size);
	}
	.comp-with {
		font-size: 0.85rem;
	}
	.pmatch {
		margin: 0.75rem 0;
		padding: 0.75rem;
		border-radius: var(--radius);
		background: var(--accent-soft);
		border: 1px solid var(--accent-line);
	}
	.pmatch-head {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		font-weight: 600;
		font-size: 0.9rem;
	}
	.pmatch-score {
		font-size: 1.6rem;
		color: var(--accent-ink);
		font-variant-numeric: tabular-nums;
	}
	.pmatch-score small {
		font-size: 0.8rem;
		color: var(--mute);
		font-weight: 500;
	}
	.pmatch-list {
		list-style: none;
		margin: 0.5rem 0 0;
		padding: 0;
		display: grid;
		gap: 0.5rem;
	}
	.pmatch-row {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		align-items: center;
		gap: 0.35rem;
	}
	.pmatch-label {
		font-size: 0.85rem;
		font-weight: 500;
	}
	.pmatch-reason {
		margin: 0.15rem 0 0;
		font-size: 0.78rem;
		line-height: 1.35;
	}
	.seg {
		display: inline-flex;
		border: 1px solid var(--line-strong);
		border-radius: var(--radius);
		overflow: hidden;
		background: var(--surface);
	}
	.seg button {
		border: 0;
		border-radius: 0;
		background: transparent;
		color: var(--ink-soft);
		font-size: 0.75rem;
		padding: 0.25rem 0.55rem;
		min-height: 0;
	}
	.seg button + button {
		border-left: 1px solid var(--line);
	}
	.seg button.on,
	.seg button.on:hover:not(:disabled) {
		background: var(--accent);
		color: #fff;
	}
	.pmatch-foot {
		display: flex;
		gap: 0.6rem;
		align-items: baseline;
		margin-top: 0.6rem;
	}
	.pmatch-foot p {
		margin: 0;
		font-size: 0.75rem;
	}
	.peer-title {
		all: unset;
		cursor: pointer;
		font: inherit;
		color: inherit;
	}
	.peer-title:hover {
		color: var(--accent-ink);
		text-decoration: underline;
		text-underline-offset: 3px;
	}
	.peer-title:focus-visible {
		outline: 2px solid var(--focus);
		outline-offset: 2px;
		border-radius: 2px;
	}
	.sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip: rect(0 0 0 0);
		white-space: nowrap;
	}
	.limit-note {
		position: fixed;
		left: 50%;
		bottom: 1.25rem;
		transform: translateX(-50%);
		z-index: 6000;
		padding: 0.6rem 1rem;
		border-radius: var(--radius);
		background: var(--ink);
		color: #fff;
		font-size: 0.875rem;
		box-shadow: var(--shadow);
	}
</style>
