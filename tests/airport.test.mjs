// public/airport.js: the airport's own buildings as drawings, built against the map as it is shipped.
import { describe, test, before } from 'node:test'
import assert from 'node:assert/strict'
import { placeAirport } from '../public/airport.js'
import { buildingsAt } from '../public/landmarks.js'
import { shippedMap, warnings, assertPaintable } from './drawings.mjs'

const CAR_PARK = [38.771357, -9.128714] // Parque P2, beside Terminal 1

describe('airport', () => {
	let map
	let before_
	let drawings
	let said

	before(async () => {
		map = await shippedMap()
		before_ = { terminals: map.terminals.slice(), hangars: map.hangars.length, buildings: map.buildings.length, tower: map.tower, bridges: map.jetBridges.slice() }
		;({ result: drawings, said } = warnings(() => placeAirport(map)))
	})

	test('the finished terminals, the hangars and the tower are drawn and taken out of the map', () => {
		assert.deepEqual(said, [])
		const finished = before_.terminals.filter((t) => !t.works)
		assert.ok(finished.length >= 2, 'Terminal 1 and Terminal 2')
		assert.ok(before_.hangars > 0 && before_.tower)
		assert.equal(map.hangars.length, 0)
		assert.equal(map.tower, null)
		assert.ok(drawings.length >= finished.length + before_.hangars + 1)
	})

	test('the jet bridges are drawn, each standing against its terminal', () => {
		assert.ok(before_.bridges.length >= 10)
		const drawn = before_.bridges.length - map.jetBridges.length
		assert.ok(drawn >= before_.bridges.length - 2, `${drawn} of ${before_.bridges.length}`)
		// They come first, and say that they belong in front of the terminal whose bay they stand in.
		assert.ok(drawings.slice(0, drawn).every((d) => d.against))
		assert.ok(drawings.slice(drawn).every((d) => !d.against))
		// A line that ends inside a terminal is a walkway in the building, and stays a line.
		const inside = (ring, x, y) => {
			let hit = false
			for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
				if (ring[i + 1] > y !== ring[j + 1] > y && x < ((ring[j] - ring[i]) * (y - ring[i + 1])) / (ring[j + 1] - ring[i + 1]) + ring[i]) hit = !hit
			}
			return hit
		}
		for (const line of map.jetBridges) assert.ok(before_.terminals.some((t) => inside(t.rings[0], line.at(-2), line.at(-1))))
	})

	test('a terminal that is still being built stays a plain block', () => {
		assert.deepEqual(map.terminals, before_.terminals.filter((t) => t.works))
		assert.ok(map.terminals.length > 0)
	})

	test('the tower gets a label at its top', () => {
		const label = map.labels.find((l) => l.text === 'Torre de Controlo')
		assert.ok(label)
		assert.equal(label.kind, 'landmark')
		assert.equal(label.x, before_.tower.x)
		assert.ok(label.h > before_.tower.h)
	})

	test('the car parks and cargo sheds are claimed from the city buildings', async () => {
		assert.ok(map.buildings.length < before_.buildings)
		assert.equal(buildingsAt(await shippedMap(), CAR_PARK).length, 1)
		assert.equal(buildingsAt(map, CAR_PARK).length, 0)
	})

	test('each drawing stands on its footprint, throws a shadow and can be painted', () => {
		for (const d of drawings) {
			assertPaintable(d)
			assert.ok(d.shadows.length > 0)
		}
	})

	test('glass and roof lights are lit at night', () => {
		const lit = drawings.filter((d) => d.ops.some((op) => op.glow))
		// Both terminals, the tower and the hangars with roof lights or doors.
		assert.ok(lit.length >= 3)
	})

	test('a building that cannot be drawn stays as it was, with a warning', async () => {
		const broken = await shippedMap()
		const terminal = broken.terminals.find((t) => !t.works)
		terminal.rings = [[0, 0, 0, 0]] // no footprint to speak of
		const { said } = warnings(() => placeAirport(broken))
		assert.equal(said.length, 1)
		assert.match(said[0], /a terminal could not be drawn/)
		assert.ok(broken.terminals.includes(terminal))
	})
})
