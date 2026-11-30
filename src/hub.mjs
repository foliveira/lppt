// The one place that talks to the upstream services. However many browsers are watching, a Hub asks adsb.fi once
// every two seconds and the weather service once every five minutes, and hands each answer to every subscriber.
// Where the Metro's key is set, it also asks the Metro for its waiting times every fifteen seconds.
// Where HERE's key is set, it asks HERE how the road traffic is moving every fifteen minutes.
// With nobody watching it asks for nothing. The Node server holds one Hub in memory; on Cloudflare one Durable
// Object holds the only Hub for the whole world (see worker.mjs).
import { TTL, loadAircraft, loadWeather, loadFlight } from './upstream.mjs'

export class Hub {
	subscribers = new Set()
	aircraft = { value: null, at: 0, pending: null }
	weather = { value: null, at: 0, pending: null }
	metro = { value: null, at: 0, pending: null }
	metroNotBefore = 0
	traffic = { value: null, at: 0, pending: null }
	// When HERE was last asked, and how many times on that day (UTC). HERE charges by the request.
	trafficAsks = { asked: 0, day: '', count: 0 }
	flights = new Map()
	timer = null

	// Whether anyone wants aircraft right now, when that began, and when a snapshot was last pushed in.
	demand = false
	demandSince = 0
	pollersUntil = 0
	pushedAt = 0

	// `onDemand(wanted)` is called when the first watcher arrives and when the last one leaves.
	// `feederPresent()` says whether something is connected that pushes snapshots in (see push below).
	// `loadMetro()` asks the Metro for its waiting times (metroLoader in upstream.mjs); without it there is no Metro.
	// `loadTraffic()` asks HERE for the road traffic (trafficLoader in upstream.mjs); without it the cars go by the
	// clock alone. `keepTraffic(state)` is called before each request to HERE with { asked, day, count }, and again
	// with the answer's { value, at } added when it comes, for a host that can put them away and hand them back
	// through restoreTraffic after a restart. If it throws before a request, the request is not made.
	constructor({ onDemand = () => {}, feederPresent = () => false, loadMetro = null, loadTraffic = null, keepTraffic = () => {} } = {}) {
		this.onDemand = onDemand
		this.feederPresent = feederPresent
		this.loadMetro = loadMetro
		this.loadTraffic = loadTraffic
		this.keepTraffic = keepTraffic
	}

	// What keepTraffic was last given. On Cloudflare the object that holds the Hub leaves memory soon after the last
	// watcher does; without this, every visitor to an empty site would cost a request to HERE.
	restoreTraffic({ value, at, asked, day, count } = {}) {
		if (value && typeof at === 'number' && at > this.traffic.at) this.traffic = { value, at, pending: null }
		if (typeof asked === 'number' && asked > this.trafficAsks.asked) this.trafficAsks = { asked, day: typeof day === 'string' ? day : '', count: +count || 0 }
	}

