// Turns the raw OpenStreetMap download (.cache/osm/lppt.json, from fetch-osm.mjs) into public/data/airport.json:
// everything projected to metres around the airport reference point, x east and y south, simplified and grouped
// into the layers app.js draws. Run: node scripts/build-map.mjs
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { file as demFile, mosaic } from './dem.mjs'
import { TERRAIN_LIFT, TILT, VIEWER } from '../public/iso.js'

const ORIGIN = { lat: 38.7756, lon: -9.1354 }
const BBOX = { s: 38.735, w: -9.1875, n: 38.815, e: -9.085 }
const rad = Math.PI / 180
const M_LAT = 111132.92 - 559.82 * Math.cos(2 * ORIGIN.lat * rad) + 1.175 * Math.cos(4 * ORIGIN.lat * rad)
const M_LON = 111412.84 * Math.cos(ORIGIN.lat * rad) - 93.5 * Math.cos(3 * ORIGIN.lat * rad)
const px = (lon) => (lon - ORIGIN.lon) * M_LON
const py = (lat) => -(lat - ORIGIN.lat) * M_LAT
const pt = (g) => [px(g.lon), py(g.lat)]
const bounds = { minX: px(BBOX.w), maxX: px(BBOX.e), minY: py(BBOX.n), maxY: py(BBOX.s) }

const raw = JSON.parse(await readFile('.cache/osm/lppt.json', 'utf8'))
const els = raw.elements

// ---- geometry helpers ----
const r1 = (n) => Math.round(n * 10) / 10
const flat = (pts) => pts.flatMap((p) => [r1(p[0]), r1(p[1])])
const same = (a, b) => Math.abs(a[0] - b[0]) < 0.01 && Math.abs(a[1] - b[1]) < 0.01
const isClosed = (pts) => pts.length > 3 && same(pts[0], pts.at(-1))

function simplify(pts, tol) {
	if (pts.length < 3) return pts
	const keep = new Uint8Array(pts.length)
	keep[0] = keep[pts.length - 1] = 1
	const stack = [[0, pts.length - 1]]
	while (stack.length) {
		const [a, b] = stack.pop()
		const [ax, ay] = pts[a]
		const dx = pts[b][0] - ax
		const dy = pts[b][1] - ay
		const len = Math.hypot(dx, dy) || 1
		let worst = 0
		let at = -1
		for (let i = a + 1; i < b; i++) {
			const d = len === 1 && !dx && !dy ? Math.hypot(pts[i][0] - ax, pts[i][1] - ay) : Math.abs((pts[i][0] - ax) * dy - (pts[i][1] - ay) * dx) / len
			if (d > worst) {
				worst = d
				at = i
			}
		}
		if (worst > tol) {
			keep[at] = 1
			stack.push([a, at], [at, b])
		}
	}
	return pts.filter((_, i) => keep[i])
}

// Signed area in screen space (y down): positive means clockwise on screen.
function area(pts) {
	let s = 0
	for (let i = 0; i < pts.length - 1; i++) s += pts[i][0] * pts[i + 1][1] - pts[i + 1][0] * pts[i][1]
	return s / 2
}
// Outers one way round and holes the other, so a plain non-zero fill of a whole layer keeps the holes.
const wind = (pts, clockwise) => (area(pts) > 0 === clockwise ? pts : pts.slice().reverse())

function centroid(pts) {
	let x = 0
	let y = 0
	let a = 0
	for (let i = 0; i < pts.length - 1; i++) {
		const c = pts[i][0] * pts[i + 1][1] - pts[i + 1][0] * pts[i][1]
		x += (pts[i][0] + pts[i + 1][0]) * c
		y += (pts[i][1] + pts[i + 1][1]) * c
		a += c
	}
	if (Math.abs(a) < 1e-6) return pts[0]
	return [x / (3 * a), y / (3 * a)]
}

function joinWays(ways) {
	const left = ways.map((w) => w.slice())
	const rings = []
	while (left.length) {
		let cur = left.pop()
		let grew = true
		while (!isClosed(cur) && grew) {
			grew = false
			for (let i = 0; i < left.length; i++) {
				const w = left[i]
				if (same(cur.at(-1), w[0])) cur = cur.concat(w.slice(1))
				else if (same(cur.at(-1), w.at(-1))) cur = cur.concat(w.slice(0, -1).reverse())
				else if (same(cur[0], w.at(-1))) cur = w.concat(cur.slice(1))
				else if (same(cur[0], w[0])) cur = w.slice().reverse().concat(cur.slice(1))
				else continue
				left.splice(i, 1)
				grew = true
				break
			}
		}
		rings.push(cur)
	}
	return rings
}

