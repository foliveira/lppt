// CP's trains on the railways of the map. No open service gives where CP's trains are, so they are estimated from
// the timetable: each line's usual pattern of trains (how often, from where to where, and where they stop), worked
// out for the day in Lisbon. A train is where that timetable puts it, running at a train's speed between its stops
// and waiting at each. Late or cancelled trains are not known here.
//
// The same clock gives the same trains to every visitor. Nothing here draws or touches the page, so the tests can
// run it. app.js draws what `trainsAt` returns.

// ---------------------------------------------------------------- the network

const SNAP = 1.6 // metres: a track end this close to another track is joined to it (build-map.mjs simplifies to 1 m)
const SHARP = Math.cos((40 * Math.PI) / 180) // a train never turns by more than this at a joint
const NEAR_STATION = 130 // metres from a station's point within which a track passes through it

// The railways as a graph of points. `rail` holds each track's points as [x, y, x, y, ...] in metres, as
// airport.json has them. Two tracks meet where they share a point; a track's end that lies on another track, its
// joint having been simplified away, is joined to the nearest point of it.
export function buildRail(rail) {
	const xs = []
	const ys = []
	const links = [] // for each point, the points it is joined to
	const ids = new Map()
	const node = (x, y) => {
		const k = x + ',' + y
		let i = ids.get(k)
		if (i === undefined) {
			i = xs.length
			ids.set(k, i)
			xs.push(x)
			ys.push(y)
			links.push([])
		}
		return i
	}
	const join = (a, b) => {
		if (a === b || links[a].includes(b)) return
		links[a].push(b)
		links[b].push(a)
	}
	const tracks = rail.map((p) => {
		const list = []
		for (let i = 0; i + 1 < p.length; i += 2) list.push(node(p[i], p[i + 1]))
		for (let i = 1; i < list.length; i++) join(list[i - 1], list[i])
		return list
	})
	// Loose ends lying on another track, their joint simplified away, are joined to it where they meet it.
	for (const list of tracks) {
		for (const end of [list[0], list.at(-1)]) {
			if (links[end].length !== 1) continue
			let best = null
			for (let a = 0; a < links.length; a++) {
				for (const b of links[a]) {
					if (b < a || a === end || b === end || links[end].includes(a) || links[end].includes(b)) continue
					const dx = xs[b] - xs[a]
					const dy = ys[b] - ys[a]
					const L = dx * dx + dy * dy || 1
					const t = Math.max(0, Math.min(1, ((xs[end] - xs[a]) * dx + (ys[end] - ys[a]) * dy) / L))
					const d = Math.hypot(xs[a] + t * dx - xs[end], ys[a] + t * dy - ys[end])
					if (d < SNAP && (!best || d < best.d)) best = { a, b, t, d }
				}
			}
			if (!best) continue
			// The end itself becomes the joint: moved onto the track, or merged with the track's point there, so that
			// no short step across is left for a train to turn through.
			const { a, b, t } = best
			const into = t < 0.01 ? a : t > 0.99 ? b : -1
			if (into >= 0) {
				for (const n of links[end]) {
					links[n] = links[n].filter((m) => m !== end)
					join(n, into)
				}
				links[end] = []
			} else {
				xs[end] = xs[a] + t * (xs[b] - xs[a])
				ys[end] = ys[a] + t * (ys[b] - ys[a])
				links[a] = links[a].filter((n) => n !== b)
				links[b] = links[b].filter((n) => n !== a)
				join(a, end)
				join(end, b)
			}
		}
	}
	// The map leaves out the railways in tunnels, so a track can stop short and go on again further along. A loose
	// end is joined across such a gap to the end where the track picks up again: straight ahead of it, at most
	// GAP metres off, facing back towards it. Those joins are tunnels: trains are hidden in them.
	const tunnels = new Set()
	const outward = (end) => {
		const n = links[end][0]
		const l = Math.hypot(xs[end] - xs[n], ys[end] - ys[n]) || 1
		return [(xs[end] - xs[n]) / l, (ys[end] - ys[n]) / l]
	}
	const loose = () => links.map((l, i) => (l.length === 1 ? i : -1)).filter((i) => i >= 0)
	const ends = loose()
	const offers = []
	for (const a of ends) {
		const [ux, uy] = outward(a)
		for (const b of ends) {
			if (b === a) continue
			const dx = xs[b] - xs[a]
			const dy = ys[b] - ys[a]
			const ahead = dx * ux + dy * uy
			const aside = Math.abs(-dx * uy + dy * ux)
			const [vx, vy] = outward(b)
			if (ahead > 0.5 && ahead < GAP && aside < Math.max(1.2, ahead * 0.05) && vx * ux + vy * uy < -0.95) offers.push({ a, b, score: aside * 4 + ahead * 0.05 })
		}
	}
	offers.sort((p, q) => p.score - q.score)
	const done = new Set()
	for (const { a, b } of offers) {
		if (done.has(a) || done.has(b)) continue
		done.add(a)
		done.add(b)
		join(a, b)
		tunnels.add(a < b ? a + ',' + b : b + ',' + a)
	}
	return { xs, ys, links, tunnels }
}
const GAP = 400 // metres

