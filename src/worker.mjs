// Tiny LIS on Cloudflare Workers. The files in public/ are served by Workers static assets without running this
// code; only the requests that match no file come here, which in practice is /api/*. The live data is cached in the
// edge cache of the data centre that answers, so each one asks upstream at most once per TTL however many people
// are watching through it.
import { TTL, loadAircraft, loadWeather, loadFlight, flightQuery } from './upstream.mjs'

const json = (value, status = 200, cacheControl = 'no-store') =>
	new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json', 'cache-control': cacheControl, 'x-content-type-options': 'nosniff' } })

// Requests already under way in this isolate, so a burst of visitors arriving on an expired entry shares one
// upstream request instead of making one each.
const pending = new Map()

// Answers `name` from the edge cache, or loads it and stores it for `ttl` seconds. A second copy is kept for
// `keep` seconds and served, marked stale, when upstream fails.
async function cached(request, ctx, name, ttl, keep, load) {
	const cache = caches.default
	const fresh = new Request(new URL(`/__cache/${name}`, request.url))
	const last = new Request(new URL(`/__cache/${name}/last`, request.url))
	const hit = await cache.match(fresh)
	if (hit) return hit

	let job = pending.get(name)
	if (!job) {
		job = load().finally(() => pending.delete(name))
		pending.set(name, job)
	}
	let value
	try {
		value = await job
	} catch (err) {
		const old = keep && (await cache.match(last))
		if (old) return json({ ...(await old.json()), stale: true })
		return json({ error: err.message }, 502)
	}
	// The browser may reuse the answer for as long as the edge does, which also spares it a request.
	ctx.waitUntil(cache.put(fresh, json(value, 200, `public, max-age=${ttl}`)))
	if (keep) ctx.waitUntil(cache.put(last, json(value, 200, `public, max-age=${keep}`)))
	return json(value, 200, `public, max-age=${ttl}`)
}

export default {
	async fetch(request, env, ctx) {
		const url = new URL(request.url)
		if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request)
		if (request.method !== 'GET' && request.method !== 'HEAD') return json({ error: 'method not allowed' }, 405)

		if (url.pathname === '/api/aircraft') return cached(request, ctx, 'aircraft', TTL.aircraft, 60, loadAircraft)
		if (url.pathname === '/api/weather') return cached(request, ctx, 'weather', TTL.weather, 3600, loadWeather)
		if (url.pathname === '/api/flight') {
			const query = flightQuery(url.searchParams)
			if (!query) return json({ error: 'bad hex or callsign' }, 400)
			return cached(request, ctx, `flight/${query.hex}/${query.callsign || '-'}`, TTL.flight, 0, () => loadFlight(query.hex, query.callsign))
		}
		return json({ error: 'unknown endpoint' }, 404)
	},
}
