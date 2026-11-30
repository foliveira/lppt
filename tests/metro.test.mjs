// public/metro.js: the Metro's trains placed from the Metro's waiting times. Checked against answers of the Metro's
// API as it gave them on 30 November 2026 at 11:41 (tests/fixtures/metro) and against the map as it is shipped.
import { describe, test, before } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { LINES, DESTINATIONS, planMetro, metroState, readMetro, metroTrains, metroLabel, metroLength } from '../public/metro.js'
import { cleanMetro } from '../src/upstream.mjs'
import { shippedMap, warnings } from './drawings.mjs'

const fixture = async (name) => JSON.parse(await readFile(new URL(`./fixtures/metro/${name}.json`, import.meta.url), 'utf8')).resposta
const NOW = Date.UTC(2026, 10, 30, 11, 41, 10)

let plan
let answer
before(async () => {
	const map = await shippedMap()
	const made = warnings(() => planMetro(map))
	assert.deepEqual(made.said, [])
	plan = made.result
	answer = cleanMetro(await fixture('tempoEspera'), NOW)
})

// The trains of the fixture at `after` seconds past its time, by their number.
const trainsAt = (after = 0, state = readMetro(metroState(), answer, NOW)) => new Map(metroTrains(plan, state, NOW + after * 1000).map((t) => [t.id, t]))

describe('the lines', () => {
	test('name every station of the API, with its code and place', async () => {
		const stations = await fixture('infoEstacao')
		const ours = new Map(Object.values(LINES).flatMap((l) => l.stops.map((s) => [s[0], s])))
		assert.equal(ours.size, stations.length)
		for (const s of stations) {
			const [, name, lat, lon] = ours.get(s.stop_id)
			assert.equal(name, s.stop_name)
			assert.equal(lat, +s.stop_lat)
			assert.equal(lon, +s.stop_lon)
			for (const line of s.linha.slice(1, -1).split(', ')) assert.ok(Object.values(LINES).find((l) => l.name === line).stops.some((x) => x[0] === s.stop_id), `${s.stop_name} is on the ${line} line`)
		}
	})

	test('know every destination of the API', async () => {
		const plain = (name) => name.replace(/[-/]/g, ' ')
		const names = new Map(Object.values(LINES).flatMap((l) => l.stops.map((s) => [s[0], s[1]])))
		const destinations = await fixture('infoDestinos')
		assert.equal(Object.keys(DESTINATIONS).length, destinations.length)
		for (const d of destinations) assert.equal(plain(names.get(DESTINATIONS[d.id_destino])), plain(d.nome_destino))
	})

	test('have their stations in the order the trains reach them', () => {
		// Every train is due later at each station further along its way.
		const state = readMetro(metroState(), answer, NOW)
		assert.ok(state.times.size > 80)
		for (const secs of state.times.values()) assert.ok(secs >= 60 && secs <= 240, `${secs} s from one station to the next`)
	})
})

describe('planMetro', () => {
	test('finds both ways of all four lines on the shipped map', () => {
		assert.deepEqual(Object.keys(plan.lines), ['A', 'B', 'C', 'D'])
		for (const { def, ways } of Object.values(plan.lines)) {
			assert.equal(ways.length, 2)
			for (const way of ways) {
				assert.equal(way.s.length, def.stops.length)
				for (let k = 1; k < way.s.length; k++) assert.ok(way.s[k] - way.s[k - 1] > 300 && way.s[k] - way.s[k - 1] < 2200, `${def.name}: ${way.names[k - 1]} to ${way.names[k]} is ${Math.round(way.s[k] - way.s[k - 1])} m`)
			}
			assert.deepEqual(ways[1].names, ways[0].names.slice().reverse())
		}
	})

	test('gives each way its own track, or its own side of a track both share', () => {
		// The map has one line for the two tracks of the Azul line, and two for the others.
		assert.deepEqual(Object.values(plan.lines).map((l) => l.ways.map((w) => w.side)), [[2, 2], [0, 0], [0, 0], [0, 0]])
		for (const { ways } of Object.values(plan.lines).slice(1)) {
			const points = (way) => new Set(Array.from({ length: way.track.p.length / 2 }, (_, i) => way.track.p[2 * i] + ',' + way.track.p[2 * i + 1]))
			const there = points(ways[0])
			const shared = [...points(ways[1])].filter((p) => there.has(p)).length
			assert.ok(shared < there.size * 0.2, `${shared} of ${there.size} points shared`)
		}
	})

	test('leaves a line out, with a warning, when the map has no track for it', () => {
		const { result, said } = warnings(() => planMetro({ metro: [], metroStations: [], origin: { lat: 38.7756, lon: -9.1354 }, metres: { lat: 111000, lon: 86900 } }))
		assert.deepEqual(result.lines, {})
		assert.equal(said.length, 4)
	})
})

