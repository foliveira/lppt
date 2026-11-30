// The live data sources, each as a plain function that asks upstream once and returns the trimmed answer.
// Caching is left to the caller, because it differs between the Node server (memory) and the Cloudflare Worker
// (the edge cache). Only `fetch` and other web standards are used here, so both can import this file.

export const AIRPORT = { lat: 38.7756, lon: -9.1354, icao: 'LPPT' }
const RADIUS_NM = 7
const UA = 'airport-map/0.1'

// How long each answer may be reused, in seconds.
export const TTL = { aircraft: 2, weather: 300, flight: 6 * 3600, metro: 15, traffic: 900 }

// A callsign as transponders send it. They pad it to eight characters with '@', which stands for a blank, so an
// aircraft that sends none arrives as '@@@@@@@@'. Both are read as spaces and trimmed away.
export const callsign = (value) => (typeof value === 'string' ? value.replace(/@/g, ' ').trim() : '')

async function getJson(url, ms = 8000) {
	const res = await fetch(url, { headers: { 'user-agent': UA, accept: 'application/json' }, signal: AbortSignal.timeout(ms) })
	if (!res.ok) throw Object.assign(new Error(`${new URL(url).host} answered ${res.status}`), { status: res.status, retryAfter: +res.headers.get('retry-after') || 0 })
	return res.json()
}

// Community ADS-B networks that serve the same readsb-style JSON, in order of preference. `every` is the shortest
// time in seconds between two requests to that feed that its limits allow:
// - adsb.fi asks for at most one request a second, but answers 403 to Cloudflare Workers.
// - adsb.lol allows 500 requests a day per address (its x-ratelimit headers say so), which is one every 173 s. It is
//   a last resort that keeps the map from being empty, not a live feed.
const FEEDS = [
	{ name: 'adsb.fi', every: 2, url: `https://opendata.adsb.fi/api/v3/lat/${AIRPORT.lat}/lon/${AIRPORT.lon}/dist/${RADIUS_NM}` },
	{ name: 'adsb.lol', every: 180, url: `https://api.adsb.lol/v2/point/${AIRPORT.lat}/${AIRPORT.lon}/${RADIUS_NM}` },
]
// When each feed may next be asked. A feed that refuses us is left alone for a while instead of being asked again
// every two seconds: 15 minutes after a 403, and after a 429 for as long as it says, or 5 minutes.
const notBefore = FEEDS.map(() => 0)

export async function loadAircraft() {
	let data = null
	let source = ''
	const errors = []
	for (let at = 0; at < FEEDS.length && !data; at++) {
		const feed = FEEDS[at]
		if (Date.now() < notBefore[at]) {
			errors.push(`${feed.name} is resting`)
			continue
		}
		notBefore[at] = Date.now() + feed.every * 1000 - 200
		try {
			const answer = await getJson(feed.url, 5000)
			if (!Array.isArray(answer.ac || answer.aircraft)) throw new Error(`${feed.name} sent no aircraft list`)
			data = answer
			source = feed.name
		} catch (err) {
			errors.push(err.status || err.message.startsWith(feed.name) ? err.message : `${feed.name}: ${err.message}`)
			if (err.status === 403) notBefore[at] = Date.now() + 15 * 60000
			else if (err.status === 429) notBefore[at] = Date.now() + (err.retryAfter || 300) * 1000
		}
	}
	if (!data) throw new Error(errors.join('; '))
	const now = data.now || Date.now()
	const ac = []
	for (const a of data.ac || data.aircraft || []) {
		if (typeof a.lat !== 'number' || typeof a.lon !== 'number') continue
		const ground = a.alt_baro === 'ground'
		ac.push({
			hex: a.hex,
			flight: callsign(a.flight),
			reg: a.r || '',
			type: a.t || '',
			desc: a.desc || '',
			cat: a.category || '',
			lat: a.lat,
			lon: a.lon,
			ground,
			alt: ground ? 0 : (a.alt_baro ?? a.alt_geom ?? null),
			gs: a.gs ?? null,
			track: a.track ?? null,
			heading: a.true_heading ?? a.mag_heading ?? null,
			vs: a.baro_rate ?? a.geom_rate ?? null,
			squawk: a.squawk || '',
			seen: a.seen_pos ?? a.seen ?? 0,
		})
	}
	return { now, source, ac }
}

