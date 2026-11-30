// The upstream requests in src/upstream.mjs, against a stubbed fetch: loadAircraft (two feeds, with rest periods),
// loadWeather, loadFlight, the Metro's waiting times (metroLoader and cleanMetro) and HERE's road traffic
// (trafficLoader and cleanTraffic).
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { FI, LOL, WX, DB, adsbdb, answer, count, flightInfo, hostOf, metar, readsb, refuseNetwork, snapshot, stubFetch } from './helpers.mjs'

refuseNetwork()

// src/upstream.mjs keeps, for the whole process, when each aircraft feed may next be asked. Each test imports its own
// copy (a different query string makes a separate module), so no test sees what another left behind.
let copies = 0
const fresh = () => import(`../src/upstream.mjs?copy=${++copies}`)

// Mocks the clock and returns `at(ms)`, which sets it to `ms` after the start.
function clock(t, start = Date.UTC(2030, 0, 1)) {
	t.mock.timers.enable({ apis: ['Date'], now: start })
	return (ms) => t.mock.timers.setTime(start + ms)
}

const feeds = ({ fi = () => answer(readsb()), lol = () => answer(readsb()) } = {}) =>
	(url) => (hostOf(url) === FI ? fi(url) : hostOf(url) === LOL ? lol(url) : Promise.reject(new TypeError(`unexpected ${url}`)))

