// Landmarks: hand-made drawings of the buildings with shapes people know, in place of the boxes the map has for
// them.
//
// Each landmark names the points ("claims") that fall inside the OpenStreetMap buildings it replaces. Those
// buildings are taken out of the map and their footprints handed to the landmark's builder, so that every drawing
// stands exactly where the map has it. A landmark whose buildings are not found (after a rebuild of the map, say) is
// left out and the boxes stay.
//
// The drawings are made with the kit in art.js, which says what a drawing is.
import { isoU } from './iso.js'
import { Art, pairs, area, clockwise, centroid, contains, frame, resample, between, at, clip, polygon, box, inset, within, across, shade, wallTone, depth, farFirst, inFront, range, blend } from './art.js'
import { CAMPUSES } from './campus.js'

// ---------------------------------------------------------------- the landmarks

const GLOW = 'rgb(255 214 150 / 0.22)'
const WHITE = '#f3f2ee'
const CONCRETE = '#dcd8cf'
const GLASS = '#93b2c2'

// Each builder gets, for each claim, the buildings found there (largest first, each { rings: [[x, y]...], h }),
// and `ctx` with `inside(x, y)` and the map. It returns drawings, and optionally a label and roads to hide.
const LANDMARKS = [
	{
		// Torre Vasco da Gama: a 145 m tower by the river. A white steel sail rises from the ground in the west to
		// the crow's nest on top of the round shaft, and the Myriad hotel (72 m) fills the sail's lower part.
		name: 'Torre Vasco da Gama',
		claims: { main: [38.774744, -9.091292] },
		build({ main }) {
			const ring = main[0].rings[0]
			const f = frame(ring, [1, 0]) // u towards the river
			const us = ring.map((p) => f.uv(...p)[0])
			const u0 = Math.min(...us)
			const east = Math.max(...us)
			const mast = u0 + 0.36 * (east - u0) // where the shaft stands
			const NEST = 104
			const a = new Art(f.cx, f.cy)
			a.stand(ring)
			const [mx, my] = f.at(mast, 0)
			const on = (u, v, h) => a.at(...f.at(u, v), h)
			// The sail: its edge rises from the ground at the western tip and bends over to the crow's nest. Level
			// hoops tie it back to the shaft, with braces from each hoop to the next.
			const edge = (h) => mast - 8 - (mast - 8 - u0) * (1 - Math.pow(h / (NEST + 12), 2.2))
			const levels = range(10, NEST - 4, 11.5)
			const hoops = levels.map((h) => {
				const mid = (edge(h) + mast) / 2
				const reach = (mast - edge(h)) / 2
				return range(0, 40, 1).map((k) => on(mid + reach * Math.cos((k * Math.PI) / 20), reach * 0.42 * Math.sin((k * Math.PI) / 20), h))
			})
			const braces = []
			for (let i = 0; i + 1 < levels.length; i++) {
				braces.push([on(edge(levels[i]), 0, levels[i]), on(mast - 3, 0, levels[i + 1])], [on(edge(levels[i + 1]), 0, levels[i + 1]), on(mast - 3, 0, levels[i])])
			}
			a.line(braces, '#f1f0ea', 0.35)
			a.line(hoops, '#f8f7f2', 0.55)
			a.line(range(0, NEST + 12, 4).map((h) => on(edge(h), 0, h)), '#fbfaf6', 1.4)
			// The shaft: a slim concrete pier.
			const pier = (r) => [f.at(mast - r, -r), f.at(mast + r, -r), f.at(mast + r, r), f.at(mast - r, r)]
			a.wall(pier(3.2), 0, NEST + 4, '#dcd9d0')
			a.cast(pier(3.2), 0, NEST + 4)
			// The hotel, on the river side of the shaft: white, with a band of dark glass on every floor, a glazed
			// ground floor, and a low terrace out over the water.
			const inRange = (from, to) => clip(clip(ring, (x, y) => f.uv(x, y)[0] - from), (x, y) => to - f.uv(x, y)[0])
			const terrace = inRange(east - 7, east + 1)
			const hotel = inRange(mast + 4.5, east - 6)
			const FLOOR = 3.3
			const TOP = 8 + 20 * FLOOR
			a.wall(terrace, 0, 6, GLASS, { glow: GLOW })
			a.roof(terrace, 6, '#e4e3dd')
			a.cast(terrace, 0, 6)
			a.wall(hotel, 0, TOP + 2.5, '#efeee9')
			a.wall(hotel, 0.8, 7, '#6d93a6', { glow: GLOW, posts: { from: 0.8, to: 7, every: 4, colour: '#efeee9', width: 0.5 } })
			for (let k = 0; k < 20; k++) a.wall(hotel, 8 + k * FLOOR + 1.1, 8 + k * FLOOR + 2.7, '#5d889d', { glow: GLOW })
			a.roof(hotel, TOP + 2.5, '#f4f3ef')
			a.cast(hotel, 0, TOP + 2.5)
			// The crow's nest: a round drum on a cone, a band of glass round it, under a low dome. The pier goes on
			// through it, up to the mast.
			a.turned(mx, my, [[3.6, NEST], [11, NEST + 6], [11, NEST + 8.5]], WHITE)
			a.turned(mx, my, [[10.6, NEST + 8.5], [10.6, NEST + 12]], '#5d889d', { glow: 'rgb(255 226 170 / 0.4)' })
			a.turned(mx, my, [[11.2, NEST + 12], [11.2, NEST + 13.5], [9, NEST + 16], [5, NEST + 18]], WHITE, { cap: WHITE })
			a.cast(polygon(12, 11, mx, my), NEST + 6, NEST + 14)
			a.wall(pier(2), NEST + 17, 136, '#dcd9d0')
			a.roof(pier(2), 136, '#e9e7e0')
			a.line([a.at(mx, my, 136), a.at(mx, my, 146)], '#eeeeea', 0.7)
			return { drawings: [a], label: { x: mx, y: my, h: 140 } }
		},
	},
	{
		// The cable-stayed middle of Ponte Vasco da Gama: two 148 m concrete pylons like the letter H, their legs
		// spread at the water, drawn in to the beam over the deck and upright above it; the deck 46 m over the water
		// between them; and fans of stays from the upright parts down to both edges of the deck.
		name: 'Ponte Vasco da Gama',
		claims: { west: [38.786109, -9.090462], east: [38.785572, -9.085679] },
		build({ west, east }, { inside }) {
			const A = centroid(west[0].rings[0])
			const B = centroid(east[0].rings[0])
			const span = Math.hypot(B[0] - A[0], B[1] - A[1])
			const d = [(B[0] - A[0]) / span, (B[1] - A[1]) / span]
			const t = [-d[1], d[0]]
			const pt = (s, w, h) => [A[0] + d[0] * s + t[0] * w, A[1] + d[1] * s + t[1] * w, h]
			const flat = (s, w) => pt(s, w, 0).slice(0, 2)
			const HALF = 15.5
			const DECK = 46
			// West, the deck comes down to the shore; east, it runs on to the edge of the map.
			const start = -350
			let end = span
			while (end < span + 400 && inside(...pt(end + 2, -HALF - 1, 0)) && inside(...pt(end + 2, HALF + 1, 0))) end += 2
			const ramp = (s) => {
				if (s >= -80) return DECK
				const k = (s - start) / (-80 - start)
				return 9 + (DECK - 9) * k * k * (3 - 2 * k)
			}
			const a = new Art(...flat(span / 2, 0))
			const near = depth(t) > 0 ? 1 : -1 // the side of the deck towards the viewer
			const box = (s, w, hs, hw) => [flat(s - hs, w - hw), flat(s + hs, w - hw), flat(s + hs, w + hw), flat(s - hs, w + hw)]
			// What stands behind the deck or under it comes first: the piers under the approach and the far side span,
			// and of each pylon its foot and its far leg.
			for (const s of [-310, -250, -190, -130, span + 70, span + 140, span + 210, span + 280]) {
				if (s > end - 5) continue
				for (const side of [-near, near]) {
					a.wall(box(s, side * 9, 2, 2), 0, ramp(s) - 3, CONCRETE)
					a.cast(box(s, side * 9, 2, 2), 0, ramp(s) - 3)
				}
			}
			const PYLON = '#ddd6c8'
			// On bank holidays the bridge has more light: the pylons are washed from below, strings of lamps run up
			// the stays, and the deck has twice the lamps. (`holiday` marks what is lit only then.)
			const WASH = { glow: 'rgb(214 228 255 / 0.3)', holiday: true }
			const bead = (u, v) => polygon(8, 0.7, u, v)
			const BEAM = 86
			const lean = (side, h) => side * (h < BEAM ? 26 - (11 * h) / BEAM : 15)
			const leg = (s, side) => {
				const ring = (h, hs, hw) => [pt(s - hs, lean(side, h) - hw, h), pt(s + hs, lean(side, h) - hw, h), pt(s + hs, lean(side, h) + hw, h), pt(s - hs, lean(side, h) + hw, h)]
				const parts = [ring(5, 4, 3.2), ring(BEAM, 3, 2.6), ring(148, 2.6, 2.2)]
				for (let k = 0; k < 2; k++) {
					a.taper(parts[k], parts[k + 1], PYLON, k ? { cap: PYLON, ...WASH } : WASH)
					for (let i = 0; i < 4; i++) a.throw([parts[k][i], parts[k][(i + 1) % 4], parts[k + 1][(i + 1) % 4], parts[k + 1][i]])
				}
			}
			const beam = (s, h) => {
				const ring = [flat(s - 2.4, lean(-1, h)), flat(s + 2.4, lean(-1, h)), flat(s + 2.4, lean(1, h)), flat(s - 2.4, lean(1, h))]
				a.wall(ring, h - 3, h + 3, PYLON, WASH)
				a.roof(ring, h + 3, PYLON, WASH)
				a.cast(ring, h - 3, h + 3)
			}
			const stays = (s, side) => {
				const lines = []
				for (let i = 0; i < 12; i++) {
					const h = 98 + i * 4.2
					for (const dir of [-1, 1]) {
						const reach = s + dir * (32 + i * 15)
						if (reach >= start && reach <= end) lines.push([a.at(...pt(s, lean(side, h), h)), a.at(...pt(reach, side * HALF, ramp(reach)))])
					}
				}
				a.line(lines, '#f6f5ef', 0.3, { alpha: 0.85 })
				const beads = lines.flatMap(([p, q]) => range(1, 11, 1).map((k) => bead(p[0] + ((q[0] - p[0]) * k) / 12, p[1] + ((q[1] - p[1]) * k) / 12)))
				a.light(beads, 'rgb(236 244 255 / 0.75)', { holiday: true })
			}
			const pylons = farFirst([[0, west[0]], [span, east[0]]], ([s]) => flat(s, 0))
			for (const [s, base] of pylons) {
				a.wall(base.rings[0], 0, 5, CONCRETE)
				a.roof(base.rings[0], 5, CONCRETE)
				a.cast(base.rings[0], 0, 5)
				leg(s, -near)
			}
			// The deck: its side towards the viewer, its top, and the line down its middle.
			const along = [...range(start, end - 0.01, 15), end]
			const edge = (w, drop) => along.map((s) => a.at(...pt(s, w, ramp(s) - drop)))
			a.fill([...edge(near * HALF, 3), ...edge(near * HALF, 0).reverse()], shade(CONCRETE, wallTone(near * t[0], near * t[1])))
			a.fill([...edge(-HALF, 0), ...edge(HALF, 0).reverse()], '#a3a6a6', { glow: 'rgb(255 196 120 / 0.14)' })
			a.line(edge(0, -0.05), '#e6e2d6', 0.6)
			// The lamps along both edges of the deck, lit at night, and on holidays as many again between them.
			const lamps = (from) => range(from, end - 10, 50).flatMap((s) => [-HALF + 1, HALF - 1].map((w) => a.circle(...flat(s, w), 1.1, ramp(s) + 0.5, 12)))
			a.fill(lamps(start + 20), '#e8e4d8', { glow: 'rgb(255 205 130 / 0.85)' })
			a.light(lamps(start + 45), 'rgb(255 205 130 / 0.85)', { holiday: true })
			for (let i = 0; i + 1 < along.length; i++) {
				const m = (along[i] + along[i + 1]) / 2
				a.cast([flat(along[i], -HALF), flat(along[i + 1], -HALF), flat(along[i + 1], HALF), flat(along[i], HALF)], ramp(m) - 3, ramp(m))
			}
			a.stand([flat(start, -HALF), flat(end, -HALF), flat(end, HALF), flat(start, HALF)])
			// Over the deck: the far stays, the beam between the legs, the near leg and its stays.
			for (const [s] of pylons) {
				stays(s, -near)
				beam(s, BEAM)
				leg(s, near)
				stays(s, near)
			}
			// The red lights that warn aircraft, on top of each leg.
			const warn = pylons.flatMap(([s]) => [-1, 1].map((side) => a.circle(...flat(s, lean(side, 148)), 1.4, 149, 12)))
			a.fill(warn, '#b8463c', { glow: 'rgb(255 64 40 / 0.9)' })
			// The road the map draws on the water under the deck is left out.
			const hideRoad = (r) => {
				for (let i = 0; i < r.length; i += 2) {
					const dx = r[i] - A[0]
					const dy = r[i + 1] - A[1]
					if (Math.abs(dx * t[0] + dy * t[1]) > 25 || dx * d[0] + dy * d[1] < start - 15) return false
				}
				return true
			}
			const [x, y] = flat(span / 2, 0)
			return { drawings: [a], label: { x, y, h: DECK + 8 }, hideRoad }
		},
	},
	{
		// The arena of Expo 98 (Pavilhão Atlântico, now MEO Arena): a long shell of dark zinc like an upturned hull,
		// its rim hanging over a band of glass, on a lower ring of foyers.
		name: 'MEO Arena',
		claims: { main: [38.768484, -9.093996] },
		build({ main }) {
			const outer = main[0].rings[0]
			const hull = (main[1] || main[0]).rings[0]
			const o = centroid(hull)
			const f = frame(hull)
			const a = new Art(...o)
			const BASE = 13
			a.wall(outer, 0, BASE, '#7f95a0', { glow: GLOW, posts: { from: 1.5, to: BASE - 1, every: 5, colour: '#b4c4cc', width: 0.3, alpha: 0.7 } })
			a.roof(outer, BASE, '#c9cccb')
			a.wall(outer, 0, 0, null, { rows: { at: [BASE], colour: '#e3e6e5', width: 0.5 } })
			a.cast(outer, 0, BASE)
			const ring = resample(hull, 64, o).map((p) => f.uv(...p))
			const sized = (k, h) => ring.map(([u, v]) => [...f.at(u * k, v * k), h])
			// Under the shell's rim, set back, the foyer's band of glass.
			a.wall(sized(0.93, 0).map((p) => [p[0], p[1]]), BASE, BASE + 6, '#4f6b79', { glow: GLOW, rows: { at: [BASE + 2, BASE + 4], colour: '#8fa6b1', width: 0.25 } })
			// The shell: from the lip under its rim up over the hall, seamed along its length.
			const RIM = BASE + 6.5
			const K = 9
			const rings = [sized(0.95, RIM - 2)]
			for (let k = 0; k <= K; k++) {
				const up = (k / K) * (Math.PI / 2)
				const across = Math.cos(up)
				const along = 0.22 + 0.78 * Math.sqrt(across)
				rings.push(ring.map(([u, v]) => [...f.at(u * along, v * across), RIM + 22 * Math.sin(up)]))
			}
			a.shell(rings, '#9ba3a8', { ribs: 4, hoops: [1], lineColour: '#8b949a', lineWidth: 0.2 })
			for (const k of [1, 4, 7]) a.cast(rings[k].map((p) => [p[0], p[1]]), BASE, rings[k + 2][0][2])
			return { drawings: [a], label: { x: o[0], y: o[1], h: 42 } }
		},
	},
	{
		// The Oceanário: a square block of grey stone standing in the water on columns. On its roof a glazed hall
		// over each side under a wing of glass, hung from masts in the middle. A bridge joins it to its newer building.
		name: 'Oceanário',
		claims: { main: [38.763519, -9.093716] },
		build({ main }) {
			const rings = []
			for (const b of main) for (const r of b.rings) if (!rings.some((q) => Math.abs(area(q) - area(r)) < 5 && Math.hypot(...centroid(q).map((v, i) => v - centroid(r)[i])) < 2)) rings.push(r)
			rings.sort((a, b) => Math.abs(area(b)) - Math.abs(area(a)))
			const square = rings[0]
			const f = frame(square)
			const a = new Art(f.cx, f.cy)
			const STONE = '#b9b6ad'
			const BODY = 19
			// The block stands in the water on columns, dark underneath, with walls of grey stone above.
			a.wall(square, 0, 5, '#4d565c', { posts: { from: 0, to: 5, every: 6, colour: '#c9c6bd', width: 0.9 } })
			a.wall(square, 5, BODY, STONE, { rows: { at: [5, 12], colour: '#9f9c92', width: 0.3 } })
			a.roof(square, BODY, '#c8c6be')
			a.wall(square, 0, 0, null, { rows: { at: [BODY], colour: '#dddbd3', width: 0.4 } })
			a.cast(square, 0, BODY)
			// On the roof: over each side a glazed hall under a wing of glass that rises outwards past the wall, and in
			// the middle the masts the wings hang from. The far wings come first, then the masts, then the near ones.
			const sides = farFirst([[1, 0], [-1, 0], [0, 1], [0, -1]], ([su, sv]) => f.at(su, sv))
			const half = Math.min(f.L, f.W) / 2
			const wing = ([su, sv]) => {
				// `out` runs from the middle towards this side and `along` runs along it.
				const P = (out, along, h) => a.at(...f.at(su * out - sv * along, sv * out + su * along), h)
				const G = (out, along) => f.at(su * out - sv * along, sv * out + su * along)
				const hall = clockwise([G(half * 0.42, -half * 0.3), G(half * 0.42, half * 0.3), G(half * 0.82, half * 0.3), G(half * 0.82, -half * 0.3)])
				a.wall(hall, BODY, BODY + 5, '#5f8496', { glow: GLOW, posts: { from: BODY, to: BODY + 5, every: 3, colour: '#c5d6dd', width: 0.25, alpha: 0.8 } })
				a.cast(hall, BODY, BODY + 5)
				const glass = [P(half * 0.36, -half * 0.33, BODY + 6), P(half * 0.36, half * 0.33, BODY + 6), P(half * 1.06, half * 0.42, BODY + 10), P(half * 1.06, -half * 0.42, BODY + 10)]
				a.fill(glass, '#cfe4ea', { alpha: 0.6 })
				const ribs = range(-0.5, 0.5, 0.125).map((k) => [P(half * 0.36, half * 0.66 * k, BODY + 6), P(half * 1.06, half * 0.84 * k, BODY + 10)])
				a.line([...ribs, [...glass, glass[0]]], '#f4f6f4', 0.3)
				a.throw([[...G(half * 0.36, -half * 0.33), BODY + 6], [...G(half * 0.36, half * 0.33), BODY + 6], [...G(half * 1.06, half * 0.42), BODY + 10], [...G(half * 1.06, -half * 0.42), BODY + 10]])
				return [P(half * 1.06, half * 0.42, BODY + 10), P(half * 1.06, -half * 0.42, BODY + 10)]
			}
			const hung = sides.slice(0, 2).flatMap(wing)
			const masts = farFirst([[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]].map(([du, dv]) => f.at(du * half * 0.14, dv * half * 0.14)))
			a.line(masts.map(([x, y]) => [a.at(x, y, BODY), a.at(x, y, BODY + 27)]), '#f6f5ef', 0.6)
			hung.push(...sides.slice(2).flatMap(wing))
			// The stays, from the tops of the masts down to the outer corners of the wings.
			a.line(hung.map((p, i) => [a.at(...masts[i % masts.length], BODY + 26), p]), '#f6f5ef', 0.22, { alpha: 0.85 })
			const parts = [a]
			// The other parts of the same mapped building, apart from the square: the bridge and the building beyond.
			for (const r of rings.slice(1)) {
				const [x, y] = centroid(r)
				if (contains([...square, square[0]].flat(), x, y)) continue
				const top = frame(r).W < 8 ? 7 : 12
				const p = new Art(x, y)
				p.wall(r, 0, top, CONCRETE, { rows: { at: [top * 0.5], colour: '#b9b5ab', width: 0.3 } })
				p.roof(r, top, CONCRETE)
				p.cast(r, 0, top)
				parts.push(p)
			}
			return { drawings: parts, label: { x: f.cx, y: f.cy, h: 48 } }
		},
	},
	{
		// Gare do Oriente: the platforms on a concrete deck under Calatrava's roof of steel trees and glass, 238 by
		// 78 m, and the bus station's ribs to the west.
		name: 'Gare do Oriente',
		claims: { main: [38.767817, -9.099071] },
		build({ main }, { map }) {
			const ring = main[0].rings[0]
			const flatRing = [...ring, ring[0]].flat()
			const DECK = 8
			// The tracks set the roof's direction and middle.
			const pts = []
			for (const r of map.rail) for (let i = 0; i < r.length; i += 2) if (contains(flatRing, r[i], r[i + 1])) pts.push([r[i], r[i + 1]])
			if (pts.length < 4) return null
			const [cx, cy] = centroid(pts)
			let sxx = 0
			let syy = 0
			let sxy = 0
			for (const [x, y] of pts) {
				sxx += (x - cx) ** 2
				syy += (y - cy) ** 2
				sxy += (x - cx) * (y - cy)
			}
			const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy)
			const c = Math.cos(ang)
			const s = Math.sin(ang)
			const a = new Art(cx, cy)
			const P = (u, v, h) => a.at(cx + u * c - v * s, cy + u * s + v * c, h)
			const G = (u, v) => [cx + u * c - v * s, cy + u * s + v * c]
			a.wall(ring, 0, DECK, CONCRETE, { rows: { at: [DECK * 0.55], colour: '#bdb8ad', width: 0.35 } })
			a.roof(ring, DECK, '#aaa69e')
			a.wall(ring, 0, 0, null, { rows: { at: [DECK], colour: '#e6e3dc', width: 0.4 } })
			a.cast(ring, 0, DECK)
			const BAY = 17
			const TOP = 22
			const steel = '#eef0ee'
			// The rows of trees from the far one to the near one; in each, the trunks and branches, then the glass
			// they carry (two slopes meeting over the trees), then the ribs of the glass.
			const rows = farFirst([-29.25, -9.75, 9.75, 29.25], (v) => G(0, v))
			const bays = range(0, 13, 1).map((i) => -110.5 + i * BAY)
			const order = depth(G(1, 0)) > depth(G(0, 0)) ? bays : bays.slice().reverse()
			for (const v of rows) {
				const trunks = []
				const branches = []
				for (const u of order) {
					trunks.push([P(u, v, DECK), P(u, v, 15)])
					for (const du of [-1, 1]) for (const dv of [-1, 1]) branches.push([P(u, v, 15), P(u + du * 4, v + dv * 5, 19.5), P(u + du * 8.5, v + dv * 9.75, TOP)])
				}
				a.line(trunks, '#dfe2e0', 1)
				a.line(branches, steel, 0.5)
				const sides = farFirst([-1, 1], (side) => G(0, v + side * 5))
				for (const side of sides) a.fill([P(-119, v + side * 9.75, TOP), P(119, v + side * 9.75, TOP), P(119, v, TOP + 2.5), P(-119, v, TOP + 2.5)], '#d6e8ee', { alpha: 0.38, glow: 'rgb(232 242 255 / 0.14)' })
				a.line(range(0, 14, 1).map((i) => [P(-119 + i * BAY, v - 9.75, TOP), P(-119 + i * BAY, v, TOP + 2.5), P(-119 + i * BAY, v + 9.75, TOP)]), steel, 0.4)
				a.line([[P(-119, v, TOP + 2.5), P(119, v, TOP + 2.5)], [P(-119, v - 9.75, TOP), P(119, v - 9.75, TOP)], [P(-119, v + 9.75, TOP), P(119, v + 9.75, TOP)]], steel, 0.5)
				a.cast([G(-119, v - 9.75), G(119, v - 9.75), G(119, v + 9.75), G(-119, v + 9.75)], TOP, TOP + 0.6)
			}
			return { drawings: [a], label: { x: cx, y: cy, h: 26 } }
		},
	},
	// Torres São Gabriel and São Rafael: two towers of green glass and white balconies on plans like boats, their
	// bows towards the river. Each roof climbs to a round turret at the bow, under a pointed spire of pale metal.
	...[
		[[38.768357, -9.096445], 'Torres São Gabriel e São Rafael'],
		[[38.767115, -9.097286], null],
	].map(([point, name]) => ({
		name,
		claims: { main: point },
		build({ main }) {
			const ring = main[0].rings[0]
			const f = frame(ring, [1, 0]) // u towards the river
			const a = new Art(f.cx, f.cy)
			// The body's roof climbs towards the bow, where a round glazed turret stands under the spire.
			const top = (x, y) => 86 + (9 * f.uv(x, y)[0]) / (f.L / 2)
			const R = 6.4
			const [bx, by] = f.at(f.L / 2 - R - 1.6, 0)
			const body = () => {
				a.wall(ring, 4.5, top, '#86b3ad', { glow: GLOW, rows: { at: range(7.9, 82, 3.4).map((h) => (x, y) => Math.min(h, top(x, y))), colour: '#eef1ee', width: 0.35, alpha: 0.85 } })
				a.wall(ring, 0, 4.5, '#5f7f84')
				a.roof(ring, top, '#e7e8e3')
			}
			const turret = () => {
				a.turned(bx, by, [[R, 0], [R, 99]], '#8fc0ba', { glow: GLOW })
				// The balconies: a white ring round the turret at every other floor, on the side that is seen.
				a.line(range(7.9, 97, 6.8).map((h) => a.circle(bx, by, R + 0.7, h).slice(0, 21)), '#f1f3f0', 0.4)
			}
			if (depth([bx, by]) < depth([f.cx, f.cy])) {
				turret()
				body()
			} else {
				body()
				turret()
			}
			// The spire: a cone of pale metal, drawn in to a point, and a mast.
			a.turned(bx, by, [[R + 0.8, 99], [R, 102], [5.6, 108], [3, 114], [1.1, 119], [0.2, 123]], '#c6cbce')
			a.line([a.at(bx, by, 123), a.at(bx, by, 130)], '#d9dcde', 0.4)
			a.cast(ring, 0, top)
			a.cast(polygon(10, R, bx, by), 0, 106)
			return { drawings: [a], label: name && { x: f.cx, y: f.cy, h: 126 } }
		},
	})),
	{
		// Estádio José Alvalade: a bowl with a band of green, yellow, white and blue tiles round the top of its wall,
		// green steel carrying a white roof, and a block of green glass in yellow frames at each corner.
		name: 'Estádio José Alvalade',
		claims: { main: [38.761204, -9.160785] },
		build({ main }) {
			const b = main[0]
			if (b.rings.length < 2) return null
			const o = centroid(b.rings[0])
			const N = 72
			const outer = resample(b.rings[0], N, o)
			const pitch = resample(b.rings[1], N, o)
			const eave = between(outer, pitch, 0.55)
			const a = new Art(...o)
			const f = frame(b.rings[0])
			const us = outer.map((p) => isoU(...p))
			const across = (colour, from, to) => blend([Math.min(...us), 0], [Math.max(...us), 0], colour, [[0, from], [1, to]])
			// The corner blocks of green glass in yellow frames stand outside the bowl: those behind it come first, the
			// others after it.
			const BRACE = '#e3c83c'
			const tower = ([x, y]) => {
				const sq = [f.at(-7, -7), f.at(7, -7), f.at(7, 7), f.at(-7, 7)].map((p) => [p[0] - f.cx + x, p[1] - f.cy + y])
				a.wall(sq, 0, 36, '#3f9a7c', { glow: GLOW, rows: { at: range(6, 30, 6), colour: BRACE, width: 0.3 }, posts: { from: 0, to: 36, every: 4.7, colour: BRACE, width: 0.3 } })
				a.roof(sq, 36, '#cfd8d2')
				a.cast(sq, 0, 36)
			}
			const corners = farFirst([-1, 1].flatMap((su) => [-1, 1].map((sv) => f.at(su * f.L * 0.36, sv * f.W * 0.36))))
			const behind = corners.filter((p) => !inFront(p, outer))
			behind.forEach(tower)
			// Inside: the pitch, the seats with their yellow aisles, and the roof's inner edge on the far side.
			a.roof(pitch, 0.3, '#62a952')
			a.between(at(eave, 26), at(pitch, 1), across('#3d8f5c', 1, 0.86))
			a.line(range(0, N - 1, 6).map((j) => [a.at(...eave[j], 26), a.at(...pitch[j], 1)]), '#e4c23c', 0.9)
			a.wall(eave, 26, 32, '#d5d8d6', { inside: true })
			// The roof, with the beams that carry it, and the tiled wall below.
			a.between(at(outer, 30), at(eave, 32), across('#eceeec', 1.03, 0.9))
			a.line(range(0, N - 1, 2).map((j) => [a.at(...outer[j], 30), a.at(...eave[j], 32)]), '#cfd3d1', 0.3)
			a.line([...eave, eave[0]].map((p) => a.at(...p, 32)), '#f8f8f5', 0.5)
			const TILES = ['#2f8f5b', '#f0c330', '#2f8f5b', '#f4f3ee', '#3c7cc4', '#2f8f5b', '#e2d44a', '#2f8f5b']
			a.wall(outer, 0, 16, '#e7e9e3', { rows: { at: [5, 10.5], colour: '#7d978e', width: 0.9 } })
			for (const [k, h] of [16, 20.5, 25].entries()) a.wall(resample(b.rings[0], 2 * N, o), h, h + 4.5, (j) => TILES[(Math.imul(j + 1, 73856093) ^ Math.imul(k + 1, 19349663)) >>> 8 & 7])
			// The green steel that carries the roof, round its edge.
			a.wall(outer, 0, 0, null, { rows: { at: [29.5, 32.5], colour: '#1f7a4a', width: 0.45 }, posts: { from: 29.5, to: 32.5, every: 3.2, colour: '#1f7a4a', width: 0.3 } })
			a.cast(outer, 0, 31)
			corners.filter((p) => !behind.includes(p)).forEach(tower)
			return { drawings: [a], label: { x: o[0], y: o[1], h: 44 } }
		},
	},
	{
		// Estádio da Luz: a bowl behind silver louvres, red seats, and a light roof hung from four red arches, one
		// over each side, standing on feet at the corners.
		name: 'Estádio da Luz',
		claims: { main: [38.752692, -9.184687] },
		build({ main }) {
			const b = main[0]
			if (b.rings.length < 2) return null
			const o = centroid(b.rings[0])
			const N = 72
			const outer = resample(b.rings[0], N, o)
			const pitch = resample(b.rings[1], N, o)
			const eave = between(outer, pitch, 0.6)
			const ROOF = 34
			const a = new Art(...o)
			const us = outer.map((p) => isoU(...p))
			const across = (colour, from, to) => blend([Math.min(...us), 0], [Math.max(...us), 0], colour, [[0, from], [1, to]])
			// The arches: one over each side, leaning in from its feet in the corners, with hangers down to the roof.
			const f = frame(b.rings[0])
			const PEAK = 62
			const cu = f.L * 0.47
			const cv = f.W * 0.47
			const arch = (from, to) => {
				const alongU = from[1] === to[1]
				return range(0, 32, 1).map((i) => {
					const t = i / 32
					// Halfway along, the arch stands over the roof, 15% in from the line between its feet.
					const inward = 1 - 0.15 * Math.sin(Math.PI * t)
					const u = from[0] + (to[0] - from[0]) * t
					const v = from[1] + (to[1] - from[1]) * t
					return [...(alongU ? f.at(u, v * inward) : f.at(u * inward, v)), 4 * PEAK * t * (1 - t)]
				})
			}
			// Each arch is a dark line with a lighter one along its top, which makes it a round tube.
			const tube = (pts) => {
				if (pts.length < 2) return
				a.line(pts.map((p) => a.at(...p)), '#a81c26', 2.8)
				a.line(pts.map((p) => a.at(p[0], p[1], p[2] + 0.7)), '#e2424b', 1.1)
			}
			const arches = farFirst([arch([-cu, -cv], [cu, -cv]), arch([-cu, cv], [cu, cv]), arch([-cu, -cv], [-cu, cv]), arch([cu, -cv], [cu, cv])], (pts) => pts[16])
			// An arch's leg, up to the roof, is behind the bowl where its foot is: those legs come first.
			const legs = arches.map((pts) => {
				const low = pts.findIndex((p) => p[2] > ROOF)
				const high = pts.findLastIndex((p) => p[2] > ROOF)
				return [inFront(pts[0], outer) ? 0 : low, inFront(pts.at(-1), outer) ? pts.length - 1 : high]
			})
			arches.forEach((pts, k) => {
				tube(pts.slice(0, legs[k][0] + 1))
				tube(pts.slice(legs[k][1]))
				for (let i = 0; i + 1 < pts.length; i++) a.throw([pts[i], pts[i + 1], [pts[i + 1][0], pts[i + 1][1], Math.max(0, pts[i + 1][2] - 2.5)], [pts[i][0], pts[i][1], Math.max(0, pts[i][2] - 2.5)]])
			})
			a.roof(pitch, 0.3, '#62a952')
			a.between(at(eave, 27), at(pitch, 1), across('#c8202e', 1, 0.84))
			a.line(range(0, N - 1, 9).map((j) => [a.at(...eave[j], 27), a.at(...pitch[j], 1)]), '#9e1b25', 0.9)
			a.wall(eave, 27, ROOF, '#d6d9db', { inside: true })
			a.between(at(outer, 30), at(eave, ROOF), across('#eef0f0', 1.03, 0.9))
			a.line(range(0, N - 1, 2).map((j) => [a.at(...outer[j], 30), a.at(...eave[j], ROOF)]), '#d2d6d6', 0.3)
			a.line([...eave, eave[0]].map((p) => a.at(...p, ROOF)), '#fafaf8', 0.5)
			a.wall(outer, 0, 30, '#d3d8dc', { glow: GLOW, posts: { from: 2, to: 29, every: 2.2, colour: '#aab2b9', width: 0.35 }, rows: { at: [30], colour: '#f8f8f5', width: 0.6 } })
			a.cast(outer, 0, 31)
			// Over the bowl: the rest of each arch, from the far one to the near one, with its hangers.
			arches.forEach((pts, k) => {
				const over = pts.slice(legs[k][0], legs[k][1] + 1)
				a.line(over.filter((p, i) => i % 3 === 1 && p[2] > ROOF + 4).map((p) => [a.at(...p), a.at(p[0], p[1], ROOF - 1)]), '#8c9196', 0.3)
				tube(over)
			})
			return { drawings: [a], label: { x: o[0], y: o[1], h: PEAK + 4 } }
		},
	},
	{
		// Campo Pequeno: the round bullring of 1892 in orange brick with white trim, in the Moorish revival style,
		// crenellated, with four octagonal towers under pale blue-green onion domes and a light roof over the ring.
		name: 'Campo Pequeno',
		claims: { main: [38.742576, -9.145239], t1: [38.742513, -9.145676], t2: [38.742198, -9.145089], t3: [38.742973, -9.145273], t4: [38.742657, -9.144687] },
		build({ main, t1, t2, t3, t4 }) {
			const b = main[0]
			if (b.rings.length < 2) return null
			const o = centroid(b.rings[0])
			const N = 64
			const outer = resample(b.rings[0], N, o)
			const inner = resample(b.rings[1], N, o)
			const BRICK = '#cb5a34'
			const TRIM = '#efe4d2'
			const WALL = 15
			const TOP = WALL + 1.5
			const a = new Art(...o)
			// The battlements of the far side, the top of the ring, and the roof over the arena: a shallow ribbed dome.
			const merlons = { from: TOP, to: TOP + 1.5, every: 3.4, colour: TRIM, width: 1.5 }
			// At night the brick is floodlit from below, the windows are lit and the domes catch the light.
			const FLOOD = 'rgb(255 168 104 / 0.2)'
			const LIT = 'rgb(255 214 150 / 0.6)'
			const windows = (from, to, width) => ({ from, to, every: 3.4, colour: '#6a2c1c', width, glow: LIT })
			a.wall(outer, 0, 0, null, { inside: true, posts: merlons })
			a.between(at(outer, TOP), at(inner, TOP), '#bd6a4a')
			const roof = range(0, 6, 1).map((k) => {
				const up = (k / 6) * (Math.PI / 2)
				return at(between(inner, inner.map(() => o), 1 - Math.cos(up)), TOP + 5 * Math.sin(up))
			})
			a.shell(roof, '#dfe5e2', { ribs: 4, hoops: [2, 4], lineColour: '#bcc6c3', lineWidth: 0.25 })
			// The wall: brick, with two floors of arched windows, a pale band and the battlements along its top.
			a.wall(outer, 0, WALL, BRICK, { glow: FLOOD, posts: [windows(2, 6, 1.4), windows(8.5, 12.5, 1.4)], rows: { at: [7.2], colour: TRIM, width: 0.4 } })
			a.wall(outer, WALL, TOP, TRIM, { posts: merlons })
			a.cast(outer, 0, TOP)
			// The towers, on the footprints mapped for them, from the far one to the near one. Below the top of the
			// wall a tower is part of the ring, which the wall's outline already follows.
			const DOME = [
				[0.82, 0],
				[1.0, 1.3],
				[1.06, 2.8],
				[0.96, 4.3],
				[0.72, 5.8],
				[0.42, 7.1],
				[0.17, 8.3],
				[0.04, 9.4],
			]
			for (const tf of farFirst([t1, t2, t3, t4].map((tower) => frame(tower.at(-1).rings[0])), (tf) => [tf.cx, tf.cy])) {
				const R = Math.min(tf.L, tf.W) / 2
				const turn = Math.atan2(tf.s, tf.c) + Math.PI / 8
				const shaft = polygon(8, R, tf.cx, tf.cy, turn)
				const band = polygon(8, R + 0.6, tf.cx, tf.cy, turn)
				a.wall(shaft, WALL, 22, BRICK, { glow: FLOOD, posts: { from: 17, to: 20.5, every: 2 * R * Math.sin(Math.PI / 8), colour: '#6a2c1c', width: 0.9, glow: LIT } })
				a.wall(band, 22, 23.2, TRIM)
				a.roof(band, 23.2, TRIM)
				a.turned(tf.cx, tf.cy, DOME.map(([k, h]) => [k * R, 23.2 + h]), '#a9c6c0', { glow: 'rgb(214 240 228 / 0.22)' })
				a.line([a.at(tf.cx, tf.cy, 32.6), a.at(tf.cx, tf.cy, 35.5)], '#7f9a95', 0.35)
				a.cast(shaft, WALL, 29)
			}
			return { drawings: [a], label: { x: o[0], y: o[1], h: 24 } }
		},
	},
	{
		// Centro Comercial Vasco da Gama: three floors of shops in pale panels between the two towers, and down its
		// middle, from the station to the river, a nave under a vault of glass that water runs over.
		name: 'Centro Vasco da Gama',
		claims: { main: [38.767527, -9.096552], nave: [38.767708, -9.09685] },
		build({ main, nave }) {
			const ring = main[0].rings[0]
			const hall = nave.at(-1).rings[0]
			const f = frame(hall, [1, 0]) // u towards the river
			const a = new Art(f.cx, f.cy)
			a.outline(ring)
			const TOP = 19
			const PANEL = '#ebe8e0'
			a.block(ring, 0, TOP, PANEL, {
				roof: '#d9d7d0',
				edge: '#f6f4ee',
				bands: [
					{ from: 0.6, to: 5.4, colour: '#6f95a8', glow: GLOW },
					{ from: 8.4, to: 10.6, colour: '#8fb0bf', glow: GLOW },
					{ from: 14, to: 16.2, colour: '#8fb0bf', glow: GLOW },
				],
				rows: { at: [6.4, 12.4], colour: '#c6c2b7', width: 0.3 },
				posts: [
					{ from: 0.6, to: 5.4, every: 6, colour: PANEL, width: 0.7 },
					{ from: 6.4, to: TOP, every: 12, colour: '#d2cec4', width: 0.25 },
				],
			})
			a.line([[...inset(ring, 2.2), inset(ring, 2.2)[0]].map((p) => a.at(...p, TOP))], '#c2bfb6', 0.25)
			// On the roof, clear of the nave: rows of plant in low grey casings.
			const us = hall.map((p) => f.uv(...p)[0])
			const u0 = Math.min(...us)
			const u1 = Math.max(...us)
			const plant = []
			for (const side of [-1, 1]) for (const u of range(u0 + 18, u1 - 30, 22)) plant.push(box(f, u, u + 12, side * 38 - 3.5, side * 38 + 3.5))
			for (const r of farFirst(plant, (r) => r[0])) if (r.every((p) => within(inset(ring, 3), ...p))) a.block(r, TOP, TOP + 2.6, '#c9cbc9', { roof: '#dfe0dd' })
			// The nave: a low clerestory, then the vault, with an arch at every bay and purlins along it.
			const wide = (u) => {
				const w = across(f, hall, u) || [0, 0]
				return [w[0] + 1.5, w[1] - 1.5]
			}
			a.wall(hall, TOP, TOP + 2, '#f1efe9')
			a.vault(f, [u0 + 2, u1 - 2], wide, TOP + 2, 9, '#a7cfde', { steps: 22, arcs: 12, ribs: 1, seams: 2, lineColour: '#f4f8f8', lineWidth: 0.28, gable: '#8fb9ca', glow: 'rgb(255 226 170 / 0.3)' })
			return { drawings: [a], label: { x: f.cx, y: f.cy, h: TOP + 14 } }
		},
	},
	{
		// Casino Lisboa: a long box of black glass, once the Expo's Pavilion of the Future, with a round glass hall
		// through its middle that stands up above the roof.
		name: 'Casino Lisboa',
		claims: { main: [38.765122, -9.096557] },
		build({ main }) {
			const ring = main[0].rings[0]
			const f = frame(ring)
			const a = new Art(f.cx, f.cy)
			a.outline(ring)
			const TOP = 23
			const BLACK = '#2c3138'
			a.block(ring, 0, TOP, BLACK, {
				roof: '#41474e',
				edge: '#59616a',
				bands: { from: 0.6, to: 5.5, colour: '#3f5a66', glow: GLOW },
				rows: [
					{ at: range(5.8, TOP - 1, 4.3), colour: '#47505a', width: 0.3 },
					{ at: [6.6], colour: '#e6b04f', width: 0.55 },
				],
				posts: { from: 0, to: TOP, every: 3.6, colour: '#3b434c', width: 0.25 },
			})
			a.line([[...inset(ring, 2), inset(ring, 2)[0]].map((p) => a.at(...p, TOP))], '#30353c', 0.3)
			for (const u of [-f.L * 0.33, f.L * 0.3]) a.block(box(f, u - 7, u + 7, -6, 6), TOP, TOP + 2.4, '#565d65', { roof: '#6a727a' })
			// The round hall: glass in upright panes, with a hoop at every floor, under a flat lid.
			const R = Math.min(13, f.W * 0.24)
			a.turned(f.cx, f.cy, [[R, TOP], [R, TOP + 8.5]], '#7fa9bb', { glow: 'rgb(255 214 150 / 0.45)', cap: '#c9d3d8' })
			a.line(range(1.6, 7, 2.3).map((h) => a.circle(f.cx, f.cy, R, TOP + h).slice(0, 21)), '#d6e2e7', 0.3, { alpha: 0.8 })
			a.line(range(1, 19, 1).map((k) => [a.circle(f.cx, f.cy, R, TOP)[k], a.circle(f.cx, f.cy, R, TOP + 8.5)[k]]), '#d6e2e7', 0.2, { alpha: 0.7 })
			a.line([...a.circle(f.cx, f.cy, R * 0.55, TOP + 8.5), a.circle(f.cx, f.cy, R * 0.55, TOP + 8.5)[0]], '#aab6bc', 0.3)
			a.cast(polygon(12, R, f.cx, f.cy), TOP, TOP + 8.5)
			return { drawings: [a], label: { x: f.cx, y: f.cy, h: TOP + 12 } }
		},
	},
	{
		// Pavilhão de Portugal, by Álvaro Siza: a low white building round a patio, and south of it a square under a
		// thin sheet of concrete that hangs, sagging, between two porticos of massive piers lined with red tiles.
		name: 'Pavilhão de Portugal',
		claims: { main: [38.766304, -9.095164], sheet: [38.765841, -9.095057], south: [38.765518, -9.095083] },
		extras: { arcade: [38.766944, -9.094807] },
		build({ main, sheet, south, arcade }) {
			const f = frame(sheet[0].rings[0], [0, 1]) // u southwards, along the span
			const a = new Art(f.cx, f.cy)
			const STONE = '#f0ece3'
			const TILE = '#b24a3b'
			const TOP = 13
			const PORTICO = 14.5
			a.block(main[0].rings, 0, TOP, STONE, {
				roof: '#e3dfd5',
				edge: '#faf8f3',
				rows: { at: [5.6], colour: '#d3cec2', width: 0.3 },
				posts: [
					{ from: 1.4, to: 4.2, every: 4.6, colour: '#8497a1', width: 1.1 },
					{ from: 7.6, to: 10.2, every: 4.6, colour: '#8497a1', width: 1.1 },
				],
			})
			// The gallery along the dock: a roof on a row of slim columns.
			for (const g of arcade) {
				const r = g.rings[0]
				a.wall(r, 0, 0, null, { inside: true, posts: { from: 0, to: 10.6, every: 6, colour: '#cfcabd', width: 0.8 } })
				a.wall(r, 10.6, 12, STONE, { posts: { from: 0, to: 10.6, every: 6, colour: '#f4f1ea', width: 0.9 } })
				a.roof(r, 12, '#e6e2d8')
				a.cast(r, 10.6, 12)
				a.stand(r)
			}
			// A portico: a thick wall cut into nine piers. The gaps between them show the red tiles that line it.
			const portico = (r) => {
				const pf = frame(r)
				a.block(r, 0, PORTICO, STONE, { roof: '#e6e2d8', edge: '#faf8f3' })
				const face = depth(pf.at(0, 1)) > depth(pf.at(0, -1)) ? pf.W / 2 : -pf.W / 2
				const gaps = range(0, 7, 1).map((k) => -pf.L / 2 + ((2 * k + 1.5) * pf.L) / 17)
				a.line(gaps.map((u) => [a.at(...pf.at(u, face), 0), a.at(...pf.at(u, face), 10.4)]), '#a8473a', pf.L / 17)
				a.line(gaps.map((u) => [a.at(...pf.at(u, face), 10.4), a.at(...pf.at(u, face), 11)]), '#7d3a31', pf.L / 17)
			}
			const half = f.L / 2
			portico(box(f, -half - 3, -half + 7, -f.W / 2, f.W / 2))
			// The sheet: level across, hanging in a curve along its span, 3 m lower in the middle than at its ends.
			const sag = (u) => 13.6 - 3.2 * (1 - (u / (half - 9)) ** 2)
			const grid = range(0, 14, 1).map((i) => {
				const u = (-1 + i / 7) * (half - 9)
				return range(0, 6, 1).map((j) => [...f.at(u, (-0.5 + j / 6) * f.W), sag(u)])
			})
			a.sheet(grid, '#e9e5db', { under: '#bfb9ac', cast: true, seams: 1, lineColour: '#d6d1c5', lineWidth: 0.2 })
			// The cables it hangs by, bare for a hand's breadth at each end, and its edge towards the viewer.
			const ties = []
			for (const end of [-1, 1]) for (const j of range(0, 12, 1)) ties.push([a.at(...f.at(end * (half - 9), (-0.5 + j / 12) * f.W), 13.6), a.at(...f.at(end * (half - 7), (-0.5 + j / 12) * f.W), 13.9)])
			a.line(ties, '#8f8b82', 0.2)
			const near = depth(f.at(0, 1)) > depth(f.at(0, -1)) ? 1 : -1
			a.line(grid.map((row) => a.at(...(near > 0 ? row.at(-1) : row[0]))), '#cdc7ba', 0.5)
			portico(south[0].rings[0])
			a.stand(main[0].rings[0])
			a.stand(sheet[0].rings[0])
			return { drawings: [a], label: { x: f.cx, y: f.cy, h: PORTICO + 4 } }
		},
	},
	{
		// Pavilhão do Conhecimento, by Carrilho da Graça: a long low body of white stone round a square patio, a
		// higher one behind it, and across its south end a tall blind box, the great hall, with one slit of window.
		name: 'Pavilhão do Conhecimento',
		claims: { main: [38.762174, -9.09558] },
		extras: { hall: [38.762, -9.0955] },
		build({ main, hall }) {
			const rings = main[0].rings
			const f = frame(rings[0], [0, 1]) // u southwards
			const a = new Art(f.cx, f.cy)
			a.outline(rings[0])
			const WHITE_STONE = '#f2f0e9'
			const LOW = 9
			const MID = 15
			const HALL = 26
			const joints = (from, to) => ({ from, to, every: 4.8, colour: '#e0dcd2', width: 0.22 })
			a.block(rings, 0, LOW, WHITE_STONE, {
				roof: '#e2dfd6',
				edge: '#fbfaf6',
				bands: { from: 0, to: 3.2, colour: '#dedad0' },
				rows: { at: [3.2], colour: '#c9c5ba', width: 0.3 },
				posts: joints(3.2, LOW),
			})
			// The patio lies in the north. South of it the building steps up, and the great hall stands on the part
			// mapped for it, or else across the south end.
			const yard = rings[1] ? Math.max(...rings[1].map((p) => f.uv(...p)[0])) : -f.L * 0.1
			const part = hall.find((b) => b.rings[0] !== rings[0] && Math.abs(area(b.rings[0])) < Math.abs(area(rings[0])) / 2)
			const tall = part ? part.rings[0] : box(f, f.L / 2 - 26, f.L / 2 - 4, -f.W / 2 + 3, f.W / 2 - 3)
			const north = Math.min(...tall.map((p) => f.uv(...p)[0]))
			// The ramp up to the door: a long low wall beside the patio.
			a.block(box(f, -f.L / 2 + 3, yard + 6, f.W / 2 - 9, f.W / 2 - 6.5), LOW, LOW + 2.2, WHITE_STONE, { roof: '#e9e6de' })
			const mid = box(f, yard + 6, north + 1, -f.W / 2 + 5, f.W / 2 - 5)
			a.block(mid, LOW, MID, '#f4f2ec', { roof: '#e5e2da', edge: '#fbfaf6', posts: joints(LOW, MID) })
			a.block(tall, 0, HALL, '#f6f4ee', {
				roof: '#e8e5dd',
				edge: '#fdfcf9',
				bands: { from: MID + 3.5, to: MID + 4.9, colour: '#55646d', glow: GLOW },
				rows: { at: [LOW], colour: '#dcd8ce', width: 0.3 },
				posts: joints(0, HALL),
			})
			a.line([[...inset(tall, 1.6), inset(tall, 1.6)[0]].map((p) => a.at(...p, HALL))], '#d2cec4', 0.25)
			return { drawings: [a], label: { x: f.cx, y: f.cy, h: HALL + 4 } }
		},
	},
	{
		// FIL, the exhibition centre: four halls side by side, each under one curved roof of metal hung from white
		// trusses that stand above it, a glazed gallery along their west side, and the entrance buildings to the south.
		name: 'FIL',
		claims: { h1: [38.770387, -9.093989], h2: [38.771331, -9.093779], h3: [38.772211, -9.093915], h4: [38.773112, -9.093648] },
		extras: {
			g1: [38.770617, -9.095109],
			g2: [38.77084, -9.095064],
			g3: [38.771322, -9.095077],
			g4: [38.771762, -9.095095],
			g5: [38.772239, -9.095002],
			g6: [38.772673, -9.094917],
			g7: [38.773155, -9.094927],
			e1: [38.769704, -9.095107],
			e2: [38.769776, -9.09351],
			canopy: [38.769772, -9.094335],
		},
		build({ h1, h2, h3, h4, canopy, ...rest }) {
			const METAL = '#c6ccd0'
			const WALL = 12
			// Each hall is mapped twice: as its walls, and as the roof that reaches out beyond them, a plain rectangle.
			const hall = (found) => {
				const square = (b) => Math.abs(area(b.rings[0])) / (frame(b.rings[0]).L * frame(b.rings[0]).W)
				const [top, body = top] = found.slice().sort((p, q) => square(q) - square(p))
				const ring = body.rings[0]
				const f = frame(top.rings[0], [1, 0]) // u towards the river
				const a = new Art(f.cx, f.cy)
				a.block(ring, 0, WALL, METAL, {
					roof: '#d3d7d9',
					bands: { from: 0, to: 3.6, colour: '#8e989f' },
					rows: { at: range(4.6, WALL - 0.5, 1.9), colour: '#b0b7bc', width: 0.22 },
					posts: [
						{ from: 0, to: WALL, every: 9, colour: '#aab1b7', width: 0.3 },
						{ from: 0.3, to: 3.2, every: 9, colour: '#5d6870', width: 2.2 },
					],
				})
				// The roof: its rim, then the curve of it from one long side to the other.
				const hu = f.L / 2
				const hv = f.W / 2
				const rim = box(f, -hu, hu, -hv, hv)
				a.wall(rim, WALL, WALL + 1.2, '#e3e6e7', { rows: { at: [WALL + 1.2], colour: '#f4f6f6', width: 0.3 } })
				a.vault(f, [-hu, hu], [-hv, hv], WALL + 1.2, 6, '#d6dbdd', { steps: 18, arcs: 12, flat: 0.7, ribs: 1, lineColour: '#bcc3c7', lineWidth: 0.2, gable: '#b9c0c5' })
				// The trusses: from a mast at each side, over the roof and clear of it, with hangers down to it.
				const lines = []
				const masts = []
				for (const u of range(-hu + 12, hu - 11, (2 * hu - 24) / 6)) {
					const arc = range(0, 12, 1).map((k) => {
						const t = (k / 12) * Math.PI
						return [u, -(hv - 1) * Math.cos(t), WALL + 1.2 + 10 * Math.pow(Math.sin(t), 0.7)]
					})
					lines.push(arc.map(([x, v, h]) => a.at(...f.at(x, v), h)))
					for (const [x, v, h] of arc.slice(2, -2).filter((_, k) => k % 2 === 0)) lines.push([a.at(...f.at(x, v), h), a.at(...f.at(x, v), h - 3.9)])
					for (const side of [-1, 1]) masts.push([a.at(...f.at(u, side * (hv - 1)), WALL), a.at(...f.at(u, side * (hv - 1)), WALL + 3)])
				}
				a.line(masts, '#eef1f1', 0.8)
				a.line(lines, '#f7f9f9', 0.45)
				a.stand(ring)
				a.stand(rim)
				return a
			}
			// A lower building of glass under a flat white roof: the gallery's lengths and the entrance buildings.
			const glazed = (b, top) => {
				const a = new Art(...centroid(b.rings[0]))
				a.outline(b.rings[0])
				a.block(b.rings, 0, top, '#86aebf', {
					glow: GLOW,
					roof: '#e4e6e4',
					edge: '#f9faf9',
					bands: { from: top - 1.2, to: top, colour: '#eceeec' },
					rows: { at: [top * 0.45], colour: '#dfe9ed', width: 0.25 },
					posts: { from: 0, to: top - 1.2, every: 3.2, colour: '#dfe9ed', width: 0.25, alpha: 0.85 },
				})
				return a
			}
			const drawings = [h1, h2, h3, h4].map(hall)
			for (const g of Object.values(rest)) for (const b of g) drawings.push(glazed(b, 9))
			// The entrance: a wide flat roof, open below, on slim columns.
			for (const b of canopy) {
				const a = new Art(...centroid(b.rings[0]))
				a.outline(b.rings[0])
				a.wall(b.rings[0], 0, 0, null, { inside: true, posts: { from: 0, to: 9, every: 9, colour: '#d5d8d6', width: 0.6 } })
				const lid = (r, h) => r.map((p) => a.at(...p, h))
				a.wall(b.rings[0], 9, 10.2, '#eceeec', { posts: { from: 0, to: 9, every: 9, colour: '#f3f5f3', width: 0.7 } })
				a.fill([lid(b.rings[0], 10.2), ...b.rings.slice(1).map((r) => lid(r, 10.2))], '#e9ebe8')
				a.cast(b.rings[0], 9, 10.2)
				a.stand(b.rings[0])
				drawings.push(a)
			}
			const A = centroid(h2[0].rings[0])
			const B = centroid(h3[0].rings[0])
			return { drawings, label: { x: (A[0] + B[0]) / 2, y: (A[1] + B[1]) / 2, h: 26 } }
		},
	},
	{
		// The Vodafone building, by Alexandre Burmester: ten floors round two courtyards, each floor a ribbon of
		// glass between white bands, with the company's red along the top.
		name: 'Edifício Vodafone',
		claims: { main: [38.7663, -9.096945] },
		build({ main }) {
			const rings = main[0].rings
			const f = frame(rings[0])
			const a = new Art(f.cx, f.cy)
			a.outline(rings[0])
			const FLOOR = 3.3
			const FLOORS = 10
			const TOP = 1 + FLOORS * FLOOR
			const WHITE_BAND = '#f1f0eb'
			a.block(rings, 0, TOP, WHITE_BAND, {
				roof: '#dddcd6',
				edge: '#fbfaf6',
				floor: '#d5d9cf',
				bands: [{ from: 0.5, to: 4, colour: '#62899c', glow: GLOW }, ...range(1, FLOORS - 1, 1).map((k) => ({ from: 1 + k * FLOOR + 1, to: 1 + k * FLOOR + 2.7, colour: '#7da2b3', glow: GLOW }))],
				rows: { at: [TOP - 0.5], colour: '#d2372c', width: 0.5 },
				posts: [
					{ from: 0.5, to: 4, every: 7.2, colour: WHITE_BAND, width: 0.6 },
					{ from: 4.3, to: TOP - 1, every: 7.2, colour: '#dcdad3', width: 0.22 },
				],
			})
			a.line([[...inset(rings[0], 1.8), inset(rings[0], 1.8)[0]].map((p) => a.at(...p, TOP))], '#c7c5be', 0.25)
			// On the roof: the lift houses over each wing, and plant in low casings between them.
			const solid = (r) => r.every((p) => within(rings[0], ...p) && !rings.slice(1).some((yard) => within(inset(yard, -2), ...p)))
			const houses = [-0.36, 0, 0.36].map((k) => box(f, k * f.L - 7, k * f.L + 7, -5, 5)).filter(solid)
			const plant = []
			for (const side of [-1, 1]) for (const u of range(-f.L / 2 + 14, f.L / 2 - 22, 17)) plant.push(box(f, u, u + 8, side * (f.W / 2 - 8) - 2, side * (f.W / 2 - 8) + 2))
			a.shadowOn(plant.filter(solid), TOP, 2)
			a.blocks(plant.filter(solid), TOP, TOP + 2, '#c4c7c6', { roof: '#d9dbd9' })
			for (const r of farFirst(houses, (r) => r[0])) a.block(r, TOP, TOP + 3.6, '#e6e5df', { roof: '#efeee9', edge: '#fbfaf6' })
			return { drawings: [a], label: { x: f.cx, y: f.cy, h: TOP + 7 } }
		},
	},
	// The hospital and the schools, each of many buildings (campus.js).
	...CAMPUSES,
]