// Every area feature as { tags, rings: [outer..., holes...] } in projected metres.
function polygonsOf(el, tol) {
	const prep = (pts, clockwise) => {
		const s = simplify(pts, tol)
		return s.length >= 4 ? wind(s, clockwise) : null
	}
	if (el.type === 'way') {
		const pts = el.geometry.map(pt)
		if (!isClosed(pts)) return null
		const ring = prep(pts, true)
		return ring && [ring]
	}
	if (el.type === 'relation') {
		const outers = joinWays(el.members.filter((m) => m.type === 'way' && m.geometry && m.role !== 'inner').map((m) => m.geometry.map(pt)))
		const inners = joinWays(el.members.filter((m) => m.type === 'way' && m.geometry && m.role === 'inner').map((m) => m.geometry.map(pt)))
		const rings = [...outers.filter(isClosed).map((r) => prep(r, true)), ...inners.filter(isClosed).map((r) => prep(r, false))].filter(Boolean)
		return rings.length ? rings : null
	}
	return null
}
const ringArea = (rings) => Math.abs(area(rings[0]))
const inBox = (p, pad = 0) => p[0] > bounds.minX - pad && p[0] < bounds.maxX + pad && p[1] > bounds.minY - pad && p[1] < bounds.maxY + pad

// ---- layers ----
const out = {
	osmTimestamp: raw.osm3s?.timestamp_osm_base,
	origin: ORIGIN,
	metres: { lat: M_LAT, lon: M_LON },
	bounds: Object.fromEntries(Object.entries(bounds).map(([k, v]) => [k, Math.round(v)])),
	water: [],
	green: [],
	park: [], // parks and gardens: drawn as the other green, and planted with trees by public/trees.js
	wood: [],
	scrub: [],
	pitch: [],
	paths: [], // the footpaths in the parks, gardens and woods
	trees: [], // for each mapped tree: x, y (whole metres) and its kind, as public/trees.js numbers them
	airfield: [],
	apron: [],
	works: [],
	paintWhite: [],
	paintYellow: [],
	buildings: [], // each one [height in metres, outer ring, ...more rings]
	terminals: [],
	hangars: [],
	tower: null,
	roads: [[], [], [], []], // motorway, main, street, service
	// For the cars (public/cars.js): three numbers for each road of the first three classes, in the same order.
	// 1 if it is one-way (the way its points run), its lanes, and its speed limit in km/h (0 if not mapped).
	roadInfo: [[], [], []],
	rail: [],
	metro: [],
	metroStations: [],
	railStations: [],
	runways: [],
	thresholds: [],
	taxiways: [],
	taxiLabels: [],
	holds: [],
	jetBridges: [],
	stands: [],
	standLines: [],
	gates: [],
	helipads: [],
	windsocks: [],
	lights: { taxi: [], edge: [], rwy: [], approach: [], papi: [] },
	labels: [],
}

const GREEN = new Set(['grass', 'meadow', 'cemetery', 'recreation_ground', 'allotments', 'farmland', 'village_green', 'greenfield', 'golf_course', 'grassland'])
const PARK = new Set(['park', 'garden'])
const WOOD = new Set(['wood', 'forest'])
// Ways people walk on that are not the pavement beside a street: of these, the ones in a park are kept.
const WALK = new Set(['footway', 'path', 'pedestrian', 'steps'])
const BESIDE_STREET = /sidewalk|crossing|traffic_island|link|access_aisle/
const walks = []
// A tree's kind from its tags: 0 broadleaved (and unknown), 1 pine, 2 cypress, 3 palm.
function treeKind(t) {
	const name = `${t.genus || ''} ${t.species || ''} ${t.taxon || ''}`
	if (t.leaf_type === 'palm' || /Arecaceae|Phoenix|Washingtonia|Trachycarpus|Syagrus/i.test(name)) return 3
	if (/Cupressus|Thuja|Juniperus/i.test(name)) return 2
	if (t.leaf_type === 'needleleaved' || /Pinus|Cedrus|Araucaria|Casuarina/i.test(name)) return 1
	return 0
}
const TREE_ROW_STEP = 9 // metres between the trees of a mapped row
const ROAD = { motorway: 0, trunk: 0, motorway_link: 0, trunk_link: 0, primary: 1, secondary: 1, primary_link: 1, tertiary: 2, residential: 3, unclassified: 3, service: 3 }
const carries = (t) => t.highway in ROAD && ROAD[t.highway] < 3 && !t.tunnel && t.area !== 'yes'
// How many of the roads that carry cars use each node: two or more is a place where roads meet.
const meetings = new Map()
for (const el of els) {
	if (el.type !== 'way' || !el.tags || !carries(el.tags)) continue
	// A way that closes on itself (a roundabout) names its first node twice.
	for (const id of new Set(el.nodes)) meetings.set(id, (meetings.get(id) || 0) + 1)
}