describe('loadAircraft', () => {
	test("reads a callsign of '@' as none", async (t) => {
		const { loadAircraft } = await fresh()
		clock(t)
		stubFetch(t, () => answer({ now: 1, ac: [{ hex: '4ca123', lat: 38.77, lon: -9.13, flight: '@@@@@@@@', r: 'CS-TJE' }] }))
		const { ac } = await loadAircraft()
		assert.equal(ac[0].flight, '')
		assert.equal(ac[0].reg, 'CS-TJE')
	})

	test('maps a readsb answer to the trimmed shape', async (t) => {
		const { loadAircraft, cleanSnapshot } = await fresh()
		clock(t)
		const calls = stubFetch(t, () =>
			answer({
				now: 1_900_000_000_123,
				total: 5,
				ac: [
					{ hex: '4ca123', flight: 'TAP123  ', r: 'CS-TVA', t: 'A20N', desc: 'AIRBUS A-320neo', category: 'A3', lat: 38.79, lon: -9.13, alt_baro: 1200, alt_geom: 1300, gs: 140, track: 21, true_heading: 20, mag_heading: 22, baro_rate: -640, geom_rate: -600, squawk: '1234', seen_pos: 0.4, seen: 0.1, rssi: -20, messages: 999 },
					{ hex: '4ca456', flight: 'RYR1', lat: 38.77, lon: -9.13, alt_baro: 'ground', alt_geom: 400, gs: 12 },
					{ hex: '4ca789', flight: 'NOPOS', alt_baro: 3000 },
					{ hex: '4caabc', lat: '38.7', lon: -9.1, alt_baro: 3000 },
					{ hex: '~2a0001', lat: 38.79, lon: -9.14, alt_geom: 2500, mag_heading: 90, geom_rate: 128, seen: 3 },
				],
			}),
		)
		const got = await loadAircraft()
		assert.deepEqual(calls, ['https://opendata.adsb.fi/api/v3/lat/38.7756/lon/-9.1354/dist/7'])
		const blank = { reg: '', type: '', desc: '', cat: '', squawk: '' }
		assert.deepEqual(got, {
			now: 1_900_000_000_123,
			source: 'adsb.fi',
			ac: [
				{ hex: '4ca123', flight: 'TAP123', reg: 'CS-TVA', type: 'A20N', desc: 'AIRBUS A-320neo', cat: 'A3', lat: 38.79, lon: -9.13, ground: false, alt: 1200, gs: 140, track: 21, heading: 20, vs: -640, squawk: '1234', seen: 0.4 },
				{ ...blank, hex: '4ca456', flight: 'RYR1', lat: 38.77, lon: -9.13, ground: true, alt: 0, gs: 12, track: null, heading: null, vs: null, seen: 0 },
				{ ...blank, hex: '~2a0001', flight: '', lat: 38.79, lon: -9.14, ground: false, alt: 2500, gs: null, track: null, heading: 90, vs: 128, seen: 3 },
			],
		})
		// The feeder sends snapshots of this same shape, and the Worker must let them through untouched.
		assert.deepEqual(cleanSnapshot(got), got)
	})

	test("reads an older answer's aircraft list, and takes the current time when it has none", async (t) => {
		const { loadAircraft } = await fresh()
		clock(t, 1_950_000_000_000)
		const { ac } = readsb()
		stubFetch(t, () => answer({ aircraft: ac }))
		assert.deepEqual(await loadAircraft(), { ...snapshot(1_950_000_000_000), source: 'adsb.fi' })
	})

	test('falls back to adsb.lol when adsb.fi answers 403, and leaves adsb.fi alone for 15 minutes', async (t) => {
		const { loadAircraft } = await fresh()
		const at = clock(t)
		let fiRefuses = true
		const calls = stubFetch(t, feeds({ fi: () => (fiRefuses ? answer({ error: 'forbidden' }, 403) : answer(readsb())) }))
		const hosts = () => calls.map(hostOf)

		assert.equal((await loadAircraft()).source, 'adsb.lol')
		assert.deepEqual(hosts(), [FI, LOL])

		// Two seconds on, adsb.fi is resting after its 403 and adsb.lol is within its 180 s, so nobody is asked.
		at(2000)
		await assert.rejects(loadAircraft(), { message: 'adsb.fi is resting; adsb.lol is resting' })
		assert.deepEqual(hosts(), [FI, LOL])

		at(180_000)
		assert.equal((await loadAircraft()).source, 'adsb.lol')
		at(15 * 60_000 - 1)
		assert.equal((await loadAircraft()).source, 'adsb.lol')
		assert.deepEqual(hosts(), [FI, LOL, LOL, LOL])

		fiRefuses = false
		at(15 * 60_000)
		assert.equal((await loadAircraft()).source, 'adsb.fi')
		assert.deepEqual(hosts(), [FI, LOL, LOL, LOL, FI])
	})

	test('after a 429, a feed rests for as long as retry-after says', async (t) => {
		const { loadAircraft } = await fresh()
		const at = clock(t)
		const calls = stubFetch(t, feeds({ fi: () => answer('', 429, { 'retry-after': '30' }), lol: () => answer('', 500) }))
		await assert.rejects(loadAircraft())
		assert.equal(count(calls, FI), 1)
		at(29_999)
		await assert.rejects(loadAircraft(), /adsb\.fi is resting/)
		assert.equal(count(calls, FI), 1)
		at(30_000)
		await assert.rejects(loadAircraft(), /opendata\.adsb\.fi answered 429/)
		assert.equal(count(calls, FI), 2)
	})

	test('after a 429 without a usable retry-after, a feed rests five minutes', async (t) => {
		let headers
		const calls = stubFetch(t, feeds({ fi: () => answer('', 429, headers), lol: () => answer('', 500) }))
		for (headers of [{}, { 'retry-after': 'soon' }, { 'retry-after': 'Wed, 21 Oct 2026 07:28:00 GMT' }, { 'retry-after': '0' }]) {
			const { loadAircraft } = await fresh()
			const at = clock(t)
			const before = count(calls, FI)
			await assert.rejects(loadAircraft())
			at(299_999)
			await assert.rejects(loadAircraft(), /adsb\.fi is resting/)
			assert.equal(count(calls, FI), before + 1, JSON.stringify(headers))
			at(300_000)
			await assert.rejects(loadAircraft(), /opendata\.adsb\.fi answered 429/)
			assert.equal(count(calls, FI), before + 2, JSON.stringify(headers))
			t.mock.timers.reset()
		}
	})

	test('asks adsb.lol at most once every 180 seconds, and adsb.fi at most once every 2', async (t) => {
		const { loadAircraft } = await fresh()
		const at = clock(t)
		let fiUp = false
		const calls = stubFetch(t, feeds({ fi: () => (fiUp ? answer(readsb()) : answer('', 500)) }))

		assert.equal((await loadAircraft()).source, 'adsb.lol')
		for (const ms of [2000, 60_000, 120_000, 179_799]) {
			at(ms)
			await assert.rejects(loadAircraft(), { message: 'opendata.adsb.fi answered 500; adsb.lol is resting' })
		}
		assert.equal(count(calls, LOL), 1)
		assert.equal(count(calls, FI), 5)
		at(180_000)
		assert.equal((await loadAircraft()).source, 'adsb.lol')
		assert.equal(count(calls, LOL), 2)

		// adsb.fi, once it answers, is not asked again within two seconds; the next feed is tried instead.
		fiUp = true
		at(400_000)
		assert.equal((await loadAircraft()).source, 'adsb.fi')
		at(401_000)
		assert.equal((await loadAircraft()).source, 'adsb.lol')
		at(402_000)
		assert.equal((await loadAircraft()).source, 'adsb.fi')
		assert.deepEqual(calls.slice(-3).map(hostOf), [FI, LOL, FI])
	})

	test('throws, naming each feed, when none answers', async (t) => {
		const { loadAircraft } = await fresh()
		clock(t)
		stubFetch(t, feeds({ fi: () => answer('', 500), lol: () => answer({ error: 'busy' }, 503) }))
		await assert.rejects(loadAircraft(), { message: 'opendata.adsb.fi answered 500; api.adsb.lol answered 503' })
	})

	test('throws when a feed answers without an aircraft list', async (t) => {
		const { loadAircraft } = await fresh()
		clock(t)
		stubFetch(t, feeds({ fi: () => answer({ msg: 'no' }), lol: () => answer({ ac: 'none' }) }))
		await assert.rejects(loadAircraft(), { message: 'adsb.fi sent no aircraft list; adsb.lol sent no aircraft list' })
	})

	test('names each feed when the request itself fails', async (t) => {
		const { loadAircraft } = await fresh()
		clock(t)
		stubFetch(t, () => Promise.reject(new TypeError('fetch failed')))
		await assert.rejects(loadAircraft(), { message: 'adsb.fi: fetch failed; adsb.lol: fetch failed' })
	})
})