// The buildings of the map that hold a point given as [latitude, longitude]: their places in `map.buildings`, the
// largest first.
export function buildingsAt(map, [lat, lon]) {
	const x = (lon - map.origin.lon) * map.metres.lon
	const y = -(lat - map.origin.lat) * map.metres.lat
	const hits = []
	map.buildings.forEach((b, i) => {
		if (contains(b[1], x, y)) hits.push(i)
	})
	return hits.sort((a, b) => Math.abs(area(pairs(map.buildings[b][1]))) - Math.abs(area(pairs(map.buildings[a][1]))))
}
// A building of the map as a builder gets it: its height and its rings as points.
export const footprint = (b) => ({ h: b[0], rings: b.slice(1).map(pairs) })

// Takes the landmarks' buildings out of the map (and the roads they hide), adds their labels, and returns the
// prepared drawings. `inside(x, y)` says whether a point is on the map.
export function placeLandmarks(map, inside) {
	const drawings = []
	const gone = new Set()
	const hides = []
	for (const lm of LANDMARKS) {
		const fp = {}
		const used = []
		let missing = null
		// `extras` are claims the landmark can do without: lesser parts, drawn if the map has them.
		for (const [key, point] of [...Object.entries(lm.claims), ...Object.entries(lm.extras || {})]) {
			const hits = buildingsAt(map, point)
			if (!hits.length && key in lm.claims) missing = key
			fp[key] = hits.map((i) => footprint(map.buildings[i]))
			used.push(...hits)
		}
		let out = null
		if (!missing) {
			try {
				out = lm.build(fp, { inside, map })
			} catch (e) {
				console.warn(`landmarks: ${lm.name || 'a landmark'} could not be built`, e)
			}
		}
		if (!out) {
			console.warn(`landmarks: ${lm.name || 'a landmark'} left out${missing ? ` (nothing mapped at "${missing}")` : ''}`)
			continue
		}
		for (const i of used) gone.add(i)
		for (const a of out.drawings) drawings.push(a.done())
		if (out.label) map.labels.push({ ...out.label, text: lm.name, kind: 'landmark' })
		if (out.hideRoad) hides.push(out.hideRoad)
	}
	map.buildings = map.buildings.filter((_, i) => !gone.has(i))
	if (hides.length) map.roads = map.roads.map((cls) => cls.filter((r) => !hides.some((h) => h(r))))
	return drawings
}
