<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import type { Feature, FeatureCollection } from 'geojson';
	import { MAP_REGIONS, type MapBounds, type MapPoint } from '#lib/data/peers.js';
	import { place } from '#lib/place/state.svelte.js';
	import type {
		LineLayer,
		PlaceLayer,
		PointItem,
		PointLayer,
		PolygonLayer
	} from '#lib/place/types.js';
	import { loadGeoJson } from '#lib/place/shell/geo.js';
	import {
		LINE_STATUS_LABEL,
		categoryColors,
		clusterSize,
		gridCluster,
		lineDash,
		lineWidth
	} from '#lib/place/shell/style.js';

	type Props = {
		points: MapPoint[];
		activeId?: string | null;
		hoverId?: string | null;
		preferredBasemap?: 'modern' | 'osm';
		preferredRegion?: (typeof MAP_REGIONS)[number]['id'];
		onSelect?: (id: string) => void;
		/** Optional Place layers, drawn under the peer points. Absent or empty: today's map. */
		placeLayers?: PlaceLayer[];
	};

	let {
		points,
		activeId = null,
		hoverId = null,
		preferredBasemap = 'modern',
		preferredRegion = 'uk',
		onSelect,
		placeLayers = []
	}: Props = $props();

	let mapEl: HTMLDivElement | undefined = $state();
	let ready = $state(false);
	let error = $state<string | null>(null);
	let basemap = $state<'modern' | 'osm'>('modern');
	/** Region chip highlight; null when framed to search results. */
	let activeRegion = $state<string | null>(null);

	let map: import('leaflet').Map | null = null;
	let layer: import('leaflet').LayerGroup | null = null;
	let Lref: typeof import('leaflet') | null = null;
	let markersById = new Map<string, import('leaflet').CircleMarker>();
	let tileLayers: import('leaflet').TileLayer[] = [];
	let lastFitKey = '';

	const colours = {
		origin: '#18181b',
		focus: '#b45309',
		peer: '#166534'
	} as const;

	function leafletApi(mod: typeof import('leaflet')) {
		return ((mod as unknown as { default?: typeof import('leaflet') }).default ??
			mod) as typeof import('leaflet');
	}

	function radiusFor(point: MapPoint) {
		if (point.kind === 'origin') return 8;
		if (point.kind === 'focus') return 11;
		const score = point.score ?? 40;
		return Math.min(11, 6.5 + score / 22);
	}

	function popupHtml(point: MapPoint) {
		const kindLabel =
			point.kind === 'focus' ? 'Your charity' : point.kind === 'origin' ? 'Search centre' : 'Peer';
		const meta: string[] = [];
		if (point.area) meta.push(escapeHtml(point.area));
		if (point.distanceKm != null) meta.push(`${point.distanceKm} km`);
		if (point.sizeBand) meta.push(escapeHtml(point.sizeBand));
		if (point.score != null && point.kind === 'peer') meta.push(`Match ${Math.round(point.score)}`);

		const links: string[] = [];
		if (point.href) {
			links.push(
				`<a href="${escapeAttr(point.href)}" target="_blank" rel="noreferrer">Register profile</a>`
			);
		}

		return `
			<div class="pm-pop">
				<span class="pm-kind pm-kind-${point.kind}">${kindLabel}</span>
				<strong class="pm-title">${escapeHtml(point.name)}</strong>
				${meta.length ? `<p class="pm-meta">${meta.join(' · ')}</p>` : ''}
				${point.purpose ? `<p class="pm-purpose">${escapeHtml(point.purpose.slice(0, 140))}${point.purpose.length > 140 ? '…' : ''}</p>` : ''}
				${links.length ? `<div class="pm-links">${links.join('')}</div>` : ''}
			</div>
		`;
	}

	function escapeHtml(s: string) {
		return s
			.replaceAll('&', '&amp;')
			.replaceAll('<', '&lt;')
			.replaceAll('>', '&gt;')
			.replaceAll('"', '&quot;');
	}

	function escapeAttr(s: string) {
		return escapeHtml(s).replaceAll("'", '&#39;');
	}

	function framePoints(): MapPoint[] {
		const core = points.filter((p) => p.kind === 'focus' || p.kind === 'peer');
		return core.length ? core : points;
	}

	function fitKeyFor(pts: MapPoint[]) {
		return pts
			.map((p) => `${p.id}:${p.lat.toFixed(5)},${p.lng.toFixed(5)}`)
			.sort()
			.join('|');
	}

	/** Zoom so your charity + peers fill the map (not Whole UK / city presets). */
	function fitToResults(opts?: { animate?: boolean }) {
		if (!map || !Lref) return;
		const frame = framePoints();
		if (!frame.length) return;
		const L = Lref;
		activeRegion = null;
		lastFitKey = fitKeyFor(frame);

		if (frame.length === 1) {
			const zoom = 14;
			if (opts?.animate) map.flyTo([frame[0].lat, frame[0].lng], zoom, { duration: 0.55 });
			else map.setView([frame[0].lat, frame[0].lng], zoom, { animate: false });
			return;
		}

		const bounds = L.latLngBounds(frame.map((p) => [p.lat, p.lng] as [number, number]));
		// Tight clusters (same street / postcode) still need readable spacing.
		const latSpan = bounds.getNorth() - bounds.getSouth();
		const lngSpan = bounds.getEast() - bounds.getWest();
		if (latSpan < 0.01 || lngSpan < 0.015) {
			const c = bounds.getCenter();
			const padLat = Math.max(0.012, latSpan * 0.6);
			const padLng = Math.max(0.018, lngSpan * 0.6);
			bounds.extend([c.lat + padLat, c.lng + padLng]);
			bounds.extend([c.lat - padLat, c.lng - padLng]);
		}

		const fitOpts = { padding: [52, 52] as [number, number], maxZoom: 15 };
		if (opts?.animate) map.flyToBounds(bounds, { ...fitOpts, duration: 0.55 });
		else map.fitBounds(bounds, { ...fitOpts, animate: false });
	}

	function paint() {
		if (!map || !layer || !Lref) return;
		const L = Lref;
		layer.clearLayers();
		markersById.clear();

		// Soft halo under peers for depth
		for (const point of points) {
			if (point.kind !== 'peer') continue;
			L.circleMarker([point.lat, point.lng], {
				radius: radiusFor(point) + 5,
				color: 'transparent',
				fillColor: colours.peer,
				fillOpacity: 0.12,
				interactive: false,
				weight: 0
			}).addTo(layer);
		}

		for (const point of points) {
			const isActive = activeId != null && activeId === point.id;
			const marker = L.circleMarker([point.lat, point.lng], {
				radius: radiusFor(point) + (isActive ? 2.5 : 0),
				color: '#fff',
				weight: isActive ? 3 : point.kind === 'origin' ? 2.5 : 2,
				fillColor: colours[point.kind],
				fillOpacity: point.kind === 'origin' ? 0.88 : 0.94,
				opacity: 1,
				className: `pm-marker pm-marker-${point.kind}${isActive ? ' is-active' : ''}`
			});
			marker.bindPopup(popupHtml(point), {
				className: 'peer-map-popup',
				maxWidth: 280,
				offset: [0, -4]
			});
			marker.on('click', () => {
				onSelect?.(point.id);
				marker.openPopup();
			});
			marker.addTo(layer);
			markersById.set(point.id, marker);
		}

		map.invalidateSize();
	}

	export function flyToPoint(lat: number, lng: number, zoom = 14) {
		activeRegion = null;
		map?.flyTo([lat, lng], zoom, { duration: 0.6 });
	}

	export function flyToBounds(bounds: MapBounds) {
		if (!map || !Lref) return;
		map.flyToBounds(
			Lref.latLngBounds([
				[bounds.south, bounds.west],
				[bounds.north, bounds.east]
			]),
			{ padding: [36, 36], maxZoom: 14, duration: 0.75 }
		);
	}

	function goRegion(id: string) {
		const region = MAP_REGIONS.find((r) => r.id === id);
		if (!region) return;
		activeRegion = id;
		flyToBounds(region.bounds);
	}

	function clearTiles() {
		if (!map) return;
		for (const t of tileLayers) map.removeLayer(t);
		tileLayers = [];
	}

	function addBasemap(L: typeof import('leaflet'), prefer: 'modern' | 'osm') {
		if (!map) return;
		clearTiles();

		if (prefer === 'modern') {
			basemap = 'modern';
			let fails = 0;
			// Esri World Street Map: full colour, no API key; softened in CSS (.map-tiles)
			const streets = L.tileLayer(
				'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
				{
					maxZoom: 19,
					className: 'map-tiles',
					attribution:
						'Tiles &copy; <a href="https://www.esri.com/">Esri</a> · &copy; OpenStreetMap'
				}
			);
			streets.on('tileerror', () => {
				fails += 1;
				if (fails >= 4 && basemap === 'modern') addBasemap(L, 'osm');
			});
			streets.addTo(map);
			tileLayers = [streets];
		} else {
			basemap = 'osm';
			const osm = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
				maxZoom: 19,
				attribution:
					'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
			});
			osm.addTo(map);
			tileLayers = [osm];
		}
	}

	// ---- Place layers -------------------------------------------------------------------
	// Each layer gets its own feature group in a pane below the peer points (overlayPane, 400):
	// polygons 350, lines 360, points 370. Layers are keyed by id and rebuilt only when the layer
	// object changes, so a mode republishing one layer does not refetch the others.
	const PLACE_PANES = {
		polygon: 'placePolygons',
		lines: 'placeLines',
		points: 'placePoints'
	} as const;

	type PlaceEntry = {
		source: PlaceLayer;
		group: import('leaflet').FeatureGroup;
		restyle?: () => void;
		redraw?: () => void;
	};

	let placeEntries = new Map<string, PlaceEntry>();
	let placePanesReady = false;
	let placeZoomBound = false;
	let placeFitted = false;
	let selectedAreaCode: string | null = null;
	let placeError = $state<string | null>(null);

	function safeHref(href: string | undefined) {
		return href && /^(https?:\/\/|\/)/i.test(href) ? href : null;
	}

	function ensurePlacePanes() {
		if (!map || placePanesReady) return;
		const make = (name: string, z: number) => {
			const pane = map!.createPane(name);
			pane.style.zIndex = String(z);
		};
		make(PLACE_PANES.polygon, 350);
		make(PLACE_PANES.lines, 360);
		make(PLACE_PANES.points, 370);
		placePanesReady = true;
	}

	function onPlaceZoom() {
		for (const entry of placeEntries.values()) entry.redraw?.();
	}

	function orderPlaceLayers() {
		for (const layer of untrack(() => placeLayers)) placeEntries.get(layer.id)?.group.bringToFront();
	}

	function syncPlaceLayers(layers: PlaceLayer[]) {
		if (!map || !Lref) return;
		const wanted = new Map(layers.map((l) => [l.id, l]));
		for (const [id, entry] of placeEntries) {
			if (wanted.get(id) === entry.source) continue;
			entry.group.remove();
			placeEntries.delete(id);
		}
		if (!layers.length) return;
		ensurePlacePanes();
		if (!placeZoomBound) {
			map.on('zoomend', onPlaceZoom);
			placeZoomBound = true;
		}
		for (const source of layers) {
			if (placeEntries.has(source.id)) continue;
			const entry: PlaceEntry = { source, group: Lref.featureGroup().addTo(map) };
			placeEntries.set(source.id, entry);
			const layer = $state.snapshot(source) as PlaceLayer;
			if (layer.kind === 'polygon') drawPolygons(layer, entry);
			else if (layer.kind === 'points') drawPoints(layer, entry);
			else drawLines(layer, entry);
		}
		orderPlaceLayers();
	}

	function drawPolygons(layer: PolygonLayer, entry: PlaceEntry) {
		const L = Lref!;
		const s = layer.style ?? {};
		const base = s.color ?? '#0f766e';
		const fillOpacity = s.fill_opacity ?? (layer.fillByCode ? 0.65 : 0.08);
		const propsOf = (f?: Feature) => (f?.properties ?? {}) as Record<string, unknown>;
		const codeOf = (f?: Feature) => {
			const v = propsOf(f)[layer.featureIdProperty];
			return v == null ? '' : String(v);
		};
		const labelOf = (f?: Feature) => {
			const v = layer.labelProperty ? propsOf(f)[layer.labelProperty] : null;
			return v == null || v === '' ? codeOf(f) : String(v);
		};
		const layerClass = `place-poly place-poly-${layer.id.replace(/[^a-z0-9_-]/gi, '-')}`;
		const styleFor = (f?: Feature): import('leaflet').PathOptions => {
			const code = codeOf(f);
			const selected = Boolean(layer.selectable && code && code === selectedAreaCode);
			return {
				color: selected ? '#0f2f2c' : base,
				weight: (s.weight ?? 1.2) + (selected ? 1.8 : 0),
				opacity: 0.9,
				dashArray: s.dash,
				fillColor: layer.fillByCode?.[code] ?? s.fill_color ?? base,
				fillOpacity: selected && !layer.fillByCode ? Math.max(fillOpacity, 0.16) : fillOpacity,
				className: layerClass
			};
		};

		const render = (fc: FeatureCollection) => {
			if (!map || placeEntries.get(layer.id) !== entry) return;
			const gj = L.geoJSON(fc, {
				pane: PLACE_PANES.polygon,
				style: (f) => styleFor(f),
				onEachFeature: (f, lyr) => {
					const code = codeOf(f);
					const label = labelOf(f);
					const extra = layer.tooltipByCode?.[code];
					lyr.bindTooltip(
						`<strong>${escapeHtml(label)}</strong>${extra ? `<br />${escapeHtml(extra)}` : ''}${
							layer.illustrative ? '<br /><em>Illustrative data, not real</em>' : ''
						}`,
						{ sticky: true, direction: 'top', className: 'place-tip' }
					);
					if (layer.selectable && code) {
						lyr.on('click', () => {
							place.selectedArea = { code, name: label, level: layer.level ?? 'borough' };
						});
					}
				}
			});
			gj.addTo(entry.group);
			entry.restyle = () => gj.setStyle((f) => styleFor(f));
			orderPlaceLayers();
			if (!placeFitted && !untrack(() => points.length)) {
				placeFitted = true;
				const bounds = gj.getBounds();
				if (bounds.isValid()) map.fitBounds(bounds, { padding: [24, 24], animate: false });
			}
		};

		if (layer.data) render(layer.data);
		else if (layer.url) {
			loadGeoJson(layer.url)
				.then(render)
				.catch((e: Error) => {
					console.error(e);
					placeError = `${layer.title} could not be loaded.`;
				});
		}
	}

	function pointPopupHtml(p: PointItem, layer: PointLayer) {
		const href = safeHref(p.href);
		return `
			<div class="pm-pop">
				<span class="pm-kind">${escapeHtml(p.category.replace(/_/g, ' '))}</span>
				<strong class="pm-title">${escapeHtml(p.label)}</strong>
				${p.detail ? `<p class="pm-meta">${escapeHtml(p.detail)}</p>` : ''}
				${layer.caveat ? `<p class="pm-caveat">${escapeHtml(layer.caveat)}</p>` : ''}
				${layer.illustrative ? '<p class="pm-caveat">Illustrative data, not real</p>' : ''}
				${href ? `<div class="pm-links"><a href="${escapeAttr(href)}" target="_blank" rel="noreferrer">Open</a></div>` : ''}
			</div>
		`;
	}

	function drawPoints(layer: PointLayer, entry: PlaceEntry) {
		const L = Lref!;
		const colors = categoryColors(
			layer.points.map((p) => p.category),
			layer.colorByCategory ?? {}
		);
		const draw = () => {
			if (!map || placeEntries.get(layer.id) !== entry) return;
			entry.group.clearLayers();
			const zoom = map.getZoom();
			const groups =
				layer.cluster && zoom < 16
					? gridCluster(layer.points, (lat, lng) => map!.project([lat, lng], zoom))
					: layer.points.map((p) => ({ items: [p], lat: p.lat, lng: p.lng }));
			for (const g of groups) {
				if (g.items.length === 1) {
					const p = g.items[0];
					L.circleMarker([p.lat, p.lng], {
						pane: PLACE_PANES.points,
						radius: 5.5,
						color: '#fff',
						weight: 1.5,
						fillColor: colors[p.category],
						fillOpacity: 0.92
					})
						.bindPopup(pointPopupHtml(p, layer), {
							className: 'peer-map-popup',
							maxWidth: 280,
							offset: [0, -4]
						})
						.addTo(entry.group);
					continue;
				}
				const n = g.items.length;
				const size = clusterSize(n);
				const cluster = L.marker([g.lat, g.lng], {
					pane: PLACE_PANES.points,
					icon: L.divIcon({
						className: 'place-cluster',
						html: `<span>${n}</span>`,
						iconSize: [size, size]
					}),
					title: `${n} places in ${layer.title}. Select to zoom in.`,
					keyboard: true
				});
				cluster.on('click', () => {
					if (!map) return;
					const bounds = L.latLngBounds(g.items.map((p) => [p.lat, p.lng] as [number, number]));
					if (bounds.getNorthEast().equals(bounds.getSouthWest())) {
						map.setView(bounds.getCenter(), Math.min(zoom + 2, 18));
					} else {
						map.fitBounds(bounds, { padding: [40, 40], maxZoom: Math.min(zoom + 3, 18) });
					}
				});
				cluster.addTo(entry.group);
			}
		};
		if (layer.cluster) entry.redraw = draw;
		draw();
	}

	function drawLines(layer: LineLayer, entry: PlaceEntry) {
		const L = Lref!;
		for (const line of layer.lines) {
			L.polyline([line.from, line.to], {
				pane: PLACE_PANES.lines,
				color: layer.color ?? '#6d28d9',
				weight: lineWidth(line.weight),
				opacity: line.status === 'documented' ? 0.85 : 0.7,
				dashArray: lineDash(line.status),
				lineCap: 'round'
			})
				.bindTooltip(
					`<strong>${escapeHtml(line.label)}</strong><br />${LINE_STATUS_LABEL[line.status]}${
						layer.illustrative ? '<br /><em>Illustrative data, not real</em>' : ''
					}`,
					{ sticky: true, className: 'place-tip' }
				)
				.addTo(entry.group);
		}
	}

	onMount(() => {
		let cancelled = false;
		let ro: ResizeObserver | null = null;

		(async () => {
			try {
				const mod = await import('leaflet');
				await import('leaflet/dist/leaflet.css');
				const L = leafletApi(mod);
				if (cancelled || !mapEl) return;

				Lref = L;
				map = L.map(mapEl, {
					scrollWheelZoom: true,
					zoomControl: false,
					attributionControl: true
				}).setView([52.5, -1.5], 6);

				L.control.zoom({ position: 'bottomright' }).addTo(map);
				addBasemap(L, preferredBasemap);

				layer = L.layerGroup().addTo(map);
				ready = true;

				const refresh = () => {
					if (cancelled || !map) return;
					map.invalidateSize();
					paint();
					if (points.length) fitToResults();
					else {
						const region =
							MAP_REGIONS.find((r) => r.id === preferredRegion) ?? MAP_REGIONS[0];
						activeRegion = region.id;
						map.fitBounds(
							[
								[region.bounds.south, region.bounds.west],
								[region.bounds.north, region.bounds.east]
							],
							{ padding: [28, 28], animate: false }
						);
					}
				};

				requestAnimationFrame(() => requestAnimationFrame(refresh));
				ro = new ResizeObserver(() => {
					map?.invalidateSize();
				});
				if (mapEl.parentElement) ro.observe(mapEl.parentElement);
			} catch (e) {
				console.error(e);
				error = (e as Error).message || 'Map failed to load';
			}
		})();

		return () => {
			cancelled = true;
			ro?.disconnect();
			map?.remove();
			map = null;
			layer = null;
			Lref = null;
			tileLayers = [];
			markersById.clear();
			placeEntries.clear();
			placePanesReady = false;
			placeZoomBound = false;
		};
	});

	$effect(() => {
		const pts = points;
		if (!ready || !map) return;
		paint();
		if (!pts.length) {
			lastFitKey = '';
			const region = MAP_REGIONS.find((r) => r.id === preferredRegion) ?? MAP_REGIONS[0];
			activeRegion = region.id;
			map.fitBounds(
				[
					[region.bounds.south, region.bounds.west],
					[region.bounds.north, region.bounds.east]
				],
				{ padding: [28, 28], animate: false }
			);
			return;
		}
		const key = fitKeyFor(framePoints());
		if (key !== lastFitKey) fitToResults();
	});

	$effect(() => {
		const id = activeId;
		if (!ready) return;
		paint();
		if (id) markersById.get(id)?.openPopup();
	});

	// Lift the dot for the peer card under the pointer, without repainting the map.
	let lifted: { id: string; radius: number; weight: number } | null = null;
	$effect(() => {
		const id = hoverId;
		points;
		if (!ready) return;
		if (lifted) {
			const prev = markersById.get(lifted.id);
			prev?.setStyle({ weight: lifted.weight });
			prev?.setRadius(lifted.radius);
			lifted = null;
		}
		if (!id || id === activeId) return;
		const m = markersById.get(id);
		if (!m) return;
		lifted = { id, radius: m.getRadius(), weight: m.options.weight ?? 2 };
		m.setRadius(lifted.radius + 3);
		m.setStyle({ weight: 3 });
		m.bringToFront();
	});

	$effect(() => {
		const layers = placeLayers;
		if (!ready) return;
		untrack(() => syncPlaceLayers(layers));
	});

	$effect(() => {
		const code = place.selectedArea?.code ?? null;
		if (!ready) return;
		untrack(() => {
			if (code === selectedAreaCode) return;
			selectedAreaCode = code;
			for (const entry of placeEntries.values()) entry.restyle?.();
		});
	});

	$effect(() => {
		const prefer = preferredBasemap;
		if (!ready || !Lref) return;
		if (basemap === prefer) return;
		addBasemap(Lref, prefer);
	});
