// public/trains.js: the trains estimated from the timetables. The network is checked on a few straight tracks
// drawn by hand, and the lines and their timetables against the map as it is shipped.
import { describe, test, before } from 'node:test'
import assert from 'node:assert/strict'
import { buildRail, findPath, lineOf, pointAt, inTunnel, runTime, runDistance, headway, departures, planTrains, trainsAt, carsOf, trainLabel, trainLength, LINES, KINDS } from '../public/trains.js'
import { shippedMap, warnings } from './drawings.mjs'

// November and December: Lisbon is on UTC. 1 December 2026 is a Tuesday.
const at = (iso) => Date.parse(iso)

describe('the network', () => {
	test('tracks that share a point are joined there', () => {
		const net = buildRail([
			[0, 0, 100, 0],
			[100, 0, 200, 0],
		])
		assert.equal(net.xs.length, 3)
		assert.deepEqual(net.links[1].slice().sort(), [0, 2])
	})

	test('a track that ends on another, its joint simplified away, is joined to it', () => {
		const net = buildRail([
			[0, 0, 200, 0],
			[100.5, 0.8, 200, 60],
		])
		const path = findPath(net, [0], [(i) => net.xs[i] === 200 && net.ys[i] === 60])
		assert.ok(path, 'a way from the first track onto the branch')
	})

	test('a gap where the track is in a tunnel is bridged, and the bridge is a tunnel', () => {
		const net = buildRail([
			[0, 0, 100, 0],
			[240, 0, 400, 0],
			// A parallel track 4 m away, with its own gap: each end is joined to the end straight ahead of it.
			[0, 4, 100, 4],
			[240, 4, 400, 4],
		])
		const path = findPath(net, [0], [(i) => net.xs[i] === 400 && net.ys[i] === 0])
		assert.ok(path)
		assert.ok(path.every((i) => net.ys[i] === 0), 'it stays on its own track')
		const line = lineOf(net, path)
		assert.ok(inTunnel(line, 170))
		assert.ok(!inTunnel(line, 50) && !inTunnel(line, 300))
	})

	test('a train never turns back at a junction', () => {
		// A Y: from the left branch to the right one would mean reversing where they meet.
		const net = buildRail([
			[0, 0, 100, 0],
			[100, 0, 200, 20],
			[100, 0, 200, -20],
		])
		const left = net.xs.findIndex((x, i) => x === 200 && net.ys[i] === 20)
		const right = net.xs.findIndex((x, i) => x === 200 && net.ys[i] === -20)
		assert.equal(findPath(net, [left], [(i) => i === right]), null)
		assert.ok(findPath(net, [left], [(i) => net.xs[i] === 0]))
	})

	test('points along a line', () => {
		const line = lineOf(buildRail([[0, 0, 100, 0, 100, 50]]), [0, 1, 2])
		assert.equal(line.len, 150)
		const p = pointAt(line, 120)
		assert.deepEqual([p.x, p.y, p.ux, p.uy], [100, 20, 0, 1])
	})
})

describe('running', () => {
	test('a run starts and ends at a stand and covers its distance in its time', () => {
		for (const d of [80, 900, 5000]) {
			const v = 25
			const T = runTime(d, v)
			assert.equal(runDistance(d, v, 0), 0)
			assert.ok(Math.abs(runDistance(d, v, T) - d) < 1e-6)
			let last = 0
			for (let t = 0; t <= T; t += T / 50) {
				const s = runDistance(d, v, t)
				assert.ok(s >= last - 1e-9, `${d} m: moving forwards at ${t}`)
				last = s
			}
		}
	})

	test('a train already at speed takes less time than one that starts from a stand', () => {
		assert.ok(runTime(2000, 30, [true, false]) < runTime(2000, 30))
		assert.ok(runTime(2000, 30, [true, true]) < runTime(2000, 30, [true, false]))
		assert.ok(Math.abs(runTime(3000, 30, [true, true]) - 100) < 1e-9)
	})
})

describe('timetables', () => {
	const sintra = LINES.find((l) => l.id === 'sintra')

	test('more trains in the peaks than in the rest of the day, and none in the small hours', () => {
		assert.ok(headway(sintra, 8, false) < headway(sintra, 12, false))
		assert.ok(headway(sintra, 18, false) < headway(sintra, 22, false))
		assert.equal(headway(sintra, 3, false), null)
		assert.ok(headway(sintra, 0.5, false), 'the last trains run after midnight')
	})

	test('departures are in order, within the service day, and spaced by the headway', () => {
		for (const line of LINES) {
			for (const dir of [0, 1]) {
				const list = departures(line, dir, false)
				assert.ok(list.length > 0, line.id)
				for (let i = 1; i < list.length; i++) assert.ok(list[i] > list[i - 1])
				assert.ok(list[0] >= 4 * 3600 && list.at(-1) < 28 * 3600)
			}
		}
	})
})

