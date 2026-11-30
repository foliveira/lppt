// The bank holidays in Lisbon: Portugal's national holidays (Código do Trabalho, art. 234) and the city's own, Santo
// António on 13 June. Carnival is left out: it is a day off only when the government grants one.

const LISBON = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Lisbon', year: 'numeric', month: '2-digit', day: '2-digit' })

const FIXED = {
	'01-01': 'Ano Novo',
	'04-25': 'Dia da Liberdade',
	'05-01': 'Dia do Trabalhador',
	'06-10': 'Dia de Portugal',
	'06-13': 'Santo António',
	'08-15': 'Assunção de Nossa Senhora',
	'10-05': 'Implantação da República',
	'11-01': 'Todos os Santos',
	'12-01': 'Restauração da Independência',
	'12-08': 'Imaculada Conceição',
	'12-25': 'Natal',
}

// Easter Sunday of a year, as a UTC date (the anonymous Gregorian algorithm).
function easter(year) {
	const a = year % 19
	const b = Math.floor(year / 100)
	const c = year % 100
	const d = Math.floor(b / 4)
	const e = b % 4
	const f = Math.floor((b + 8) / 25)
	const g = Math.floor((b - f + 1) / 3)
	const h = (19 * a + b - d - g + 15) % 30
	const i = Math.floor(c / 4)
	const k = c % 4
	const l = (32 + 2 * e + 2 * i - h - k) % 7
	const m = Math.floor((a + 11 * h + 22 * l) / 451)
	const month = Math.floor((h + l - 7 * m + 114) / 31)
	const day = ((h + l - 7 * m + 114) % 31) + 1
	return Date.UTC(year, month - 1, day)
}

const DAY = 86400000
const MOVING = [
	[-2, 'Sexta-feira Santa'],
	[0, 'Páscoa'],
	[60, 'Corpo de Deus'],
]

// The name of the holiday on the day `time` (ms) falls on in Lisbon, or null.
export function lisbonHoliday(time) {
	const [year, month, day] = LISBON.format(time).split('-').map(Number)
	const key = `${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
	if (FIXED[key]) return FIXED[key]
	const today = Date.UTC(year, month - 1, day)
	const e = easter(year)
	for (const [offset, name] of MOVING) if (today === e + offset * DAY) return name
	return null
}