// The loose ends of the network that lie off the map: where trains come in and go out. `bounds` as in airport.json.
export function portals(net, bounds) {
	const out = []
	net.links.forEach((l, i) => {
		const x = net.xs[i]
		const y = net.ys[i]
		if (l.length === 1 && (x < bounds.minX || x > bounds.maxX || y < bounds.minY || y > bounds.maxY)) out.push(i)
	})
	return out
}

// The cheapest way through the network from any of the points `from` that passes, in order, a point for which each
// of `stages` is true, never turning sharply, as a list of points. `cost(a, b)` may make some stretches dearer than
// their length (the tracks already taken by the trains the other way).
export function findPath(net, from, stages, { cost = () => 1 } = {}) {
	const { xs, ys, links } = net
	const goal = stages.length
	// The states are directed steps a → b with the number of stages passed, numbered by a map; the queue is a binary
	// heap of [distance, state].
	const states = []
	const stateOf = new Map()
	const state = (a, b, k) => {
		const key = (a * 1e6 + b) * 64 + k
		let s = stateOf.get(key)
		if (s === undefined) {
			s = states.length
			stateOf.set(key, s)
			states.push({ a, b, k, d: Infinity, prev: -1 })
		}
		return s
	}
	const heap = []
	const push = (d, s) => {
		heap.push([d, s])
		let i = heap.length - 1
		while (i > 0) {
			const p = (i - 1) >> 1
			if (heap[p][0] <= heap[i][0]) break
			;[heap[p], heap[i]] = [heap[i], heap[p]]
			i = p
		}
	}
	const pop = () => {
		const top = heap[0]
		const last = heap.pop()
		if (heap.length) {
			heap[0] = last
			let i = 0
			for (;;) {
				const l = 2 * i + 1
				const r = l + 1
				let m = i
				if (l < heap.length && heap[l][0] < heap[m][0]) m = l
				if (r < heap.length && heap[r][0] < heap[m][0]) m = r
				if (m === i) break
				;[heap[m], heap[i]] = [heap[i], heap[m]]
				i = m
			}
		}
		return top
	}
	const passed = (k, i) => {
		while (k < goal && stages[k](i)) k++
		return k
	}
	const len = (a, b) => Math.hypot(xs[b] - xs[a], ys[b] - ys[a])
	for (const a of from) {
		for (const b of links[a]) {
			const s = state(a, b, passed(passed(0, a), b))
			states[s].d = len(a, b) * cost(a, b)
			push(states[s].d, s)
		}
	}
	while (heap.length) {
		const [d, s] = pop()
		const st = states[s]
		if (d > st.d) continue
		if (st.k === goal) {
			const path = [st.b]
			for (let k = s; k >= 0; k = states[k].prev) path.push(states[k].a)
			return path.reverse()
		}
		const { a, b } = st
		const ax = xs[b] - xs[a]
		const ay = ys[b] - ys[a]
		const al = Math.hypot(ax, ay) || 1
		for (const c of links[b]) {
			if (c === a) continue
			const bx = xs[c] - xs[b]
			const by = ys[c] - ys[b]
			const bl = Math.hypot(bx, by) || 1
			if ((ax * bx + ay * by) / (al * bl) < SHARP) continue
			const n = state(b, c, passed(st.k, c))
			const nd = d + bl * cost(b, c)
			if (nd < states[n].d) {
				states[n].d = nd
				states[n].prev = s
				push(nd, n)
			}
		}
	}
	return null
}