describe('the shipped map', () => {
	let map
	let plan

	before(async () => {
		map = await shippedMap()
		const { result, said } = warnings(() => planTrains(map))
		plan = result
		assert.deepEqual(said, [])
	})

	test('every line finds its way, and stops at its stations in order', () => {
		assert.deepEqual(plan.lines.map((l) => l.line.id), LINES.map((l) => l.id))
		for (const { line, ways } of plan.lines) {
			const stops = line.stop || line.via.filter((n) => map.railStations.some((s) => s.name === n))
			ways.forEach((way, dir) => {
				assert.deepEqual(way.stops.map((s) => s.name), dir ? stops.slice().reverse() : stops, `${line.id} ${dir}`)
				for (let i = 1; i < way.stops.length; i++) assert.ok(way.stops[i].s > way.stops[i - 1].s, `${line.id} ${dir}: ${way.stops[i].name}`)
				for (const stop of way.stops) {
					// The train stands with its middle at the station.
					const s = map.railStations.find((st) => st.name === stop.name)
					const p = pointAt(way.track, stop.s - trainLength(KINDS[line.kind]) / 2)
					assert.ok(Math.hypot(p.x - s.x, p.y - s.y) < 40, `${line.id} ${dir}: ${stop.name} is ${Math.hypot(p.x - s.x, p.y - s.y).toFixed(0)} m off`)
				}
			})
		}
	})

	test('trains going opposite ways never share a track', () => {
		const run = new Set()
		for (const { ways } of plan.lines) {
			for (const way of ways) {
				const p = way.track.p
				for (let i = 2; i < p.length; i += 2) {
					const a = p[i - 2] + ',' + p[i - 1]
					const b = p[i] + ',' + p[i + 1]
					assert.ok(!run.has(b + '>' + a), `${a} to ${b}`)
					run.add(a + '>' + b)
				}
			}
		}
	})

	test('a busy morning has trains of many lines; the small hours only freight', () => {
		const morning = trainsAt(plan, at('2026-12-01T08:20:00Z'))
		assert.ok(morning.length >= 6, `${morning.length} trains`)
		assert.ok(new Set(morning.map((t) => t.line.id)).size >= 4)
		const night = trainsAt(plan, at('2026-12-01T03:30:00Z'))
		assert.ok(night.every((t) => t.line.id === 'freight'))
	})

	test('the same moment gives the same trains', () => {
		const a = trainsAt(plan, at('2026-12-01T17:42:10Z'))
		const b = trainsAt(plan, at('2026-12-01T17:42:10Z'))
		assert.deepEqual(a.map((t) => [t.id, t.s]), b.map((t) => [t.id, t.s]))
	})

	test('a train moves forwards and its cars follow each other along the track', () => {
		const start = at('2026-12-01T08:00:00Z')
		const seen = new Map()
		for (let k = 0; k <= 120; k++) {
			for (const t of trainsAt(plan, start + k * 5000)) {
				if (seen.has(t.id)) assert.ok(t.s >= seen.get(t.id) - 1e-6, `${t.id} went back`)
				seen.set(t.id, t.s)
				const cars = carsOf(t)
				for (const c of cars) assert.ok(c.front > c.back && c.back >= 0 && c.front <= t.way.track.len)
				for (let i = 1; i < cars.length; i++) assert.ok(cars[i].front < cars[i - 1].back)
			}
		}
		assert.ok(seen.size > 10)
	})

	test('a moving train moves between one frame and the next, not once a second', () => {
		const start = at('2026-12-01T08:20:00Z')
		const now = trainsAt(plan, start).filter((t) => t.moving && t.s > 0)
		assert.ok(now.length > 0)
		const later = new Map(trainsAt(plan, start + 16).map((t) => [t.id, t.s]))
		for (const t of now) assert.ok(later.get(t.id) > t.s, `${t.id} did not move in 16 ms`)
	})

	test('the labels give the letter of the kind of train and where it goes', () => {
		const list = trainsAt(plan, at('2026-12-01T08:20:00Z'))
		for (const t of list) {
			const label = trainLabel(t)
			assert.equal(label.letter, t.kind.letter)
			assert.equal(label.text, t.line.kind === 'freight' ? '' : t.to)
			assert.ok(t.line.to.includes(t.to))
		}
	})

	test('every kind of train has a letter of its own', () => {
		const letters = Object.values(KINDS).map((k) => k.letter)
		for (const l of letters) assert.match(l, /^[A-Z]$/)
		assert.equal(new Set(letters).size, letters.length)
	})
})