export async function loadWeather() {
	const [metar] = await getJson(`https://aviationweather.gov/api/data/metar?ids=${AIRPORT.icao}&format=json`)
	if (!metar) throw new Error('no METAR')
	return {
		raw: metar.rawOb,
		time: metar.reportTime,
		temp: metar.temp,
		dewp: metar.dewp,
		wdir: metar.wdir,
		wspd: metar.wspd,
		wgst: metar.wgst ?? null,
		visib: metar.visib,
		qnh: metar.altim,
		wx: metar.wxString || '',
		clouds: metar.clouds || [],
		cat: metar.fltCat || '',
	}
}

// A snapshot that arrived from outside (pushed by the feeder) rebuilt field by field, so that only values of the
// expected kinds reach the browsers whatever was sent. Returns null if it is not a snapshot at all.
export function cleanSnapshot(data) {
	if (!data || typeof data !== 'object' || !Array.isArray(data.ac) || data.ac.length > 400) return null
	const text = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '')
	const number = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
	const ac = []
	for (const a of data.ac) {
		// RegExp.test turns its argument into a string, so the type is checked first: 123456 or ['4ca123'] would pass.
		if (!a || typeof a !== 'object' || typeof a.hex !== 'string' || !/^~?[0-9a-f]{6}$/.test(a.hex) || number(a.lat) === null || number(a.lon) === null) continue
		ac.push({
			hex: a.hex,
			flight: callsign(text(a.flight, 8)),
			reg: text(a.reg, 12),
			type: text(a.type, 4),
			desc: text(a.desc, 60),
			cat: text(a.cat, 2),
			lat: a.lat,
			lon: a.lon,
			ground: a.ground === true,
			alt: number(a.alt),
			gs: number(a.gs),
			track: number(a.track),
			heading: number(a.heading),
			vs: number(a.vs),
			squawk: text(a.squawk, 4),
			seen: number(a.seen) ?? 0,
		})
	}
	return { now: number(data.now) ?? Date.now(), source: text(data.source, 20), ac }
}

// The values accepted for a flight lookup. Both end up in an upstream URL, so nothing else gets through.
export function flightQuery(params) {
	const hex = (params.get('hex') || '').toLowerCase()
	const callsign = (params.get('callsign') || '').toUpperCase()
	return /^[0-9a-f]{6}$/.test(hex) && /^[A-Z0-9]{0,8}$/.test(callsign) ? { hex, callsign } : null
}

// Route and airframe from adsbdb. An aircraft or callsign it does not know is an ordinary answer with nulls, which
// callers cache too, so the same unknown is not asked for on every click. A network failure or a server error
// throws.
export async function loadFlight(hex, callsign) {
	const ask = async (query) => {
		const res = await fetch(`https://api.adsbdb.com/v0/aircraft/${hex}${query}`, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(8000) })
		const body = await res.json().catch(() => null)
		// An unknown aircraft or callsign is a 404 with a JSON body. A server error, or an answer that is not JSON at
		// all (a proxy's error page), is a failure and must not be mistaken for "unknown".
		if (res.status >= 500 || body === null) throw new Error(`api.adsbdb.com answered ${res.status}`)
		return body.response && typeof body.response === 'object' ? body.response : null
	}
	// Asked for with a callsign it does not know, adsbdb answers with nothing at all, so the airframe is then asked
	// for on its own.
	const r = (callsign && (await ask(`?callsign=${callsign}`))) || (await ask(''))
	if (!r) return { aircraft: null, route: null }
	const a = r.aircraft
	const f = r.flightroute
	const place = (p) => p && { iata: p.iata_code, icao: p.icao_code, city: p.municipality, name: p.name, country: p.country_name }
	return {
		aircraft: a ? { type: a.type, manufacturer: a.manufacturer, owner: a.registered_owner, country: a.registered_owner_country_name, reg: a.registration } : null,
		route: f ? { airline: f.airline?.name || '', iata: f.callsign_iata || '', origin: place(f.origin), destination: place(f.destination) } : null,
	}
}

