# The trains

No open service gives the positions of CP's trains, so the page estimates them from the timetables. Nothing is fetched for them.

`public/trains.js` holds each line's usual pattern: where its trains come from and go to, where they stop, and how often they run in the morning and evening peaks, the rest of the day, the evening and at weekends. From that it works out each day's trains. A train is drawn where that timetable puts it: it speeds up and slows down like a train, runs at its line's speed between stations, and waits at each stop. The clock is the same for everyone, so every visitor sees the same trains.

The lines are the Urbanos de Lisboa (Sintra, Azambuja, Santa Apolónia to Alverca), Fertagus to Roma-Areeiro, the Alfa Pendular and Intercidades to Porto, the Intercidades to the Algarve, the regional trains on the Linha do Norte, and freight through Bobadela. The patterns are approximations of the published timetables, not the timetables themselves, so a train on the map may be some minutes off the real one. Late and cancelled trains are not known.

The routes follow the railways of the map. Where the map leaves a track out because it runs in a tunnel, the train goes through the gap out of sight. Trains going opposite ways keep to separate tracks wherever there are two.

The Metro's trains are placed differently, from live waiting times. See [The Metro](metro.md).
