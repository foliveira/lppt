// The Metro's trains, from the Metro's own waiting times. The Metro does not say where its trains are. It says, for
// each platform, which three trains come next and in how many seconds. A train is named at every station ahead of
// it, so the station where it is due soonest is its next one, and the time left to it says how far it has still to
// run from the station before. The server asks the Metro (src/upstream.mjs) and passes the answer on.
//
// Nothing here draws or touches the page, so the tests can run it. app.js draws what `metroTrains` returns.
import { buildRail, findPath, lineOf, along, extend, nodesNear } from './trains.js'

// The four lines, each with its stations in order as the Metro's API names them: code, name, latitude, longitude.
// The letter of a line is the last character of its trains' numbers. `paint` is for a label with white writing on.
export const LINES = {
	A: {
		name: 'Azul',
		colour: '#4e84c4',
		paint: '#3d6fae',
		stops: [
			['RB', 'Reboleira', 38.7522, -9.22414],
			['AS', 'Amadora Este', 38.7584, -9.21917],
			['AF', 'Alfornelos', 38.7606, -9.20471],
			['PO', 'Pontinha', 38.7624, -9.19693],
			['CA', 'Carnide', 38.7593, -9.19281],
			['CM', 'Colégio Militar/Luz', 38.7533, -9.18866],
			['AH', 'Alto dos Moinhos', 38.7496, -9.17995],
			['LA', 'Laranjeiras', 38.7485, -9.17243],
			['JZ', 'Jardim Zoológico', 38.7422, -9.16872],
			['PE', 'Praça de Espanha', 38.7377, -9.15845],
			['SS', 'São Sebastião', 38.7348, -9.15423],
			['PA', 'Parque', 38.7297, -9.15028],
			['MP', 'Marquês de Pombal', 38.7249, -9.15081],
			['AV', 'Avenida', 38.7201, -9.14582],
			['RE', 'Restauradores', 38.7151, -9.14162],
			['BC', 'Baixa/Chiado', 38.7107, -9.13909],
			['TP', 'Terreiro do Paço', 38.7072, -9.13335],
			['SP', 'Santa Apolónia', 38.7138, -9.12256],
		],
	},
	B: {
		name: 'Amarela',
		colour: '#f0b323',
		paint: '#b07f00',
		stops: [
			['OD', 'Odivelas', 38.7932, -9.17322],
			['SR', 'Senhor Roubado', 38.7858, -9.17215],
			['AX', 'Ameixoeira', 38.7799, -9.15999],
			['LU', 'Lumiar', 38.7728, -9.1597],
			['QC', 'Quinta das Conchas', 38.7671, -9.15546],
			['CG', 'Campo Grande', 38.7599, -9.15794],
			['CU', 'Cidade Universitária', 38.7519, -9.15863],
			['EC', 'Entre Campos', 38.7479, -9.14856],
			['CP', 'Campo Pequeno', 38.7414, -9.14703],
			['SA', 'Saldanha', 38.7353, -9.14558],
			['PI', 'Picoas', 38.7306, -9.1465],
			['MP', 'Marquês de Pombal', 38.7249, -9.15081],
			['RA', 'Rato', 38.7201, -9.15411],
		],
	},
	C: {
		name: 'Verde',
		colour: '#00a88f',
		paint: '#00826e',
		stops: [
			['TE', 'Telheiras', 38.7604, -9.16606],
			['CG', 'Campo Grande', 38.7599, -9.15794],
			['AL', 'Alvalade', 38.7535, -9.14388],
			['RM', 'Roma', 38.7485, -9.14135],
			['AE', 'Areeiro', 38.7426, -9.13381],
			['AM', 'Alameda', 38.7373, -9.13409],
			['AR', 'Arroios', 38.7335, -9.13445],
			['AN', 'Anjos', 38.7266, -9.13503],
			['IN', 'Intendente', 38.7222, -9.13531],
			['MM', 'Martim Moniz', 38.7168, -9.13575],
			['RO', 'Rossio', 38.7138, -9.13896],
			['BC', 'Baixa/Chiado', 38.7107, -9.13909],
			['CS', 'Cais do Sodré', 38.7062, -9.14503],
		],
	},
	D: {
		name: 'Vermelha',
		colour: '#e8457c',
		paint: '#c92a63',
		stops: [
			['SS', 'São Sebastião', 38.7348, -9.15423],
			['SA', 'Saldanha', 38.7353, -9.14558],
			['AM', 'Alameda', 38.7373, -9.13409],
			['OL', 'Olaias', 38.7392, -9.12366],
			['BV', 'Bela Vista', 38.7477, -9.11855],
			['CH', 'Chelas', 38.7553, -9.11414],
			['OS', 'Olivais', 38.7613, -9.11204],
			['CR', 'Cabo Ruivo', 38.7632, -9.10409],
			['OR', 'Oriente', 38.7678, -9.09977],
			['MO', 'Moscavide', 38.7748, -9.10266],
			['EN', 'Encarnação', 38.775, -9.11498],
			['AP', 'Aeroporto', 38.7686, -9.12833],
		],
	},
}