// ---------------------------------------------------------------- Metro de Lisboa

const ML = 'https://api.metrolisboa.pt:8243'
const ML_API = `${ML}/estadoServicoML/1.0.1`

// A platform's time, 'YYYYMMDDhhmmss' in Lisbon, as milliseconds. It is read as if it were UTC: only the differences
// between the times of one answer are used, never the time itself.
function platformTime(hora) {
	const m = typeof hora === 'string' && /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)$/.exec(hora)
	return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : NaN
}

const STALE = 120 // seconds behind the newest platform after which a platform's times are no longer believed

// The Metro's waiting times, trimmed. Upstream there is one entry for each platform with its next three trains and
// the seconds until each arrives; here each platform is [station, destination, age, units, train, seconds, ...]:
// `age` is how many seconds older its times are than the newest in the answer, and `units` how many units the trains
// are made of (1 or 2, of three cars each). Platforms without a train, or whose times are old (a platform out of use
// keeps its last answer for months), are left out, and so is every value that is not of the expected kind. Returns
// null if `resposta` is not a list of platforms at all.
export function cleanMetro(resposta, now = Date.now()) {
	if (!Array.isArray(resposta) || resposta.length > 400) return null
	const times = resposta.map((p) => platformTime(p?.hora))
	const newest = times.reduce((max, t) => (t > max ? t : max), -Infinity)
	const platforms = []
	resposta.forEach((p, i) => {
		const age = (newest - times[i]) / 1000
		if (!p || typeof p !== 'object' || !(age <= STALE)) return
		if (typeof p.stop_id !== 'string' || !/^[A-Z]{2}$/.test(p.stop_id) || typeof p.destino !== 'string' || !/^\d{1,3}$/.test(p.destino)) return
		const row = [p.stop_id, p.destino, age, p.UT === 1 ? 1 : 2]
		for (const n of ['', '2', '3']) {
			const train = p['comboio' + n]
			const secs = p['tempoChegada' + (n || '1')]
			if (typeof train !== 'string' || !/^\d{1,3}[A-D]$/.test(train) || typeof secs !== 'number' || !(secs >= 0 && secs <= 7200)) continue
			row.push(train, Math.round(secs))
		}
		if (row.length > 4) platforms.push(row)
	})
	return { now, platforms }
}