// A path of points as a line a train can run along: its points as [x, y, ...], and the distance to each.
// `dark` lists the stretches [from, to] that are in a tunnel.
export function lineOf(net, path) {
	const p = []
	for (const i of path) p.push(net.xs[i], net.ys[i])
	const cum = new Float64Array(path.length)
	const dark = []
	for (let j = 1; j < path.length; j++) {
		cum[j] = cum[j - 1] + Math.hypot(p[2 * j] - p[2 * j - 2], p[2 * j + 1] - p[2 * j - 1])
		const a = path[j - 1]
		const b = path[j]
		if (net.tunnels?.has(a < b ? a + ',' + b : b + ',' + a)) dark.push([cum[j - 1], cum[j]])
	}
	return { p, cum, len: cum[cum.length - 1], dark }
}
// Whether the point s metres along a line is in a tunnel.
export const inTunnel = (line, s) => line.dark.some(([a, b]) => s > a && s < b)

// Where along a line the point s metres from its start is, and which way the line runs there: { x, y, ux, uy }.
export function pointAt(line, s, out = {}) {
	const { p, cum } = line
	const at = Math.max(0, Math.min(line.len, s))
	let lo = 1
	let hi = cum.length - 1
	while (lo < hi) {
		const mid = (lo + hi) >> 1
		if (cum[mid] >= at) hi = mid
		else lo = mid + 1
	}
	const span = cum[lo] - cum[lo - 1] || 1
	const t = (at - cum[lo - 1]) / span
	const ax = p[2 * lo - 2]
	const ay = p[2 * lo - 1]
	out.ux = (p[2 * lo] - ax) / span
	out.uy = (p[2 * lo + 1] - ay) / span
	out.x = ax + (p[2 * lo] - ax) * t
	out.y = ay + (p[2 * lo + 1] - ay) * t
	return out
}

// How far along a line the point nearest to (x, y) is, and how far off it that point lies.
export function along(line, x, y) {
	const { p, cum } = line
	let best = { s: 0, d: Infinity }
	for (let j = 1; j < cum.length; j++) {
		const ax = p[2 * j - 2]
		const ay = p[2 * j - 1]
		const dx = p[2 * j] - ax
		const dy = p[2 * j + 1] - ay
		const L = dx * dx + dy * dy || 1
		const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L))
		const d = Math.hypot(ax + t * dx - x, ay + t * dy - y)
		if (d < best.d) best = { s: cum[j - 1] + t * (cum[j] - cum[j - 1]), d }
	}
	return best
}

// ---------------------------------------------------------------- the lines and their timetables

// The kinds of train: how they look (app.js draws them from this), how long and how fast they are, and how long
// they wait at a stop. Lengths in metres, speeds in km/h. `letter` is the kind's mark on the trains' labels; the
// names are the operators' own, the same in English and Portuguese, but for freight, which app.js names itself.
export const KINDS = {
	// CP's suburban units (series 2300 and 2400): four cars, often two units coupled at the busy hours.
	urbano: { name: 'Urbano', letter: 'U', cars: 4, car: 25, coupled: true, kmh: 90, dwell: 40, body: '#eef0ef', band: '#2d3a42', stripe: '#3f9b4a', tall: 4.1 },
	// Fertagus's double-deck units, white and blue.
	fertagus: { name: 'Fertagus', letter: 'F', cars: 4, car: 25.5, coupled: true, kmh: 90, dwell: 40, body: '#f2f3f4', band: '#24427a', stripe: '#2f6fbf', tall: 4.6 },
	// Alfa Pendular: six tilting cars, silver with a dark band of windows.
	alfa: { name: 'Alfa Pendular', letter: 'A', cars: 6, car: 26, kmh: 120, dwell: 120, body: '#dfe2e4', band: '#33383d', stripe: '#c8452f', tall: 4 },
	// Intercidades: an electric locomotive and stainless steel coaches.
	ic: { name: 'Intercidades', letter: 'I', cars: 5, car: 26.4, loco: { len: 19, body: '#c8452f' }, kmh: 110, dwell: 120, body: '#c9cdd0', band: '#4a5258', stripe: '#c8452f', tall: 4 },
	// Regional trains on the Linha do Norte.
	regional: { name: 'Regional', letter: 'R', cars: 3, car: 26, kmh: 100, dwell: 60, body: '#ebe7dc', band: '#3a3f44', stripe: '#e07a2c', tall: 4 },
	// Freight, to and from the terminal at Bobadela: a locomotive and container wagons.
	freight: { name: 'Freight', letter: 'C', cars: 16, car: 19.6, loco: { len: 21, body: '#4c6e8c' }, kmh: 60, dwell: 0, body: '#6d6a66', band: null, stripe: null, tall: 3.9, wagons: true },
}

