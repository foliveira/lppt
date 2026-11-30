# The cars

No free service gives the positions of real cars, so the page makes them up. What it can know is how the traffic is moving: with a key for HERE, the motorways and main roads follow the real traffic. Without one, every road follows the clock.

The map file says, for each main road, whether it is one-way, how many lanes it has and its speed limit. These come from OpenStreetMap. Where a road has no lane count or no limit, the page uses a usual value for that kind of road.

A car drives on the right, follows its road, and at the end picks one of the roads that continue from there. Where the road leaves the map or enters a tunnel, the car fades out and a new one appears somewhere else.

Cars do not stop at lights or for each other. They appear only when you zoom in a little.

## By the clock

The number of cars and their speed follow the clock in Lisbon. Working days have a peak around 08:30 and another around 18:00. Nights and weekends are quieter. The streets always go by the clock, and so does any road HERE says nothing about.

## By the real traffic

HERE's Traffic API gives, for each stretch of road and each direction, how fast the traffic is going, how fast it goes when the road is empty, and a jam factor from 0 (flowing freely) to 10 (closed). The server asks for the motorways and main roads of the map once every 15 minutes while someone is watching, and sends the answer to every open page.

HERE draws its roads a little differently from OpenStreetMap and cuts them at other places. So the page matches them by place and heading: every 40 metres or so along a road of the map, it looks for the nearest HERE line within 22 metres that points the way the cars go. A direction of a road takes the average of what it finds, if at least half of its length found something.

On a matched road:

- The cars go at the speed HERE measured, and never slower than 2 metres a second.
- A road that flows freely holds a little less than the clock alone would put on it. The more it jams, the more cars it holds, up to a queue, whatever the hour.
- A closed road gets no new cars, and no car turns into it.

When a jam clears, the cars that leave are taken from the roads that hold more than they should.

A page that hears nothing for 20 minutes goes back to the clock.

## The key

Make an account on the [HERE platform](https://platform.here.com), register an app in the Access Manager, and make an API key for it. Give the key to the Worker:

```
npx wrangler secret put HERE_KEY
```

On your computer, set `HERE_KEY` in the environment, or in a file named `.env` beside `server.mjs`.

## What it can cost

HERE charges by the request, so the server keeps to these rules whatever its visitors do:

- It asks HERE at most once in 15 minutes, whether HERE answered or failed. That is at most 96 requests a day, about 2,900 a month, if someone is watching all the time.
- It never asks more than 100 times in a day. The first rule already keeps it under that. The second is there in case the first goes wrong.
- The time of each request is written down before the request is made: in the Durable Object's storage on Cloudflare, and in `.cache/traffic.json` on your computer. So starting again does not mean asking again. If it cannot be written down, HERE is not asked.
- The address it asks for is fixed. Nothing a visitor sends reaches HERE, and the key never leaves the server.

Check these numbers against the free allowance of your HERE plan.

The code is in `public/cars.js`, and the request to HERE in `src/upstream.mjs`. The airport's own vehicles on the apron are real and come from the plane feed (see [The live data](api.md#the-airports-vehicles)).
