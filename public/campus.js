// The hospital and the schools: Hospital de Santa Maria, the Cidade Universitária with its faculties and the other
// universities round it, Instituto Superior Técnico and ISEL.
//
// Each is many buildings, and few of them are known by their shape. So they are landmarks of another kind (see
// landmarks.js): every building keeps the footprint the map has for it and is dressed by rule, in the stone, render
// or glass of the real one and at its real height, which the map seldom knows. The few with a shape people know get
// parts made by hand on top of that: the two towers of the Técnico, the middle of the hospital's front, the Torre
// do Tombo, the Aula Magna and the book tower of the Biblioteca Nacional.
import { isoU } from './iso.js'
import { Art, frame, box, inset, within, spans, across, chance, shade, farFirst, range } from './art.js'

const LIT = 'rgb(255 214 150 / 0.22)' // lit glass at night
const PANE = '#7a8690' // a window in a pale wall
const GLASS = '#86a3b1'

// ---------------------------------------------------------------- how a building is dressed

// Each of these gives the height of the roof in metres, and `o` changes the rest.
//
// Pale stone or render with a window in every bay of every floor: the buildings of the 1930s to the 1960s.
const stone = (top, o = {}) => ({ top, wall: '#ebe6d9', roof: '#e7e2d6', edge: '#f8f5ee', storey: 3.7, plinth: { to: 1.2, colour: '#d2ccbd' }, windows: { every: 3.4, width: 1.1, tall: 1.8, colour: PANE }, ...o })
// A band of glass along every floor, between bands of wall: the buildings from the 1970s on.
const banded = (top, wall, o = {}) => ({ top, wall, roof: '#e5e3dc', edge: '#f8f7f2', storey: 3.5, ribbon: { tall: 1.5, colour: GLASS, bay: 7 }, ...o })
// A wall of glass in a grid of mullions.
const glazed = (top, glass, o = {}) => ({ top, wall: glass, lit: true, roof: '#d5d7d6', edge: '#eef0ef', storey: 3.6, grid: { colour: '#c9d6dc', bay: 3 }, house: '#dcdad3', ...o })
// A low hall, canteen or workshop: plain walls under a strip of glass, and a bare roof.
const hall = (top, wall, o = {}) => ({ top, wall, roof: '#cfd2d1', edge: '#eceeed', clerestory: { tall: 1.2, colour: GLASS }, plant: 0, houses: false, ...o })

// What is on the walls of a building dressed as `s`, from `from` metres up to `to`: what Art.wall takes.
function facade(s, from, to) {
	const o = { bands: [], rows: [], posts: [] }
	if (s.lit) o.glow = s.lit === true ? LIT : s.lit
	const storey = s.storey || 3.5
	const crown = s.crown ? s.crown.tall : 0
	let foot = from
	if (s.plinth && from === 0) {
		foot = s.plinth.to
		o.bands.push({ from: 0, to: foot, colour: s.plinth.colour, ...(s.plinth.glass ? { glow: LIT } : {}) })
		if (s.plinth.piers) o.posts.push({ from: 0, to: foot, every: s.plinth.piers, colour: shade(s.wall, 0.88), width: 0.7 })
	}
	if (s.windows) {
		// One row of windows for each floor that fits under the roof.
		const sills = range(foot + 1, to - crown - s.windows.tall - 0.5, storey)
		if (sills.length) o.posts.push({ at: sills, ...s.windows })
	}
	if (s.ribbon) {
		const sills = range(foot + 1, to - crown - s.ribbon.tall - 0.4, storey)
		for (const h of sills) o.bands.push({ from: h, to: h + s.ribbon.tall, colour: s.ribbon.colour, glow: LIT })
		// The piers that cut the bands into bays.
		if (s.ribbon.bay && sills.length) o.posts.push({ at: sills, tall: s.ribbon.tall, every: s.ribbon.bay, colour: shade(s.wall, 0.88), width: 0.5 })
	}
	if (s.grid) {
		o.rows.push({ at: range(foot + storey, to - crown - 0.5, storey), colour: s.grid.colour, width: 0.3, alpha: 0.8 })
		o.posts.push({ from: foot, to: to - crown, every: s.grid.bay, colour: s.grid.colour, width: 0.22, alpha: 0.7 })
		if (s.grid.fins) o.posts.push({ from: foot, to: to - crown, every: s.grid.fins, colour: s.grid.fin, width: 0.9 })
	}
	if (s.clerestory) o.bands.push({ from: to - crown - 0.6 - s.clerestory.tall, to: to - crown - 0.6, colour: s.clerestory.colour, glow: LIT })
	if (s.joints) o.posts.push({ from: foot, to: to - crown, every: s.joints, colour: shade(s.wall, 0.9), width: 0.25 })
	if (s.crown) o.bands.push({ from: to - crown, to, colour: s.crown.colour })
	return o
}

