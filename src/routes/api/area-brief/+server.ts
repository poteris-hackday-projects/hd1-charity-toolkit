import { json } from '@sveltejs/kit';
import { buildAreaBrief } from '#lib/server/area.js';
import type { RequestHandler } from './$types.js';

export const GET: RequestHandler = async ({ url }) => {
	const postcode = (url.searchParams.get('postcode') ?? '').trim();
	const radius = Number(url.searchParams.get('radius') ?? 5);
	if (!postcode) return json({ error: 'postcode required' }, { status: 400 });
	if (postcode.length > 12) return json({ error: 'invalid postcode' }, { status: 400 });

	const brief = await buildAreaBrief(postcode, radius);
	if (!brief) return json({ error: 'Could not resolve postcode' }, { status: 404 });
	return json({ brief });
};
