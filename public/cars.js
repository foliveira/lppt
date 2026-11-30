// Cars on the main roads. They are not real cars: no service gives the positions of real ones. They are made up
// here, as many and as fast as the hour of the day suggests, and they follow the roads of the map in the right
// direction and on the right side. Where the server has HERE's traffic flow (readFlow below), the motorways and
// main roads go by that instead: each stretch has the speed HERE measures on it, and fills up as it jams.
//
// Nothing here draws or touches the page, so the tests can run it. app.js draws what `locate` returns.
import { LIFT, ground } from './iso.js'

// The road classes that carry cars (motorways, main roads, streets), as build-map.mjs numbers them.
export const CLASSES = 3
const ROAD_WIDTH = [15, 10, 7] // metres, as app.js draws each class
const LANE = 3.2 // metres
const DEFAULT_KMH = [80, 50, 40]
// How fast cars really go compared with the limit: streets have lights and crossings, which are not modelled.
const EASE = [0.95, 0.7, 0.6]
// Cars per kilometre of lane, on a quiet night and at the busiest hour. Real roads hold about four times as many;
// that would be some 15,000 cars on this map, more than is worth drawing.
const DENSITY = [
	[0.6, 6],
	[0.25, 2.5],
	[0.1, 1.2],
]
// How much of its speed a class of road loses at the busiest hour.
const SLOWDOWN = [0.55, 0.4, 0.3]
const FADE = 0.8 // seconds for a car to appear or disappear

// The classes HERE's traffic is used for. Streets stay on the clock.
const MEASURED = 2
// Cars per kilometre of lane in a queue that hardly moves, drawn as thin as the rest (see DENSITY).
const QUEUE = [18, 8]
// A road that HERE says is flowing freely holds this much of what the clock alone would put on it.
const FLOWING = 0.7
const CRAWL = 2 // metres a second: the slowest a queue is shown moving
const CLOSED = 10 // HERE's jam factor for a road that is shut

const lisbon = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Lisbon', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const smooth = (a, b, v) => {
	const t = Math.min(1, Math.max(0, (v - a) / (b - a)))
	return t * t * (3 - 2 * t)
}

// How busy the roads are, from 0 to 1, by the clock in Lisbon: quiet at night, a plateau through the day, and on
// working days a peak in the morning and a longer one in the evening.
export function busyness(date = new Date()) {
	const parts = Object.fromEntries(lisbon.formatToParts(date).map((p) => [p.type, p.value]))
	const h = +parts.hour + +parts.minute / 60
	const weekend = parts.weekday === 'Sat' || parts.weekday === 'Sun'
	const peak = (at, width) => Math.exp(-(((h - at) / width) ** 2))
	const day = smooth(6, 8.5, h) * (1 - smooth(20, 23.5, h))
	const level = weekend ? 0.06 + day * (0.36 + 0.14 * peak(13, 3.5)) : 0.06 + day * 0.46 + 0.48 * peak(8.5, 1.1) + 0.48 * peak(18.2, 1.5)
	return Math.min(1, level)
}

// The roads as a network. `roads` holds, per class, each road's points as [x, y, x, y, ...] in metres; `info` holds
// three numbers for each: 1 if it is one-way (in the order of its points), its lanes, and its limit in km/h (0 if
// unknown). build-map.mjs cuts the roads where they meet, so a road joins others only at its two ends.
export function buildNetwork(roads, info) {
	const ways = []
	const laneMetres = new Array(CLASSES).fill(0)
	for (let k = 0; k < CLASSES; k++) {
		;(roads[k] || []).forEach((p, i) => {
			const cum = new Float64Array(p.length / 2)
			for (let j = 1; j < cum.length; j++) cum[j] = cum[j - 1] + Math.hypot(p[2 * j] - p[2 * j - 2], p[2 * j + 1] - p[2 * j - 1])
			const len = cum[cum.length - 1]
			if (!(len > 0.5)) return
			const one = info?.[k]?.[3 * i] === 1
			const total = Math.max(1, info?.[k]?.[3 * i + 1] || (one ? (k === 0 ? 2 : 1) : 2))
			// Lanes in each direction, and how wide one is drawn: no wider than the road as the map shows it.
			const lanes = one ? total : Math.max(1, total >> 1)
			const across = one ? lanes : 2 * lanes
			laneMetres[k] += len * across
			// `flow` is what HERE says of each direction, { speed, jam }, or null; `count` is the cars now on each.
			ways.push({ i: ways.length, k, p, cum, len, one, lanes, laneWidth: Math.min(LANE, (ROAD_WIDTH[k] - 1.5) / across), speed: ((info?.[k]?.[3 * i + 2] || DEFAULT_KMH[k]) / 3.6) * EASE[k], next: [[], []], hidden: null, flow: [null, null], count: [0, 0] })
		})
	}
	// Where a car may go from each end of each road: `next[0]` at the last point (reached going forwards), `next[1]`
	// at the first (reached going backwards, on a two-way road).
	const leaving = new Map()
	const key = (w, end) => (end ? `${w.p.at(-2)},${w.p.at(-1)}` : `${w.p[0]},${w.p[1]}`)
	const leave = (w, end, dir) => {
		const k = key(w, end)
		if (!leaving.has(k)) leaving.set(k, [])
		leaving.get(k).push({ way: w, dir })
	}
	for (const w of ways) {
		leave(w, 0, 0)
		if (!w.one) leave(w, 1, 1)
	}
	for (const w of ways) {
		for (const dir of w.one ? [0] : [0, 1]) {
			// No turning back onto the road just driven. A road of the same class is three times as likely as a turn-off.
			w.next[dir] = (leaving.get(key(w, dir ? 0 : 1)) || []).filter((n) => n.way !== w).map((n) => ({ ...n, odds: n.way.lanes * (n.way.k === w.k ? 3 : 1) }))
		}
	}
	return { ways, laneMetres, version: 0, load: null }
}