</script>

<div class="peer-map-wrap">
	{#if error}
		<p class="error" role="alert">{error}</p>
	{:else}
		<div class="map-toolbar">
			<div class="region-row" role="group" aria-label="Jump to region">
				<button
					type="button"
					class="region-btn"
					class:on={activeRegion === null && points.length > 0}
					disabled={!points.length}
					onclick={() => fitToResults({ animate: true })}
				>
					Fit results
				</button>
				{#each MAP_REGIONS as region}
					<button
						type="button"
						class="region-btn"
						class:on={activeRegion === region.id}
						onclick={() => goRegion(region.id)}
					>
						{region.label}
					</button>
				{/each}
			</div>
			<p class="map-status muted">
				{#if !ready}
					Loading map…
				{:else if !points.length}
					Waiting for peers
				{:else}
					{points.filter((p) => p.kind === 'peer').length} peers · {basemap === 'modern'
						? 'Colour basemap'
						: 'OSM'}
				{/if}
			</p>
		</div>
		<div
			class="peer-map-frame"
			class:empty-map={!points.length}
			class:has-place={placeLayers.length > 0}
		>
			<div
				class="peer-map"
				bind:this={mapEl}
				role="application"
				aria-label="Map of your charity and similar peers"
			></div>
			{#if points.length}
				<div class="map-overlay" aria-hidden="true">
					<span><i class="swatch focus"></i> Your charity</span>
					<span><i class="swatch peer"></i> Peer</span>
					<span><i class="swatch origin"></i> Postcode</span>
				</div>
			{:else if !placeLayers.length}
				<div class="empty-overlay">
					<p class="muted">Matched peers will appear on the map after a search.</p>
				</div>
			{/if}
			{#if placeError && placeLayers.length}
				<p class="place-map-error" role="status">{placeError}</p>
			{/if}
		</div>
	{/if}
</div>

<style>
	.peer-map-wrap {
		display: grid;
		grid-template-rows: auto minmax(0, 1fr);
		gap: 0.45rem;
		height: 100%;
		min-height: 0;
	}

	.map-toolbar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.35rem 0.65rem;
		flex: 0 0 auto;
	}

	.region-row {
		display: flex;
		flex-wrap: wrap;
		gap: 0.28rem;
	}

	.region-btn {
		appearance: none;
		border: 1px solid transparent;
		background: var(--surface-2);
		color: var(--ink-soft);
		font: inherit;
		font-size: 0.72rem;
		font-weight: 650;
		padding: 0.3rem 0.55rem;
		border-radius: 999px;
		cursor: pointer;
		transition:
			background 140ms ease,
			color 140ms ease,
			border-color 140ms ease;
	}

	.region-btn:hover:not(:disabled) {
		background: var(--accent-soft, #ccfbf1);
		color: var(--accent-ink, #115e59);
		border-color: #99f6e4;
	}

	.region-btn.on {
		background: var(--accent, #0f766e);
		color: #fff;
		border-color: transparent;
	}

	.region-btn:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}

	.map-status {
		margin: 0;
		font-size: 0.76rem;
	}

	.peer-map-frame {
		min-height: 0;
		height: 100%;
		width: 100%;
		border-radius: 0.85rem;
		border: 1px solid var(--line, var(--line));
		overflow: hidden;
		background: var(--surface);
		position: relative;
		z-index: 0;
		isolation: isolate;
		box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.65);
	}

	.empty-overlay {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		padding: 1.25rem;
		background: rgba(248, 252, 250, 0.82);
		z-index: 450;
		pointer-events: none;
	}

	.peer-map {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		z-index: 1;
	}

	.peer-map :global(.leaflet-container) {
		width: 100%;
		height: 100%;
	}

	.map-overlay {
		position: absolute;
		left: 0.7rem;
		top: 0.7rem;
		z-index: 500;
		display: flex;
		flex-wrap: wrap;
		gap: 0.35rem 0.7rem;
		padding: 0.4rem 0.55rem;
		border-radius: 0.65rem;
		background: rgba(255, 255, 255, 0.88);
		border: 1px solid rgba(226, 232, 240, 0.95);
		backdrop-filter: blur(8px);
		box-shadow: 0 8px 24px rgba(15, 23, 42, 0.08);
		font-size: 0.72rem;
		font-weight: 650;
		color: var(--mute, var(--mute));
		pointer-events: none;
	}

	.map-overlay span {
		display: inline-flex;
		align-items: center;
		gap: 0.32rem;
	}

	.swatch {
		display: inline-block;
		width: 0.55rem;
		height: 0.55rem;
		border-radius: 999px;
		border: 1.5px solid #fff;
		box-shadow: 0 0 0 1px rgba(15, 23, 42, 0.12);
	}

	.swatch.origin {
		background: var(--ink);
	}
	.swatch.focus {
		background: var(--highlight);
	}
	.swatch.peer {
		background: var(--accent);
	}

	:global(.peer-map.leaflet-container) {
		width: 100%;
		height: 100%;
		font: inherit;
		background: var(--line);
	}

	:global(.peer-map .leaflet-control-zoom) {
		border: none !important;
		box-shadow: 0 8px 20px rgba(15, 23, 42, 0.1) !important;
		border-radius: 0.65rem !important;
		overflow: hidden;
		margin: 0 0.75rem 0.75rem 0 !important;
	}

	:global(.peer-map .leaflet-control-zoom a) {
		width: 2rem !important;
		height: 2rem !important;
		line-height: 2rem !important;
		font-size: 1rem !important;
		color: var(--ink-soft) !important;
		background: rgba(255, 255, 255, 0.94) !important;
		border-bottom: 1px solid var(--line) !important;
	}

	:global(.peer-map .leaflet-control-zoom a:hover) {
		background: var(--surface-2) !important;
		color: var(--accent) !important;
	}

	:global(.peer-map .leaflet-control-attribution) {
		background: rgba(255, 255, 255, 0.78) !important;
		backdrop-filter: blur(6px);
		color: var(--mute) !important;
		font-size: 0.65rem !important;
		border-radius: 0.4rem 0 0 0;
		padding: 0.15rem 0.4rem !important;
		margin: 0 !important;
	}

	:global(.peer-map-popup .leaflet-popup-content-wrapper) {
		border-radius: 0.75rem;
		font-family: var(--font-sans);
		box-shadow: 0 14px 36px rgba(15, 23, 42, 0.16);
		border: 1px solid var(--line);
		padding: 0;
	}

	:global(.peer-map-popup .leaflet-popup-content) {
		margin: 0;
		line-height: 1.4;
		font-size: 0.84rem;
		min-width: 12rem;
	}

	:global(.peer-map-popup .leaflet-popup-tip) {
		box-shadow: none;
	}

	:global(.peer-map-popup .pm-pop) {
		padding: 0.7rem 0.8rem 0.75rem;
		display: grid;
		gap: 0.28rem;
	}

	:global(.peer-map-popup .pm-kind) {
		display: inline-flex;
		width: fit-content;
		font-size: 0.65rem;
		font-weight: 700;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		padding: 0.12rem 0.4rem;
		border-radius: 999px;
		background: var(--surface-2);
		color: #475569;
	}

	:global(.peer-map-popup .pm-kind-peer) {
		background: var(--accent-soft);
		color: var(--accent-ink);
	}

	:global(.peer-map-popup .pm-kind-focus) {
		background: var(--highlight-soft);
		color: var(--highlight);
	}

	:global(.peer-map-popup .pm-title) {
		font-size: 0.92rem;
		color: #0f172a;
		letter-spacing: -0.01em;
	}

	:global(.peer-map-popup .pm-meta),
	:global(.peer-map-popup .pm-purpose) {
		margin: 0;
		color: var(--mute);
		font-size: 0.78rem;
	}

	:global(.peer-map-popup .pm-links) {
		margin-top: 0.2rem;
	}

	:global(.peer-map-popup .pm-caveat) {
		margin: 0;
		color: #92400e;
		font-size: 0.74rem;
		font-weight: 600;
	}

	/* Place layers: let clicks reach areas in lower panes; interactive paths still catch them. */
	.peer-map-frame.has-place :global(.leaflet-pane > svg) {
		pointer-events: none;
	}

	.place-map-error {
		position: absolute;
		left: 0.7rem;
		bottom: 0.7rem;
		z-index: 500;
		margin: 0;
		padding: 0.3rem 0.55rem;
		border-radius: 0.5rem;
		background: rgba(255, 255, 255, 0.92);
		border: 1px solid #fecaca;
		color: #b91c1c;
		font-size: 0.72rem;
		font-weight: 600;
	}

	:global(.peer-map .place-tip) {
		font: inherit;
		font-size: 0.78rem;
		line-height: 1.35;
		color: #0f2f2c;
		border-radius: 0.5rem;
		border: 1px solid #d5e5e1;
		box-shadow: 0 8px 20px rgba(15, 23, 42, 0.12);
		padding: 0.35rem 0.55rem;
	}

	:global(.peer-map .place-cluster) {
		display: grid;
		place-items: center;
		border-radius: 999px;
		background: rgba(15, 118, 110, 0.88);
		border: 2px solid #fff;
		box-shadow:
			0 0 0 1px rgba(15, 47, 44, 0.18),
			0 6px 14px rgba(15, 23, 42, 0.16);
		color: #fff;
		font-size: 0.72rem;
		font-weight: 700;
		cursor: pointer;
	}

	:global(.peer-map-popup .pm-links a) {
		font-weight: 650;
		color: var(--accent);
		text-decoration: none;
	}

	:global(.peer-map-popup .pm-links a:hover) {
		text-decoration: underline;
	}
	:global(.map-tiles) {
		filter: saturate(0.7) brightness(1.04);
	}
</style>