// The stations trains can be bound for, by the number the API gives them. Besides the ends of the lines these are
// the stations where a train can turn back short.
export const DESTINATIONS = { 33: 'RB', 34: 'AS', 35: 'PO', 36: 'CM', 37: 'LA', 38: 'SS', 39: 'AV', 40: 'BC', 41: 'TP', 42: 'SP', 43: 'OD', 44: 'LU', 45: 'CG', 46: 'CP', 48: 'RA', 50: 'TE', 51: 'AL', 52: 'AM', 53: 'MM', 54: 'CS', 56: 'BV', 57: 'CH', 59: 'MO', 60: 'AP' }

// The stations the map names differently from the API.
const MAP_NAMES = { 'Entre Campos': 'Entrecampos' }

// A Metro train as app.js and carsOf (trains.js) need it: units of three cars, one or two of them coupled. A car is
// 2.8 m wide. app.js paints it in its line's colour.
export const KIND = { name: 'Metro', cars: 3, car: 16, coupled: true, tall: 3.5, wide: 2.8 }
export const metroLength = (double) => (double ? 2 : 1) * KIND.cars * (KIND.car + 0.8)

// ---------------------------------------------------------------- the lines on the map

const NEAR = 130 // metres from a station's point within which a track passes through it
const STEP = 40 // metres: the map's tracks are cut into steps no longer than this, so that every station has points near
const REACH = 3000 // metres a line's way is carried on beyond the last station on the map, to where the map's track ends
const OFF_TRACK = 150 // metres: a station further than this from the way is beyond its end

function dense(p) {
	const out = [p[0], p[1]]
	for (let i = 2; i < p.length; i += 2) {
		const dx = p[i] - p[i - 2]
		const dy = p[i + 1] - p[i - 1]
		const n = Math.ceil(Math.hypot(dx, dy) / STEP)
		for (let k = 1; k < n; k++) out.push(+(p[i - 2] + (dx * k) / n).toFixed(2), +(p[i - 1] + (dy * k) / n).toFixed(2))
		out.push(p[i], p[i + 1])
	}
	return out
}

