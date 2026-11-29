// The three live data sources, each as a plain function that asks upstream once and returns the trimmed answer.
// Caching is left to the caller, because it differs between the Node server (memory) and the Cloudflare Worker
// (the edge cache). Only `fetch` and other web standards are used here, so both can import this file.

export const AIRPORT = { lat: 38.7756, lon: -9.1354, icao: 'LPPT' }
const RADIUS_NM = 7
const UA = 'tiny-airport-map/0.1'

// How long each answer may be reused, in seconds.
export const TTL = { aircraft: 2, weather: 300, flight: 6 * 3600 }

async function getJson(url, ms = 8000) {
	const res = await fetch(url, { headers: { 'user-agent': UA, accept: 'application/json' }, signal: AbortSignal.timeout(ms) })
	if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status}`)
	return res.json()
}

// Community ADS-B networks that serve the same readsb-style JSON. Each asks for at most about one request a
// second. Some refuse requests from particular networks (adsb.fi answers 403 to Cloudflare Workers), so when one
// fails the next is tried, and whichever answered last is asked first from then on.
const FEEDS = [
	{ name: 'adsb.fi', url: `https://opendata.adsb.fi/api/v3/lat/${AIRPORT.lat}/lon/${AIRPORT.lon}/dist/${RADIUS_NM}` },
	{ name: 'adsb.lol', url: `https://api.adsb.lol/v2/point/${AIRPORT.lat}/${AIRPORT.lon}/${RADIUS_NM}` },
]
let preferred = 0

export async function loadAircraft() {
	let data = null
	let source = ''
	const errors = []
	for (let i = 0; i < FEEDS.length && !data; i++) {
		const at = (preferred + i) % FEEDS.length
		try {
			const answer = await getJson(FEEDS[at].url, 5000)
			if (!Array.isArray(answer.ac || answer.aircraft)) throw new Error(`${FEEDS[at].name} sent no aircraft list`)
			data = answer
			source = FEEDS[at].name
			preferred = at
		} catch (err) {
			errors.push(err.message)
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
			flight: (a.flight || '').trim(),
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

// The values accepted for a flight lookup. Both end up in an upstream URL, so nothing else gets through.
export function flightQuery(params) {
	const hex = (params.get('hex') || '').toLowerCase()
	const callsign = (params.get('callsign') || '').toUpperCase()
	return /^[0-9a-f]{6}$/.test(hex) && /^[A-Z0-9]{0,8}$/.test(callsign) ? { hex, callsign } : null
}

// Route and airframe from adsbdb. An aircraft or callsign it does not know is an ordinary answer with nulls, which
// callers cache too, so the same unknown is not asked for on every click. A network failure throws.
export async function loadFlight(hex, callsign) {
	const ask = async (query) => {
		const res = await fetch(`https://api.adsbdb.com/v0/aircraft/${hex}${query}`, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(8000) })
		const body = await res.json().catch(() => null)
		return body?.response && typeof body.response === 'object' ? body.response : null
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
