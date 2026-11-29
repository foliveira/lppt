// Landmarks: hand-made models of the buildings with shapes people know, in place of the boxes the map has for them.
//
// Each landmark names the points ("claims") that fall inside the OpenStreetMap buildings it replaces. Those
// buildings are taken out of the map and their footprints handed to the landmark's builder, so that every model
// stands exactly where the map has it. A landmark whose buildings are not found (after a rebuild of the map, say) is
// left out and the boxes stay.
//
// A model is a set of flat faces and lines in world metres, heights in metres above the ground at the model's middle.
// It is prepared once: each face is projected, lit, given its place in the painting order (back to front by the
// depth of its middle, faces turned away left out), and its shadow cast on the ground. buildings.js then paints the
// model among the other buildings.
import { isoU, isoV, LIFT, TERRAIN_LIFT, TILT, EXAGGERATION, VIEWER, SUN, SHADOW } from './iso.js'
import { elevation, warp } from './terrain.js'

const COS_A = Math.sqrt(1 - TILT * TILT) // the view's elevation, as in iso.js
// Towards the sun, in 3D: shadows are 0.75 m long per metre of height, so the sun stands 53° up.
const LIGHT = [SUN[0] * 0.6, SUN[1] * 0.6, 0.8]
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

// ---------------------------------------------------------------- models

// Faces carry how to tell their outside: `out` (a direction), `centre` (a point inside), or neither, for thin parts
// seen from both sides. `layer` paints a group of faces after all those of a lower layer (a glass roof over its
// structure), `alpha` makes a face see-through, `glow` lights it at night, `shadow: false` casts none.
class Model {
	faces = []
	lines = []
	face(pts, colour, o = {}) {
		this.faces.push({ ...o, pts, colour })
	}
	// A block standing on `ring` from `base` to `top`, a height or a function of the point (for a sloping roof).
	prism(ring, base, top, colour, o = {}) {
		const r = clockwise(ring)
		const t = typeof top === 'function' ? top : () => top
		for (let i = 0; i < r.length; i++) {
			const a = r[i]
			const b = r[(i + 1) % r.length]
			this.face([[a[0], a[1], base], [b[0], b[1], base], [b[0], b[1], t(...b)], [a[0], a[1], t(...a)]], o.wall || colour, { ...o, out: [b[1] - a[1], a[0] - b[0], 0] })
		}
		if (o.roof !== false) this.face(r.map((p) => [p[0], p[1], t(...p)]), o.roofColour || colour, { ...o, out: [0, 0, 1] })
	}
	// A surface through rings of the same number of points ([x, y, h] each), one band of faces between each two.
	// `colour` may be a function of the point's and the ring's index, for patterns. Unless told otherwise, faces
	// face away from the middle of all the points.
	loft(rings, colour, o = {}) {
		let opts = o
		if (!o.out && !o.twoSided && !o.centre) {
			const all = rings.flat()
			opts = { ...o, centre: [0, 1, 2].map((k) => all.reduce((s, p) => s + p[k], 0) / all.length) }
		}
		for (let k = 0; k + 1 < rings.length; k++) {
			const a = rings[k]
			const b = rings[k + 1]
			for (let j = 0; j < a.length; j++) {
				const j1 = (j + 1) % a.length
				this.face([a[j], a[j1], b[j1], b[j]], typeof colour === 'function' ? colour(j, k) : colour, opts)
			}
		}
		if (o.cap) this.face(rings.at(-1), o.cap, { ...o, out: [0, 0, 1] })
	}
	// A beam of square section `w` from one point to another.
	beam(a, b, w, colour, o = {}) {
		const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
		const len = Math.hypot(...d)
		const n = d.map((v) => v / len)
		let p = Math.abs(n[2]) > 0.9 ? [1, 0, 0] : [-n[1], n[0], 0]
		const pl = Math.hypot(...p)
		p = p.map((v) => (v / pl) * (w / 2))
		const q = [n[1] * p[2] - n[2] * p[1], n[2] * p[0] - n[0] * p[2], n[0] * p[1] - n[1] * p[0]]
		const ring = (o0) => [
			[o0[0] + p[0] + q[0], o0[1] + p[1] + q[1], o0[2] + p[2] + q[2]],
			[o0[0] - p[0] + q[0], o0[1] - p[1] + q[1], o0[2] - p[2] + q[2]],
			[o0[0] - p[0] - q[0], o0[1] - p[1] - q[1], o0[2] - p[2] - q[2]],
			[o0[0] + p[0] - q[0], o0[1] + p[1] - q[1], o0[2] + p[2] - q[2]],
		]
		const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2]
		this.loft([ring(a), ring(b)], colour, { ...o, centre: mid })
	}
	line(pts, colour, width, o = {}) {
		this.lines.push({ ...o, pts, colour, width })
	}
}

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
const shade = (hex, k) => {
	const [r, g, b] = rgb(hex)
	// The side away from the light is a little warmer, as on the other buildings.
	const f = (v, e) => Math.max(0, Math.min(255, Math.round(v * Math.pow(k, e))))
	return `rgb(${f(r, 1)} ${f(g, 1.04)} ${f(b, 1.12)})`
}