// A building's height in metres from its tags, or null. `height` may carry a unit ("12 m"), which parseFloat drops.
function tagHeight(t) {
	const h = parseFloat(t.height)
	if (h > 0) return h
	const levels = parseFloat(t['building:levels'])
	return levels > 0 ? levels * 3.2 : null
}
// Heights for untagged buildings, from the average of the tagged ones of each type around the airport. Without
// them an untagged apartment block would stand at half the height of the tagged block next door.
const TYPE_HEIGHT = { apartments: 16, residential: 15, house: 6.5, detached: 6.5, semidetached_house: 6.5, terrace: 6.5, garage: 4, garages: 4, shed: 3.5, roof: 5, carport: 3.5, hut: 3 }

let aerodrome = null
const taxiSegs = []

for (const el of els) {
	const t = el.tags || {}
	const aero = t.aeroway

	if (el.type === 'node') {
		const p = pt(el)
		if (aero === 'navigationaid') {
			const kind = t.navigationaid
			const dir = t['light:direction'] ? +t['light:direction'] : null
			if (kind === 'txc' || kind === 'txe') out.lights.taxi.push(r1(p[0]), r1(p[1]), kind === 'txe' ? 1 : 0)
			else if (kind === 'rwe') out.lights.edge.push(r1(p[0]), r1(p[1]))
			else if (kind === 'tdz') out.lights.rwy.push(r1(p[0]), r1(p[1]))
			else if (kind === 'als') out.lights.approach.push(r1(p[0]), r1(p[1]), dir ?? -1)
			else if (kind === 'papi') out.lights.papi.push(r1(p[0]), r1(p[1]))
		} else if (aero === 'parking_position' && t.ref) out.stands.push({ x: r1(p[0]), y: r1(p[1]), ref: t.ref })
		else if (aero === 'gate' && t.ref) out.gates.push({ x: r1(p[0]), y: r1(p[1]), ref: t.ref })
		else if (aero === 'windsock') out.windsocks.push([r1(p[0]), r1(p[1])])
		else if (t.natural === 'tree' && inBox(p)) out.trees.push(Math.round(p[0]), Math.round(p[1]), treeKind(t))
		else if ((t.railway === 'station' || t.railway === 'halt') && inBox(p)) {
			const station = { x: r1(p[0]), y: r1(p[1]), name: t.name }
			if (t.station === 'subway') out.metroStations.push(station)
			else {
				// A halt is a station without points or signals of its own: public/stations.js draws it with shelters
				// in place of canopies.
				if (t.railway === 'halt') station.halt = 1
				out.railStations.push(station)
			}
		}
		continue
	}

	// ---- airport ----
	if (aero === 'aerodrome') {
		const rings = polygonsOf(el, 1)
		if (rings) {
			out.airfield.push(rings.map(flat))
			if (t.iata === 'LIS' || !aerodrome || ringArea(rings) > ringArea(aerodrome)) aerodrome = rings
		}
		continue
	}
	if (aero === 'runway') {
		const pts = el.geometry.map(pt)
		const line = { w: +t.width || 45, p: flat(pts) }
		if (t.runway === 'displaced_threshold') out.thresholds.push(line)
		else out.runways.push(line)
		continue
	}
	if (aero === 'taxiway') {
		const pts = simplify(el.geometry.map(pt), 0.3)
		out.taxiways.push({ ref: t.ref || '', p: flat(pts) })
		if (t.ref) taxiSegs.push({ ref: t.ref, pts })
		continue
	}
	if (aero === 'apron' || (aero === 'construction' && t.construction === 'apron')) {
		const rings = polygonsOf(el, 0.5)
		if (!rings) continue
		;(aero === 'apron' ? out.apron : out.works).push(rings.map(flat))
		if (t.name && aero === 'apron') {
			const c = centroid(rings[0])
			out.labels.push({ x: r1(c[0]), y: r1(c[1]), text: t.name, kind: 'apron' })
		}
		continue
	}
	if (aero === 'construction') {
		out.taxiways.push({ ref: '', works: 1, p: flat(simplify(el.geometry.map(pt), 0.3)) })
		continue
	}
	if (aero === 'aerodrome_marking') {
		const rings = polygonsOf(el, 0.15)
		if (rings) (t.colour === 'yellow' ? out.paintYellow : out.paintWhite).push(rings.map(flat))
		continue
	}
	if (aero === 'holding_position') {
		out.holds.push({ type: t['holding_position:type'] || '', p: flat(el.geometry.map(pt)) })
		continue
	}
	if (aero === 'jet_bridge') {
		out.jetBridges.push(flat(el.geometry.map(pt)))
		continue
	}
	if (aero === 'parking_position') {
		const pts = el.geometry.map(pt)
		out.standLines.push(flat(pts))
		// A stand drawn as its lead-in line is labelled where the nose wheel stops: the end nearer a terminal is not
		// known here, so the label sits at the line's middle.
		if (t.ref) out.stands.push({ x: r1((pts[0][0] + pts.at(-1)[0]) / 2), y: r1((pts[0][1] + pts.at(-1)[1]) / 2), ref: t.ref })
		continue
	}
	if (aero === 'helipad') {
		const pts = el.geometry.map(pt)
		const c = isClosed(pts) ? centroid(pts) : pts[0]
		out.helipads.push([r1(c[0]), r1(c[1])])
		continue
	}
	if (aero === 'terminal' || aero === 'hangar' || aero === 'tower') {
		const rings = polygonsOf(el, 0.4)
		if (!rings) continue
		const c = centroid(rings[0])
		let h
		if (aero === 'tower') {
			h = tagHeight(t) || 33
			out.tower = { x: r1(c[0]), y: r1(c[1]), h, rings: rings.map(flat) }
		} else if (aero === 'hangar') {
			// No hangar here has a mapped height: the big maintenance hangars stand about 22 m, small ones lower.
			h = tagHeight(t) || r1(18 + 4 * Math.min(1, Math.max(0, (ringArea(rings) - 1500) / 8000)))
			out.hangars.push({ h, rings: rings.map(flat) })
		} else {
			// Terminal 1 is mapped as three levels, but its roof stands near 15 m. Sites still being built stay low.
			const works = t.building === 'construction'
			h = works ? 6 : Math.max(tagHeight(t) || 0, 15)
			out.terminals.push({ works: works ? 1 : 0, h, rings: rings.map(flat) })
		}
		if (t.name) out.labels.push({ x: r1(c[0]), y: r1(c[1]), h, text: t.name, kind: aero === 'terminal' ? 'terminal' : 'building' })
		continue
	}

	// ---- city ----
	// Most Metro stations are mapped as the outline of the station under the ground, a few as a node, and a few as
	// the building over them, which is then drawn like any other.
	if (t.railway === 'station' && el.type === 'way') {
		const c = centroid(el.geometry.map(pt))
		if (t.station === 'subway' && inBox(c)) out.metroStations.push({ x: r1(c[0]), y: r1(c[1]), name: t.name })
		if (!t.building) continue
	}
	if (t.building) {
		const rings = polygonsOf(el, 1.2)
		if (!rings) continue
		const c = centroid(rings[0])
		if (!inBox(c)) continue
		const a = ringArea(rings)
		const nearAirport = Math.hypot(c[0], c[1]) < 2600
		if (a < (nearAirport ? 25 : 70)) continue
		const h = r1(tagHeight(t) || TYPE_HEIGHT[t.building] || (a > 2500 ? 12 : 8))
		out.buildings.push([h, ...rings.map(flat)])
		if (t.name && nearAirport && a > 3000 && /cargo|carga|hangar|TAP|FedEx|UPS|DHL/i.test(t.name)) out.labels.push({ x: r1(c[0]), y: r1(c[1]), h, text: t.name, kind: 'building' })
		continue
	}
	if (t.highway) {
		if (WALK.has(t.highway) && !t.tunnel && t.area !== 'yes' && !BESIDE_STREET.test(t.footway || '')) walks.push(simplify(el.geometry.map(pt), 0.8))
		if (t.tunnel || t.area === 'yes' || !(t.highway in ROAD)) continue
		if (t.highway === 'service' && (t.service === 'parking_aisle' || t.service === 'driveway')) continue
		const cls = ROAD[t.highway]
		if (cls === 3) {
			const pts = simplify(el.geometry.map(pt), 1)
			if (pts.some((p) => inBox(p))) out.roads[cls].push(flat(pts))
			continue
		}
		// The roads that carry cars are cut where they meet each other, so that a car at the end of one finds the
		// next. Motorways and roundabouts are one-way unless mapped otherwise; `oneway=-1` runs against the points.
		const back = t.oneway === '-1' || t.oneway === 'reverse'
		const oneway = back || t.oneway === 'yes' || t.oneway === '1' || (t.oneway !== 'no' && (t.highway === 'motorway' || t.highway === 'motorway_link' || t.junction === 'roundabout'))
		const lanes = Math.min(8, Math.max(0, parseInt(t.lanes) || 0))
		const limit = Math.min(130, Math.max(0, parseInt(t.maxspeed) || 0))
		let from = 0
		for (let i = 1; i < el.nodes.length; i++) {
			if (i < el.nodes.length - 1 && meetings.get(el.nodes[i]) < 2) continue
			let pts = simplify(el.geometry.slice(from, i + 1).map(pt), 1)
			from = i
			if (!pts.some((p) => inBox(p))) continue
			if (back) pts = pts.reverse()
			out.roads[cls].push(flat(pts))
			out.roadInfo[cls].push(oneway ? 1 : 0, lanes, limit)
		}
		continue
	}
	if (t.railway === 'rail' || t.railway === 'subway') {
		if (t.railway === 'rail' && (t.tunnel || t.service)) continue
		const pts = simplify(el.geometry.map(pt), 1)
		if (pts.some((p) => inBox(p))) (t.railway === 'rail' ? out.rail : out.metro).push(flat(pts))
		continue
	}
	if (t.natural === 'coastline') continue
	if (t.natural === 'tree_row') {
		// A row of trees is mapped as a line: one tree at every so many metres along it.
		const pts = el.geometry.map(pt)
		let left = TREE_ROW_STEP / 2
		for (let i = 1; i < pts.length; i++) {
			const len = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])
			for (; left < len; left += TREE_ROW_STEP) {
				const p = [pts[i - 1][0] + ((pts[i][0] - pts[i - 1][0]) * left) / len, pts[i - 1][1] + ((pts[i][1] - pts[i - 1][1]) * left) / len]
				if (inBox(p)) out.trees.push(Math.round(p[0]), Math.round(p[1]), treeKind(t))
			}
			left -= len
		}
		continue
	}
	const kind = t.natural === 'water' ? 'water' : t.leisure === 'pitch' ? 'pitch' : WOOD.has(t.natural) || WOOD.has(t.landuse) ? 'wood' : t.natural === 'scrub' ? 'scrub' : PARK.has(t.leisure) ? 'park' : GREEN.has(t.landuse) || GREEN.has(t.leisure) || GREEN.has(t.natural) ? 'green' : null
	if (kind) {
		const rings = polygonsOf(el, kind === 'pitch' ? 0.5 : 1.5)
		if (rings && ringArea(rings) > (kind === 'green' || kind === 'park' ? 150 : 60) && rings[0].some((p) => inBox(p))) out[kind].push(rings.map(flat))
	}
}

