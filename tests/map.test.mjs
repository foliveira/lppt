// public/data/airport.json: the map as it is shipped. scripts/build-map.mjs makes it from OpenStreetMap; these
// tests check what a rebuild could lose without anything else failing.
import { describe, test, before } from 'node:test'
import assert from 'node:assert/strict'
import { shippedMap } from './drawings.mjs'

// The stations of the Metro inside the map: every one between Alto dos Moinhos and Praça de Espanha on the blue
// line, Odivelas and Campo Pequeno on the yellow, Telheiras and Alameda on the green, and Aeroporto and Olaias on
// the red. (Saldanha lies a few metres south of the map's edge.)
const METRO = [
	['Alto dos Moinhos', 'Laranjeiras', 'Jardim Zoológico', 'Praça de Espanha'],
	['Odivelas', 'Senhor Roubado', 'Ameixoeira', 'Lumiar', 'Quinta das Conchas', 'Campo Grande', 'Cidade Universitária', 'Entrecampos', 'Campo Pequeno'],
	['Telheiras', 'Alvalade', 'Roma', 'Areeiro', 'Alameda'],
	['Aeroporto', 'Encarnação', 'Moscavide', 'Oriente', 'Cabo Ruivo', 'Olivais', 'Chelas', 'Bela Vista', 'Olaias'],
].flat()

// The railway's stations and halts inside the map: the Cintura line from Sete Rios to Braço de Prata, and the
// Norte line from there to Bobadela.
const RAIL = ['Sete Rios', 'Entrecampos', 'Roma-Areeiro', 'Marvila', 'Braço de Prata', 'Lisboa - Oriente', 'Moscavide', 'Sacavém', 'Bobadela']

describe('the shipped map', () => {
	let map

	before(async () => {
		map = await shippedMap()
	})

	test('has every Metro station inside it, once', () => {
		const names = map.metroStations.map((s) => s.name)
		assert.deepEqual(names.slice().sort(), METRO.slice().sort())
	})

	test('has every railway station and halt inside it', () => {
		assert.deepEqual(map.railStations.map((s) => s.name).sort(), RAIL.slice().sort())
	})

	test('puts each station on the map', () => {
		const b = map.bounds
		for (const s of [...map.metroStations, ...map.railStations]) {
			assert.ok(s.name && s.x > b.minX && s.x < b.maxX && s.y > b.minY && s.y < b.maxY, s.name)
		}
	})
})