// Prepares a model for drawing: what buildings.js needs, all in iso space except the shadows (world metres, lifted
// onto the ground) and the outline on the ground (`hull`), which settles which buildings it stands in front of.
function compile(m) {
	const xy = [...m.faces.flatMap((f) => f.pts), ...m.lines.flatMap((l) => l.pts)]
	const hull = convexHull(xy)
	const [mx, my] = centroid(hull)
	const level = elevation(mx, my) * TERRAIN_LIFT
	// Points at or below the ground stand on it where they are, like the corners of the other buildings' walls.
	const project = (p) => [isoU(p[0], p[1]), isoV(p[0], p[1]) - (p[2] <= 0 ? Math.min(level, elevation(p[0], p[1]) * TERRAIN_LIFT) : level + p[2] * LIFT)]
	const depth = (pts) => pts.reduce((s, p) => s + (p[0] * VIEWER[0] + p[1] * VIEWER[1]) * COS_A + Math.max(0, p[2]) * EXAGGERATION * TILT, 0) / pts.length
	const draws = []
	const shadows = []
	for (const f of m.faces) {
		// Newell's normal, with heights stretched as they are drawn.
		const n = [0, 0, 0]
		for (let i = 0; i < f.pts.length; i++) {
			const a = f.pts[i]
			const b = f.pts[(i + 1) % f.pts.length]
			const az = a[2] * EXAGGERATION
			const bz = b[2] * EXAGGERATION
			n[0] += (a[1] - b[1]) * (az + bz)
			n[1] += (az - bz) * (a[0] + b[0])
			n[2] += (a[0] - b[0]) * (a[1] + b[1])
		}
		const len = Math.hypot(...n)
		if (len < 1e-9) continue
		for (let k = 0; k < 3; k++) n[k] /= len
		let out = f.out
		if (!out && f.centre) {
			const c = [0, 1, 2].map((k) => f.pts.reduce((s, p) => s + p[k], 0) / f.pts.length)
			out = [c[0] - f.centre[0], c[1] - f.centre[1], (c[2] - f.centre[2]) * EXAGGERATION]
		}
		const toEye = n[0] * EYE[0] + n[1] * EYE[1] + n[2] * EYE[2]
		if (out ? n[0] * out[0] + n[1] * out[1] + n[2] * out[2] < 0 : toEye < 0) for (let k = 0; k < 3; k++) n[k] = -n[k]
		if (f.shadow !== false) {
			const s = f.pts.map((p) => warp(p[0] + SHADOW[0] * Math.max(0, p[2]), p[1] + SHADOW[1] * Math.max(0, p[2])))
			const a = area(s)
			// Turned the way the other buildings' shadow bands turn, so that a non-zero fill makes one union of them.
			if (Math.abs(a) > 0.05) shadows.push((a > 0 ? s.reverse() : s).flat())
		}
		if (out && n[0] * EYE[0] + n[1] * EYE[1] + n[2] * EYE[2] <= 0) continue
		const lit = Math.max(0, n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2])
		const k = Math.round(Math.min(1.04, 0.76 + 0.3 * lit) * 50) / 50
		let poly = f.pts.map(project)
		if (area(poly) < 0) poly = poly.reverse()
		draws.push({ order: (f.layer || 0) * 1e7 + depth(f.pts), fill: shade(f.colour, k), alpha: f.alpha, glow: f.glow, poly: poly.flat() })
	}
	for (const l of m.lines) draws.push({ order: (l.layer || 0) * 1e7 + depth(l.pts), stroke: l.colour, width: l.width, alpha: l.alpha, poly: l.pts.map(project).flat() })
	draws.sort((a, b) => a.order - b.order)
	// Neighbours in the order that look the same share one path.
	const ops = []
	for (const d of draws) {
		const last = ops.at(-1)
		if (last && last.fill === d.fill && last.stroke === d.stroke && last.alpha === d.alpha && last.glow === d.glow && last.width === d.width) last.polys.push(d.poly)
		else ops.push({ fill: d.fill, stroke: d.stroke, width: d.width, alpha: d.alpha, glow: d.glow, polys: [d.poly] })
	}
	return { hull: [...hull, hull[0]].flat(), ops, shadows }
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
// and `ctx` with `inside(x, y)` and the map. It returns models, and optionally a label and roads to hide.
const LANDMARKS = [
	{
		// Torre Vasco da Gama: a 145 m tower by the river, its back curved like a sail, with the old restaurant
		// standing out over the water at the top; the Myriad hotel (72 m) leans against it.
		name: 'Torre Vasco da Gama',
		claims: { main: [38.774744, -9.091292] },
		build({ main }) {
			const ring = main[0].rings[0]
			const f = frame(ring, [1, 0]) // u towards the river
			const us = ring.map((p) => f.uv(...p)[0])
			const u0 = Math.min(...us)
			const east = Math.max(...us)
			const foot = east - 22
			const m = new Model()
			const hotel = clip(ring, (x, y) => foot - f.uv(x, y)[0])
			m.prism(hotel, 0, (x, y) => 50 + (22 * (f.uv(x, y)[0] - u0)) / (foot - u0), GLASS, { glow: GLOW, roofColour: WHITE })
			// The shaft: straight on the river side, its back curving in towards the top.
			const levels = [0, 12, 26, 42, 60, 80, 100, 116]
			const shaft = levels.map((h) => {
				const t = h / 130
				const back = east - 2 - (21 - 13 * Math.pow(t, 0.75))
				const half = 5 - 1.2 * t
				return [f.at(back, -half), f.at(east - 2, -half), f.at(east - 2, half), f.at(back, half)].map((p) => [...p, h])
			})
			m.loft(shaft, WHITE, { cap: WHITE })
			// The crow's nest: a glazed box with white floors, standing out over the water.
			const box = (a, b, c, d, h0, h1, colour, o) => m.prism([f.at(a, c), f.at(b, c), f.at(b, d), f.at(a, d)], h0, h1, colour, o)
			box(east - 13, east + 9, -7, 7, 116, 119, WHITE)
			box(east - 12.5, east + 8.5, -6.5, 6.5, 119, 126, '#7f9fb0', { glow: 'rgb(255 226 170 / 0.4)' })
			box(east - 13, east + 9, -7, 7, 126, 129, WHITE)
			box(east - 9, east - 1, -3.5, 3.5, 129, 134, WHITE)
			m.beam([...f.at(east - 5, 0), 134], [...f.at(east - 5, 0), 145], 0.8, WHITE)
			const [x, y] = f.at(east - 6, 0)
			return { models: [m], label: { x, y, h: 140 } }
		},
	},
	{
		// The cable-stayed middle of Ponte Vasco da Gama: two 148 m pylons, their legs leaning in towards the top,
		// the deck 46 m over the water between them, and fans of stays down to both edges of the deck.
		name: 'Ponte Vasco da Gama',
		claims: { west: [38.786109, -9.090462], east: [38.785572, -9.085679] },
		build({ west, east }, { inside }) {
			const A = centroid(west[0].rings[0])
			const B = centroid(east[0].rings[0])
			const span = Math.hypot(B[0] - A[0], B[1] - A[1])
			const d = [(B[0] - A[0]) / span, (B[1] - A[1]) / span]
			const t = [-d[1], d[0]]
			const pt = (s, w, h) => [A[0] + d[0] * s + t[0] * w, A[1] + d[1] * s + t[1] * w, h]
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
			const m = new Model()
			const STEP = 15
			for (let s = start; s < end - 0.01; s += STEP) {
				const s1 = Math.min(end, s + STEP)
				const h0 = ramp(s)
				const h1 = ramp(s1)
				m.face([pt(s, -HALF, h0), pt(s1, -HALF, h1), pt(s1, HALF, h1), pt(s, HALF, h0)], '#a3a6a6', { out: [0, 0, 1] })
				for (const side of [-1, 1]) m.face([pt(s, side * HALF, h0 - 3), pt(s1, side * HALF, h1 - 3), pt(s1, side * HALF, h1), pt(s, side * HALF, h0)], CONCRETE, { out: [t[0] * side, t[1] * side, 0] })
				m.line([pt(s, 0, h0 + 0.05), pt(s1, 0, h1 + 0.05)], '#e6e2d6', 0.6)
			}
			// Piers under the approach and the far side span.
			for (const s of [-310, -250, -190, -130, span + 70, span + 140, span + 210, span + 280]) {
				if (s > end - 5) continue
				for (const side of [-1, 1]) m.beam(pt(s, side * 9, 0), pt(s, side * 9, ramp(s) - 3), 4, CONCRETE)
			}
			for (const [s, base] of [
				[0, west[0]],
				[span, east[0]],
			]) {
				m.prism(base.rings[0], 0, 5, CONCRETE)
				const leg = (side, h) => side * (33 - (16 * h) / 148)
				for (const side of [-1, 1]) {
					const ring = (h, a, b) => [pt(s - a, leg(side, h) - b, h), pt(s + a, leg(side, h) - b, h), pt(s + a, leg(side, h) + b, h), pt(s - a, leg(side, h) + b, h)]
					m.loft([ring(5, 4, 3), ring(148, 2.6, 2)], WHITE, { cap: WHITE })
					// Stays from the top of the leg down to its edge of the deck, in both directions.
					for (let i = 0; i < 12; i++) {
						const h = 104 + i * 3.7
						for (const dir of [-1, 1]) {
							const reach = s + dir * (32 + i * 15)
							if (reach < start || reach > end) continue
							m.line([pt(s, leg(side, h), h), pt(reach, side * HALF, ramp(reach))], '#f6f5ef', 0.3, { alpha: 0.85 })
						}
					}
				}
				for (const h of [DECK - 6, 132]) m.beam(pt(s, leg(-1, h), h), pt(s, leg(1, h), h), 4.5, WHITE)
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
			const [x, y] = pt(span / 2, 0, 0)
			return { models: [m], label: { x, y, h: DECK + 8 }, hideRoad }
		},
	},
	{
		// The arena of Expo 98 (Pavilhão Atlântico, now MEO Arena): a long zinc shell like an upturned hull, with a
		// glazed ridge, on a lower ring of foyers.
		name: 'MEO Arena',
		claims: { main: [38.768484, -9.093996] },
		build({ main }) {
			const outer = main[0].rings[0]
			const shell = (main[1] || main[0]).rings[0]
			const m = new Model()
			const BASE = 13
			m.prism(outer, 0, BASE, '#bfc6ca', { wall: '#6f8794', glow: GLOW })
			const o = centroid(shell)
			const f = frame(shell)
			const ring = resample(shell, 64, o).map((p) => f.uv(...p))
			const K = 9
			const rings = []
			for (let k = 0; k <= K; k++) {
				const a = (k / K) * (Math.PI / 2)
				const across = Math.cos(a)
				const along = 0.22 + 0.78 * Math.sqrt(across)
				rings.push(ring.map(([u, v]) => [...f.at(u * along, v * across), BASE + 27 * Math.sin(a)]))
			}
			m.loft(rings, (j, k) => (k >= K - 1 ? '#dfe9ec' : j % 4 === 0 ? '#aeb6ba' : '#c4cacd'))
			return { models: [m], label: { x: o[0], y: o[1], h: 42 } }
		},
	},
	{
		// The Oceanário: a square block on the water with a glazed middle and a tower at each corner, joined by a
		// bridge to its newer building.
		name: 'Oceanário',
		claims: { main: [38.763519, -9.093716] },
		build({ main }) {
			const rings = []
			for (const b of main) for (const r of b.rings) if (!rings.some((q) => Math.abs(area(q) - area(r)) < 5 && Math.hypot(...centroid(q).map((v, i) => v - centroid(r)[i])) < 2)) rings.push(r)
			rings.sort((a, b) => Math.abs(area(b)) - Math.abs(area(a)))
			const square = rings[0]
			const f = frame(square)
			const m = new Model()
			const rect = (u, v, hu, hv) => [f.at(u - hu, v - hv), f.at(u + hu, v - hv), f.at(u + hu, v + hv), f.at(u - hu, v + hv)]
			m.prism(square, 0, 14, '#d3d6d4', { wall: '#7ea7bd' })
			m.prism(rect(0, 0, f.L * 0.3, f.W * 0.3), 14, 24, GLASS, { roofColour: '#e9e7e1', glow: GLOW })
			for (const su of [-1, 1]) for (const sv of [-1, 1]) m.prism(rect(su * f.L * 0.4, sv * f.W * 0.4, 5, 5), 0, 31, WHITE)
			const parts = [m]
			// The other parts of the same mapped building, apart from the square: the bridge and the building beyond.
			for (const r of rings.slice(1)) {
				const [x, y] = centroid(r)
				if (contains([...square, square[0]].flat(), x, y)) continue
				const p = new Model()
				p.prism(r, 0, frame(r).W < 8 ? 7 : 12, CONCRETE)
				parts.push(p)
			}
			return { models: parts, label: { x: f.cx, y: f.cy, h: 32 } }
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
			const m = new Model()
			const DECK = 8
			m.prism(ring, 0, DECK, CONCRETE, { roofColour: '#aaa69e' })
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
			const P = (u, v, h) => [cx + u * c - v * s, cy + u * s + v * c, h]
			const BAY = 17
			const ROWS = [-29.25, -9.75, 9.75, 29.25]
			const TOP = 22
			const steel = '#eef0ee'
			for (let i = 0; i < 14; i++) {
				const u = -110.5 + i * BAY
				for (const v of ROWS) {
					m.beam(P(u, v, DECK), P(u, v, 15), 1, steel)
					for (const du of [-1, 1]) for (const dv of [-1, 1]) m.beam(P(u, v, 15), P(u + du * 7, v + dv * 8, TOP), 0.5, steel)
				}
			}
			// Each row's crown: two glass slopes meeting over the trees, cut into bays.
			const glass = { layer: 1, alpha: 0.35, shadow: false }
			for (const v of ROWS) {
				for (let i = 0; i < 14; i++) {
					const u = -119 + i * BAY
					for (const side of [-1, 1]) m.face([P(u, v + side * 9.75, TOP), P(u + BAY, v + side * 9.75, TOP), P(u + BAY, v, TOP + 2.5), P(u, v, TOP + 2.5)], '#d6e8ee', glass)
					m.line([P(u, v - 9.75, TOP), P(u, v, TOP + 2.5), P(u, v + 9.75, TOP)], steel, 0.4, { layer: 1 })
				}
				m.line([P(-119, v, TOP + 2.5), P(119, v, TOP + 2.5)], steel, 0.5, { layer: 1 })
			}
			for (const v of [-39, 39]) m.line([P(-119, v, TOP), P(119, v, TOP)], steel, 0.5, { layer: 1 })
			return { models: [m], label: { x: cx, y: cy, h: 26 } }
		},
	},
	// Torres São Gabriel and São Rafael: two glass towers of 110 m with white crowns sloping like sails, the one
	// towards the river, the other away from it.
	...[
		[[38.768357, -9.096445], 1, 'Torres São Gabriel e São Rafael'],
		[[38.767115, -9.097286], -1, null],
	].map(([point, way, name]) => ({
		name,
		claims: { main: point },
		build({ main }) {
			const ring = main[0].rings[0]
			const f = frame(ring, [1, 0])
			const m = new Model()
			m.prism(ring, 0, 94, GLASS, { roof: false, glow: GLOW })
			m.prism(ring, 94, (x, y) => 99 + 11 * (0.5 + (way * f.uv(x, y)[0]) / f.L), WHITE)
			return { models: [m], label: name && { x: f.cx, y: f.cy, h: 112 } }
		},
	})),
	{
		// Estádio José Alvalade: a bowl in a skin of green, yellow, white and blue tiles under a white roof, with a
		// tower at each corner.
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
			const m = new Model()
			const TILES = ['#2f8f5b', '#f0c330', '#2f8f5b', '#f4f3ee', '#3c7cc4', '#2f8f5b', '#e2d44a', '#f4f3ee']
			m.loft([at(outer, 0), at(outer, 30)], (j) => TILES[(j * 3 + (j >> 2)) % TILES.length])
			m.loft([at(outer, 30), at(eave, 32)], '#eceeec', { out: [0, 0, 1] })
			m.loft([at(eave, 32), at(eave, 26)], '#d5d8d6', { twoSided: true })
			m.loft([at(pitch, 1), at(eave, 26)], (j) => (j % 6 === 0 ? '#e4c23c' : '#3d8f5c'), { twoSided: true })
			m.face(at(pitch, 0.3), '#62a952', { out: [0, 0, 1] })
			const f = frame(b.rings[0])
			for (const su of [-1, 1]) {
				for (const sv of [-1, 1]) {
					const [x, y] = f.at(su * f.L * 0.36, sv * f.W * 0.36)
					const sq = [f.at(-7, -7), f.at(7, -7), f.at(7, 7), f.at(-7, 7)].map((p) => [p[0] - f.cx + x, p[1] - f.cy + y])
					m.prism(sq, 0, 37, '#2f8f5b')
					m.prism(sq, 37, 42, WHITE)
				}
			}
			return { models: [m], label: { x: o[0], y: o[1], h: 44 } }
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
			const m = new Model()
			m.loft([at(outer, 0), at(outer, 30)], (j) => (j % 3 === 0 ? '#b9c0c6' : '#d3d8dc'), { glow: GLOW })
			m.loft([at(outer, 30), at(eave, ROOF)], '#eef0f0', { out: [0, 0, 1] })
			m.loft([at(eave, ROOF), at(eave, 27)], '#d6d9db', { twoSided: true })
			m.loft([at(pitch, 1), at(eave, 27)], (j) => (j % 9 === 0 ? '#9e1b25' : '#c8202e'), { twoSided: true })
			m.face(at(pitch, 0.3), '#62a952', { out: [0, 0, 1] })
			// The arches: one over each side, leaning in from the corners, with hangers down to the roof.
			const f = frame(b.rings[0])
			const RED = '#d22630'
			const PEAK = 62
			const arch = (from, to) => {
				const alongU = from[1] === to[1]
				const pts = []
				for (let i = 0; i <= 16; i++) {
					const t = i / 16
					// Halfway along, the arch stands over the roof, 15% in from the line between its feet.
					const inward = 1 - 0.15 * Math.sin(Math.PI * t)
					const u = from[0] + (to[0] - from[0]) * t
					const v = from[1] + (to[1] - from[1]) * t
					const [x, y] = alongU ? f.at(u, v * inward) : f.at(u * inward, v)
					pts.push([x, y, 4 * PEAK * t * (1 - t)])
				}
				for (let i = 0; i < 16; i++) m.beam(pts[i], pts[i + 1], 2.6, RED)
				for (let i = 2; i <= 14; i += 2) if (pts[i][2] > ROOF + 4) m.line([pts[i], [pts[i][0], pts[i][1], ROOF]], '#8c9196', 0.3)
			}
			const cu = f.L * 0.47
			const cv = f.W * 0.47
			arch([-cu, -cv], [cu, -cv])
			arch([-cu, cv], [cu, cv])
			arch([-cu, -cv], [-cu, cv])
			arch([cu, -cv], [cu, cv])
			return { models: [m], label: { x: o[0], y: o[1], h: PEAK + 4 } }
		},
	},
	{
		// Campo Pequeno: the round red-brick bullring of 1892 in the Moorish revival style, crenellated, with four
		// octagonal towers under onion domes and a light roof over the ring.
		name: 'Campo Pequeno',
		claims: { main: [38.742576, -9.145239], t1: [38.742513, -9.145676], t2: [38.742198, -9.145089], t3: [38.742973, -9.145273], t4: [38.742657, -9.144687] },
		build({ main, t1, t2, t3, t4 }) {
			const b = main[0]
			if (b.rings.length < 2) return null
			const o = centroid(b.rings[0])
			const N = 64
			const outer = resample(b.rings[0], N, o)
			const inner = resample(b.rings[1], N, o)
			const BRICK = '#c4613f'
			const TRIM = '#e2b48c'
			const WALL = 15
			const m = new Model()
			m.loft([at(outer, 0), at(outer, WALL)], BRICK)
			m.loft([at(outer, WALL), at(outer, WALL + 1.5)], TRIM)
			m.loft([at(outer, WALL + 1.5), at(inner, WALL + 1.5)], '#b86b4c', { out: [0, 0, 1] })
			m.loft([at(inner, WALL + 1.5), at(inner, 0)], '#e0bf9c', { twoSided: true })
			// The roof over the ring, a shallow dome.
			const roof = []
			for (let k = 0; k <= 5; k++) {
				const a = (k / 5) * (Math.PI / 2)
				roof.push(at(between(inner, inner.map(() => o), 1 - Math.cos(a)), WALL + 1.5 + 5 * Math.sin(a)))
			}
			m.loft(roof, '#e6e3dc', { cap: '#e6e3dc' })
			// Battlements along the top of the wall.
			for (let j = 0; j < N; j += 2) {
				const p = outer[j]
				const q = outer[(j + 1) % N]
				const ux = q[0] - p[0]
				const uy = q[1] - p[1]
				const l = Math.hypot(ux, uy)
				const [ex, ey] = [ux / l, uy / l]
				const [nx, ny] = [o[0] - p[0], o[1] - p[1]].map((v) => v / Math.hypot(o[0] - p[0], o[1] - p[1]))
				const c = [p[0] + ex * 1.2 + nx * 0.6, p[1] + ey * 1.2 + ny * 0.6]
				const sq = [
					[c[0] - ex * 0.8 - nx * 0.5, c[1] - ey * 0.8 - ny * 0.5],
					[c[0] + ex * 0.8 - nx * 0.5, c[1] + ey * 0.8 - ny * 0.5],
					[c[0] + ex * 0.8 + nx * 0.5, c[1] + ey * 0.8 + ny * 0.5],
					[c[0] - ex * 0.8 + nx * 0.5, c[1] - ey * 0.8 + ny * 0.5],
				]
				m.prism(sq, WALL + 1.5, WALL + 3, TRIM)
			}
			// The towers, on the footprints mapped for them.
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
			for (const tower of [t1, t2, t3, t4]) {
				const r = tower.at(-1).rings[0]
				const tf = frame(r)
				const R = Math.min(tf.L, tf.W) / 2
				const turn = Math.atan2(tf.s, tf.c) + Math.PI / 8
				// Below the top of the wall a tower is part of the ring, which the wall's outline already follows. Above
				// it, the tower is painted after the ring: sorted with it face by face, the roof over the ring would
				// cover the tower behind it.
				const top = { layer: 1 }
				m.prism(polygon(8, R, tf.cx, tf.cy, turn), WALL, 22, BRICK, top)
				m.prism(polygon(8, R + 0.6, tf.cx, tf.cy, turn), 22, 23.2, TRIM, top)
				const ring = polygon(16, 1, 0, 0)
				m.loft(DOME.map(([k, h]) => ring.map(([x, y]) => [tf.cx + x * k * R, tf.cy + y * k * R, 23.2 + h])), '#566561', { ...top, cap: '#566561' })
				m.line([[tf.cx, tf.cy, 32.6], [tf.cx, tf.cy, 35.5]], '#3f4a47', 0.35, top)
			}
			return { models: [m], label: { x: o[0], y: o[1], h: 24 } }
		},
	},
]