// Each line's two ways through the map, worked out once: way 0 runs the stations in the order of LINES, way 1 back.
// A way has the track to run along and, for every station of the line in the way's order, how far along the track
// it is (`s`). The stations off the map get a place beyond the track's ends, before 0 or after its length, as far
// off as they are, so that a train between the map and the next station outside it is placed like any other.
// The way back is found after the way there with that one's track made dearer, so each gets its own track.
// A line the map has no track for is left out, with a warning.
export function planMetro(map) {
	const net = buildRail((map.metro || []).map(dense))
	const onMap = new Map((map.metroStations || []).map((s) => [s.name, s]))
	const travel = new Set()
	const cost = (a, b) => (travel.has(b + '>' + a) ? 4 : travel.has(a + '>' + b) ? 0.95 : 1)
	const lines = {}
	for (const [key, def] of Object.entries(LINES)) {
		const places = def.stops.map(([code, name, lat, lon]) => {
			const found = onMap.get(MAP_NAMES[name] || name)
			return { code, name, on: !!found, x: found ? found.x : (lon - map.origin.lon) * map.metres.lon, y: found ? found.y : -(lat - map.origin.lat) * map.metres.lat }
		})
		const ways = []
		for (const dir of [0, 1]) {
			const list = dir ? places.slice().reverse() : places
			const first = list.findIndex((p) => p.on)
			const last = list.findLastIndex((p) => p.on)
			if (first < 0 || first === last) break
			const run = list.slice(first, last + 1)
			let path = findPath(net, nodesNear(net, run[0], NEAR), run.slice(1).map((p) => (i) => Math.hypot(net.xs[i] - p.x, net.ys[i] - p.y) < NEAR), { cost })
			if (!path) break
			for (let i = 1; i < path.length; i++) travel.add(path[i - 1] + '>' + path[i])
			path = extend(net, extend(net, path.slice().reverse(), REACH).reverse(), REACH)
			const track = lineOf(net, path)
			const s = new Array(list.length)
			for (let k = first; k <= last; k++) s[k] = along(track, list[k].x, list[k].y).s
			// Outwards from the stations on the map: on the track while it lasts, and after that as far on as the
			// straight line between the stations, with a tenth more for the track's bends.
			const beyond = (k, from, sign) => {
				const at = along(track, list[k].x, list[k].y)
				if (at.d < OFF_TRACK && (at.s - s[from]) * sign > 0) return at.s
				return s[from] + sign * 1.1 * Math.hypot(list[k].x - list[from].x, list[k].y - list[from].y)
			}
			for (let k = last + 1; k < list.length; k++) s[k] = beyond(k, k - 1, 1)
			for (let k = first - 1; k >= 0; k--) s[k] = beyond(k, k + 1, -1)
			ways.push({ track, s, names: list.map((p) => p.name) })
		}
		if (ways.length < 2) {
			console.warn(`metro: the ${def.name} line is left out (the map has no track for it)`)
			continue
		}
		// Where the map has one line for both of a line's tracks, the two ways run along it, and each train is drawn
		// `side` metres to its left of it: the Metro runs on the left.
		const points = (way) => new Set(Array.from({ length: way.track.p.length / 2 }, (_, i) => way.track.p[2 * i] + ',' + way.track.p[2 * i + 1]))
		const there = points(ways[0])
		const shared = [...points(ways[1])].filter((p) => there.has(p)).length
		for (const way of ways) way.side = shared > there.size / 2 ? 2 : 0
		lines[key] = { def, ways }
	}
	return { lines }
}

// ---------------------------------------------------------------- reading the waiting times

const DWELL = 22 // seconds a train stands at a station
const SPEED = 10 // m/s: how fast a train covers a stretch whose time is not known yet, stop to stop
const EXPIRE = 75000 // milliseconds without an answer after which the trains are no longer shown

// What is known of the trains: `trains` by number, each with its line, its way, the station it comes to next (its
// place in the way's order) and when it is due there; `times` the seconds from one station to the next, the stop
// included, for each stretch a train has been seen to take; `at` when the last answer came.
export const metroState = () => ({ trains: new Map(), times: new Map(), at: 0 })

const median = (list) => list.slice().sort((a, b) => a - b)[list.length >> 1]