	#checkDemand() {
		const wanted = this.subscribers.size > 0 || Date.now() < this.pollersUntil
		if (wanted === this.demand) return
		this.demand = wanted
		this.demandSince = Date.now()
		this.onDemand(wanted)
	}

	// A snapshot fetched somewhere else and handed in (the feeder, through the Worker). It goes out to every
	// subscriber at once, and while such snapshots keep coming the Hub does not ask the aircraft feeds itself.
	push(value) {
		this.aircraft.value = value
		this.aircraft.at = this.pushedAt = Date.now()
		this.#broadcast('aircraft', value)
	}

	// True while pushed snapshots are arriving, or a feeder is connected and has only just been asked to start.
	#fed() {
		return Date.now() - this.pushedAt < 8000 || (this.feederPresent() && Date.now() - this.demandSince < 8000)
	}

	// `send(event, value)` is called with 'aircraft' every two seconds, with 'weather' when it is refreshed, and
	// with 'metro' every fifteen seconds where there is a Metro, and with 'traffic' every fifteen minutes where
	// there is a key for HERE.
	// Returns the function that ends the subscription.
	subscribe(send) {
		this.subscribers.add(send)
		// A newcomer gets what is already known at once, instead of waiting for the next round.
		if (this.weather.value) send('weather', this.weather.value)
		if (this.aircraft.value && Date.now() - this.aircraft.at < 5000) send('aircraft', this.aircraft.value)
		// The Metro's times count down from when they were asked for, so an answer kept for some seconds says how many.
		if (this.metro.value && Date.now() - this.metro.at < 2 * TTL.metro * 1000) send('metro', { ...this.metro.value, late: Date.now() - this.metro.at })
		if (this.traffic.value && Date.now() - this.traffic.at < 2 * TTL.traffic * 1000) send('traffic', this.traffic.value)
		this.#checkDemand()
		if (!this.timer) this.#round()
		return () => {
			this.subscribers.delete(send)
			this.#checkDemand()
		}
	}

	#broadcast(event, value) {
		for (const send of this.subscribers) {
			try {
				send(event, value)
			} catch {
				this.subscribers.delete(send) // its connection has gone
			}
		}
		this.#checkDemand()
	}

	// One round: refresh, hand out, and book the next round two seconds after this one began.
	async #round() {
		// This round was booked while somebody was watching; if they have all left since, there is nobody to ask for.
		if (!this.subscribers.size) {
			this.timer = null
			return
		}
		const began = Date.now()
		this.timer = true
		if (!this.weather.pending && Date.now() - this.weather.at >= TTL.weather * 1000) {
			// Not awaited: a slow weather service must not hold up the aircraft.
			this.#refresh(this.weather, loadWeather).then(
				(value) => this.#broadcast('weather', value),
				() => {},
			)
		}
		if (this.loadMetro && !this.metro.pending && Date.now() - this.metro.at >= TTL.metro * 1000 && Date.now() >= this.metroNotBefore) {
			// Not awaited either. A Metro that fails is left alone for a minute, and the browsers, hearing nothing, take
			// its trains off the map.
			this.#refresh(this.metro, this.loadMetro).then(
				(value) => this.#broadcast('metro', value),
				() => {
					this.metroNotBefore = Date.now() + 60000
				},
			)
		}
		if (this.#trafficDue()) {
			// Not awaited.
			this.#refreshTraffic().then(
				(value) => this.#broadcast('traffic', value),
				() => {},
			)
		}
		if (!this.#fed()) {
			try {
				this.#broadcast('aircraft', await this.#refresh(this.aircraft, loadAircraft))
			} catch (err) {
				this.#broadcast('aircraft', this.aircraft.value ? { ...this.aircraft.value, stale: true } : { error: err.message })
			}
		}
		if (!this.subscribers.size) {
			this.timer = null
			return
		}
		this.timer = setTimeout(() => this.#round(), Math.max(0, TTL.aircraft * 1000 - (Date.now() - began)))
	}

	// Asks upstream, unless a request for the same thing is already under way, in which case that one is shared.
	#refresh(slot, load) {
		slot.pending ??= load()
			.then((value) => {
				slot.value = value
				slot.at = Date.now()
				return value
			})
			.finally(() => {
				slot.pending = null
			})
		return slot.pending
	}

	// For plain HTTP requests (browsers without a working stream): the current answer, refreshed if it has expired.
	// A failed refresh gives the last good answer marked stale.
	async #current(slot, ttl, load) {
		if (slot.value && Date.now() - slot.at < ttl * 1000) return slot.value
		try {
			return await this.#refresh(slot, load)
		} catch (err) {
			if (slot.value) return { ...slot.value, stale: true }
			throw err
		}
	}
	aircraftNow() {
		// A browser polling this instead of holding a stream counts as a watcher for the next ten seconds.
		this.pollersUntil = Date.now() + 10000
		this.#checkDemand()
		setTimeout(() => this.#checkDemand(), 10500)
		if (this.#fed() && this.aircraft.value) return this.aircraft.value
		return this.#current(this.aircraft, TTL.aircraft, loadAircraft)
	}
	weatherNow() {
		return this.#current(this.weather, TTL.weather, loadWeather)
	}
	// The Metro's waiting times with how old they are, or null where there is no Metro or it is failing.
	async metroNow() {
		if (!this.loadMetro) return null
		if (!(this.metro.value && Date.now() - this.metro.at < TTL.metro * 1000)) {
			if (Date.now() < this.metroNotBefore) return null
			try {
				await this.#refresh(this.metro, this.loadMetro)
			} catch {
				this.metroNotBefore = Date.now() + 60000
				return null
			}
		}
		return { ...this.metro.value, late: Date.now() - this.metro.at }
	}

	// Whether HERE may be asked now. Nothing a visitor does can make this true more often: HERE is asked at most
	// once in fifteen minutes, whether it answered or failed, and never more than TRAFFIC_A_DAY times in a day. The
	// second rule should never come into play; it is there in case the first goes wrong.
	#trafficDue() {
		if (!this.loadTraffic || this.traffic.pending) return false
		const { asked, day, count } = this.trafficAsks
		if (Math.abs(Date.now() - asked) < TTL.traffic * 1000) return false
		return day !== today() || count < TRAFFIC_A_DAY
	}
	#refreshTraffic() {
		const asks = (this.trafficAsks = { asked: Date.now(), day: today(), count: (this.trafficAsks.day === today() ? this.trafficAsks.count : 0) + 1 })
		this.traffic.pending = (async () => {
			// The request is written down before it is made: one that cannot be counted is not made.
			await this.keepTraffic({ ...asks })
			const value = await this.loadTraffic()
			this.traffic.value = value
			this.traffic.at = Date.now()
			// Putting the answer away is the host's business, and its failure is not the traffic's.
			try {
				await this.keepTraffic({ ...asks, value, at: this.traffic.at })
			} catch {}
			return value
		})().finally(() => {
			this.traffic.pending = null
		})
		return this.traffic.pending
	}
	// The road traffic, or null where there is no key for HERE, HERE is failing, or its last answer is too old.
	async trafficNow() {
		if (!this.loadTraffic) return null
		if (this.#trafficDue()) {
			try {
				await this.#refreshTraffic()
			} catch {}
		}
		return this.traffic.value && Date.now() - this.traffic.at < 2 * TTL.traffic * 1000 ? this.traffic.value : null
	}

	// Route and airframe for one aircraft, asked for once and kept for six hours. Only aircraft in the current
	// snapshot, under the callsign they are flying, are looked up: the map never asks about any other, and without
	// this anyone could make the site send adsbdb a request for every address they can think of. Returns null for
	// the rest, and throws when the lookup itself fails.
	async flight(hex, callsign) {
		const seen = this.aircraft.value?.ac?.find((a) => a.hex === hex)
		if (!seen || (seen.flight || '') !== callsign) return null
		const key = `${hex}:${callsign}`
		const hit = this.flights.get(key)
		if (hit && (hit.pending || Date.now() - hit.at < TTL.flight * 1000)) return hit.pending || hit.value
		const pending = loadFlight(hex, callsign).then(
			(value) => {
				if (this.flights.size > 3000) this.flights.delete(this.flights.keys().next().value)
				this.flights.set(key, { value, at: Date.now() })
				return value
			},
			(err) => {
				// A failure is not kept, and is passed on as one: answered as "nothing known", it would sit in the caches
				// in front of the Hub for hours.
				this.flights.delete(key)
				throw err
			},
		)
		this.flights.set(key, { pending })
		return pending
	}
}

const TRAFFIC_A_DAY = 100
const today = () => new Date().toISOString().slice(0, 10)

// One server-sent event, as the bytes of text that go on the wire.
export const sse = (event, value) => `event: ${event}\ndata: ${JSON.stringify(value)}\n\n`