// Takes the landmarks' buildings out of the map (and the roads they hide), adds their labels, and returns the
// prepared models. `inside(x, y)` says whether a point is on the map.
export function placeLandmarks(map, inside) {
	const toMap = ([lat, lon]) => [(lon - map.origin.lon) * map.metres.lon, -(lat - map.origin.lat) * map.metres.lat]
	const found = (x, y) => {
		const hits = []
		map.buildings.forEach((b, i) => {
			if (contains(b[1], x, y)) hits.push(i)
		})
		return hits.sort((a, b) => Math.abs(area(pairs(map.buildings[b][1]))) - Math.abs(area(pairs(map.buildings[a][1]))))
	}
	const models = []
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
		for (const m of out.models) models.push(compile(m))
		if (out.label) map.labels.push({ ...out.label, text: lm.name, kind: 'landmark' })
		if (out.hideRoad) hides.push(out.hideRoad)
	}
	map.buildings = map.buildings.filter((_, i) => !gone.has(i))
	if (hides.length) {
		map.roads = map.roads.map((cls, k) => {
			const keep = cls.map((r) => !hides.some((h) => h(r)))
			// The cars' three numbers for each road go with it.
			if (map.roadInfo?.[k]) map.roadInfo[k] = map.roadInfo[k].filter((_, i) => keep[Math.floor(i / 3)])
			return cls.filter((_, i) => keep[i])
		})
	}
	return models
}