// Where trains come onto the map and leave it, named for where the track goes next: the off-map ends of the tracks
// within GATE_REACH metres (or the third number) of the given point (x, y in the map's metres).
const GATE_REACH = 400
export const GATES = {
	benfica: [-5240, 3490], // the Linha de Sintra, to Benfica and Sintra
	campolide: [-2880, 4700], // to Campolide: Alcântara, the bridge to Setúbal and the south
	apolonia: [2410, 4580], // to Santa Apolónia
	norte: [4500, -6300, 1000], // the Linha do Norte, to Azambuja and Porto: its tracks leave the map far apart
}

// The lines, by the usual pattern of their timetables. `via` lists where a train goes, a gate or a station of the
// map by its name in airport.json; `stop` the stations it stops at (all those on `via` if not given). `every` gives
// the minutes between trains each way at four times of the working day: the peaks (07–10 and 17–20), the rest of the
// day, the evening (after 21) and weekends. `first` and `last` are the hours of the first and last train.
export const LINES = [
	{ id: 'sintra', kind: 'urbano', to: ['Sintra', 'Oriente'], via: ['benfica', 'Sete Rios', 'Entrecampos', 'Roma-Areeiro', 'Marvila', 'Braço de Prata', 'Lisboa - Oriente'], every: [10, 20, 30, 20], first: 5.8, last: 1 },
	{ id: 'azambuja', kind: 'urbano', to: ['Alcântara-Terra', 'Azambuja'], via: ['campolide', 'Sete Rios', 'Entrecampos', 'Roma-Areeiro', 'Marvila', 'Braço de Prata', 'Lisboa - Oriente', 'Moscavide', 'Sacavém', 'Bobadela', 'norte'], every: [20, 30, 60, 60], first: 5.5, last: 0.5 },
	{ id: 'apolonia', kind: 'urbano', to: ['Santa Apolónia', 'Alverca'], via: ['apolonia', 'Braço de Prata', 'Lisboa - Oriente', 'Moscavide', 'Sacavém', 'Bobadela', 'norte'], every: [15, 30, 30, 30], first: 5.3, last: 1 },
	{ id: 'fertagus', kind: 'fertagus', to: ['Setúbal', 'Roma-Areeiro'], via: ['campolide', 'Sete Rios', 'Entrecampos', 'Roma-Areeiro'], every: [10, 20, 30, 30], first: 5.7, last: 1.3 },
	{ id: 'alfa', kind: 'alfa', to: ['Santa Apolónia', 'Porto Campanhã'], via: ['apolonia', 'Lisboa - Oriente', 'norte'], every: [60, 60, 120, 120], first: 6, last: 21 },
	{ id: 'ic-norte', kind: 'ic', to: ['Santa Apolónia', 'Porto Campanhã'], via: ['apolonia', 'Lisboa - Oriente', 'norte'], every: [120, 120, 180, 120], first: 6.5, last: 22 },
	{ id: 'ic-sul', kind: 'ic', to: ['Faro', 'Oriente'], via: ['campolide', 'Sete Rios', 'Entrecampos', 'Lisboa - Oriente'], stop: ['Sete Rios', 'Entrecampos', 'Lisboa - Oriente'], every: [120, 180, 240, 180], first: 7, last: 20 },
	{ id: 'regional', kind: 'regional', to: ['Santa Apolónia', 'Tomar'], via: ['apolonia', 'Braço de Prata', 'Lisboa - Oriente', 'Sacavém', 'norte'], every: [60, 120, 120, 120], first: 6.2, last: 22 },
	{ id: 'freight', kind: 'freight', to: ['Bobadela', 'Entroncamento'], via: ['norte', 'Bobadela', 'apolonia'], stop: [], every: [90, 60, 60, 90], first: 0, last: 24 },
]

const lisbon = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Lisbon', year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
// The day in Lisbon (as a number that names it), the weekday, and the seconds since midnight there, with their
// fraction: the formatter gives whole seconds, and trains drawn from those would jump once a second. Lisbon's offset
// from UTC is whole minutes, so the fraction is the same there as in `ms`.
export function lisbonClock(ms) {
	const p = Object.fromEntries(lisbon.formatToParts(new Date(ms)).map((x) => [x.type, x.value]))
	const frac = (((ms % 1000) + 1000) % 1000) / 1000
	return { day: +(p.year + p.month + p.day), weekend: p.weekday === 'Sat' || p.weekday === 'Sun', secs: +p.hour * 3600 + +p.minute * 60 + +p.second + frac }
}