// ---- the footpaths in the parks, gardens and woods: those whose middle lies in one ----
{
	const boxes = [...out.park, ...out.wood].map((rings) => {
		const r = rings[0]
		let x0 = Infinity
		let y0 = Infinity
		let x1 = -Infinity
		let y1 = -Infinity
		for (let i = 0; i < r.length; i += 2) {
			x0 = Math.min(x0, r[i])
			x1 = Math.max(x1, r[i])
			y0 = Math.min(y0, r[i + 1])
			y1 = Math.max(y1, r[i + 1])
		}
		return { r, x0, y0, x1, y1 }
	})
	const inRing = (r, x, y) => {
		let hit = false
		for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
			if (r[i + 1] > y !== r[j + 1] > y && x < ((r[j] - r[i]) * (y - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) hit = !hit
		}
		return hit
	}
	for (const pts of walks) {
		if (pts.length < 2) continue
		const a = pts[(pts.length - 1) >> 1]
		const b = pts[pts.length >> 1]
		const x = (a[0] + b[0]) / 2
		const y = (a[1] + b[1]) / 2
		if (boxes.some((g) => x > g.x0 && x < g.x1 && y > g.y0 && y < g.y1 && inRing(g.r, x, y))) out.paths.push(flat(pts))
	}
}

// ---- the Tagus: the coastline joined into one line and closed around the map's east side ----
{
	const coast = joinWays(els.filter((e) => e.tags?.natural === 'coastline').map((e) => e.geometry.map(pt)))
	for (let line of coast) {
		if (line[0][1] < line.at(-1)[1]) line = line.slice().reverse() // south to north
		const far = bounds.maxX + 4000
		const ring = simplify([...line, [far, line.at(-1)[1]], [far, line[0][1]], line[0]], 2)
		out.water.push([flat(wind(ring, true))])
	}
}

// ---- runway geometry for the drawn markings and the status logic ----
{
	const ends = out.runways.flatMap((r) => [
		[r.p[0], r.p[1]],
		[r.p.at(-2), r.p.at(-1)],
	])
	const south = ends.reduce((a, b) => (b[1] > a[1] ? b : a))
	const north = ends.reduce((a, b) => (b[1] < a[1] ? b : a))
	// True bearing from the southern end to the northern one, which is runway 02's direction.
	const bearing = (Math.atan2(north[0] - south[0], -(north[1] - south[1])) / rad + 360) % 360
	out.runway = { a: south, b: north, width: 45, bearing: r1(bearing), names: ['02', '20'], length: +els.find((e) => e.tags?.aeroway === 'runway' && e.tags.length)?.tags.length || 3705 }
	// Displaced thresholds extend the paved strip past each landing threshold.
	const all = [...ends, ...out.thresholds.flatMap((r) => [[r.p[0], r.p[1]], [r.p.at(-2), r.p.at(-1)]])]
	out.runway.paved = [all.reduce((a, b) => (b[1] > a[1] ? b : a)), all.reduce((a, b) => (b[1] < a[1] ? b : a))]
}

// ---- terrain: the elevation on a regular grid in the map's metres ----
// From the terrain tiles fetch-dem.mjs downloads. The grid reaches a few cells past the map so the edge of the slab
// can be sampled; the river and anything below sea level count as 0. The raw data has buildings and trees in it,
// which would make roads ripple, so it is smoothed with a Gaussian of a little over one cell.
{
	const CELL = 40
	const MARGIN = 5
	let sample
	try {
		sample = mosaic((x, y) => readFileSync(demFile(x, y)))
	} catch (e) {
		throw new Error(`terrain tiles missing or unreadable (${e.message}); run node scripts/fetch-dem.mjs first`)
	}
	const x0 = Math.floor(bounds.minX / CELL) * CELL - MARGIN * CELL
	const y0 = Math.floor(bounds.minY / CELL) * CELL - MARGIN * CELL
	const cols = Math.ceil((bounds.maxX - x0) / CELL) + MARGIN + 1
	const rows = Math.ceil((bounds.maxY - y0) / CELL) + MARGIN + 1
	let e = new Float64Array(cols * rows)
	for (let j = 0; j < rows; j++) {
		for (let i = 0; i < cols; i++) e[j * cols + i] = Math.max(0, sample(ORIGIN.lon + (x0 + i * CELL) / M_LON, ORIGIN.lat - (y0 + j * CELL) / M_LAT))
	}
	const SIGMA = 1.25
	const kernel = [-4, -3, -2, -1, 0, 1, 2, 3, 4].map((k) => Math.exp((-k * k) / (2 * SIGMA * SIGMA)))
	const sum = kernel.reduce((a, b) => a + b)
	const blur = (src, dx, dy) => {
		const out = new Float64Array(src.length)
		for (let j = 0; j < rows; j++) {
			for (let i = 0; i < cols; i++) {
				let v = 0
				for (let k = -4; k <= 4; k++) {
					const a = Math.min(cols - 1, Math.max(0, i + k * dx))
					const b = Math.min(rows - 1, Math.max(0, j + k * dy))
					v += src[b * cols + a] * kernel[k + 4]
				}
				out[j * cols + i] = v / sum
			}
		}
		return out
	}
	e = blur(blur(e, 1, 0), 0, 1)
	out.terrain = { x0, y0, cell: CELL, cols, rows, dm: Array.from(e, (v) => Math.round(v * 10)) }
	const at = (x, y) => {
		const fx = Math.min(cols - 1.001, Math.max(0, (x - x0) / CELL))
		const fy = Math.min(rows - 1.001, Math.max(0, (y - y0) / CELL))
		const i = Math.floor(fx)
		const j = Math.floor(fy)
		const g = (a, b) => e[b * cols + a]
		return (g(i, j) * (1 - fx + i) + g(i + 1, j) * (fx - i)) * (1 - fy + j) + (g(i, j + 1) * (1 - fx + i) + g(i + 1, j + 1) * (fx - i)) * (fy - j)
	}
	// Where a slope rises towards the viewer faster than the view's tilt can show, the lifted ground would fold over
	// itself. The steepest such slope, as a share of the one that would fold:
	let fold = 0
	for (let j = 0; j + 1 < rows; j++) {
		for (let i = 0; i + 1 < cols; i++) {
			const dx = (e[j * cols + i + 1] - e[j * cols + i]) / CELL
			const dy = (e[(j + 1) * cols + i] - e[j * cols + i]) / CELL
			fold = Math.max(fold, ((dx * VIEWER[0] + dy * VIEWER[1]) * TERRAIN_LIFT) / TILT)
		}
	}
	const r = out.runway
	console.log(`terrain: ${cols}x${rows} cells of ${CELL} m, ${Math.min(...e).toFixed(1)} to ${Math.max(...e).toFixed(1)} m; runway ${r.names[0]} end ${at(...r.a).toFixed(1)} m, ${r.names[1]} end ${at(...r.b).toFixed(1)} m; steepest fold ${(fold * 100).toFixed(0)}% of folding`)
}

// ---- taxiway labels: one per named way, at its middle, kept apart from labels of the same name ----
for (const { ref, pts } of taxiSegs) {
	let len = 0
	for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])
	if (len < 60) continue
	let walk = len / 2
	for (let i = 1; i < pts.length; i++) {
		const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])
		if (walk <= d) {
			const k = walk / d
			const x = pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * k
			const y = pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * k
			if (!out.taxiLabels.some((l) => l.ref === ref && Math.hypot(l.x - x, l.y - y) < 350)) out.taxiLabels.push({ x: r1(x), y: r1(y), ref })
			break
		}
		walk -= d
	}
}

