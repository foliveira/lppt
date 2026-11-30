// public/holidays.js: Lisbon's bank holidays, on the day they fall on in Lisbon.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { lisbonHoliday } from '../public/holidays.js'

const noon = (day) => Date.parse(`${day}T12:00:00Z`)

describe('lisbonHoliday', () => {
	test('the fixed holidays, the city one among them', () => {
		for (const day of ['2026-01-01', '2026-04-25', '2026-05-01', '2026-06-10', '2026-06-13', '2026-08-15', '2026-10-05', '2026-11-01', '2026-12-01', '2026-12-08', '2026-12-25']) {
			assert.ok(lisbonHoliday(noon(day)), day)
		}
		assert.equal(lisbonHoliday(noon('2026-06-13')), 'Santo António')
	})

	test('Good Friday, Easter and Corpus Christi move with Easter', () => {
		// Easter fell on 20 April 2025, 5 April 2026 and 4 April 2027.
		assert.equal(lisbonHoliday(noon('2025-04-18')), 'Sexta-feira Santa')
		assert.equal(lisbonHoliday(noon('2025-04-20')), 'Páscoa')
		assert.equal(lisbonHoliday(noon('2025-06-19')), 'Corpo de Deus')
		assert.equal(lisbonHoliday(noon('2026-04-03')), 'Sexta-feira Santa')
		assert.equal(lisbonHoliday(noon('2026-04-05')), 'Páscoa')
		assert.equal(lisbonHoliday(noon('2026-06-04')), 'Corpo de Deus')
		assert.equal(lisbonHoliday(noon('2027-03-26')), 'Sexta-feira Santa')
		assert.equal(lisbonHoliday(noon('2027-05-27')), 'Corpo de Deus')
	})

	test('ordinary days, Carnival among them, are not holidays', () => {
		for (const day of ['2026-11-30', '2026-02-17', '2026-04-06', '2026-06-12', '2026-12-24', '2026-12-31']) assert.equal(lisbonHoliday(noon(day)), null, day)
	})

	test('the day is the one in Lisbon', () => {
		// 23:30 UTC on 24 April 2026 is already 00:30 on the 25th in Lisbon (summer time); in winter the clocks agree.
		assert.equal(lisbonHoliday(Date.parse('2026-04-24T23:30:00Z')), 'Dia da Liberdade')
		assert.equal(lisbonHoliday(Date.parse('2026-04-24T22:30:00Z')), null)
		assert.equal(lisbonHoliday(Date.parse('2026-12-24T23:30:00Z')), null)
	})
})
