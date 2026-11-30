// public/stations.js: the stations' models. The platforms are checked on tracks drawn by hand, and the models
// against the map as it is shipped. Nothing is painted here.
import { describe, test, before } from 'node:test'
import assert from 'node:assert/strict'
import { trackFrame, platforms, entranceSpot, placeStations } from '../public/stations.js'
import { shippedMap, assertPaintable, warnings } from './drawings.mjs'

const straight = (...vs) => vs.map((v) => [-300, v, 300, v])
const widths = (p) => [...p.inner.keys()].map((u) => Math.abs(p.outer.get(u) - p.inner.get(u)))

describe('platforms', () => {
	test('two tracks get a side platform each, along the outside of each track', () => {
		const tf = trackFrame(straight(-2, 2), 0, 0)
		const list = platforms(tf)
		assert.deepEqual(list.map((p) => p.side), [-1, 1])
		assert.equal(list[0].inner.get(0), -2 - 1.75)
		assert.equal(list[1].inner.get(0), 2 + 1.75)
		for (const p of list) assert.ok(widths(p).every((w) => w === 5))
	})

	test('tracks far enough apart get an island between them', () => {
		const list = platforms(trackFrame(straight(-10, -6, 6, 10), 0, 0))
		assert.deepEqual(list.map((p) => p.side), [-1, 0, 1])
		const island = list[1]
		assert.equal(island.inner.get(0), -6 + 1.75)
		assert.equal(island.outer.get(0), 6 - 1.75)
	})

	test('a platform ends where its track turns away', () => {
		// The lower track bends off 60 m east of the station.
		const tf = trackFrame([[-300, 0, 60, 0, 300, 120], [-300, 8, 300, 8]], 0, 4)
		const [low] = platforms(tf)
		const us = [...low.inner.keys()]
		assert.ok(Math.max(...us) <= 60 && Math.min(...us) === -110)
	})

	test('no tracks, no frame', () => {
		assert.equal(trackFrame(straight(0), 0, 500), null)
	})
})

describe('the shipped map', () => {
	let map
	let drawings
	let before0

	before(async () => {
		map = await shippedMap()
		before0 = map.buildings.slice()
		const { result, said } = warnings(() => placeStations(map))
		assert.deepEqual(said, [])
		drawings = result
	})

	test('every station but Oriente, which landmarks.js draws, has a model that can be painted', () => {
		const want = map.railStations.length + map.metroStations.length - 2
		assert.equal(drawings.length, want)
		for (const d of drawings) assertPaintable(d)
	})

	test('the Metro stations mapped as buildings above the ground take their building', () => {
		const gone = before0.filter((b) => !map.buildings.includes(b))
		const big = gone.filter((b) => b[0] > 8)
		assert.equal(big.length, 3, 'Campo Grande, Senhor Roubado and Odivelas')
		// The rest are the low blocks the map has over the platforms.
		assert.ok(gone.length > big.length)
	})

	test('a Metro entrance stands off the road', () => {
		const s = map.metroStations.find((s) => s.name === 'Alvalade')
		const spot = entranceSpot(map, s.x, s.y)
		assert.ok(Math.hypot(spot.x - s.x, spot.y - s.y) <= 60)
		for (const [k, half] of [
			[0, 7.5],
			[1, 5],
			[2, 3.5],
		]) {
			for (const p of map.roads[k]) {
				for (let j = 0; j + 3 < p.length; j += 2) {
					const dx = p[j + 2] - p[j]
					const dy = p[j + 3] - p[j + 1]
					const L = dx * dx + dy * dy || 1
					const t = Math.max(0, Math.min(1, ((spot.x - p[j]) * dx + (spot.y - p[j + 1]) * dy) / L))
					assert.ok(Math.hypot(p[j] + t * dx - spot.x, p[j + 1] + t * dy - spot.y) - half >= 4.5)
				}
			}
		}
	})
})