describe('loadWeather', () => {
	test('maps the METAR fields', async (t) => {
		const { loadWeather } = await fresh()
		const calls = stubFetch(t, () => answer([metar(), { rawOb: 'an older one' }]))
		assert.deepEqual(await loadWeather(), {
			raw: 'METAR LPPT 291200Z 35012G25KT 9999 -RA FEW020 18/12 Q1018',
			time: '2026-11-29T12:00:00.000Z',
			temp: 18,
			dewp: 12,
			wdir: 350,
			wspd: 12,
			wgst: 25,
			visib: '6+',
			qnh: 1018,
			wx: '-RA',
			clouds: [{ cover: 'FEW', base: 2000 }],
			cat: 'VFR',
		})
		assert.deepEqual(calls, ['https://aviationweather.gov/api/data/metar?ids=LPPT&format=json'])
	})

	test('fills in what a quiet METAR leaves out', async (t) => {
		const { loadWeather } = await fresh()
		const { wgst, wxString, clouds, fltCat, ...quiet } = metar()
		stubFetch(t, () => answer([quiet]))
		const got = await loadWeather()
		assert.deepEqual({ wgst: got.wgst, wx: got.wx, clouds: got.clouds, cat: got.cat }, { wgst: null, wx: '', clouds: [], cat: '' })
	})

	test('throws when there is no METAR, an error status, or no answer', async (t) => {
		const { loadWeather } = await fresh()
		let respond = () => answer([])
		stubFetch(t, () => respond())
		await assert.rejects(loadWeather(), { message: 'no METAR' })
		respond = () => answer('<html>', 502)
		await assert.rejects(loadWeather(), { message: `${WX} answered 502` })
		respond = () => Promise.reject(new TypeError('fetch failed'))
		await assert.rejects(loadWeather(), { message: 'fetch failed' })
	})
})

