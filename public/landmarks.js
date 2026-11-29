// Landmarks: hand-made drawings of the buildings with shapes people know, in place of the boxes the map has for
// them.
//
// Each landmark names the points ("claims") that fall inside the OpenStreetMap buildings it replaces. Those
// buildings are taken out of the map and their footprints handed to the landmark's builder, so that every drawing
// stands exactly where the map has it. A landmark whose buildings are not found (after a rebuild of the map, say) is
// left out and the boxes stay.
//
// A landmark is not a solid. It is a flat drawing (see Art, below), made once for the one angle the map is seen
// from and the one place the sun stands: shapes and lines in iso space, in the order they are painted. Its builder
// works in world metres, with heights in metres above the ground at the drawing's middle, and says where each shape
// goes. buildings.js then paints the drawing among the other buildings.
import { isoU, isoV, LIFT, TERRAIN_LIFT, TILT, EXAGGERATION, VIEWER, SUN, SHADOW } from './iso.js'
import { elevation, warp } from './terrain.js'

const COS_A = Math.sqrt(1 - TILT * TILT) // the view's elevation, as in iso.js
const EYE = [VIEWER[0] * COS_A, VIEWER[1] * COS_A, TILT] // towards the viewer

// ---------------------------------------------------------------- geometry

const pairs = (flat) => {
	const out = []
	for (let i = 0; i + 3 < flat.length; i += 2) out.push([flat[i], flat[i + 1]]) // the last point repeats the first
	return out
}
function area(r) {
	let s = 0
	for (let i = 0; i < r.length; i++) {
		const a = r[i]
		const b = r[(i + 1) % r.length]
		s += a[0] * b[1] - b[0] * a[1]
	}
	return s / 2
}
// Clockwise on the y-down map, like the baked rings: the outside of each edge (dx, dy) is then towards (dy, -dx).
const clockwise = (r) => (area(r) > 0 ? r : r.slice().reverse())
const centroid = (r) => [r.reduce((s, p) => s + p[0], 0) / r.length, r.reduce((s, p) => s + p[1], 0) / r.length]
function contains(flat, x, y) {
	let c = false
	for (let i = 0, j = flat.length - 2; i < flat.length; j = i, i += 2) {
		const yi = flat[i + 1]
		const yj = flat[j + 1]
		if (yi > y !== yj > y && x < ((flat[j] - flat[i]) * (y - yi)) / (yj - yi) + flat[i]) c = !c
	}
	return c
}

// The smallest rectangle around a ring, as a frame: u along its long side (turned to point along `dir` if given), v
// across it. `at(u, v)` gives the world point, `uv(x, y)` the other way.
function frame(r, dir) {
	let best = null
	for (let i = 0; i < r.length; i++) {
		const a = r[i]
		const b = r[(i + 1) % r.length]
		const len = Math.hypot(b[0] - a[0], b[1] - a[1])
		if (len < 1e-6) continue
		const c = (b[0] - a[0]) / len
		const s = (b[1] - a[1]) / len
		let u0 = Infinity
		let u1 = -Infinity
		let v0 = Infinity
		let v1 = -Infinity
		for (const p of r) {
			const u = p[0] * c + p[1] * s
			const v = -p[0] * s + p[1] * c
			u0 = Math.min(u0, u)
			u1 = Math.max(u1, u)
			v0 = Math.min(v0, v)
			v1 = Math.max(v1, v)
		}
		const A = (u1 - u0) * (v1 - v0)
		if (best && A >= best.A) continue
		const cu = (u0 + u1) / 2
		const cv = (v0 + v1) / 2
		best = u1 - u0 >= v1 - v0 ? { A, c, s, L: u1 - u0, W: v1 - v0 } : { A, c: -s, s: c, L: v1 - v0, W: u1 - u0 }
		best.cx = cu * c - cv * s
		best.cy = cu * s + cv * c
	}
	let { c, s } = best
	if (dir && c * dir[0] + s * dir[1] < 0) [c, s] = [-c, -s]
	const { cx, cy, L, W } = best
	return { cx, cy, L, W, c, s, at: (u, v) => [cx + u * c - v * s, cy + u * s + v * c], uv: (x, y) => [(x - cx) * c + (y - cy) * s, -(x - cx) * s + (y - cy) * c] }
}

