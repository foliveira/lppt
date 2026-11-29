// public/landmarks.js: the landmarks' drawings, built against the map as it is shipped. Nothing is painted here; the
// tests check that every landmark still finds its buildings and that what it hands to buildings.js can be painted.
import { describe, test, before } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { setTerrain } from '../public/terrain.js'
import { placeLandmarks } from '../public/landmarks.js'

const NAMES = ['Torre Vasco da Gama', 'Ponte Vasco da Gama', 'MEO Arena', 'Oceanário', 'Gare do Oriente', 'Torres São Gabriel e São Rafael', 'Estádio José Alvalade', 'Estádio da Luz', 'Campo Pequeno']
const COLOUR = /^(#[0-9a-f]{6}|rgb\(\d+ \d+ \d+( \/ [\d.]+)?\))$/
const finite = (list) => list.every(Number.isFinite)

describe('landmarks', () => {
	let map
	let drawings
	let warnings
	let buildings

	before(async () => {
		map = JSON.parse(await readFile(new URL('../public/data/airport.json', import.meta.url), 'utf8'))
		setTerrain(map.terrain)
		buildings = map.buildings.length
		warnings = []
		const warn = console.warn
		console.warn = (...args) => warnings.push(args.join(' '))
		try {
			drawings = placeLandmarks(map, () => true)
		} finally {
			console.warn = warn
		}
	})

	test('every landmark finds its buildings and is drawn', () => {
		assert.deepEqual(warnings, [])
		assert.deepEqual(
			map.labels.filter((l) => l.kind === 'landmark').map((l) => l.text),
			NAMES,
		)
		// One drawing for each landmark, one more for the second tower, and the Oceanário's other parts.
		assert.ok(drawings.length >= NAMES.length + 1)
	})

	test('the buildings a landmark replaces are taken out of the map', () => {
		assert.ok(map.buildings.length < buildings)
		assert.ok(buildings - map.buildings.length >= drawings.length)
	})

	test('each drawing stands on an outline on the ground and throws a shadow', () => {
		for (const d of drawings) {
			assert.ok(d.hull.length >= 8, 'an outline of at least three points, the first repeated')
			assert.deepEqual(d.hull.slice(0, 2), d.hull.slice(-2))
			assert.ok(finite(d.hull))
			assert.ok(d.shadows.length > 0)
			for (const s of d.shadows) assert.ok(s.length >= 6 && finite(s))
		}
	})

	test('each shape is a fill or a line that the canvas can paint', () => {
		for (const d of drawings) {
			assert.ok(d.ops.length > 0)
			for (const op of d.ops) {
				assert.ok(op.polys.length > 0)
				for (const p of op.polys) assert.ok(p.length >= 4 && p.length % 2 === 0 && finite(p))
				if (op.alpha !== undefined) assert.ok(op.alpha > 0 && op.alpha < 1)
				if (op.glow) assert.match(op.glow, COLOUR)
				if (op.stroke) {
					assert.match(op.stroke, COLOUR)
					assert.ok(op.width > 0)
					assert.equal(op.fill, undefined)
				} else if (typeof op.fill === 'string') {
					assert.match(op.fill, COLOUR)
					for (const p of op.polys) assert.ok(p.length >= 6)
				} else {
					// A blend between two points of the drawing.
					const { x0, y0, x1, y1, stops } = op.fill
					assert.ok(finite([x0, y0, x1, y1]) && (x0 !== x1 || y0 !== y1))
					assert.ok(stops.length >= 2)
					for (const [at, colour] of stops) {
						assert.ok(at >= 0 && at <= 1)
						assert.match(colour, COLOUR)
					}
				}
			}
		}
	})

	test('a landmark whose buildings are gone is left out with a warning', () => {
		const again = structuredClone(map)
		const said = []
		const warn = console.warn
		console.warn = (...args) => said.push(args.join(' '))
		try {
			// The first run took the landmarks' buildings out of this map, so none of them can be found again.
			assert.deepEqual(placeLandmarks(again, () => true), [])
		} finally {
			console.warn = warn
		}
		assert.equal(said.length, NAMES.length + 1)
		assert.ok(said.every((line) => line.includes('left out')))
	})
})