describe('loadFlight', () => {
	test('maps the route and airframe', async (t) => {
		const { loadFlight } = await fresh()
		const calls = stubFetch(t, () => answer(adsbdb()))
		assert.deepEqual(await loadFlight('4ca123', 'TAP123'), flightInfo())
		assert.deepEqual(calls, ['https://api.adsbdb.com/v0/aircraft/4ca123?callsign=TAP123'])
	})

	test('asks for the airframe alone when adsbdb does not know the callsign', async (t) => {
		const { loadFlight } = await fresh()
		const { aircraft } = adsbdb().response
		const calls = stubFetch(t, (url) => (url.includes('?callsign=') ? answer({ response: 'unknown callsign' }, 404) : answer({ response: { aircraft } })))
		assert.deepEqual(await loadFlight('4ca123', 'XYZ999'), { aircraft: flightInfo().aircraft, route: null })
		assert.deepEqual(calls, ['https://api.adsbdb.com/v0/aircraft/4ca123?callsign=XYZ999', 'https://api.adsbdb.com/v0/aircraft/4ca123'])
	})

	test('asks once, without a callsign, for an aircraft that has none', async (t) => {
		const { loadFlight } = await fresh()
		const { aircraft } = adsbdb().response
		const calls = stubFetch(t, () => answer({ response: { aircraft } }))
		assert.deepEqual(await loadFlight('4ca123', ''), { aircraft: flightInfo().aircraft, route: null })
		assert.deepEqual(calls, ['https://api.adsbdb.com/v0/aircraft/4ca123'])
	})

	test('gives nulls for an aircraft adsbdb does not know', async (t) => {
		const { loadFlight } = await fresh()
		const calls = stubFetch(t, () => answer({ response: 'unknown aircraft' }, 404))
		assert.deepEqual(await loadFlight('4ca123', 'TAP123'), { aircraft: null, route: null })
		assert.equal(count(calls, DB), 2)
	})

	test('throws on a network failure', async (t) => {
		const { loadFlight } = await fresh()
		stubFetch(t, () => Promise.reject(new TypeError('fetch failed')))
		await assert.rejects(loadFlight('4ca123', 'TAP123'), { message: 'fetch failed' })
		await assert.rejects(loadFlight('4ca123', ''), { message: 'fetch failed' })
	})

	test('throws when adsbdb itself fails', async (t) => {
		const { loadFlight } = await fresh()
		stubFetch(t, () => answer('<html>Bad gateway</html>', 502, { 'content-type': 'text/html' }))
		await assert.rejects(loadFlight('4ca123', 'TAP123'), { message: 'api.adsbdb.com answered 502' })
	})
})

// One platform as the Metro's API sends it.
const platform = (over = {}) => ({ stop_id: 'RM', cais: 'AL4RMO', hora: '20261130114105', comboio: '25C', tempoChegada1: 40, comboio2: '26C', tempoChegada2: 380, comboio3: '27C', tempoChegada3: 730, destino: '54', sairServico: 0, UT: 2, ...over })

describe('cleanMetro', () => {
	test('trims the answer the Metro gave on 30 November 2026', async () => {
		const { cleanMetro } = await fresh()
		const { resposta } = JSON.parse(await readFile(new URL('./fixtures/metro/tempoEspera.json', import.meta.url), 'utf8'))
		const got = cleanMetro(resposta, 123)
		assert.equal(got.now, 123)
		// 111 platforms, three of them out of use with times months old.
		assert.equal(got.platforms.length, 108)
		assert.deepEqual(got.platforms[0], ['RM', '54', 5, 2, '25C', 40, '26C', 380, '27C', 730])
		assert.ok(got.platforms.every((p) => p[2] >= 0 && p[2] <= 7))
		assert.ok(JSON.stringify(got).length < 6000)
	})

	test('keeps only values of the expected kinds', async () => {
		const { cleanMetro } = await fresh()
		const got = cleanMetro([
			platform(),
			platform({ stop_id: 'rm<script>' }),
			platform({ destino: 54 }),
			platform({ hora: 'now' }),
			platform({ stop_id: 'AL', comboio: '<b>', tempoChegada2: '380', comboio3: '27C', tempoChegada3: 99999, UT: 1 }),
			platform({ stop_id: 'AE', comboio: 25, comboio2: '26C', tempoChegada2: 12.6, comboio3: '027D', tempoChegada3: -1, UT: 'x' }),
			platform({ stop_id: 'CS', tempoChegada1: '--', tempoChegada2: '--', tempoChegada3: '--' }),
			null,
			'x',
		])
		assert.deepEqual(got.platforms, [
			['RM', '54', 0, 2, '25C', 40, '26C', 380, '27C', 730],
			['AE', '54', 0, 2, '26C', 13],
		])
	})

	test('leaves out a platform whose times are old', async () => {
		const { cleanMetro } = await fresh()
		const got = cleanMetro([platform(), platform({ stop_id: 'AL', hora: '20261130113904' }), platform({ stop_id: 'AE', hora: '20261130113906' }), platform({ stop_id: 'SP', hora: '20240627150010' })])
		assert.deepEqual(got.platforms.map((p) => [p[0], p[2]]), [['RM', 0], ['AE', 119]])
	})

	test('is null for what is not a list of platforms', async () => {
		const { cleanMetro } = await fresh()
		assert.equal(cleanMetro('Hora inválida.'), null)
		assert.equal(cleanMetro({}), null)
		assert.equal(cleanMetro(Array(401).fill(platform())), null)
	})
})