// What stands on a flat roof, set out along the building's own lines: the houses over the lifts and stairs, and
// plant in low grey casings, each where a number made from its place says. `s.plant` is how much of the roof
// carries plant; `s.houses` false leaves the houses out.
function rooftop(a, f, rings, s) {
	const share = s.plant ?? 0.4
	if (!share && s.houses === false) return
	const on = (x, y) => within(rings[0], x, y) && !rings.slice(1).some((r) => within(r, x, y))
	// Whether something `hu` by `hv` metres each way from (u, v), and a walk round it, is on the roof.
	const SPOTS = [[0, 0], [-1, -1], [1, -1], [1, 1], [-1, 1], [0, -1], [0, 1], [-1, 0], [1, 0]]
	const fits = (u, v, hu, hv) => SPOTS.every(([p, q]) => on(...f.at(u + p * (hu + 1.6), v + q * (hv + 1.6))))
	const seed = Math.round(Math.abs(f.cx) + Math.abs(f.cy))
	const houses = []
	const plant = []
	let i = 0
	for (const u of range(-f.L / 2 + 6, f.L / 2 - 6, 12)) {
		i++
		let j = 0
		for (const [v0, v1] of spans(f, rings, u)) {
			j++
			if (v1 - v0 < 9) continue
			const v = (v0 + v1) / 2
			const c = chance(seed + i, j)
			if (s.houses !== false && c > 0.8 && fits(u, v, 3.4, 2.4)) houses.push(box(f, u - 3.4, u + 3.4, v - 2.4, v + 2.4))
			else if (c < share && fits(u, v, 2.6, 1.5)) plant.push(box(f, u - 2.6, u + 2.6, v - 1.5, v + 1.5))
		}
	}
	a.shadowOn(plant, s.top, 1.8)
	a.shadowOn(houses, s.top, 3)
	a.blocks(plant, s.top, s.top + 1.8, '#c3c6c5', { roof: '#d8dad8' })
	for (const r of farFirst(houses, (r) => r[0])) a.block(r, s.top, s.top + 3, s.house || s.wall, { roof: s.roof })
}

// A part that stands on the roof of a building dressed as `s`, or rises above the rest of it: a block on `ring`
// from the roof up to `top`, dressed the same way unless `o` changes it.
function raised(a, ring, s, top, o = {}) {
	const style = { ...s, ...o }
	a.block(ring, s.top, top, style.wall, { roof: style.roof, edge: style.edge, ...facade(style, s.top, top) })
}

// One building of the map (`b`: its rings and the height the map has) as a drawing, dressed as `s` says. `s.more`
// adds the parts made by hand, and `s.towards` turns the building's frame for them.
function dress(b, s) {
	const rings = b.rings
	const f = frame(rings[0], s.towards)
	const a = new Art(f.cx, f.cy)
	a.outline(rings[0])
	a.block(rings, 0, s.top, s.wall, { roof: s.roof, edge: s.edge, ...(s.yard ? { floor: s.yard } : {}), ...facade(s, 0, s.top) })
	// The inner edge of the parapet round the roof, and round the patios.
	const parapet = [inset(rings[0], 1.1), ...rings.slice(1).map((r) => inset(r, -1.1))]
	a.line(parapet.map((r) => [...r, r[0]].map((p) => a.at(...p, s.top))), shade(s.roof, 0.9), 0.25)
	rooftop(a, f, rings, s)
	if (s.more) s.more(a, b, f, s)
	return a
}