// Minutes between trains of a line at an hour of the day (0 to 24, past midnight counting on from 24).
export function headway(line, hour, weekend) {
	const h = hour % 24
	const open = line.first <= line.last ? h >= line.first && h < line.last : h >= line.first || h < line.last
	if (!open && !(line.first === 0 && line.last === 24)) return null
	const [peak, day, evening, rest] = line.every
	if (weekend) return rest
	if ((h >= 7 && h < 10) || (h >= 17 && h < 20)) return peak
	if (h >= 21 || h < 6) return evening
	return day
}

// The times (seconds after midnight) at which the trains of a line leave the start of their way, one way or the
// other, on one day: every `headway` minutes, starting at a minute of the hour that is the line's own.
export function departures(line, dir, weekend) {
	const seed = [...line.id].reduce((s, ch) => (s * 31 + ch.charCodeAt(0)) % 997, 7)
	const out = []
	// The two ways are offset from each other by a part of the interval, so trains do not all pass at once.
	// A day's service runs from 04:00 to 04:00 the next morning, so a train after midnight belongs to the day before.
	let t = 4 * 3600 + ((seed * 7) % 60) * 60 + (dir ? 0.45 : 0) * 60 * (line.every[1] || 30)
	while (t < 28 * 3600) {
		const every = headway(line, t / 3600, weekend)
		if (every) out.push(t)
		t += (every || 10) * 60
	}
	return out
}

// ---------------------------------------------------------------- running a train

const ACCEL = 0.55 // m/s², starting
const BRAKE = 0.7 // m/s², stopping

// A run of `d` metres at up to `v` m/s, starting from a stand or already at speed (`moving[0]`), and ending at a
// stand or still at speed (`moving[1]`): how long it takes, and how far it has come after `t` seconds of it.
function profile(d, v, moving) {
	const ta = moving[0] ? 0 : v / ACCEL
	const tb = moving[1] ? 0 : v / BRAKE
	const da = (v * ta) / 2
	const db = (v * tb) / 2
	if (d >= da + db) return { top: v, ta, tb, cruise: (d - da - db) / v }
	// Too short to reach full speed: the top speed is what fits.
	const top = Math.sqrt((2 * d) / ((moving[0] ? 0 : 1 / ACCEL) + (moving[1] ? 0 : 1 / BRAKE)))
	return { top, ta: moving[0] ? 0 : top / ACCEL, tb: moving[1] ? 0 : top / BRAKE, cruise: 0 }
}
export function runTime(d, v, moving = [false, false]) {
	const p = profile(d, v, moving)
	return p.ta + p.cruise + p.tb
}
export function runDistance(d, v, t, moving = [false, false]) {
	const { top, ta, tb, cruise } = profile(d, v, moving)
	if (t <= 0) return 0
	if (t >= ta + cruise + tb) return d
	if (t < ta) return 0.5 * (top / ta) * t * t
	if (t < ta + cruise) return (top * ta) / 2 + top * (t - ta)
	const left = ta + cruise + tb - t
	return d - 0.5 * (top / tb) * left * left
}