// Cars per kilometre of lane on one direction of a road. By the clock alone it lies between the quiet night and
// the busiest hour. With HERE's flow, a road that runs freely holds a little less than the clock says, and the
// more it jams the nearer it comes to a queue, whatever the hour. A closed road holds none.
function density(way, dir, level) {
	const [quiet, busiest] = DENSITY[way.k]
	const flow = way.flow[dir]
	if (!flow) return quiet + (busiest - quiet) * level
	if (flow.jam >= CLOSED) return 0
	const usual = quiet + (busiest - quiet) * level * FLOWING
	return usual + (QUEUE[way.k] - usual) * smooth(1, 9, flow.jam)
}

// How many cars each direction of each road should hold at a level of busyness: `want[2 * i + dir]` for road i,
// `cum[i]` the running total up to and including road i, and `total`. Kept until the level or the flow changes.
function loadOf(net, level) {
	const kept = net.load
	if (kept && kept.version === net.version && Math.abs(kept.level - level) < 0.002) return kept
	const want = new Float64Array(2 * net.ways.length)
	const cum = new Float64Array(net.ways.length)
	let total = 0
	for (const w of net.ways) {
		const lanes = (w.len * w.lanes) / 1000
		total += want[2 * w.i] = lanes * density(w, 0, level)
		if (!w.one) total += want[2 * w.i + 1] = lanes * density(w, 1, level)
		cum[w.i] = total
	}
	return (net.load = { version: net.version, level, want, cum, total })
}

// How many cars the network holds at a level of busyness.
export function carsFor(net, level, max = Infinity) {
	return Math.min(max, Math.round(loadOf(net, level).total))
}

// ---------------------------------------------------------------- the real traffic

const REACH = 22 // metres between a road of the map and HERE's line for the same road, at most
const AGREE = Math.cos((35 * Math.PI) / 180) // and they must point the same way to within 35 degrees
const CELL = 50