// A landmark of several buildings. `parts` lists them as [latitude, longitude, how it is dressed], the main one
// first: that one must be on the map and carries the name, and the others are drawn where the map has them.
function school(name, parts) {
	const claims = {}
	const extras = {}
	parts.forEach(([lat, lon], i) => ((i ? extras : claims)['b' + i] = [lat, lon]))
	return {
		name,
		claims,
		extras,
		build(found) {
			const drawings = []
			parts.forEach(([, , s], i) => {
				// A building mapped twice is drawn once.
				const b = found['b' + i][0]
				if (b) drawings.push(dress(b, s))
			})
			const main = parts[0][2]
			const f = frame(found.b0[0].rings[0])
			return { drawings, label: { x: f.cx, y: f.cy, h: (main.peak || main.top) + 6 } }
		},
	}
}

// ---------------------------------------------------------------- the parts made by hand

// The hospital's front: the middle of the block stands higher than the rest, and so does the porch that stands
// forward of it, with the entrance in tall openings between its piers. The frame's u runs east and v south.
function hospitalFront(a, b, f, s) {
	const ring = b.rings[0]
	const block = across(f, ring, 16)
	const porch = across(f, ring, 0)
	if (!block || !porch || porch[1] < block[1] + 4) return
	// How far the porch reaches either side of the middle.
	let half = 2
	while (half < 15 && across(f, ring, half + 1)?.[1] > block[1] + 4 && across(f, ring, -half - 1)?.[1] > block[1] + 4) half++
	const top = s.top + 7
	const o = { crown: { tall: 1.4, colour: '#f3efe4' } }
	raised(a, box(f, -22, 22, block[0] + 0.5, block[1]), s, top, o)
	raised(a, box(f, -half, half, block[1], porch[1]), s, top, o)
	const doors = range(-half + 2.2, half - 2.1, (2 * half - 4.4) / 3)
	a.line(doors.map((u) => [a.at(...f.at(u, porch[1]), 1), a.at(...f.at(u, porch[1]), 10)]), '#56626c', 1.9)
}

// A tower of the Técnico: eleven floors of dark glass between white fins, on a pale base among the old pavilions,
// under a white rim and the plant room set back on the roof.
const TOWER = 44
const tower = glazed(TOWER, '#39425f', {
	storey: 3.5,
	plinth: { to: 5, colour: '#e7e4d8', piers: 4 },
	grid: { colour: '#9aa7c4', bay: 2.5, fins: 7.5, fin: '#eef0ec' },
	crown: { tall: 1.8, colour: '#eef0ec' },
	roof: '#cfd2d3',
	plant: 0,
	houses: false,
	peak: TOWER + 5,
	more(a, b, f, s) {
		const room = box(f, -f.L / 2 + 5, f.L / 2 - 5, -f.W / 2 + 5, f.W / 2 - 5)
		a.shadowOn([room], s.top, 4)
		a.block(room, s.top, s.top + 4.5, '#d9dcdc', { roof: '#e6e8e7', edge: '#f4f5f4', posts: { from: s.top + 0.8, to: s.top + 3.6, every: 2.2, colour: '#aeb5b8', width: 0.3 } })
	},
})

// The Pavilhão Central of the Técnico: the body with the entrance stands forward of the east front and above it,
// with tall windows between its piers. The frame's u runs south, so the east front is where v is least.
function centralFront(a, b, f, s) {
	const east = -f.W / 2
	const body = box(f, -17, 17, east + 0.5, east + 15)
	if (!body.every((p) => within(b.rings[0], ...p))) return
	raised(a, body, s, s.top + 4.5, { windows: null })
	// The front is seen from the side, and its windows are as much narrower as it is shorter.
	const seen = Math.abs(isoU(f.c, f.s))
	a.line(range(-12.6, 12.6, 4.2).map((u) => [a.at(...f.at(u, east), 3), a.at(...f.at(u, east), s.top + 2.5)]), '#5f6b74', Math.max(0.3, 1.7 * seen))
}

// The Torre do Tombo: two great blocks of archive, blind but for the joints of their panels and a dark frieze under
// the rim, with the lower body of reading rooms and offices between them.
function tombo(a, b, f, s) {
	const blind = { windows: null, joints: 8, crown: { tall: 2.2, colour: '#bfb7a6' }, edge: '#f4f0e6' }
	const w = f.W / 2 - 3
	const u = [-f.L / 2 + 26, f.L / 2 - 7]
	const parts = [
		[box(f, ...u, -w, -w * 0.45), s.top + 12, blind],
		[box(f, ...u, w * 0.45, w), s.top + 12, blind],
		[box(f, u[0] + 14, u[1] - 22, -w * 0.4, w * 0.4), s.top + 4, {}],
	].filter(([r]) => r.every((p) => within(b.rings[0], ...p)))
	for (const [r, top, o] of farFirst(parts, ([r]) => r[0])) raised(a, r, s, top, o)
}