// A line's way through the map, each way: the track to run along and its stops. The way back is found after the
// way there, with the tracks that one took made dearer, so where there are two tracks each way gets its own.
// `travel` holds the steps between points already run by other lines, as 'a>b', and is added to.
// Returns null, with a warning, if the map has no track for it.
export function routeLine(net, line, stations, bounds, travel = new Set()) {
	const ends = portals(net, bounds)
	const named = new Map(stations.map((s) => [s.name, s]))
	const place = (name) => {
		if (GATES[name]) {
			// Any of the off-map ends near the gate: there is one for each track.
			const [gx, gy, r = GATE_REACH] = GATES[name]
			const nodes = ends.filter((i) => Math.hypot(net.xs[i] - gx, net.ys[i] - gy) < r)
			return nodes.length ? { gate: name, nodes } : null
		}
		return named.get(name) || null
	}
	const places = line.via.map(place)
	if (places.some((p) => !p)) {
		console.warn(`trains: ${line.id} left out (${line.via[places.indexOf(null)]} is not on the map)`)
		return null
	}
	const stops = new Set(line.stop || line.via.filter((n) => !GATES[n]))
	// The tracks taken so far, by this line and the ones routed before it, each in the direction it was run: a train
	// keeps off the tracks run the other way where it can, and onto those run its own way.
	const cost = (a, b) => (travel.has(b + '>' + a) ? 4 : travel.has(a + '>' + b) ? 0.95 : 1)
	const reached = (p) => (p.gate ? (i) => p.nodes.includes(i) : (i) => Math.hypot(net.xs[i] - p.x, net.ys[i] - p.y) < NEAR_STATION)
	const one = (list) => {
		const from = list[0].gate ? list[0].nodes : nodesNear(net, list[0], NEAR_STATION)
		return findPath(net, from, list.slice(1).map(reached), { cost })
	}
	const ways = []
	for (const dir of [0, 1]) {
		const list = dir ? places.slice().reverse() : places
		let path = one(list)
		if (!path) {
			console.warn(`trains: ${line.id} left out (no track from ${line.via[0]} to ${line.via.at(-1)})`)
			return null
		}
		for (let i = 1; i < path.length; i++) travel.add(path[i - 1] + '>' + path[i])
		const kind = KINDS[line.kind]
		// A way that starts or ends at a station is carried on through it, so that the whole train stands on track.
		const reach = NEAR_STATION + trainLength(kind, true) / 2 + 40
		if (!list[0].gate) path = extend(net, path.slice().reverse(), reach).reverse()
		if (!list.at(-1).gate) path = extend(net, path, reach)
		const track = lineOf(net, path)
		// Where it stops: the head of the train stops past the station's point by half a train, so the train stands
		// at the middle of the platform.
		const half = trainLength(kind) / 2
		const list2 = list.filter((p) => !p.gate && stops.has(p.name)).map((p) => ({ name: p.name, s: Math.min(track.len, along(track, p.x, p.y).s + half) }))
		// The station at the end of the way, when the line ends at a station and not a gate, is where it waits to
		// turn back.
		ways.push({ track, stops: list2, startsAtGate: !!list[0].gate, endsAtGate: !!list.at(-1).gate })
	}
	return ways
}
// A path carried on beyond its last point for `reach` metres, as straight on as the track allows, or to the end of
// the track.
export function extend(net, path, reach) {
	const out = path.slice()
	let left = reach
	while (left > 0 && out.length > 1) {
		const a = out.at(-2)
		const b = out.at(-1)
		const ux = net.xs[b] - net.xs[a]
		const uy = net.ys[b] - net.ys[a]
		let best = -1
		let bestCos = SHARP
		for (const c of net.links[b]) {
			if (c === a) continue
			const vx = net.xs[c] - net.xs[b]
			const vy = net.ys[c] - net.ys[b]
			const cos = (ux * vx + uy * vy) / ((Math.hypot(ux, uy) || 1) * (Math.hypot(vx, vy) || 1))
			if (cos > bestCos) {
				bestCos = cos
				best = c
			}
		}
		if (best < 0) break
		left -= Math.hypot(net.xs[best] - net.xs[b], net.ys[best] - net.ys[b])
		out.push(best)
	}
	return out
}
export function nodesNear(net, p, r) {
	const out = []
	for (let i = 0; i < net.xs.length; i++) if (Math.hypot(net.xs[i] - p.x, net.ys[i] - p.y) < r && net.links[i].length > 1) out.push(i)
	return out
}

// A way's timetable for one train: for each stretch of it, where it starts and ends, when the train sets off and
// arrives, and when it leaves the stop at its end. A train that starts at a station waits there first, as it does
// at its last; one that comes in from a gate is already at speed, and one that leaves by a gate runs on until its
// last car is off the map.
export function schedule(way, kind) {
	const v = kind.kmh / 3.6
	const length = trainLength(kind, true)
	const legs = []
	let s = 0
	let t = 0
	let moving = way.startsAtGate
	for (const stop of way.stops) {
		if (!legs.length && !moving) {
			s = stop.s
			legs.push({ from: s, to: s, t0: 0, t1: 0, name: stop.name, leave: TURN })
			t = TURN
			continue
		}
		const run = runTime(Math.max(0, stop.s - s), v, [moving, false])
		legs.push({ from: s, to: Math.max(s, stop.s), t0: t, t1: t + run, name: stop.name, moving: [moving, false], leave: t + run + kind.dwell })
		s = Math.max(s, stop.s)
		t += run + kind.dwell
		moving = false
	}
	if (way.endsAtGate) {
		const to = way.track.len + length
		const run = runTime(to - s, v, [moving, true])
		legs.push({ from: s, to, t0: t, t1: t + run, name: null, moving: [moving, true], leave: t + run })
		t += run
	} else t += TURN - kind.dwell
	return { legs, total: t, v }
}
const TURN = 300 // seconds a train waits at the station where its line ends, before and after the run