// `n` points on a ring, at even angles around `o`: where rays from `o` leave it. Rings of different footprints
// sampled this way line up, so that surfaces can be spanned between them.
function resample(r, n, o) {
	const out = []
	for (let k = 0; k < n; k++) {
		const dx = Math.cos((2 * Math.PI * k) / n)
		const dy = Math.sin((2 * Math.PI * k) / n)
		let far = 0
		for (let i = 0; i < r.length; i++) {
			const a = r[i]
			const b = r[(i + 1) % r.length]
			const ex = b[0] - a[0]
			const ey = b[1] - a[1]
			const den = dx * ey - dy * ex
			if (Math.abs(den) < 1e-9) continue
			const t = ((a[0] - o[0]) * ey - (a[1] - o[1]) * ex) / den
			const w = ((a[0] - o[0]) * dy - (a[1] - o[1]) * dx) / den
			if (t > 0 && w >= 0 && w <= 1) far = Math.max(far, t)
		}
		out.push([o[0] + dx * far, o[1] + dy * far])
	}
	return out
}
const between = (a, b, t) => a.map((p, i) => [p[0] + (b[i][0] - p[0]) * t, p[1] + (b[i][1] - p[1]) * t])
const at = (r, h) => r.map((p) => [p[0], p[1], h])
// The part of a ring where `side(x, y)` is not negative.
function clip(r, side) {
	const out = []
	for (let i = 0; i < r.length; i++) {
		const a = r[i]
		const b = r[(i + 1) % r.length]
		const sa = side(...a)
		const sb = side(...b)
		if (sa >= 0) out.push(a)
		if (sa * sb < 0) {
			const t = sa / (sa - sb)
			out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])
		}
	}
	return out
}
const polygon = (n, r, x, y, turn = 0) => Array.from({ length: n }, (_, k) => [x + r * Math.cos(turn + (2 * Math.PI * k) / n), y + r * Math.sin(turn + (2 * Math.PI * k) / n)])

// ---------------------------------------------------------------- drawings

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
// A colour made brighter or darker: `k` is 1 for a level roof in the sun.
const shade = (hex, k) => {
	const [r, g, b] = rgb(hex)
	// The side away from the light is a little warmer, as on the other buildings.
	const f = (v, e) => Math.max(0, Math.min(255, Math.round(v * Math.pow(k, e))))
	return `rgb(${f(r, 1)} ${f(g, 1.04)} ${f(b, 1.12)})`
}
// How bright a wall is whose outside faces (nx, ny) on the ground: 0.94 turned to the sun, 0.76 turned away.
const wallTone = (nx, ny) => Math.round((0.76 + 0.18 * Math.max(0, (nx * SUN[0] + ny * SUN[1]) / Math.hypot(nx, ny))) * 50) / 50
const depth = (p) => p[0] * VIEWER[0] + p[1] * VIEWER[1]
const farFirst = (list, where = (p) => p) => list.slice().sort((p, q) => depth(where(p)) - depth(where(q)))
// Whether something standing at `p`, outside a ring, is in front of it: nearer than the ring's nearest point to it.
const inFront = (p, ring) => depth(p) > depth(ring.reduce((best, q) => (Math.hypot(q[0] - p[0], q[1] - p[1]) < Math.hypot(best[0] - p[0], best[1] - p[1]) ? q : best)))
const range = (from, to, step) => Array.from({ length: Math.floor((to - from) / step + 1e-9) + 1 }, (_, k) => from + k * step)

// The chains of neighbouring edges of a ring whose outside faces the viewer (with `inside`, those whose inside
// does), as indices into the ring turned clockwise, the farthest chain first.
function seen(ring, inside = false) {
	const r = clockwise(ring)
	const n = r.length
	const front = r.map((a, i) => {
		const b = r[(i + 1) % n]
		const towards = (b[1] - a[1]) * VIEWER[0] + (a[0] - b[0]) * VIEWER[1]
		return inside ? towards < -1e-9 : towards > 1e-9
	})
	const chains = []
	let start = 0
	while (start < n && front[start] === front[(start + n - 1) % n]) start++
	if (start === n) {
		if (front[0]) chains.push(Array.from({ length: n + 1 }, (_, k) => k % n))
		return { r, chains }
	}
	for (let j = 0; j < n; ) {
		const first = (start + j) % n
		let len = 1
		while (j + len < n && front[(start + j + len) % n] === front[first]) len++
		if (front[first]) chains.push(Array.from({ length: len + 1 }, (_, k) => (first + k) % n))
		j += len
	}
	const far = (c) => c.reduce((s, i) => s + depth(r[i]), 0) / c.length
	return { r, chains: chains.sort((a, b) => far(a) - far(b)) }
}
const height = (h) => (typeof h === 'function' ? h : () => h)
// A paint running between two points of the drawing through tones of one colour ([place from 0 to 1, tone] each).
const blend = (from, to, colour, tones) => ({ x0: from[0], y0: from[1], x1: to[0], y1: to[1], stops: tones.map(([t, k]) => [t, shade(colour, k)]) })
// Across a round body, from the side the light comes from to the other.
const ROUND = [
	[0, 0.93],
	[0.28, 1.03],
	[0.62, 0.9],
	[1, 0.74],
]
// Over a low dome, from its lit shoulder down to the far side.
const DOMED = [
	[0, 0.98],
	[0.3, 1.04],
	[0.7, 0.92],
	[1, 0.8],
]

