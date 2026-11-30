// public/landmarks.js: the landmarks' drawings, built against the map as it is shipped. Nothing is painted here; the
// tests check that every landmark still finds its buildings and that what it hands to buildings.js can be painted.
import { describe, test, before } from 'node:test'
import assert from 'node:assert/strict'
import { placeLandmarks, buildingsAt } from '../public/landmarks.js'
import { shippedMap, warnings, assertPaintable } from './drawings.mjs'

const NAMES = [
	'Torre Vasco da Gama',
	'Ponte Vasco da Gama',
	'MEO Arena',
	'Oceanário',
	'Gare do Oriente',
	'Torres São Gabriel e São Rafael',
	'Estádio José Alvalade',
	'Estádio da Luz',
	'Campo Pequeno',
	'Centro Vasco da Gama',
	'Casino Lisboa',
	'Pavilhão de Portugal',
	'Pavilhão do Conhecimento',
	'FIL',
	'Edifício Vodafone',
	// The hospital and the schools (campus.js), one landmark each.
	'Hospital de Santa Maria',
	'Faculdade de Medicina',
	'Reitoria',
	'Aula Magna',
	'Faculdade de Letras',
	'Faculdade de Direito',
	'Torre do Tombo',
	'Faculdade de Psicologia',
	'Cantina Velha',
	'Faculdade de Farmácia',
	'Faculdade de Medicina Dentária',
	'Faculdade de Ciências',
	'IGOT',
	'ICS',
	'ISCTE',
	'Biblioteca Nacional',
	'Universidade Católica',
	'Instituto Superior Técnico',
	'ISEL',
]
// One landmark for each name, and one more for the second of the two towers.
const LANDMARKS = NAMES.length + 1

describe('landmarks', () => {
	let map
	let drawings
	let said
	let buildings

	before(async () => {
		map = await shippedMap()
		buildings = map.buildings.length
		;({ result: drawings, said } = warnings(() => placeLandmarks(map, () => true)))
	})

	test('every landmark finds its buildings and is drawn', () => {
		assert.deepEqual(said, [])
		assert.deepEqual(
			map.labels.filter((l) => l.kind === 'landmark').map((l) => l.text),
			NAMES,
		)
		// At least one drawing for each landmark; the Oceanário and FIL have several.
		assert.ok(drawings.length >= LANDMARKS)
	})

	test('the buildings a landmark replaces are taken out of the map', () => {
		assert.ok(map.buildings.length < buildings)
		assert.ok(buildings - map.buildings.length >= LANDMARKS)
	})

	test('the parts a landmark can do without are found too', async () => {
		// FIL's halls are mapped twice, as walls and as roof, and both go; so do its gallery and entrance.
		const fresh = await shippedMap()
		const hall = [38.771331, -9.093779]
		assert.equal(buildingsAt(fresh, hall).length, 2)
		assert.equal(buildingsAt(map, hall).length, 0)
		const gallery = [38.771322, -9.095077]
		assert.equal(buildingsAt(fresh, gallery).length, 1)
		assert.equal(buildingsAt(map, gallery).length, 0)
	})

	test('each drawing stands on an outline on the ground, throws a shadow and can be painted', () => {
		for (const d of drawings) {
			assertPaintable(d)
			assert.ok(d.shadows.length > 0)
		}
	})

	test('the bridge has more lights on bank holidays', () => {
		const festive = drawings.filter((d) => d.ops.some((op) => op.holiday))
		assert.equal(festive.length, 1)
		const ops = festive[0].ops.filter((op) => op.holiday)
		assert.ok(ops.some((op) => !op.fill && !op.stroke), 'lamps that are not drawn by day')
		assert.ok(ops.some((op) => op.fill), 'faces that are lit only then')
	})

	test('a landmark whose buildings are gone is left out with a warning', () => {
		const again = structuredClone(map)
		// The first run took the landmarks' buildings out of this map, so none of them can be found again.
		const { result, said } = warnings(() => placeLandmarks(again, () => true))
		assert.deepEqual(result, [])
		assert.equal(said.length, LANDMARKS)
		assert.ok(said.every((line) => line.includes('left out')))
	})
})