// Gives each direction of each motorway and main road the flow HERE reports for it. `roads` are HERE's stretches
// as { speed, jam, p }: metres a second, the jam factor from 0 to 10, and the points [x, y, ...] in the map's
// metres, in the order the traffic runs. HERE draws its roads a little differently from OpenStreetMap and cuts
// them elsewhere, so they are matched by place and heading: every 40 m or so along a road of the map, the nearest
// of HERE's lines that points the way the cars go. A direction takes the average of what was found, if at least
// half of its length found something; the rest keep going by the clock. With no `roads` every road does.
// Returns how many directions were matched.
export function readFlow(net, roads) {
	net.version++
	for (const w of net.ways) w.flow[0] = w.flow[1] = null
	if (!roads?.length) return 0
	const cells = new Map()
	for (const road of roads) {
		const p = road.p
		if (!(road.speed >= 0) || !(road.jam >= 0)) continue
		for (let i = 0; i + 3 < p.length; i += 2) {
			const dx = p[i + 2] - p[i]
			const dy = p[i + 3] - p[i + 1]
			const len = Math.hypot(dx, dy)
			if (!(len > 0.5)) continue
			const piece = { x: p[i], y: p[i + 1], ux: dx / len, uy: dy / len, len, road }
			for (let cx = Math.floor((Math.min(p[i], p[i + 2]) - REACH) / CELL); cx <= Math.floor((Math.max(p[i], p[i + 2]) + REACH) / CELL); cx++) {
				for (let cy = Math.floor((Math.min(p[i + 1], p[i + 3]) - REACH) / CELL); cy <= Math.floor((Math.max(p[i + 1], p[i + 3]) + REACH) / CELL); cy++) {
					const key = cx + ',' + cy
					if (!cells.has(key)) cells.set(key, [])
					cells.get(key).push(piece)
				}
			}
		}
	}
	let matched = 0
	const at = {}
	for (const w of net.ways) {
		if (w.k >= MEASURED) continue
		// A lane number that puts the probe on the road's own line.
		const probe = { way: w, dir: 0, lane: w.one ? (w.lanes - 1) / 2 : w.lanes - 0.5, s: 0 }
		const samples = Math.max(2, Math.ceil(w.len / 40))
		for (const dir of w.one ? [0] : [0, 1]) {
			const sign = dir ? -1 : 1
			let hits = 0
			let speed = 0
			let jam = 0
			for (let n = 0; n < samples; n++) {
				probe.s = ((n + 0.5) / samples) * w.len
				locate(probe, at)
				let best = null
				let nearest = REACH
				for (const piece of cells.get(Math.floor(at.x / CELL) + ',' + Math.floor(at.y / CELL)) || []) {
					if ((at.ux * piece.ux + at.uy * piece.uy) * sign < AGREE) continue
					const t = Math.min(piece.len, Math.max(0, (at.x - piece.x) * piece.ux + (at.y - piece.y) * piece.uy))
					const d = Math.hypot(at.x - piece.x - piece.ux * t, at.y - piece.y - piece.uy * t)
					if (d < nearest) {
						nearest = d
						best = piece.road
					}
				}
				if (!best) continue
				hits++
				speed += best.speed
				jam += best.jam
			}
			if (hits * 2 < samples) continue
			w.flow[dir] = { speed: speed / hits, jam: jam / hits }
			matched++
		}
	}
	return matched
}

// Car paint: white, silver, grey and black still make up about half, the rest in colour.
const BODIES = [
	'#f4f4f1', '#f4f4f1', '#d9dcde', '#b9bfc4', '#8d959c', '#4c545c', '#2f353b', '#1e2226',
	'#34506e', '#24477e', '#3f7cc0', '#6fa3c7', '#2d6a6a',
	'#8e3b34', '#b8262b', '#d8432f', '#6e2233',
	'#2f5a3a', '#6f8a3c', '#9bb6a0',
	'#c9c2ad', '#a98b62', '#6b4a35', '#e0a23b', '#e07a2c', '#5c3f73',
]
// Taxis in Portugal are black with a green roof, the only colours allowed since 2018; some of the older cream ones
// are still about.
const TAXI = { body: '#1d2125', roof: '#2e8c4f' }
const OLD_TAXI = { body: '#e4d9b6', roof: '#e4d9b6' }
const TAXI_SHARE = 0.04