// Stands mapped twice (as a node and as a lead-in line) keep one label.
out.stands = out.stands.filter((s, i) => !out.stands.some((o, j) => j < i && o.ref === s.ref && Math.hypot(o.x - s.x, o.y - s.y) < 60))
// Metro stations mapped more than once (as a node and as an outline, say) keep one marker.
out.metroStations = out.metroStations.filter((s, i) => s.name && !out.metroStations.some((o, j) => j < i && o.name === s.name))
out.railStations = out.railStations.filter((s) => s.name)

await mkdir('public/data', { recursive: true })
const json = JSON.stringify(out)
await writeFile('public/data/airport.json', json)
const count = (v) => (Array.isArray(v) ? v.length : v && typeof v === 'object' ? Object.keys(v).length : v)
console.log(`public/data/airport.json: ${(json.length / 1e6).toFixed(2)} MB`)
console.log(Object.entries(out).filter(([k]) => k !== 'terrain').map(([k, v]) => `${k}=${k === 'roads' ? v.map((a) => a.length).join('/') : k === 'lights' ? Object.entries(v).map(([n, a]) => n + ':' + a.length).join(',') : typeof v === 'object' && !Array.isArray(v) ? JSON.stringify(v).slice(0, 160) : count(v)}`).join('\n'))