// A landmark as a flat drawing: shapes in iso space, painted in the order they are drawn. No solid is worked out
// and nothing is sorted. What gives the drawing volume is how it is drawn: the walls that face the viewer, each in
// the tone of the way it faces, round bodies as one outline blended from the lit side to the other, and lines for
// floors, ribs and cables. The view and the sun never move, so a drawing made for them is always right.
//
// The shadow and the place among the other buildings still come from the ground: `cast` gives blocks that throw
// the shadow, and what the drawing stands on settles which buildings it is in front of. (x, y) is the point whose
// ground level the drawing stands at.
class Art {
	ops = []
	shadows = []
	feet = []
	constructor(x, y) {
		this.level = elevation(x, y) * TERRAIN_LIFT
	}
	// Where the point `h` metres above (x, y) is drawn. A point on the ground stands on it, as the walls' feet do.
	at(x, y, h = 0) {
		return [isoU(x, y), isoV(x, y) - (h <= 0 ? Math.min(this.level, elevation(x, y) * TERRAIN_LIFT) : this.level + h * LIFT)]
	}
	// One shape ([[u, v]...]) or several filled together, so that shapes that touch or overlap show no seam. Shapes
	// turned opposite ways cut holes in each other.
	fill(shapes, paint, o = {}) {
		const list = shapes.length && typeof shapes[0][0] === 'number' ? [shapes] : shapes
		if (list.length) this.ops.push({ ...o, fill: paint, polys: list.map((p) => p.flat()) })
	}
	line(lines, colour, width, o = {}) {
		const list = lines.length && typeof lines[0][0] === 'number' ? [lines] : lines
		if (list.length) this.ops.push({ ...o, stroke: colour, width, polys: list.map((p) => p.flat()) })
	}
	// The walls of `ring` that face the viewer, from `base` up to `top` (heights, or functions of the point), each in
	// the tone of the way it faces. `colour` may be a function of the edge's index, for patterns, or null for no
	// fill. `o.paint` gives all the walls one paint instead, and `o.inside` draws the far walls, seen from inside.
	//
	// `o.rows` and `o.posts` (one or a list of each) draw lines on the walls: rows `{ at: [heights], colour, width,
	// alpha }` run along them (floors, cornices, bands) and posts `{ from, to, every, colour, width, alpha }` stand
	// on them every so many metres (mullions, louvres, windows). Each run of walls is drawn whole, lines and all,
	// before the next nearer one, so that a wall in front hides the lines of the one behind.
	wall(ring, base, top, colour, o = {}) {
		const b = height(base)
		const t = height(top)
		const { paint, inside, rows = [], posts = [], ...rest } = o
		const { r, chains } = seen(ring, inside)
		const way = inside ? -1 : 1
		for (const chain of chains) {
			const pts = chain.map((i) => r[i])
			let last = null
			for (let i = 0; colour !== null && i + 1 < pts.length; i++) {
				const p = pts[i]
				const q = pts[i + 1]
				const quad = [this.at(...p, b(...p)), this.at(...q, b(...q)), this.at(...q, t(...q)), this.at(...p, t(...p))].flat()
				const fill = paint || shade(typeof colour === 'function' ? colour(chain[i]) : colour, wallTone(way * (q[1] - p[1]), way * (p[0] - q[0])))
				if (last && last.fill === fill) last.polys.push(quad)
				else this.ops.push((last = { ...rest, fill, polys: [quad] }))
			}
			for (const s of [rows].flat()) {
				this.line(s.at.map((h) => pts.map((p) => this.at(...p, height(h)(...p)))), s.colour, s.width, s.alpha ? { alpha: s.alpha } : {})
			}
			for (const s of [posts].flat()) {
				const from = height(s.from)
				const to = height(s.to)
				const lines = []
				let left = s.every / 2
				for (let i = 0; i + 1 < pts.length; i++) {
					const p = pts[i]
					const q = pts[i + 1]
					const len = Math.hypot(q[0] - p[0], q[1] - p[1])
					for (; left < len; left += s.every) {
						const m = [p[0] + ((q[0] - p[0]) * left) / len, p[1] + ((q[1] - p[1]) * left) / len]
						lines.push([this.at(...m, from(...m)), this.at(...m, to(...m))])
					}
					left -= len
				}
				this.line(lines, s.colour, s.width, s.alpha ? { alpha: s.alpha } : {})
			}
		}
	}
	// The top of `ring` at height `h` (a number, or a function of the point for a sloping roof).
	roof(ring, h, paint, o = {}) {
		const t = height(h)
		this.fill(ring.map((p) => this.at(...p, t(...p))), paint, o)
	}
	// The surface between two rings of [x, y, h] points, one inside the other: a stand's roof, its seats.
	between(outer, inner, paint, o = {}) {
		const a = outer.map((p) => this.at(...p))
		const b = inner.map((p) => this.at(...p))
		this.fill([a, area(a) * area(b) > 0 ? b.reverse() : b], paint, o)
	}
	// A level circle of radius `r` about (x, y) at height `h`, as it is seen: an ellipse.
	circle(x, y, r, h, n = 40) {
		const [u, v] = [isoU(x, y), isoV(x, y) - this.level - h * LIFT]
		return Array.from({ length: n }, (_, k) => [u + r * Math.cos((2 * Math.PI * k) / n), v + r * TILT * Math.sin((2 * Math.PI * k) / n)])
	}
	// A round body about the upright through (x, y): `profile` lists [radius, height] from the bottom up. Its outline
	// is that of all its level circles together, and one blend across it makes it round. `o.cap` paints the top.
	turned(x, y, profile, colour, o = {}) {
		const { cap, tones = ROUND, ...rest } = o
		const R = Math.max(...profile.map((p) => p[0]))
		const rings = profile.map(([r, h]) => this.circle(x, y, Math.max(r, 0.01), h))
		const shapes = []
		for (let k = 0; k + 1 < rings.length; k++) shapes.push(convexHull([...rings[k], ...rings[k + 1]]))
		const u = isoU(x, y)
		this.fill(shapes, blend([u - R, 0], [u + R, 0], colour, tones), rest)
		if (cap) this.fill(rings.at(-1), cap, rest)
	}
	// A smooth skin through rings of [x, y, h] points, the same number in each, from the bottom ring up: its outline,
	// in one blend from the lit shoulder down to the far side. `o.ribs` draws every so-many-th line up the skin and
	// `o.hoops` the rings of those indices, where the skin faces the viewer.
	shell(rings, colour, o = {}) {
		const { ribs, hoops = [], lineColour, lineWidth = 0.3, tones = DOMED, ...rest } = o
		const flat = rings.map((r) => r.map((p) => this.at(...p)))
		const shapes = []
		for (let k = 0; k + 1 < flat.length; k++) shapes.push(convexHull([...flat[k], ...flat[k + 1]]))
		const us = flat.flat().map((p) => p[0])
		const vs = flat.flat().map((p) => p[1])
		this.fill(shapes, blend([Math.min(...us), Math.min(...vs)], [Math.max(...us), Math.max(...vs)], colour, tones), rest)
		if (!ribs && !hoops.length) return
		const n = rings[0].length
		const c = centroid(rings[0])
		// Whether the patch above ring `k` and after point `j` is turned towards the viewer.
		const faces = (k, j) => {
			if (k < 0 || k + 1 >= rings.length) return false
			const A = rings[k][j % n]
			const B = rings[k][(j + 1) % n]
			const C = rings[k + 1][j % n]
			const e = [B[0] - A[0], B[1] - A[1], (B[2] - A[2]) * EXAGGERATION]
			const g = [C[0] - A[0], C[1] - A[1], (C[2] - A[2]) * EXAGGERATION]
			let nx = e[1] * g[2] - e[2] * g[1]
			let ny = e[2] * g[0] - e[0] * g[2]
			let nz = e[0] * g[1] - e[1] * g[0]
			const len = Math.hypot(nx, ny, nz)
			if (len < 1e-9) return false
			// The outside is upwards, or for an upright patch away from the middle.
			if (nz < -1e-6 * len || (Math.abs(nz) <= 1e-6 * len && nx * (A[0] - c[0]) + ny * (A[1] - c[1]) < 0)) [nx, ny, nz] = [-nx, -ny, -nz]
			return nx * EYE[0] + ny * EYE[1] + nz * EYE[2] > 0
		}
		const lines = []
		const pieces = (count, shown, point) => {
			let piece = null
			for (let i = 0; i < count; i++) {
				if (shown(i)) {
					if (!piece) lines.push((piece = [point(i)]))
					piece.push(point(i + 1))
				} else piece = null
			}
		}
		if (ribs) for (let j = 0; j < n; j += ribs) pieces(rings.length - 1, (k) => faces(k, j) || faces(k, j + n - 1), (k) => flat[k][j])
		for (const k of hoops) pieces(n, (j) => faces(k, j) || faces(k - 1, j), (j) => flat[k][j % n])
		this.line(lines, lineColour || shade(colour, 0.8), lineWidth)
	}
	// The sides that face the viewer of a body between two rings of [x, y, h] points, the same number in each: a
	// leaning leg, a tapering shaft. `o.cap` paints its top.
	taper(low, high, colour, o = {}) {
		const { cap, ...rest } = o
		const n = low.length
		const turn = area(low) > 0 ? 1 : -1
		const sides = []
		for (let i = 0; i < n; i++) {
			const j = (i + 1) % n
			const nx = turn * (low[j][1] - low[i][1])
			const ny = turn * (low[i][0] - low[j][0])
			if (nx * VIEWER[0] + ny * VIEWER[1] > 1e-9) sides.push({ far: depth(low[i]) + depth(low[j]), fill: shade(colour, wallTone(nx, ny)), quad: [low[i], low[j], high[j], high[i]].map((p) => this.at(...p)) })
		}
		for (const s of sides.sort((a, b) => a.far - b.far)) this.fill(s.quad, s.fill, rest)
		if (cap) this.fill(high.map((p) => this.at(...p)), cap, rest)
	}
	// The shadow of a flat piece given as [x, y, h] points.
	throw(pts) {
		const s = pts.map((p) => warp(p[0] + SHADOW[0] * Math.max(0, p[2]), p[1] + SHADOW[1] * Math.max(0, p[2])))
		const a = area(s)
		// Turned the way the other buildings' shadow bands turn, so that a non-zero fill makes one union of them.
		if (Math.abs(a) > 0.05) this.shadows.push((a > 0 ? s.reverse() : s).flat())
	}
	// What throws the shadow: a block on `ring` from `base` to `top` metres. A block that reaches the ground is also
	// part of what the drawing stands on.
	cast(ring, base, top) {
		const t = height(top)
		for (let i = 0; i < ring.length; i++) {
			const p = ring[i]
			const q = ring[(i + 1) % ring.length]
			this.throw([[...p, base], [...q, base], [...q, t(...q)], [...p, t(...p)]])
		}
		this.throw(ring.map((p) => [...p, t(...p)]))
		if (base <= 0) this.stand(ring)
	}
	// More of what the drawing stands on.
	stand(ring) {
		this.feet.push(...ring)
	}
	// What buildings.js needs: the shapes in painting order, the shadows (world metres, lifted onto the ground), and
	// the outline on the ground (`hull`), which settles which buildings the drawing stands in front of.
	done() {
		const hull = convexHull(this.feet)
		return { hull: [...hull, hull[0]].flat(), ops: this.ops, shadows: this.shadows }
	}
}