describe('readMetro', () => {
	test('finds each train once, on the way where it is due soonest', () => {
		const state = readMetro(metroState(), answer, NOW)
		assert.equal(state.trains.size, 33)
		// 25C is 40 s from Roma (the fourth station from Telheiras), bound for Cais do Sodré.
		assert.deepEqual({ ...state.trains.get('25C'), due: 0 }, { line: 'C', dir: 0, k: 3, due: 0, to: 'Cais do Sodré', double: true })
		// 29C is shown both ways: arriving at Telheiras in 441 s, and leaving it again in 739 s.
		assert.equal(state.trains.get('29C').dir, 1)
		assert.equal(state.trains.get('29C').to, 'Telheiras')
	})

	test('counts the seconds from when the Metro gave them', () => {
		// Roma's platform was 5 s behind the newest in the answer, and the answer came 7 s after it was fetched.
		const state = readMetro(metroState(), { ...answer, late: 7000 }, NOW)
		assert.equal(state.trains.get('25C').due, NOW - 7000 - 5000 + 40000)
	})

	test('keeps what it has when given nothing', () => {
		const state = readMetro(metroState(), answer, NOW)
		readMetro(state, null, NOW + 1000)
		readMetro(state, { error: 'x' }, NOW + 1000)
		assert.equal(state.trains.size, 33)
		assert.equal(state.at, NOW)
	})
})

describe('metroTrains', () => {
	test('puts a train between the station it left and the one it is due at', () => {
		const way = plan.lines.C.ways[0]
		const t = trainsAt().get('25C')
		const middle = t.s - metroLength(true) / 2
		assert.ok(middle > way.s[2] && middle < way.s[3], 'between Alvalade and Roma')
		assert.equal(t.at, null)
		assert.equal(t.moving, true)
		assert.deepEqual(metroLabel(t), { letter: null, text: 'Cais do Sodré' })
		assert.equal(t.line.name, 'Verde')
	})

	test('stands a train at its station with its middle on the station', () => {
		// 14B is at Cidade Universitária, due in 0 s.
		const t = trainsAt().get('14B')
		assert.equal(t.at, 'Cidade Universitária')
		assert.equal(t.moving, false)
		assert.equal(t.s - metroLength(true) / 2, plan.lines.B.ways[0].s[6])
	})

	test('moves the trains on as time passes, and never back', () => {
		const state = readMetro(metroState(), answer, NOW)
		let before = trainsAt(0, state)
		let moved = 0
		for (let after = 5; after <= 60; after += 5) {
			const now = trainsAt(after, state)
			for (const [id, t] of now) {
				if (!before.has(id)) continue
				assert.ok(t.s >= before.get(id).s, `${id} went back`)
				assert.ok(t.s - before.get(id).s < 5 * 25, `${id} went ${Math.round(t.s - before.get(id).s)} m in 5 s`)
				if (t.s > before.get(id).s) moved++
			}
			before = now
		}
		assert.ok(moved > 50)
		// 25C has reached Roma by then.
		assert.equal(before.get('25C').at, 'Roma')
	})

	test('shows one waiting train at the first station of a way, and not the ones behind it', () => {
		// At Telheiras 26C leaves in 13 s; 27C, due to leave in 363 s, is in the sidings.
		const trains = trainsAt()
		assert.equal(trains.get('26C').at, 'Telheiras')
		assert.equal(trains.has('27C'), false)
	})

	test('leaves out the trains that are off the map’s track', () => {
		const trains = trainsAt()
		assert.ok(trains.size >= 15 && trains.size < 33, `${trains.size} trains`)
		// 010A is at Amadora Este and Reboleira, far to the west of the map.
		assert.equal(trains.has('010A'), false)
		for (const t of trains.values()) assert.ok(t.s > 0 && t.s - metroLength(t.double) < t.way.track.len)
	})

	test('shows no trains before an answer, or when the last one is old', () => {
		assert.deepEqual(metroTrains(plan, metroState(), NOW), [])
		assert.equal(trainsAt(70).size > 0, true)
		assert.equal(trainsAt(80).size, 0)
		assert.deepEqual(metroTrains(null, readMetro(metroState(), answer, NOW), NOW), [])
	})
})