// Makes the function that asks the Metro for its waiting times. `key` and `secret` are the consumer key and secret
// of an application in the Metro's API store. They are exchanged for a token that lasts about an hour, which is
// kept and renewed a minute before it runs out, or at once if the Metro stops taking it.
export function metroLoader({ key, secret }) {
	let token = ''
	let until = 0
	const signIn = async () => {
		const res = await fetch(`${ML}/token`, {
			method: 'POST',
			headers: { authorization: `Basic ${btoa(`${key}:${secret}`)}`, 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json', 'user-agent': UA },
			body: 'grant_type=client_credentials',
			signal: AbortSignal.timeout(8000),
		})
		// The answer's body is not put in the error: it can name the application.
		if (!res.ok) throw Object.assign(new Error(`api.metrolisboa.pt refused the key (${res.status})`), { status: res.status })
		const body = await res.json()
		if (typeof body?.access_token !== 'string' || !body.access_token) throw new Error('api.metrolisboa.pt sent no token')
		token = body.access_token
		until = Date.now() + (Math.min(Math.max(+body.expires_in || 3600, 120), 86400) - 60) * 1000
	}
	const ask = () => fetch(`${ML_API}/tempoEspera/Estacao/todos`, { headers: { authorization: `Bearer ${token}`, accept: 'application/json', 'user-agent': UA }, signal: AbortSignal.timeout(8000) })
	return async function loadMetro() {
		if (!token || Date.now() >= until) await signIn()
		let res = await ask()
		if (res.status === 401) {
			await signIn()
			res = await ask()
		}
		if (!res.ok) throw Object.assign(new Error(`api.metrolisboa.pt answered ${res.status}`), { status: res.status })
		const body = await res.json()
		const clean = body?.codigo === '200' ? cleanMetro(body.resposta) : null
		if (!clean) throw new Error('api.metrolisboa.pt sent no waiting times')
		return clean
	}
}

// ---------------------------------------------------------------- road traffic from HERE

const HERE_FLOW = 'https://data.traffic.hereapi.com/v7/flow'
// The map's own box (BBOX in scripts/build-map.mjs).
const ROADS = { w: -9.1875, s: 38.735, e: -9.085, n: 38.815 }

// HERE's traffic flow, trimmed. Upstream each result is a stretch of road in one direction, with its shape as a
// chain of links and how the traffic on it is moving. Here each link is a row [speed, free, jam, lat, lon, lat,
// lon, ...]: `speed` is how fast the traffic is going and `free` how fast it goes on an empty road, both in metres
// a second, and `jam` is HERE's jam factor from 0 (flowing freely) to 10 (closed). The points run the way the
// traffic does. Stretches HERE is only guessing at (a confidence under 0.5, which means it is quoting the speed
// limit) are left out, and so is every value that is not of the expected kind. Returns null if `results` is not a
// list at all.
const MAX_ROWS = 8000
export function cleanTraffic(results, now = Date.now()) {
	if (!Array.isArray(results) || results.length > 20000) return null
	const number = (v) => typeof v === 'number' && Number.isFinite(v)
	const r1 = (v) => Math.round(v * 10) / 10
	const r5 = (v) => Math.round(v * 1e5) / 1e5
	const roads = []
	for (const result of results) {
		const flow = result?.currentFlow
		const links = result?.location?.shape?.links
		if (!flow || typeof flow !== 'object' || !Array.isArray(links)) continue
		const closed = flow.traversability === 'closed'
		if (!closed && !(number(flow.speed) && flow.speed >= 0 && number(flow.freeFlow) && flow.freeFlow > 0 && number(flow.jamFactor))) continue
		if (!closed && number(flow.confidence) && flow.confidence < 0.5) continue
		const head = closed ? [0, number(flow.freeFlow) && flow.freeFlow > 0 ? r1(Math.min(flow.freeFlow, 70)) : 0, 10] : [r1(Math.min(flow.speed, 70)), r1(Math.min(flow.freeFlow, 70)), r1(Math.min(10, Math.max(0, flow.jamFactor)))]
		for (const link of links) {
			if (!Array.isArray(link?.points) || link.points.length > 500) continue
			const row = [...head]
			for (const p of link.points) if (number(p?.lat) && number(p?.lng) && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180) row.push(r5(p.lat), r5(p.lng))
			if (row.length >= 7 && roads.length < MAX_ROWS) roads.push(row)
		}
	}
	return { now, roads }
}

// Makes the function that asks HERE how the traffic is moving on the bigger roads of the map. `key` is the API key
// of an application on the HERE platform (see docs/cars.md).
export function trafficLoader({ key }) {
	const url = `${HERE_FLOW}?in=bbox:${ROADS.w},${ROADS.s},${ROADS.e},${ROADS.n}&locationReferencing=shape&functionalClasses=1,2,3,4&apiKey=${encodeURIComponent(key)}`
	return async function loadTraffic() {
		const res = await fetch(url, { headers: { 'user-agent': UA, accept: 'application/json' }, signal: AbortSignal.timeout(15000) })
		// Neither the address nor the answer's body is put in the error: the address holds the key.
		if (!res.ok) throw Object.assign(new Error(`data.traffic.hereapi.com answered ${res.status}`), { status: res.status })
		const clean = cleanTraffic((await res.json())?.results)
		if (!clean) throw new Error('data.traffic.hereapi.com sent no traffic')
		return clean
	}
}