describe('metroLoader', () => {
	const TOKEN = 'https://api.metrolisboa.pt:8243/token'
	const TIMES = 'https://api.metrolisboa.pt:8243/estadoServicoML/1.0.1/tempoEspera/Estacao/todos'
	// The Metro answering normally: a token good for an hour, and one platform. `seen` keeps each request's headers.
	const metroApi = (seen = [], { token = () => answer({ access_token: `t${seen.length}`, expires_in: 3600 }), times = () => answer({ resposta: [platform()], codigo: '200' }) } = {}) =>
		(url, init) => {
			seen.push({ url, method: init.method || 'GET', authorization: init.headers.authorization, body: init.body })
			return url === TOKEN ? token() : times(init)
		}

	test('signs in with the key and secret, then asks with the token', async (t) => {
		const { metroLoader } = await fresh()
		clock(t)
		const seen = []
		stubFetch(t, metroApi(seen))
		const got = await metroLoader({ key: 'the-key', secret: 'the-secret' })()
		assert.deepEqual(seen, [
			{ url: TOKEN, method: 'POST', authorization: `Basic ${btoa('the-key:the-secret')}`, body: 'grant_type=client_credentials' },
			{ url: TIMES, method: 'GET', authorization: 'Bearer t1', body: undefined },
		])
		assert.deepEqual(got, { now: Date.UTC(2030, 0, 1), platforms: [['RM', '54', 0, 2, '25C', 40, '26C', 380, '27C', 730]] })
	})

	test('keeps the token until a minute before it runs out', async (t) => {
		const { metroLoader } = await fresh()
		const at = clock(t)
		const calls = stubFetch(t, metroApi())
		const load = metroLoader({ key: 'k', secret: 's' })
		await load()
		at(3539_000)
		await load()
		assert.equal(calls.filter((url) => url === TOKEN).length, 1)
		at(3541_000)
		await load()
		assert.equal(calls.filter((url) => url === TOKEN).length, 2)
	})

	test('signs in again when the Metro stops taking the token', async (t) => {
		const { metroLoader } = await fresh()
		clock(t)
		const seen = []
		stubFetch(t, metroApi(seen, { times: (init) => (init.headers.authorization === 'Bearer t1' && seen.length > 2 ? answer('<ams:fault/>', 401) : answer({ resposta: [platform()], codigo: '200' })) }))
		const load = metroLoader({ key: 'k', secret: 's' })
		await load()
		await load()
		assert.deepEqual(seen.map((s) => s.authorization), ['Basic azpz', 'Bearer t1', 'Bearer t1', 'Basic azpz', 'Bearer t4'])
	})

	test('throws when the key is refused, without repeating what the Metro said', async (t) => {
		const { metroLoader } = await fresh()
		clock(t)
		stubFetch(t, metroApi([], { token: () => answer({ error: 'invalid_client', error_description: 'application the-app' }, 401) }))
		await assert.rejects(metroLoader({ key: 'k', secret: 's' })(), { message: 'api.metrolisboa.pt refused the key (401)' })
	})

	test('throws when the Metro fails or sends something else', async (t) => {
		const { metroLoader } = await fresh()
		clock(t)
		stubFetch(t, metroApi([], { times: () => answer('down', 503) }))
		await assert.rejects(metroLoader({ key: 'k', secret: 's' })(), { message: 'api.metrolisboa.pt answered 503' })
		stubFetch(t, metroApi([], { times: () => answer({ resposta: 'Hora inválida.', codigo: '400' }) }))
		await assert.rejects(metroLoader({ key: 'k', secret: 's' })(), { message: 'api.metrolisboa.pt sent no waiting times' })
		stubFetch(t, metroApi([], { token: () => answer({ token_type: 'Bearer' }) }))
		await assert.rejects(metroLoader({ key: 'k', secret: 's' })(), { message: 'api.metrolisboa.pt sent no token' })
	})
})

