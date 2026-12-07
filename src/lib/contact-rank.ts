/** Rank peers for “who to contact first”. */

export type ContactPeer = {
	id: string;
	distanceMiles?: number | null;
	website?: string | null;
	score?: { size?: number; total?: number };
};

export type ContactRank = {
	id: string;
	rank: number;
	score: number;
	reasons: string[];
};

function hasWebsite(website?: string | null) {
	return Boolean(website && String(website).trim() && String(website).trim() !== '-');
}

/** Higher is better. Distance / size / trustees / website. */
export function contactScore(
	peer: ContactPeer,
	opts: { sharedTrusteeIds?: Set<string> } = {}
): { score: number; reasons: string[] } {
	const reasons: string[] = [];
	let score = 0;

	const dist = peer.distanceMiles;
	if (dist != null && Number.isFinite(dist)) {
		if (dist <= 2) {
			score += 35;
			reasons.push('Very close');
		} else if (dist <= 5) {
			score += 28;
			reasons.push('Nearby');
		} else if (dist <= 10) {
			score += 18;
			reasons.push('Same area');
		} else {
			score += 8;
			reasons.push('Further out');
		}
	} else {
		score += 5;
	}

	const size = peer.score?.size ?? 0;
	if (size >= 24) {
		score += 30;
		reasons.push('Strong size fit');
	} else if (size >= 16) {
		score += 22;
		reasons.push('Good size fit');
	} else if (size >= 8) {
		score += 12;
		reasons.push('OK size fit');
	} else {
		score += 4;
	}

	if (opts.sharedTrusteeIds?.has(peer.id)) {
		score += 25;
		reasons.push('Shared trustee');
	}

	if (hasWebsite(peer.website)) {
		score += 10;
		reasons.push('Has website');
	}

	const total = peer.score?.total ?? 0;
	score += Math.min(10, Math.round(total / 10));

	return { score, reasons: reasons.slice(0, 3) };
}

export function rankContacts(
	peers: ContactPeer[],
	opts: { sharedTrusteeIds?: Set<string> } = {}
): ContactRank[] {
	const scored = peers.map((peer) => {
		const { score, reasons } = contactScore(peer, opts);
		return { id: peer.id, score, reasons, rank: 0 };
	});
	scored.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
	return scored.map((row, i) => ({ ...row, rank: i + 1 }));
}