// The Aula Magna: a great hall widening from its stage, blind walls of pale stone, and the stage's tower above the
// roof.
function aulaMagna(a, b, f, s) {
	const fly = box(f, -8, 8, -7, 7)
	if (fly.every((p) => within(b.rings[0], ...p))) raised(a, fly, s, s.top + 5, { crown: null })
}

// The Biblioteca Nacional: low wings of reading rooms round the book tower, a tall slab with a small window to
// every bay.
function bookTower(a, b, f, s) {
	for (const u of [0, -12, 12, -24, 24]) {
		const r = box(f, u - 26, u + 26, -9, 9)
		if (!r.every((p) => within(b.rings[0], ...p))) continue
		raised(a, r, s, 40, { storey: 2.9, windows: { every: 2.6, width: 0.8, tall: 1.1, colour: PANE }, crown: { tall: 1.5, colour: '#f4f1e3' } })
		return
	}
}

// ---------------------------------------------------------------- the buildings

const HOSPITAL = '#e8dfcc'
// The wards are lit all night, more faintly than glass.
const ward = (top, o = {}) => stone(top, { wall: HOSPITAL, roof: '#e2dbca', storey: 3.6, lit: 'rgb(255 214 150 / 0.12)', ...o })
const annexe = (top) => stone(top, { wall: '#e9e2d2', roof: '#e2dbca', storey: 3.4, plant: 0.25, houses: false })
const LIOZ = '#f0ede4' // the white limestone of the Cidade Universitária
const lioz = (top, o = {}) => stone(top, { wall: LIOZ, roof: '#e6e3da', storey: 4, ...o })
const CREAM = '#e6dfc3' // the render of the Técnico's pavilions
const pavilion = (top, o = {}) => stone(top, { wall: CREAM, roof: '#e0dbca', plinth: { to: 1.4, colour: '#cbc4ab' }, storey: 4, ...o })
const CONCRETE = '#dcd8ce'

