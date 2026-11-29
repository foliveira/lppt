// Tiny LIS on Cloudflare Workers. The files in public/ are served by Workers static assets without running this
// code; only the requests that match no file come here, which in practice is /api/*.
//
// All live data comes from one Durable Object, FeedHub. There is a single instance of it for the whole world, and it
// is the only thing that talks to the upstream services: it asks each of them once per interval and hands the answer
// to every connected browser over a server-sent event stream. So adsb.fi sees one request every two seconds from
// this site while anyone is watching, and none when nobody is.
import { DurableObject } from 'cloudflare:workers'
import { TTL, flightQuery } from './upstream.mjs'
import { Hub, sse } from './hub.mjs'

const json = (value, status = 200, cacheControl = 'no-store') =>
	new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json', 'cache-control': cacheControl, 'x-content-type-options': 'nosniff' } })

export class FeedHub extends DurableObject {
	hub = new Hub()

	async fetch(request) {
		const url = new URL(request.url)
		try {
			if (url.pathname === '/api/stream') return this.stream(request)
			if (url.pathname === '/api/aircraft') return json(await this.hub.aircraftNow())
			if (url.pathname === '/api/weather') return json(await this.hub.weatherNow(), 200, 'public, max-age=60')
			if (url.pathname === '/api/flight') {
				const query = flightQuery(url.searchParams)
				if (!query) return json({ error: 'bad hex or callsign' }, 400)
				return json(await this.hub.flight(query.hex, query.callsign), 200, `public, max-age=${TTL.flight}`)
			}
			return json({ error: 'unknown endpoint' }, 404)
		} catch (err) {
			return json({ error: err.message }, 502)
		}
	}

	// One browser's stream. The open response keeps this object in memory, and with it the Hub's timer; when the
	// last stream closes the Hub stops asking upstream and the object is free to be put to sleep.
	stream(request) {
		const encoder = new TextEncoder()
		let leave = () => {}
		const body = new ReadableStream({
			start: (controller) => {
				controller.enqueue(encoder.encode('retry: 3000\n\n'))
				// enqueue throws once the browser has gone, which is how the Hub learns to drop this subscriber.
				leave = this.hub.subscribe((event, value) => controller.enqueue(encoder.encode(sse(event, value))))
			},
			cancel: () => leave(),
		})
		request.signal?.addEventListener('abort', () => leave())
		return new Response(body, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } })
	}
}

export default {
	async fetch(request, env, ctx) {
		const url = new URL(request.url)
		if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request)
		if (request.method !== 'GET' && request.method !== 'HEAD') return json({ error: 'method not allowed' }, 405)

		// The same name always reaches the same object. It is created in western Europe, near Lisbon and adsb.fi.
		const hub = env.HUB.get(env.HUB.idFromName('lis'), { locationHint: 'weur' })

		// Route lookups never change within their six hours, so the edge cache answers repeats without waking the hub.
		if (url.pathname === '/api/flight') {
			const hit = await caches.default.match(request)
			if (hit) return hit
			const res = await hub.fetch(request)
			if (res.ok) ctx.waitUntil(caches.default.put(request, res.clone()))
			return res
		}
		return hub.fetch(request)
	},
}