// Clockwise on the y-down map.
function convexHull(points) {
	const p = points.map((q) => [q[0], q[1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1])
	const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
	const half = (list) => {
		const h = []
		for (const q of list) {
			while (h.length >= 2 && cross(h.at(-2), h.at(-1), q) <= 0) h.pop()
			h.push(q)
		}
		h.pop()
		return h
	}
	return clockwise([...half(p), ...half(p.slice().reverse())])
}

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
			const BEAM = 86
			const lean = (side, h) => side * (h < BEAM ? 26 - (11 * h) / BEAM : 15)
			const leg = (s, side) => {
				const ring = (h, hs, hw) => [pt(s - hs, lean(side, h) - hw, h), pt(s + hs, lean(side, h) - hw, h), pt(s + hs, lean(side, h) + hw, h), pt(s - hs, lean(side, h) + hw, h)]
				const parts = [ring(5, 4, 3.2), ring(BEAM, 3, 2.6), ring(148, 2.6, 2.2)]
				for (let k = 0; k < 2; k++) {
					a.taper(parts[k], parts[k + 1], PYLON, k ? { cap: PYLON } : {})
					for (let i = 0; i < 4; i++) a.throw([parts[k][i], parts[k][(i + 1) % 4], parts[k + 1][(i + 1) % 4], parts[k + 1][i]])
				}
			}
			const beam = (s, h) => {
				const ring = [flat(s - 2.4, lean(-1, h)), flat(s + 2.4, lean(-1, h)), flat(s + 2.4, lean(1, h)), flat(s - 2.4, lean(1, h))]
				a.wall(ring, h - 3, h + 3, PYLON)
				a.roof(ring, h + 3, PYLON)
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
			a.fill([...edge(-HALF, 0), ...edge(HALF, 0).reverse()], '#a3a6a6')
			a.line(edge(0, -0.05), '#e6e2d6', 0.6)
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
				for (const side of sides) a.fill([P(-119, v + side * 9.75, TOP), P(119, v + side * 9.75, TOP), P(119, v, TOP + 2.5), P(-119, v, TOP + 2.5)], '#d6e8ee', { alpha: 0.38 })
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
			const windows = (from, to, width) => ({ from, to, every: 3.4, colour: '#6a2c1c', width })
			a.wall(outer, 0, 0, null, { inside: true, posts: merlons })
			a.between(at(outer, TOP), at(inner, TOP), '#bd6a4a')
			const roof = range(0, 6, 1).map((k) => {
				const up = (k / 6) * (Math.PI / 2)
				return at(between(inner, inner.map(() => o), 1 - Math.cos(up)), TOP + 5 * Math.sin(up))
			})
			a.shell(roof, '#dfe5e2', { ribs: 4, hoops: [2, 4], lineColour: '#bcc6c3', lineWidth: 0.25 })
			// The wall: brick, with two floors of arched windows, a pale band and the battlements along its top.
			a.wall(outer, 0, WALL, BRICK, { posts: [windows(2, 6, 1.1), windows(8.5, 12.5, 1.1)], rows: { at: [7.2], colour: TRIM, width: 0.4 } })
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
				a.wall(shaft, WALL, 22, BRICK, { posts: { from: 17, to: 20.5, every: 2 * R * Math.sin(Math.PI / 8), colour: '#6a2c1c', width: 0.8 } })
				a.wall(band, 22, 23.2, TRIM)
				a.roof(band, 23.2, TRIM)
				a.turned(tf.cx, tf.cy, DOME.map(([k, h]) => [k * R, 23.2 + h]), '#a9c6c0')
				a.line([a.at(tf.cx, tf.cy, 32.6), a.at(tf.cx, tf.cy, 35.5)], '#7f9a95', 0.35)
				a.cast(shaft, WALL, 29)
			}
			return { drawings: [a], label: { x: o[0], y: o[1], h: 24 } }
		},
	},
]

// Takes the landmarks' buildings out of the map (and the roads they hide), adds their labels, and returns the
// prepared drawings. `inside(x, y)` says whether a point is on the map.
export function placeLandmarks(map, inside) {
	const toMap = ([lat, lon]) => [(lon - map.origin.lon) * map.metres.lon, -(lat - map.origin.lat) * map.metres.lat]
	const found = (x, y) => {
		const hits = []
		map.buildings.forEach((b, i) => {
			if (contains(b[1], x, y)) hits.push(i)
		})
		return hits.sort((a, b) => Math.abs(area(pairs(map.buildings[b][1]))) - Math.abs(area(pairs(map.buildings[a][1]))))
	}
	const drawings = []
	const gone = new Set()
	const hides = []
	for (const lm of LANDMARKS) {
		const fp = {}
		const used = []
		let missing = null
		for (const [key, point] of Object.entries(lm.claims)) {
			const hits = found(...toMap(point))
			if (!hits.length) missing = key
			fp[key] = hits.map((i) => ({ h: map.buildings[i][0], rings: map.buildings[i].slice(1).map(pairs) }))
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
