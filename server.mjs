// Tiny LIS server for local use: serves public/ and proxies the live data, so the browser only ever talks to this
// origin and the upstream services see one polite, cached client. No dependencies. Run: node server.mjs
// The deployed site runs src/worker.mjs on Cloudflare instead; both share src/upstream.mjs.
import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
import { extname, join, normalize, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { TTL, loadAircraft, loadWeather, loadFlight, flightQuery } from './src/upstream.mjs'

const PORT = +process.env.PORT || 8020
const PUBLIC = join(fileURLToPath(new URL('.', import.meta.url)), 'public')

// One upstream request at a time per source, its answer reused for `ttl` seconds; a failed refresh serves the last
// good answer marked stale.
function cached(ttl, load) {
	let value = null
	let at = 0
	let pending = null
	return async () => {
		if (value && Date.now() - at < ttl * 1000) return value
		pending ??= load()
			.then((v) => {
				value = v
				at = Date.now()
				return v
			})
			.catch((err) => {
				if (value) return { ...value, stale: true }
				throw err
			})
			.finally(() => {
				pending = null
			})
		return pending
	}
}

const aircraft = cached(TTL.aircraft, loadAircraft)
const weather = cached(TTL.weather, loadWeather)

const flights = new Map()
async function flight(hex, callsign) {
	const key = `${hex}:${callsign}`
	const hit = flights.get(key)
	if (hit && Date.now() - hit.at < TTL.flight * 1000) return hit.value
	let value
	try {
		value = await loadFlight(hex, callsign)
	} catch {
		return { aircraft: null, route: null } // a network failure is not cached
	}
	if (flights.size > 2000) flights.delete(flights.keys().next().value)
	flights.set(key, { at: Date.now(), value })
	return value
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.webp': 'image/webp' }
const zipped = new Map()

function send(req, res, status, body, type, cache = 'no-store') {
	const headers = { 'content-type': type, 'cache-control': cache, 'x-content-type-options': 'nosniff' }
	if (body.length > 1024 && /\bgzip\b/.test(req.headers['accept-encoding'] || '') && /json|javascript|html|css|svg/.test(type)) {
		body = gzipSync(body)
		headers['content-encoding'] = 'gzip'
		headers.vary = 'accept-encoding'
	}
	res.writeHead(status, headers).end(body)
}
const sendJson = (req, res, status, value, cache) => send(req, res, status, Buffer.from(JSON.stringify(value)), 'application/json', cache)

async function serveFile(req, res, pathname) {
	const rel = normalize(decodeURIComponent(pathname)).replace(/^([/\\])+/, '')
	const file = join(PUBLIC, rel === '' || rel === '.' ? 'index.html' : rel)
	if (file !== PUBLIC && !file.startsWith(PUBLIC + sep)) return send(req, res, 403, Buffer.from('Forbidden'), 'text/plain')
	// _headers is configuration for Cloudflare's static assets, not a page.
	if (rel.startsWith('_')) return send(req, res, 404, Buffer.from('Not found'), 'text/plain')
	try {
		const info = await stat(file)
		if (!info.isFile()) throw new Error('not a file')
		const type = TYPES[extname(file)] || 'application/octet-stream'
		const cache = file.includes(`${sep}data${sep}`) ? 'public, max-age=3600' : 'no-cache'
		// The map file is a few megabytes, so its compressed form is made once and kept.
		const key = `${file}:${info.mtimeMs}`
		if (/\bgzip\b/.test(req.headers['accept-encoding'] || '') && info.size > 200_000) {
			if (!zipped.has(key)) zipped.set(key, gzipSync(await readFile(file)))
			return res.writeHead(200, { 'content-type': type, 'cache-control': cache, 'content-encoding': 'gzip', vary: 'accept-encoding' }).end(zipped.get(key))
		}
		send(req, res, 200, await readFile(file), type, cache)
	} catch {
		send(req, res, 404, Buffer.from('Not found'), 'text/plain')
	}
}

createServer(async (req, res) => {
	try {
		const url = new URL(req.url, 'http://localhost')
		if (req.method !== 'GET' && req.method !== 'HEAD') return send(req, res, 405, Buffer.from('Method not allowed'), 'text/plain')
		if (url.pathname === '/api/aircraft') return sendJson(req, res, 200, await aircraft())
		if (url.pathname === '/api/weather') return sendJson(req, res, 200, await weather(), 'public, max-age=60')
		if (url.pathname === '/api/flight') {
			const query = flightQuery(url.searchParams)
			if (!query) return sendJson(req, res, 400, { error: 'bad hex or callsign' })
			return sendJson(req, res, 200, await flight(query.hex, query.callsign), 'public, max-age=600')
		}
		if (url.pathname.startsWith('/api/')) return sendJson(req, res, 404, { error: 'unknown endpoint' })
		await serveFile(req, res, url.pathname)
	} catch (err) {
		console.error(`${req.url}: ${err.message}`)
		if (!res.headersSent) sendJson(req, res, 502, { error: err.message })
		else res.end()
	}
}).listen(PORT, () => console.log(`Tiny LIS on http://localhost:${PORT}`))