// One stretch of road as HERE's flow endpoint sends it with locationReferencing=shape.
const stretch = (flow = {}, links = [{ points: [{ lat: 38.770001, lng: -9.130004 }, { lat: 38.771, lng: -9.131 }], length: 140 }, { points: [{ lat: 38.771, lng: -9.131 }, { lat: 38.772, lng: -9.132 }], length: 140 }]) => ({
	location: { description: 'Segunda Circular', length: 280, shape: { links } },
	currentFlow: { speed: 12.5123, speedUncapped: 13.1, freeFlow: 22.2222, jamFactor: 4.13, confidence: 0.93, traversability: 'open', ...flow },
})

describe('cleanTraffic', () => {
	test('makes one row for each link: speed, free speed, jam factor and the points', async () => {
		const { cleanTraffic } = await fresh()
		assert.deepEqual(cleanTraffic([stretch()], 123), {
			now: 123,
			roads: [
				[12.5, 22.2, 4.1, 38.77, -9.13, 38.771, -9.131],
				[12.5, 22.2, 4.1, 38.771, -9.131, 38.772, -9.132],
			],
		})
	})

	test('a closed road has the jam factor 10, whatever else is said of it', async () => {
		const { cleanTraffic } = await fresh()
		const [row] = cleanTraffic([stretch({ traversability: 'closed', speed: undefined, jamFactor: undefined, confidence: undefined })]).roads
		assert.deepEqual(row.slice(0, 3), [0, 22.2, 10])
	})

	test('leaves out what HERE is guessing at, and every value that is not of the expected kind', async () => {
		const { cleanTraffic } = await fresh()
		const got = cleanTraffic([
			stretch({ confidence: 0.4 }),
			stretch({ speed: '12' }),
			stretch({ freeFlow: 0 }),
			stretch({ jamFactor: null }),
			stretch({}, 'links'),
			stretch({}, [{ points: [{ lat: 38.77, lng: -9.13 }] }, { points: [{ lat: '38.77', lng: -9.13 }, { lat: 38.771, lng: -9.131 }, { lat: 138, lng: -9 }] }]),
			{ location: {} },
			null,
			stretch({ confidence: 0.6, jamFactor: 14, speed: 900 }, [{ points: [{ lat: 38.77, lng: -9.13 }, { lat: 38.771, lng: -9.131 }] }]),
		])
		assert.deepEqual(got.roads, [[70, 22.2, 10, 38.77, -9.13, 38.771, -9.131]])
	})

	test('is null for what is not a list of results', async () => {
		const { cleanTraffic } = await fresh()
		assert.equal(cleanTraffic(undefined), null)
		assert.equal(cleanTraffic({ error: 'Unauthorized' }), null)
	})
})

describe('trafficLoader', () => {
	test('asks for the flow on the bigger roads of the map, with their shapes', async (t) => {
		const { trafficLoader } = await fresh()
		clock(t)
		const calls = stubFetch(t, () => answer({ sourceUpdated: '2026-11-30T12:00:00Z', results: [stretch()] }))
		const got = await trafficLoader({ key: 'the key' })()
		assert.deepEqual(calls, ['https://data.traffic.hereapi.com/v7/flow?in=bbox:-9.1875,38.735,-9.085,38.815&locationReferencing=shape&functionalClasses=1,2,3,4&apiKey=the%20key'])
		assert.equal(got.now, Date.UTC(2030, 0, 1))
		assert.equal(got.roads.length, 2)
	})

	test('throws when HERE fails or sends something else, without giving the key away', async (t) => {
		const { trafficLoader } = await fresh()
		clock(t)
		stubFetch(t, () => answer({ error: 'Unauthorized', error_description: 'apiKey invalid. the-key' }, 401))
		await assert.rejects(trafficLoader({ key: 'the-key' })(), { message: 'data.traffic.hereapi.com answered 401' })
		stubFetch(t, () => answer({ notices: [] }))
		await assert.rejects(trafficLoader({ key: 'the-key' })(), { message: 'data.traffic.hereapi.com sent no traffic' })
	})
})
