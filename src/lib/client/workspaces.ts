export type SavedWorkspace = {
	id: string;
	label: string;
	href: string;
	selectedPeerIds: string[];
	purpose: string;
	postcode: string;
	savedAt: string;
	/** Preference stub: alert when new peers appear for this search. */
	alertEnabled: boolean;
};

const KEY = 'cpf_workspaces_v1';
const MAX = 12;

function readAll(): SavedWorkspace[] {
	if (typeof localStorage === 'undefined') return [];
	try {
		const raw = localStorage.getItem(KEY);
		if (!raw) return [];
		const parsed = JSON.parse(raw) as SavedWorkspace[];
		if (!Array.isArray(parsed)) return [];
		return parsed
			.filter((w) => w && typeof w.id === 'string' && typeof w.href === 'string')
			.map((w) => ({ ...w, alertEnabled: Boolean(w.alertEnabled) }))
			.slice(0, MAX);
	} catch {
		return [];
	}
}

function writeAll(list: SavedWorkspace[]) {
	if (typeof localStorage === 'undefined') return;
	localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX)));
}

export function listWorkspaces(): SavedWorkspace[] {
	return readAll().sort((a, b) => b.savedAt.localeCompare(a.savedAt));
}

export function saveWorkspace(input: {
	label?: string;
	href: string;
	selectedPeerIds?: string[];
	purpose?: string;
	postcode?: string;
	alertEnabled?: boolean;
}): SavedWorkspace {
	const list = readAll();
	const href = input.href.startsWith('/') ? input.href.slice(0, 6000) : '/';
	const existing = list.find((w) => w.href === href);
	const entry: SavedWorkspace = {
		id: existing?.id ?? `ws_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
		label:
			(input.label || input.purpose || input.postcode || 'Saved search').trim().slice(0, 80) ||
			'Saved search',
		href,
		selectedPeerIds: (input.selectedPeerIds ?? []).slice(0, 12),
		purpose: (input.purpose ?? '').trim().slice(0, 200),
		postcode: (input.postcode ?? '').trim().slice(0, 12),
		savedAt: new Date().toISOString(),
		alertEnabled: input.alertEnabled ?? existing?.alertEnabled ?? false
	};
	const next = [entry, ...list.filter((w) => w.id !== entry.id && w.href !== href)].slice(0, MAX);
	writeAll(next);
	return entry;
}

export function setWorkspaceAlert(id: string, alertEnabled: boolean) {
	const list = readAll().map((w) => (w.id === id ? { ...w, alertEnabled } : w));
	writeAll(list);
}

export function removeWorkspace(id: string) {
	writeAll(readAll().filter((w) => w.id !== id));
}

export function clearWorkspaces() {
	if (typeof localStorage === 'undefined') return;
	localStorage.removeItem(KEY);
}