// The cars themselves. `random` can be replaced to make a run repeatable.
export function createTraffic(net, { random = Math.random, max = 4500 } = {}) {
	const cars = []
	// The left lane goes at the road's speed and each lane to its right a little slower. Cars in one lane all go at
	// the same speed, so they never run into each other.
	// Where HERE has measured the road, that speed is the road's, and the clock has no say.
	const speedOf = (car, level) => {
		const lane = 1 - 0.1 * (car.way.lanes - 1 - car.lane)
		const flow = car.way.flow[car.dir]
		if (flow && flow.jam < CLOSED) return Math.max(CRAWL, flow.speed) * lane
		return car.way.speed * lane * (1 - SLOWDOWN[car.way.k] * level * level)
	}
	const shut = (way, dir) => way.flow[dir]?.jam >= CLOSED
	for (const w of net.ways) w.count[0] = w.count[1] = 0

	// A road by the cars it should hold, so a longer, wider or fuller road is likelier.
	function pickWay(load) {
		const at = random() * load.total
		let lo = 0
		let hi = net.ways.length - 1
		while (lo < hi) {
			const mid = (lo + hi) >> 1
			if (load.cum[mid] > at) hi = mid
			else lo = mid + 1
		}
		return net.ways[lo]
	}

	function spawn(level, fade) {
		const load = loadOf(net, level)
		if (!(load.total > 0)) return
		for (let tries = 0; tries < 6; tries++) {
			const way = pickWay(load)
			if (!way) return
			const forwards = load.want[2 * way.i]
			const dir = way.one || random() * (forwards + load.want[2 * way.i + 1]) < forwards ? 0 : 1
			const lane = Math.floor(random() * way.lanes)
			const s = random() * way.len
			if (cars.some((c) => c.way === way && c.dir === dir && c.lane === lane && Math.abs(c.s - s) < 12)) continue
			const kind = random()
			// Mostly cars; a few lorries on the motorways and yellow buses in town, and taxis everywhere.
			const lorry = way.k === 0 && kind < 0.08
			const bus = way.k > 0 && kind < 0.05
			if (lorry || bus) {
				cars.push({ way, dir, lane, s, fade, shown: 0, dying: false, kind: lorry ? 'lorry' : 'bus', len: lorry ? 11 : 12, wid: 2.5, colour: bus ? '#f2c230' : '#e9e9e4' })
				way.count[dir]++
				return
			}
			const taxi = random() < TAXI_SHARE ? (random() < 0.15 ? OLD_TAXI : TAXI) : null
			const colour = taxi ? taxi.body : BODIES[Math.floor(random() * BODIES.length)]
			cars.push({ way, dir, lane, s, fade, shown: 0, dying: false, kind: taxi ? 'taxi' : 'car', len: 4.2 + random() * 0.6, wid: 1.85, colour, roof: taxi ? taxi.roof : colour })
			way.count[dir]++
			return
		}
	}

	function choose(options) {
		let r = random() * options.reduce((a, o) => a + o.odds, 0)
		for (const o of options) if ((r -= o.odds) < 0) return o
		return options.at(-1)
	}

	// Fills the roads at once, with every car already in full view.
	function fill(level) {
		cars.length = 0
		for (const w of net.ways) w.count[0] = w.count[1] = 0
		const n = carsFor(net, level, max)
		for (let i = 0; i < n; i++) spawn(level, 1)
	}

	const retire = (car) => {
		car.dying = true
		car.way.count[car.dir]--
	}

	// Moves every car by `dt` seconds. A car at the end of its road goes on along one of the roads that leave from
	// there, never one that is closed; where none does (the edge of the map, a tunnel's mouth, a closure) it fades
	// away, and a new one appears somewhere.
	function step(dt, level) {
		let alive = 0
		for (let i = cars.length - 1; i >= 0; i--) {
			const car = cars[i]
			if (car.dying) {
				car.fade -= dt / FADE
				if (car.fade <= 0) {
					cars[i] = cars.at(-1)
					cars.pop()
				}
				continue
			}
			alive++
			car.fade = Math.min(1, car.fade + dt / FADE)
			car.s += speedOf(car, level) * dt
			while (car.s >= car.way.len) {
				let options = car.way.next[car.dir]
				if (options.some((o) => shut(o.way, o.dir))) options = options.filter((o) => !shut(o.way, o.dir))
				if (!options.length) {
					car.s = car.way.len
					retire(car)
					break
				}
				const to = choose(options)
				car.s -= car.way.len
				car.way.count[car.dir]--
				car.way = to.way
				car.dir = to.dir
				to.way.count[to.dir]++
				car.lane = Math.min(car.lane, to.way.lanes - 1)
			}
		}
		const want = carsFor(net, level, max)
		for (let n = Math.min(want - alive, 25); n > 0; n--) spawn(level, 0)
		// Too many, as the evening goes quiet or a jam clears: a few leave at a time. Each is the one, out of four
		// taken at random, whose road is fullest for what it should hold.
		const load = loadOf(net, level)
		for (let n = Math.min(alive - Math.ceil(want * 1.05), 3); n > 0; n--) {
			let worst = null
			let most = -1
			// Cars already fading away are still in the list, and are passed over.
			for (let tries = 0, found = 0; tries < 16 && found < 4; tries++) {
				const car = cars[Math.floor(random() * cars.length)]
				if (!car || car.dying) continue
				found++
				const excess = car.way.count[car.dir] / (load.want[2 * car.way.i + car.dir] + 0.25)
				if (excess > most) {
					most = excess
					worst = car
				}
			}
			if (worst) retire(worst)
		}
	}

	return { cars, fill, step }
}