export const CAMPUSES = [
	// Hospital de Santa Maria (1953): two long blocks of wards joined by four wings like a ladder, in pale stone,
	// with lower buildings in the yards between them and round them.
	school('Hospital de Santa Maria', [
		[38.747676, -9.160661, ward(35, { towards: [1, 0], peak: 43, more: hospitalFront })],
		[38.748235, -9.160537, ward(35)],
		[38.747853, -9.161613, ward(33)],
		[38.748062, -9.161263, ward(33)],
		[38.747844, -9.160661, ward(33)],
		[38.747979, -9.160045, ward(33)],
		[38.748548, -9.16181, ward(35)],
		[38.748255, -9.161665, ward(35)],
		[38.7485, -9.159446, ward(35)],
		[38.74829, -9.159125, ward(35)],
		[38.747948, -9.161441, annexe(8)],
		[38.747989, -9.1609, annexe(8)],
		[38.748142, -9.160305, annexe(8)],
		[38.747957, -9.159611, annexe(7)],
		[38.748362, -9.160014, annexe(7)],
		[38.748517, -9.160631, annexe(11)],
		[38.748394, -9.161225, annexe(13)],
		[38.748382, -9.16146, annexe(8)],
		[38.748372, -9.16091, annexe(8)],
		[38.748292, -9.162126, annexe(7)],
		[38.747424, -9.159423, annexe(11)],
		[38.747703, -9.15913, annexe(8)],
		[38.747474, -9.161907, annexe(11)],
		[38.747285, -9.161869, annexe(8)],
		[38.748471, -9.158992, annexe(8)],
		[38.748697, -9.158958, annexe(8)],
		[38.747989, -9.158934, annexe(8)],
		[38.747431, -9.159092, annexe(8)],
		[38.74729, -9.159817, annexe(8)],
		[38.747091, -9.159645, annexe(8)],
		[38.747876, -9.162399, annexe(9)],
	]),
	// The newer building of the Faculdade de Medicina, south of the hospital: white, with long bands of glass.
	school('Faculdade de Medicina', [
		[38.746628, -9.16123, banded(16, '#f1f0eb')],
		[38.746428, -9.161393, banded(21, '#f1f0eb')],
		[38.746513, -9.160999, banded(19, '#f1f0eb')],
		[38.74616, -9.161054, banded(12, '#e9e6dd')],
		[38.746859, -9.160832, annexe(9)],
		[38.746797, -9.161682, annexe(8)],
	]),
	// The Cidade Universitária of the 1950s and 1960s: the Reitoria at the head of the Alameda, between Letras and
	// Direito, all three in white limestone round their patios.
	school('Reitoria', [[38.752918, -9.158027, lioz(18, { storey: 4.4, yard: '#cfd5c0' })]]),
	school('Aula Magna', [[38.752673, -9.158493, lioz(21, { windows: null, joints: 5, crown: { tall: 1.6, colour: '#dedacd' }, plant: 0, houses: false, peak: 26, more: aulaMagna })]]),
	school('Faculdade de Letras', [
		[38.754028, -9.158031, lioz(17, { yard: '#cfd5c0' })],
		[38.75417, -9.159199, lioz(13, { yard: '#cfd5c0' })],
		[38.754829, -9.157975, banded(12, '#ecebe5')],
		[38.754474, -9.158643, lioz(9, { houses: false })],
	]),
	school('Faculdade de Direito', [
		[38.751637, -9.156445, lioz(17, { yard: '#cfd5c0' })],
		[38.751233, -9.155994, banded(13, '#efeeea')],
		[38.751121, -9.155825, banded(9, '#efeeea', { houses: false })],
	]),
	school('Torre do Tombo', [[38.754438, -9.156333, stone(15, { wall: '#e4ddcc', roof: '#ddd7c7', storey: 3.8, peak: 27, towards: [0, 1], more: tombo })]]),
	school('Faculdade de Psicologia', [[38.752479, -9.155357, banded(15, '#ead9c9')]]),
	school('Cantina Velha', [[38.751414, -9.159987, lioz(9, { storey: 4.2, windows: { every: 4.2, width: 2.4, tall: 2.4, colour: PANE }, houses: false })]]),
	school('Faculdade de Farmácia', [
		[38.749792, -9.156609, stone(14, { wall: '#ebe7dc' })],
		[38.750476, -9.156896, stone(8, { houses: false })],
		[38.749054, -9.15684, stone(8, { houses: false })],
		[38.747815, -9.154489, stone(9, { houses: false })],
		[38.748058, -9.154958, stone(8, { houses: false })],
	]),
	// Its name stands higher than its roof asks, clear of its neighbour's.
	school('Faculdade de Medicina Dentária', [[38.750035, -9.155364, banded(14, '#ece8df', { peak: 26 })]]),
	// The Faculdade de Ciências at Campo Grande: eight buildings, C1 to C8, from the grey slabs of the 1980s to the
	// white C8.
	school('Faculdade de Ciências', [
		[38.757274, -9.157139, banded(20, '#eef0ee', { ribbon: { tall: 1.7, colour: '#5f8198', bay: 7 } })],
		[38.755783, -9.157912, banded(17, '#e4dfd3', { yard: '#cfd5c0' })],
		[38.756643, -9.156205, banded(19, CONCRETE)],
		[38.755882, -9.156125, banded(19, '#d9d4c6')],
		[38.756386, -9.155692, glazed(13, '#6f9bb8')],
		[38.756209, -9.156348, banded(12, '#e6e3da')],
		[38.75608, -9.15699, banded(15, '#ead9b0')],
		[38.755756, -9.155032, banded(10, '#e8e6df')],
		[38.757374, -9.157965, banded(9, '#eceae4')],
	]),
	school('IGOT', [[38.74942, -9.155137, banded(11, '#b9b8a0')]]),
	school('ICS', [[38.749532, -9.152532, banded(20, '#ddd8bc')]]),
	// ISCTE: the long block of the 1970s, and the newer buildings round their patios.
	school('ISCTE', [
		[38.749285, -9.153549, banded(21, '#ddd8bc')],
		[38.74884, -9.154544, banded(11, '#e7eaea', { yard: '#d9d6cc', ribbon: { tall: 1.6, colour: '#6f8f9f', bay: 7 } })],
		[38.748319, -9.153719, banded(11, '#efe9e2', { yard: '#d9d6cc' })],
		[38.74865, -9.153105, banded(14, '#f1f0ec')],
		[38.747987, -9.152826, banded(15, '#ecebe6')],
		[38.747809, -9.153703, hall(4.5, '#ecebe6')],
	]),
	school('Biblioteca Nacional', [[38.751304, -9.152822, stone(12, { wall: '#ecebd0', roof: '#e3e0cf', peak: 40, more: bookTower })]]),
	school('Universidade Católica', [
		[38.748816, -9.164977, banded(16, '#e2d9c8')],
		[38.74873, -9.166167, banded(11, '#e2d9c8')],
		[38.749648, -9.166947, banded(14, '#e6e0d4')],
	]),
	// Instituto Superior Técnico (1930s): the Pavilhão Central at the head of the Alameda, the pavilions of the
	// first campus in cream render either side of it, and the two towers of glass that were built among them.
	school('Instituto Superior Técnico', [
		[38.736599, -9.139336, stone(15, { wall: '#dfe3d6', roof: '#dcdfd3', storey: 4.4, yard: '#cfd5c0', towards: [0, 1], peak: 46, more: centralFront })],
		[38.737661, -9.13862, tower],
		[38.735899, -9.138447, tower],
		[38.73736, -9.138501, pavilion(12)],
		[38.737806, -9.138544, pavilion(12)],
		[38.736229, -9.138388, pavilion(12)],
		[38.735781, -9.138345, pavilion(12)],
		[38.737551, -9.140242, banded(25, '#eef0ea', { ribbon: { tall: 1.9, colour: '#7fae93', bay: 6 } })],
		[38.73548, -9.139766, pavilion(12)],
		[38.735584, -9.140244, pavilion(12)],
		[38.735797, -9.140111, banded(14, '#dfe5dc')],
		[38.735672, -9.139965, pavilion(8, { houses: false })],
		[38.737461, -9.137432, pavilion(10)],
		[38.737627, -9.137558, banded(10, '#e9e6da')],
		[38.737369, -9.137868, banded(9, '#e9e6da')],
		[38.737542, -9.137875, pavilion(8, { houses: false })],
		[38.737905, -9.137773, pavilion(8, { houses: false })],
		[38.737444, -9.137008, pavilion(8, { houses: false })],
		[38.736133, -9.13718, pavilion(8, { houses: false })],
		[38.736395, -9.136921, hall(7, CREAM)],
		[38.7359, -9.137385, hall(8, CREAM)],
		[38.735749, -9.137671, pavilion(8, { houses: false })],
		[38.736465, -9.137841, pavilion(7, { houses: false })],
		[38.736362, -9.139967, pavilion(8, { houses: false, windows: null, joints: 4 })],
		[38.735528, -9.139234, hall(4, CREAM)],
		[38.737863, -9.139458, hall(4, CREAM)],
	]),
	// ISEL, in Chelas: blocks of the 1970s and 1980s in concrete, each floor a band of windows, round two patios.
	school('ISEL', [
		[38.756611, -9.117157, banded(13, CONCRETE, { yard: '#cfd5c0' })],
		[38.755713, -9.116385, banded(14, CONCRETE, { yard: '#cfd5c0' })],
		[38.755889, -9.117357, banded(11, '#e2ded3')],
		[38.756312, -9.116445, banded(10, CONCRETE)],
		[38.756539, -9.115767, banded(10, '#e2ded3')],
		[38.756162, -9.115402, banded(10, CONCRETE)],
		[38.755628, -9.115615, banded(11, '#e8e2d6')],
		[38.75556, -9.115213, hall(6, '#e2ded3')],
		[38.755646, -9.114607, banded(8, '#e2ded3', { houses: false })],
		[38.75634, -9.117772, hall(7, CONCRETE)],
		[38.755556, -9.117657, hall(7, '#e2ded3')],
		[38.756235, -9.11682, hall(6, '#e8e2d6')],
		[38.755706, -9.115145, hall(6, '#e2ded3')],
	]),
]
