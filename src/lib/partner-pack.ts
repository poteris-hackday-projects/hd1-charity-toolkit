import type { AreaBrief, GapInsight } from '#lib/area-types.js';

export type PartnerPackPeer = {
	name: string;
	number?: string;
	purpose?: string;
	area?: string | null;
	postcode?: string | null;
	income?: number | null;
	distanceMiles?: number | null;
	website?: string | null;
	contactRank?: number | null;
	contactReasons?: string[];
	score?: { total?: number };
};

export type PartnerPackInput = {
	title: string;
	purpose?: string;
	postcode?: string;
	area?: string;
	peers: PartnerPackPeer[];
	sharedTrustees?: { name: string; charities: string[] }[];
	areaBrief?: AreaBrief | null;
	gap?: GapInsight | null;
	generatedAt?: string;
};

function money(n: number | null | undefined) {
	if (n == null || !Number.isFinite(n)) return '—';
	return `£${Math.round(n).toLocaleString('en-GB')}`;
}

function esc(value: string) {
	return value
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}

/** Printable HTML partner shortlist (Save as PDF from the browser). */
export function buildPartnerPackHtml(input: PartnerPackInput): string {
	const when = input.generatedAt ?? new Date().toISOString();
	const need = input.areaBrief?.need;
	const peers = input.peers
		.slice(0, 20)
		.map((p, i) => {
			const reasons = p.contactReasons?.length ? ` · ${p.contactReasons.join(', ')}` : '';
			return `<tr>
				<td>${p.contactRank ?? i + 1}</td>
				<td>
					<strong>${esc(p.name)}</strong><br/>
					<span class="mute">#${esc(p.number ?? '—')} · ${esc(p.area ?? p.postcode ?? '—')}${p.distanceMiles != null ? ` · ${p.distanceMiles} mi` : ''}</span><br/>
					<span>${esc((p.purpose ?? '').slice(0, 160))}</span>
					${reasons ? `<br/><span class="mute">${esc(reasons)}</span>` : ''}
				</td>
				<td>${money(p.income)}</td>
				<td>${p.score?.total ?? '—'}</td>
				<td>${p.website ? esc(String(p.website).slice(0, 48)) : '—'}</td>
			</tr>`;
		})
		.join('');

	const trustees = (input.sharedTrustees ?? [])
		.slice(0, 12)
		.map(
			(t) =>
				`<li><strong>${esc(t.name)}</strong> — ${esc(t.charities.slice(0, 4).join(' · '))}</li>`
		)
		.join('');

	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<title>${esc(input.title)} · Partner shortlist</title>
<style>
  body { font-family: Georgia, 'Times New Roman', serif; color: #14221f; margin: 28px; line-height: 1.45; }
  h1 { font-size: 1.6rem; margin: 0 0 0.35rem; }
  h2 { font-size: 1.1rem; margin: 1.4rem 0 0.5rem; border-bottom: 1px solid #d5e0dc; padding-bottom: 0.25rem; }
  .meta { color: #5b736e; font-size: 0.9rem; margin: 0 0 1rem; }
  .card { border: 1px solid #d5e0dc; border-radius: 8px; padding: 0.85rem 1rem; background: #f7faf9; margin: 0.6rem 0 1rem; }
  .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 0.55rem; }
  .stat { background: #fff; border: 1px solid #d5e0dc; border-radius: 6px; padding: 0.55rem 0.6rem; }
  .stat span { display: block; font-size: 0.68rem; text-transform: uppercase; letter-spacing: 0.04em; color: #5b736e; }
  .stat strong { font-size: 1.15rem; }
  table { width: 100%; border-collapse: collapse; font-size: 0.88rem; }
  th, td { border-bottom: 1px solid #e2e8e5; padding: 0.55rem 0.4rem; vertical-align: top; text-align: left; }
  th { font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.04em; color: #5b736e; }
  .mute { color: #5b736e; font-size: 0.82rem; }
  ul { margin: 0.35rem 0 0; padding-left: 1.1rem; }
  .actions { margin: 0 0 1rem; }
  .actions button { font: inherit; padding: 0.45rem 0.85rem; border-radius: 6px; border: 1px solid #b8d0ca; background: #0f5f59; color: #fff; cursor: pointer; }
  @media print { .actions { display: none; } body { margin: 12mm; } }
</style>
</head>
<body>
  <div class="actions"><button onclick="window.print()">Print / Save as PDF</button></div>
  <h1>${esc(input.title)}</h1>
  <p class="meta">Partner shortlist · ${esc(when.slice(0, 19).replace('T', ' '))} UTC
    ${input.purpose ? ` · ${esc(input.purpose)}` : ''}
    ${input.area || input.postcode ? ` · ${esc([input.area, input.postcode].filter(Boolean).join(' · '))}` : ''}
  </p>

  <h2>Local need</h2>
  ${
		input.areaBrief
			? `<div class="card">
    <div class="grid">
      <div class="stat"><span>Population</span><strong>${need?.populationTotal?.toLocaleString('en-GB') ?? '—'}</strong></div>
      <div class="stat"><span>IMD decile</span><strong>${need?.imdDecile ?? '—'}</strong></div>
      <div class="stat"><span>Income</span><strong>${need?.incomeDecile ?? '—'}</strong></div>
      <div class="stat"><span>Health</span><strong>${need?.healthDecile ?? '—'}</strong></div>
    </div>
    <p class="mute" style="margin:0.65rem 0 0">Age mix: ${esc(need?.ageBands.map((b) => `${b.label} ${b.pct}%`).join('; ') || '—')}
    · Assets: ${input.areaBrief.assets.schools.length} schools, ${input.areaBrief.assets.care.length} care, ${input.areaBrief.assets.leisure.length} leisure</p>
    ${input.gap ? `<p style="margin:0.55rem 0 0"><strong>${esc(input.gap.headline)}</strong> — ${esc(input.gap.detail)}</p>` : ''}
  </div>`
			: `<p class="mute">No area brief attached.</p>`
	}

  <h2>Who to contact first</h2>
  <table>
    <thead><tr><th>#</th><th>Organisation</th><th>Income</th><th>Match</th><th>Website</th></tr></thead>
    <tbody>${peers || '<tr><td colspan="5">No peers selected.</td></tr>'}</tbody>
  </table>

  <h2>Shared trustees</h2>
  ${trustees ? `<ul>${trustees}</ul>` : `<p class="mute">No shared trustees in this shortlist.</p>`}

  <p class="mute" style="margin-top:1.4rem">Public register / open data only. Not an eligibility or partnership recommendation.</p>
</body>
</html>`;
}

export function openPartnerPackPrint(input: PartnerPackInput) {
	const html = buildPartnerPackHtml(input);
	const win = window.open('', '_blank', 'noopener,noreferrer,width=960,height=800');
	if (!win) throw new Error('Pop-up blocked — allow pop-ups to export the partner pack.');
	win.document.open();
	win.document.write(html);
	win.document.close();
}