// Takes in an answer of the server's (cleanMetro in src/upstream.mjs), received at `ms`.
export function readMetro(state, answer, ms = Date.now()) {
	if (!answer || !Array.isArray(answer.platforms)) return state
	const base = ms - (answer.late || 0)
	const boards = new Map() // for each line and way, the trains each station's platform shows, with their seconds
	const seen = new Map() // for each train, where it is due soonest on each way
	for (const row of answer.platforms) {
		const [stop, dest, age, units] = row
		const key = String(row[4]).slice(-1)
		const def = LINES[key]
		if (!def) continue
		const i = def.stops.findIndex((s) => s[0] === stop)
		const j = def.stops.findIndex((s) => s[0] === DESTINATIONS[dest])
		if (i < 0 || j < 0) continue
		// Which way the platform faces: towards where its trains are bound. At the end of a line the trains shown are
		// bound for the station itself, and are the ones arriving.
		const n = def.stops.length
		const dir = j > i ? 0 : j < i ? 1 : i === n - 1 ? 0 : i === 0 ? 1 : -1
		if (dir < 0) continue
		const k = dir ? n - 1 - i : i
		const id = key + dir
		if (!boards.has(id)) boards.set(id, [])
		const board = (boards.get(id)[k] ??= new Map())
		for (let at = 4; at + 1 < row.length; at += 2) {
			const train = row[at]
			const secs = row[at + 1]
			if (board.has(train)) continue // a station with two platforms the same way shows its trains on both
			board.set(train, secs)
			const due = base - age * 1000 + secs * 1000
			const ways = seen.get(train) || seen.set(train, []).get(train)
			if (!ways[dir] || due < ways[dir].due) ways[dir] = { line: key, dir, k, due, to: def.stops[j][1], double: units === 2 }
		}
	}
	// How long each stretch takes: a train not yet at a station is due at the next one that much later.
	for (const [id, board] of boards) {
		for (let k = 1; k < board.length; k++) {
			if (!board[k] || !board[k - 1]) continue
			const took = []
			for (const [train, secs] of board[k]) {
				const before = board[k - 1].get(train)
				if (before >= 15 && secs - before >= 20 && secs - before <= 600) took.push(secs - before)
			}
			if (!took.length) continue
			const old = state.times.get(id + ':' + k)
			state.times.set(id + ':' + k, old ? old * 0.7 + median(took) * 0.3 : median(took))
		}
	}
	// A train turning back at the end of a line is shown both ways for a while, arriving and leaving again: it is
	// still on the way where it is due first.
	state.trains = new Map()
	for (const [train, ways] of seen) state.trains.set(train, ways[0] && ways[1] ? (ways[0].due <= ways[1].due ? ways[0] : ways[1]) : ways[0] || ways[1])
	state.at = ms
	return state
}

// How far a run has come (0 to 1) at a part `u` of its time: speeding up over the first quarter, slowing down over
// the last.
function eased(u) {
	const a = 0.25
	if (u <= 0) return 0
	if (u >= 1) return 1
	if (u < a) return (u * u) / (2 * a * (1 - a))
	if (u > 1 - a) return 1 - ((1 - u) * (1 - u)) / (2 * a * (1 - a))
	return (u - a / 2) / (1 - a)
}

// The Metro's trains on the map at a moment (milliseconds, as Date.now()): for each, its number, its line, its way,
// how far along the way's track the head of the train is (`s`), whether it is moving, the station it stands at, if
// any, and where it is bound. A train stands with its middle at the station's point. Trains wholly off the track
// are left out, and so are all of them when the last answer is too old.
export function metroTrains(plan, state, ms = Date.now()) {
	const out = []
	if (!plan || !state.at || ms - state.at > EXPIRE) return out
	// Of the trains waiting to set off from the first station of a way, only the next to leave stands at the
	// platform. The others are in the sidings behind it, which the API says nothing about.
	const next = new Map()
	for (const t of state.trains.values()) if (t.k === 0 && !(next.get(t.line + t.dir) <= t.due)) next.set(t.line + t.dir, t.due)
	for (const [id, t] of state.trains) {
		const line = plan.lines[t.line]
		if (!line || (t.k === 0 && next.get(t.line + t.dir) !== t.due)) continue
		const way = line.ways[t.dir]
		const left = Math.max(0, (t.due - ms) / 1000)
		let s = way.s[t.k]
		let part = 1
		if (t.k === 0) part = left > 0 ? 0 : 1 // waiting to set off from the first station of its way
		else {
			const d = way.s[t.k] - way.s[t.k - 1]
			const run = Math.max(20, (state.times.get(t.line + t.dir + ':' + t.k) ?? d / SPEED + DWELL) - DWELL)
			part = eased((run - left) / run)
			s = way.s[t.k - 1] + d * part
		}
		const length = metroLength(t.double)
		const head = s + length / 2
		if (head <= 0 || head - length >= way.track.len) continue
		const at = part >= 1 || t.k === 0 ? way.names[t.k] : part <= 0 ? way.names[t.k - 1] : null
		out.push({ id, line: line.def, kind: KIND, way, dir: t.dir, double: t.double, s: head, moving: !at, at, to: t.to })
	}
	return out
}

// The label a train is shown with: where it is going. Its line's colour says it is the Metro's.
export const metroLabel = (train) => ({ letter: null, text: train.to })