// Where along its way the head of a train is, `t` seconds after it set off: { s, moving, at }.
export function progress(plan, t) {
	let last = 0
	for (const leg of plan.legs) {
		if (t < leg.t0) return { s: leg.from, moving: false, at: null }
		if (t < leg.t1) return { s: leg.from + runDistance(leg.to - leg.from, plan.v, t - leg.t0, leg.moving), moving: true, at: null }
		last = leg.to
		if (t < leg.leave) return { s: leg.to, moving: false, at: leg.name }
	}
	return { s: last, moving: false, at: null }
}

// How long a train is, coupled to another unit or not.
export const trainLength = (kind, double = false) => (kind.loco ? kind.loco.len + 0.8 : 0) + (kind.coupled && double ? 2 : 1) * kind.cars * (kind.car + 0.8)

// Everything the trains need, worked out once from the map: each line's two ways and their timetables.
export function planTrains(map) {
	const net = buildRail(map.rail || [])
	const lines = []
	const travel = new Set()
	for (const line of LINES) {
		const ways = routeLine(net, line, map.railStations || [], map.bounds, travel)
		if (!ways) continue
		const kind = KINDS[line.kind]
		lines.push({ line, kind, ways: ways.map((w) => ({ ...w, plan: schedule(w, kind) })) })
	}
	return { net, lines }
}

// The trains on the map at a moment (milliseconds, as Date.now()): for each, its line, its way, how far along it
// the head of the train is, whether it is moving, and the station it stands at, if any. `seed` is a number of the
// train's own, the same all the way, for what should differ from train to train. Trains from yesterday's
// timetable still running after midnight are included.
export function trainsAt(plan, ms) {
	const now = lisbonClock(ms)
	const out = []
	for (const { line, kind, ways } of plan.lines) {
		ways.forEach((way, dir) => {
			for (const back of [0, 1]) {
				const t = now.secs + back * 86400
				// Yesterday's trains are run on today's pattern; the difference is only in the small hours.
				for (const dep of departures(line, dir, now.weekend)) {
					if (dep > t || dep + way.plan.total < t) continue
					const p = progress(way.plan, t - dep)
					// The suburban trains run as two units coupled at the busy hours.
					const double = !!kind.coupled && !now.weekend && headway(line, dep / 3600, false) === line.every[0]
					out.push({ id: `${line.id}-${dir}-${now.day - back}-${Math.round(dep)}`, line, kind, way, dir, double, seed: Math.round(dep / 60), s: p.s, moving: p.moving, at: p.at, to: line.to[1 - dir], from: line.to[dir] })
				}
			}
		})
	}
	return out
}

// The label a train is shown with: the letter of its kind, and where it is going. A freight train has only its
// letter: where it is bound means nothing to anyone looking.
export const trainLabel = (train) => ({ letter: train.kind.letter, text: train.line.kind === 'freight' ? '' : train.to })

// Where each car of a train is: for each, its front and back on the map, its length and its place in the train
// (`n`, from 0 at the head), from the head backwards.
// Cars that would be behind the start of the way (the train still coming in) are left out.
export function carsOf(train, out = []) {
	out.length = 0
	const { kind } = train
	const parts = []
	if (kind.loco) parts.push({ len: kind.loco.len, loco: true })
	const count = kind.coupled && train.double ? kind.cars * 2 : kind.cars
	for (let i = 0; i < count; i++) parts.push({ len: kind.car, loco: false, cab: !kind.loco && (i === 0 || i === count - 1 || (kind.coupled && i === kind.cars - 1) || (kind.coupled && i === kind.cars)) })
	let s = train.s
	const gap = 0.8
	for (const [n, part] of parts.entries()) {
		const front = s
		const back = s - part.len
		s = back - gap
		if (front <= 0) break
		if (back >= train.way.track.len) continue
		out.push({ ...part, n, front: Math.min(front, train.way.track.len), back: Math.max(0, back) })
	}
	return out
}