// Where a car is: the middle of its lane (to the right of the road's line, as Portugal drives), and the unit vector
// of the way it is going. Written into `out` as { x, y, ux, uy, at }, `at` being the distance along the road's own
// direction. The map has y pointing south, so the right of a direction (ux, uy) is (-uy, ux).
export function locate(car, out = {}) {
	const { p, cum, len, one, lanes, laneWidth } = car.way
	const at = car.dir ? len - car.s : car.s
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
	const sign = car.dir ? -1 : 1
	const ux = ((p[2 * lo] - ax) / span) * sign
	const uy = ((p[2 * lo + 1] - ay) / span) * sign
	const right = (one ? (lanes - 1) / 2 - car.lane : lanes - 0.5 - car.lane) * laneWidth
	out.x = ax + (p[2 * lo] - ax) * t - uy * right
	out.y = ay + (p[2 * lo + 1] - ay) * t + ux * right
	out.ux = ux
	out.uy = uy
	out.at = at
	return out
}

// ---------------------------------------------------------------- what the buildings hide

// A building of height h is drawn from its footprint up the screen by h * LIFT. Moving up the screen is moving
// across the map along UP, so the building covers the ground points that lie up to that far beyond its footprint.
// Returns a test for one ground point. `buildings` are [height, outer ring, ...] as in airport.json.
const UP = ground(0, -1)
const GRID = 60
export function coveredBy(buildings) {
	const cells = new Map()
	for (const b of buildings) {
		const ring = b[1]
		const reach = b[0] * LIFT
		let x0 = Infinity
		let y0 = Infinity
		let x1 = -Infinity
		let y1 = -Infinity
		for (let i = 0; i < ring.length; i += 2) {
			x0 = Math.min(x0, ring[i])
			x1 = Math.max(x1, ring[i])
			y0 = Math.min(y0, ring[i + 1])
			y1 = Math.max(y1, ring[i + 1])
		}
		const item = { ring, reach }
		const sx = reach * UP[0]
		const sy = reach * UP[1]
		for (let cx = Math.floor(Math.min(x0, x0 + sx) / GRID); cx <= Math.floor(Math.max(x1, x1 + sx) / GRID); cx++) {
			for (let cy = Math.floor(Math.min(y0, y0 + sy) / GRID); cy <= Math.floor(Math.max(y1, y1 + sy) / GRID); cy++) {
				const k = cx + ',' + cy
				if (!cells.has(k)) cells.set(k, [])
				cells.get(k).push(item)
			}
		}
	}
	const inside = (ring, x, y) => {
		let hit = false
		for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
			if (ring[i + 1] > y !== ring[j + 1] > y && x < ((ring[j] - ring[i]) * (y - ring[i + 1])) / (ring[j + 1] - ring[i + 1]) + ring[i]) hit = !hit
		}
		return hit
	}
	// Whether the stretch from (x, y) to (bx, by) crosses the ring's edge.
	const crosses = (ring, x, y, bx, by) => {
		const dx = bx - x
		const dy = by - y
		for (let i = 0; i + 3 < ring.length; i += 2) {
			const ex = ring[i + 2] - ring[i]
			const ey = ring[i + 3] - ring[i + 1]
			const den = dx * ey - dy * ex
			if (!den) continue
			const t = ((ring[i] - x) * ey - (ring[i + 1] - y) * ex) / den
			const u = ((ring[i] - x) * dy - (ring[i + 1] - y) * dx) / den
			if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return true
		}
		return false
	}
	return (x, y) => {
		const list = cells.get(Math.floor(x / GRID) + ',' + Math.floor(y / GRID))
		if (!list) return false
		for (const { ring, reach } of list) {
			// The point of the footprint that would cover this one lies back towards the viewer, within the reach.
			if (inside(ring, x, y) || crosses(ring, x, y, x - reach * UP[0], y - reach * UP[1])) return true
		}
		return false
	}
}

// Whether the car is behind a building. Worked out once for each road, every few metres along it, when the first
// car comes by.
const SAMPLE = 5
export function isHidden(car, covered) {
	const w = car.way
	if (!w.hidden) {
		w.hidden = new Uint8Array(Math.floor(w.len / SAMPLE) + 2)
		// A lane number that puts the probe on the road's own line.
		const probe = { way: w, dir: 0, lane: w.one ? (w.lanes - 1) / 2 : w.lanes - 0.5, s: 0 }
		const at = {}
		for (let i = 0; i < w.hidden.length; i++) {
			probe.s = Math.min(w.len, i * SAMPLE)
			locate(probe, at)
			w.hidden[i] = covered(at.x, at.y) ? 1 : 0
		}
	}
	return w.hidden[Math.round((car.dir ? w.len - car.s : car.s) / SAMPLE)] === 1
}
