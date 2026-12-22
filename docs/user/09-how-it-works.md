---
title: "How the simulation works"
audience: [resident, advocate, student, hobbyist]
status: ready
applies_to: "0.5"
last_verified: 2026-12-22
needs: []
time: "14 min read"
task: DOC-04
---

# How the simulation works

The simulator follows a small set of simple rules for every car, ten times in every simulated second. There is no hidden script. Queues, jams and gaps in traffic come out of those rules.

This page explains each rule in plain words. Each section ends with an optional "For the curious" part that gives the formula and the exact values. You do not need the maths to use the simulator.

On this page, "traffic light (robot)" means the signal at a junction, and "taxi" means a [minibus taxi](glossary.md#minibus-taxi).

The simulator is a model. It shows what these rules produce on your map, not what will happen on the street. Read [what the numbers mean and do not mean](11-what-the-numbers-mean.md) before you quote a number, and [limits and known issues](10-limits-and-known-issues.md) to see what is left out.

## Time, the time step and the seed

The simulation moves forward in small, equal [time steps](glossary.md#time-step) of 0.1 s. <!-- verified: src/sim/clock.ts:2 -->

In each step the traffic lights move on first. Then new cars appear. Then every car decides how hard to speed up or brake. Then every car moves. <!-- verified: src/sim/simulation.ts:75, src/sim/physics.ts:422, src/sim/physics.ts:423 -->

Time is counted in steps, never by your watch. <!-- verified: src/sim/clock.ts:14 -->
The speed buttons (1, 5 and 20 times real time, and Max) change only how many steps are done each time the screen redraws. They do not change the result. <!-- verified: src/app/loop.ts:47 -->
Pausing stops the counting. <!-- verified: src/sim/clock.ts:6 -->

### Same run number, same traffic

Chance plays a part: when each car arrives, how fast each driver likes to go and what type of vehicle it is. The chance comes from a seeded random number generator, never from the computer's clock. <!-- verified: src/sim/rng.ts:4 -->

The app calls the [seed](glossary.md#seed) the "run number". <!-- verified: index.html#seed-input -->
The same map with the same run number gives exactly the same run, every time, on every computer. A different run number gives different arrivals and different drivers. <!-- verified: src/sim/rng.ts:2, src/sim/simulation.ts:100 -->

We checked this on the two-junction test map (`tests/fixtures/two-junctions.json`). Two runs with run number 1 gave identical results: 796 cars finished and a mean delay of 170.4 s, both times.

Each trip, each driver speed and each vehicle type has its own stream of random numbers. So adding a road, or changing one trip, does not shuffle the arrivals of the other trips. <!-- verified: src/sim/rng.ts:7, src/sim/physics.ts:54 -->
This is why a [comparison](#fast-runs-and-comparing-scenarios) can give two scenarios the same traffic.

### For the curious: time and random numbers

- Steps per second: 10, so one step is 0.1 s. The clock counts whole steps, so 600 steps is exactly 60 s. <!-- verified: src/sim/clock.ts:5 -->
- The generator is mulberry32. A run number is a whole number from 0 to 4,294,967,295. <!-- verified: src/sim/rng.ts:38, src/sim/rng.ts:17 -->
- Each stream is made from the run number and a name such as `demand:node_0>node_3`, `driver:node_0>node_3` or `vehicleType:node_0>node_3`. <!-- verified: src/sim/physics.ts:58, src/sim/physics.ts:64, src/sim/demand.ts:23 -->
- Arrival gaps are exponential, so arrivals form a Poisson stream. The mean gap is 3,600 divided by the rate in vehicles per hour (veh/h). A trip of 144 veh/h brings a car every 25 s on average, but sometimes two close together and sometimes a gap of a minute. <!-- verified: src/sim/demand.ts:183 -->

## The network: nodes and one-way roads

The map is made of points (nodes) joined by one-way roads. A two-way street is two roads, one for each direction. Each road has a speed limit, a length, and one to six lanes. <!-- verified: src/sim/lanes.ts:18 -->

A car's desired speed is the speed limit of the road it is on, times a personal factor (see the next section). So the speed limit is the speed a car drives at on an empty road, not a measured speed. <!-- verified: src/sim/vehicle.ts:31 -->

## A car and the car in front

Every car does three things, all the time:

1. It wants to drive at its own preferred speed.
2. It keeps a safe gap to the car in front. The gap grows with speed.
3. It brakes in time for anything ahead: a slower car, a queue, a red light or a bend.

The rule that combines these is the [Intelligent Driver Model](glossary.md#intelligent-driver-model) (IDM). It is a standard, well-tested rule of [car following](glossary.md#car-following). <!-- verified: src/sim/idm.ts:5 -->

A car looks up to 150 m ahead. It sees the car in front, a stopped queue on the next road, and a red light at the end of that road. <!-- verified: src/sim/params.ts:12, src/sim/following.ts:136 -->

The standard car is 4.5 m long. It follows about 1.2 s behind the car in front, and it stops 2 m behind a stopped car. It speeds up gently (1.5 metres per second, every second) and slows down comfortably (2 metres per second, every second). When it must, it brakes harder, up to 9 metres per second, every second. <!-- verified: src/sim/vehicleTypes.ts:71, src/sim/params.ts:87 -->

### Drivers differ

Each driver has a speed factor. On average it is 1.0, which means "drives at the limit". About two thirds of drivers are within 8% of that. No driver is slower than 0.8 or faster than 1.15 times the limit. <!-- verified: src/sim/params.ts:138, src/sim/params.ts:140 -->
So free-flowing traffic is a spread of speeds, not a stream of identical cars.

### Starting from a stop

A driver who has been stopped waits 0.3 s after the space ahead opens before they move. <!-- verified: src/sim/params.ts:155, src/sim/physics.ts:566 -->
This happens one car after another down a queue, so a queue leaving a traffic light spreads out as a wave. The first cars lose about 2 to 2.5 s at the start of green. <!-- verified: docs/design/physics-validation.md:89 -->

In the model's own discharge check, a queue leaves a 30 s green at about 1,680 veh/h per lane. <!-- verified: docs/calibration.md:194 -->
Real queues are often put at 1,800 to 1,900. See [limits](10-limits-and-known-issues.md#known-issues).

### Turns and bends

Cars slow down for turns and bends, starting about a comfortable braking distance before them. A 60 km/h car begins slowing about 57 m before a right angle and reaches the junction at about 25 km/h. <!-- verified: src/sim/turns.ts:174, src/sim/params.ts:116 -->

| Turn | Speed through it |
|---|---|
| Straight on, or a turn of up to 30 degrees | The driver's own speed |
| 45 degrees | 35 km/h |
| 90 degrees (a right angle) | 25 km/h |
| 135 degrees | 15 km/h |
| U-turn | 10 km/h |

<!-- verified: src/sim/params.ts:117 -->

A bend inside a road limits speed by how sharp it is. Bends of less than 5 degrees are ignored. <!-- verified: src/sim/params.ts:129 -->

### For the curious: the formula

The IDM gives the acceleration `a` of a car as:

`a = A * (1 - (v / v0)^4 - (s* / s)^2)`

with the wanted gap `s* = s0 + v * T + v * dv / (2 * sqrt(A * B))`. <!-- verified: src/sim/idm.ts:26, src/sim/idm.ts:33 -->

- `v` is the car's speed, `v0` its desired speed, `s` the gap to the car in front (bumper to bumper) and `dv` how much faster it is than the car in front.
- `A` is the acceleration (1.5 m/s squared), `B` the comfortable braking (2 m/s squared), `T` the time gap (1.2 s) and `s0` the minimum gap (2 m).
- At a steady 50 km/h (13.9 m/s) the wanted gap is about 2 + 1.2 x 13.9 = 19 m.
- Braking is never harder than 9 m/s squared. <!-- verified: src/sim/idm.ts:37 -->
- The turn speeds in the table are joined by straight lines between the points. A bend inside a road is taken at the square root of (2 x the radius), in m/s. <!-- verified: src/sim/params.ts:127 -->
- The step is explicit: speed changes by acceleration times 0.1 s, then position by speed times 0.1 s. <!-- verified: src/sim/physics.ts:1440 -->
- Calibration can change the car's time gap `T`, its acceleration `A`, the mean speed factor and the start-up reaction for one map. See [calibration](28-calibration.md). <!-- verified: src/sim/behaviour.ts:39, src/sim/behaviour.ts:47 -->

## Trips, routes and arrivals

Traffic is a list of trips. A [trip](glossary.md#trip) goes from one entry point to one exit point at a stated rate in veh/h. See [spawn and exit points](glossary.md#spawn-and-exit-point). <!-- verified: src/sim/demand.ts:145 -->
Rates up to 10,000 veh/h are accepted for each trip. <!-- verified: src/sim/params.ts:251 -->

A car's route is chosen once, when it is created. It is the quickest route when every road is empty: road length divided by the speed limit, plus a small penalty at each turn. <!-- verified: src/sim/routing.ts:107 -->
The penalties are 1 s for a left turn and 2 s for a right turn. A U-turn is allowed only at a dead end. A turn that is banned at a junction is never used. <!-- verified: src/sim/params.ts:176, src/sim/routing.ts:109 -->

Two things follow, and both matter:

- Cars do not change route when a road is jammed. They keep the route they were given. <!-- verified: src/sim/physics.ts:472, src/sim/physics.ts:480 -->
- Every car on one trip takes the same route. There is no split between two roads.

A car leaves the map only at its own exit point, never at an exit it happens to pass. <!-- verified: src/sim/physics.ts:1469 -->

### Waiting to enter

If the entry road is full, a new car waits in a queue outside the map. The dashboard shows it as "waiting to enter". It is not counted as delay at a junction, but it is counted in journey time. <!-- verified: src/sim/physics.ts:497, src/sim/metrics.ts:33, src/sim/metrics.ts:141 -->

A waiting car is let in when there is room for it to enter at a sensible speed, no more than 80% of the limit. A fully fed lane carries about 1,700 veh/h. Rates above that build a queue outside the map. <!-- verified: src/sim/params.ts:99, docs/design/physics-validation.md:92 -->

### For the curious: routing and arrivals

- Routing is Dijkstra's shortest-path method over roads, not points, so the cost of a turn depends on the road you came from. Equal costs are broken by the order of the roads in the file, so a route never changes between runs. <!-- verified: src/sim/routing.ts:110 -->
- A random stream called `routing` is reserved but nothing draws from it. <!-- verified: src/sim/physics.ts:65 -->
- The turn penalties are tie-breakers, not measured values. <!-- verified: src/sim/params.ts:172 -->
- Each trip makes its own arrivals, so the n-th arrival of a trip is at the same time whatever else is on the map. <!-- verified: src/sim/demand.ts:143 -->

## Giving way, and all-way stops

Where there is no traffic light, cars must decide who goes first.

### A junction with no signs or lights

The simulator picks the main road by itself. Of the roads that carry traffic through the junction, it chooses the pair with the higher speed limit, then the straighter pair. You cannot set a main road yet. <!-- verified: src/sim/junctions.ts:287 -->

Traffic on the main road goes first. Other cars wait for a gap. How big a gap they need depends on the move:

| Move | Gap needed (seconds) |
|---|---|
| Main-road right turn, across oncoming traffic | 4.1 |
| Side road, left turn | 6.2 |
| Side road, straight on | 6.5 |
| Side road, right turn | 7.1 |

<!-- verified: src/sim/params.ts:55, src/sim/params.ts:58 -->

These are [critical gaps](glossary.md#critical-gap) from the US Highway Capacity Manual (2010). Each further car that follows another through the same gap needs a follow-up time of 2.2 to 4.0 s. <!-- verified: src/sim/params.ts:50, src/sim/junctions.ts:525 -->

We drive on the left, so a right turn crosses oncoming traffic. The simulator works out which moves cross each other from the shape of the junction. <!-- verified: src/sim/params.ts:18, src/sim/junctions.ts:166 -->

Two cars of equal priority go in the order they arrive. A car will not enter if a crossing car is still inside the junction. <!-- verified: src/sim/junctions.ts:536 -->

A car waits as long as it takes. There is no "impatience" rule, so a side road can wait a long time behind heavy main-road traffic. That shows as delay. <!-- verified: src/sim/junctions.ts:550 -->

### An all-way stop

At a stop-sign junction every car stops at the line and waits 1 s. It then goes if no car is crossing its path and no other car has a better claim. The car that stopped first goes first. If two stopped within 1 s of each other, the car on the right goes first. <!-- verified: src/sim/params.ts:71, src/sim/junctions.ts:757, src/sim/params.ts:73 -->
This tie rule is a driving-school convention, not an official rule: no South African text for simultaneous arrivals was found. <!-- verified: docs/decisions.md:61 -->

Cars that do not cross paths go together. <!-- verified: src/sim/junctions.ts:786 -->

### A stop or give way sign on one road

A sign at the end of one road (set in the road panel, or imported from OpenStreetMap) makes that road give way to every other road at the junction that has no sign, whatever the speed limits say. Between two roads that both have signs, and when every road has one, the usual main-road rules decide. <!-- verified: src/sim/junctions.ts:548 --> <!-- verified: src/sim/junctions.ts:380 -->

A **give way** car slows and waits for a gap as a side road does, and does not have to stop if the gap is there. A **stop** car must first come to a halt at the line (below 0.3 m/s, within 1 m of the line) and hold for 1 s, as at an all-way stop. It then waits for a gap exactly as a give way car does. <!-- verified: src/sim/physics.ts:907 --> <!-- verified: src/sim/params.ts:65 --> A sign is ignored at a traffic light and at a 4-Way Stop, and where the road meets nothing that conflicts with it.

### Right turns at a traffic light

At a signalised junction a right turn on green gives way to oncoming straight and left-turning cars. When the green ends, up to two right-turners at the head of the queue may finish their turn on amber and all-red, if no oncoming car has chosen to go. <!-- verified: src/sim/params.ts:164, src/sim/physics.ts:942 -->
A right turn in its own protected phase, with no oncoming traffic, goes at once.

### For the curious: ranks

- Moves have ranks. Rank 1 (main-road straight on and left) gives way to nobody. Rank 2 is the main-road right turn and a side-road left turn. Rank 3 is side-road straight on. Rank 4 is a side-road right turn or U-turn. A move gives way to every crossing or merging move of a lower rank number. <!-- verified: src/sim/junctions.ts:61 -->
- A car starts asking "may I go?" when it is within its braking distance plus 10 m of the line. <!-- verified: src/sim/params.ts:29 -->
- It looks for other cars up to 300 m upstream. <!-- verified: src/sim/params.ts:24 -->
- A car is "in the junction" until its rear is 6 m past the line. <!-- verified: src/sim/params.ts:37 -->
- All-way stop: stopped means under 0.3 m/s within 1 m of the line. The car comes to rest about 0.5 m short of the line. <!-- verified: src/sim/params.ts:67, src/sim/params.ts:79 -->
- When a ring of cars each wait for another, only the car with the lowest vehicle number goes. <!-- verified: src/sim/junctions.ts:813 -->

## Traffic lights

A light runs a plan made of phases. A [phase](glossary.md#phase) is a set of moves that have green together. Each phase has a [green](glossary.md#green), an [amber](glossary.md#amber) (3 s unless changed) and an [all-red](glossary.md#all-red) (2 s unless changed). Then the next phase starts. <!-- verified: src/sim/signalPlan.ts:27, src/sim/signalPlan.ts:28, src/sim/signals.ts:374 -->

If you have not made a plan, the simulator groups opposite roads into one phase and gives each phase the green time on the map, or 15 s. <!-- verified: src/sim/signalPlan.ts:129, src/sim/phaseGroups.ts:10 -->
A plan can also have an [offset](glossary.md#offset), which starts the cycle part-way through. <!-- verified: src/sim/signals.ts:255 -->

### Red, amber and green for a car

- On red, a car treats the line as a stopped car and stops behind it. <!-- verified: src/sim/physics.ts:1390 -->
- On amber, a driver decides once. If they can stop before the line by braking at no more than 3.7 m/s squared, they stop. Otherwise they go through. <!-- verified: src/sim/physics.ts:553, src/sim/params.ts:149 -->
- A driver who decided to go on amber carries on through the red that follows. <!-- verified: src/sim/physics.ts:1387 -->
- Lights work per move, so a protected right-turn arrow can be green while through traffic on the same road is red. <!-- verified: src/sim/signals.ts:91 -->

### Actuated lights

An [actuated signal](glossary.md#actuated-signal) lets the traffic decide how long each green lasts. Each lane has two detectors, one at the stop line and one 40 m back. <!-- verified: src/sim/signalPlan.ts:37, src/sim/detectors.ts:10 -->

A green lasts at least its minimum (7 s). It then ends when another phase is waiting and either no car has been on the detectors for 3 s, or the green has run to its maximum of 40 s. If nobody is waiting, the green stays. A phase with no cars waiting is skipped. <!-- verified: src/sim/signalPlan.ts:31, src/sim/signals.ts:337, src/sim/signals.ts:395 -->

### Green waves

A [green wave](glossary.md#green-wave) is a group of lights on one cycle. The simulator suggests offsets from the distance between the lights and the speed limit. It then writes ordinary fixed plans into each light, so the wave runs as normal lights. <!-- verified: src/sim/coordination.ts:136, src/sim/coordination.ts:289 -->

### For the curious: lights

- Greens are stored in seconds and the state machine runs in milliseconds. <!-- verified: src/sim/signals.ts:179 -->
- The amber decision is: stop if `v^2 / (2 x 3.7)` is no more than the distance to the line minus 0.75 m. <!-- verified: src/sim/physics.ts:555, src/sim/params.ts:157 -->
- The 3.7 m/s squared figure is the one the South African Road Traffic Signs Manual (Volume 3) uses to set yellow times. <!-- verified: src/sim/params.ts:145 -->
- Detectors are 4 m long and are occupied while any part of a car is over them. <!-- verified: src/sim/detectors.ts:7 -->
- A recall setting can force a phase to be served or held (none, min or max). <!-- verified: src/sim/signals.ts:332 -->
- The extension and maximum clocks run only while another phase is waiting. <!-- verified: src/sim/signals.ts:340 -->

## Lanes, lane changing and turn arrows

A road can have one to six lanes in each direction, each 3.5 m wide. Lane 1 is the kerb lane, on the left. <!-- verified: src/sim/lanes.ts:15, src/sim/lanes.ts:21 -->

A new car takes the lane that suits its next turn and has the most room. <!-- verified: src/sim/physics.ts:512, src/sim/physics.ts:518 -->

### Turn arrows

Each lane has turn arrows. If you do not set them, the kerb lane is left or straight, middle lanes are straight only and the right-hand lane is straight or right. A single lane takes every move. The arrows are cut down to the turns the junction really has. <!-- verified: src/sim/lanes.ts:103, src/sim/laneConnections.ts:102 -->

A car in a lane that cannot make its next turn does not go through. It treats the stop line as a stopped car and waits for a gap to move across. <!-- verified: src/sim/physics.ts:1396 -->

### Lane groups

A phase can give green to a move for some lanes only. This is a [lane group](glossary.md#lane-group). A car in another lane of the same road sees red for that move. <!-- verified: src/sim/signals.ts:182 -->

### Merges, acceleration lanes and weaving

A junction ticked **Roads join side by side** is a [freeway merge](glossary.md#merge-freeway). Nobody gives way there. <!-- verified: src/sim/junctions.ts:489 --> It works only on a plain junction with two or more roads in and exactly one road out. <!-- verified: src/sim/merges.ts:56-58 -->

The roads in are laid side by side across the road out, kerb side first. With traffic on the left, the road that turns most to the left onto the road out takes the kerb lanes. <!-- verified: src/sim/merges.ts:75-96 -->

If the road out has fewer lanes than all the roads in together, the kerb-side road keeps its lanes and the other roads shift towards the kerb. The two lanes either side of the seam then lead into the same lane. Cars in lanes that lead into the same lane take turns, one from each, which is a zip. <!-- verified: src/sim/lanes.ts:111, src/sim/following.ts:332 -->

An **acceleration lane** is a lane that ends on the kerb side. Set **Where a lane ends** to **Kerb side** on the road out of a merge and the kerb lanes squeeze into the kerb lane of the next road. <!-- verified: src/sim/lanes.ts:104-105, index.html#edge-lane-drop --> A car in the ending lane moves over without slowing down to look for a gap, and only where it need not brake hard itself, so it joins in turn at speed. <!-- verified: src/sim/physics.ts:920-939 -->

**Weaving** is cars changing lane to get to the lane they need at the next split. On the roads after a merge, up to the next junction with two or more roads out, cars look up to 1,000 m ahead for the lane they need there and change early. <!-- verified: src/sim/params.ts:204, src/sim/physics.ts:758-764 --> At such a split, each exit's block of lanes leads into that exit side by side. <!-- verified: src/sim/lanes.ts:106-108 --> If every exit turns less than 30 degrees, painted arrows are matched to the exits from left to right, and cars that need each other's lane make room: the one behind follows the one ahead until the change is done. <!-- verified: src/sim/laneConnections.ts:44, src/sim/physics.ts:1235 --> With no arrows painted there, any lane may take any exit and nobody weaves, see [limits and known issues](10-limits-and-known-issues.md).

A map with no merge marked, and no split with painted lanes where every exit turns less than 30 degrees, gives exactly the same results as before. <!-- verified: src/sim/merges.ts:98-108 -->

### Changing lanes

A car considers a lane change every 0.5 s. It uses a rule called [MOBIL](glossary.md#mobil). In plain words, a car changes lane only if:

- there is a safe gap in the new lane, so the car behind in that lane does not have to brake hard;
- the car would do better there, counting a little of the harm done to the cars behind; and
- it has not changed lane in the last 3 s.

<!-- verified: src/sim/params.ts:205, src/sim/params.ts:216, src/sim/mobil.ts:180 -->

Cars keep left and pass on the right. A car may not pass on the left (undertake) unless the lane ahead is moving slowly. <!-- verified: src/sim/mobil.ts:234, src/sim/mobil.ts:134 -->
Nobody changes lane for a small gain when moving below 2 m/s, so cars do not hop between queues. A change takes 2 s. <!-- verified: src/sim/params.ts:229, src/sim/params.ts:218 -->
A car that must change to reach its turn does so one lane at a time. It accepts tighter gaps within 50 m of the line. <!-- verified: src/sim/mobil.ts:216, src/sim/params.ts:239 -->

While it changes lane, a car counts as a car in front for both lanes. <!-- verified: src/sim/following.ts:152 -->

Where a road simply carries on with fewer lanes, cars in a lane that ends move over early if they can do it without hard braking, for themselves or the car behind. The rest take turns at the end like a zip. <!-- verified: src/sim/physics.ts:709-721, src/sim/mobil.ts:280-285, src/sim/following.ts:235 --> Just after the point where one road joins the next, a car changing lane also checks a car that is still on the road before, so it does not cut in on it. <!-- verified: src/sim/mobil.ts:263-270, src/sim/merges.ts:174-189 -->

### For the curious: lane changing

- The lane model is MOBIL by Kesting, Treiber and Helbing (2007), mirrored for keeping left. <!-- verified: src/sim/params.ts:198 -->
- A change happens if the gain is more than a threshold of 0.1 m/s squared plus a 0.3 m/s squared bias towards the kerb lane. <!-- verified: src/sim/params.ts:220, src/sim/vehicleTypes.ts:66 -->
- Politeness is 0.2 for cars and 0 for minibus taxis. Safe braking for the new follower is 4 m/s squared, or 3 for buses and trucks. <!-- verified: src/sim/vehicleTypes.ts:81, src/sim/vehicleTypes.ts:95, src/sim/vehicleTypes.ts:66 -->
- A change back into the lane a car has left waits until the car that was in front there is passed, for at most 20 s. <!-- verified: src/sim/params.ts:235 -->
- Several of these values are unsourced guesses. See [limits](10-limits-and-known-issues.md#known-issues). <!-- verified: src/sim/params.ts:4 -->

## Taxis, buses, trucks and stops

Each trip can have a [vehicle mix](glossary.md#vehicle-mix). There are six types: <!-- verified: src/sim/vehicleTypes.ts:69 -->

| Type | Length | Time gap | Speeding up | Speed |
|---|---|---|---|---|
| Car | 4.5 m | 1.2 s | 1.5 | the limit |
| Minibus taxi | 5.3 m | 0.9 s | 1.8 | 5% over the limit |
| Bus | 12 m | 1.6 s | 1.0 | no more than 70 km/h |
| Articulated bus | 18 m | 1.6 s | 0.9 | no more than 70 km/h |
| Light truck | 9 m | 1.6 s | 0.9 | no more than 80 km/h |
| Heavy truck | 22 m | 1.8 s | 0.6 | no more than 80 km/h |

<!-- verified: src/sim/vehicleTypes.ts:86, src/sim/vehicleTypes.ts:142 -->

"Speeding up" is in metres per second, every second. Every driver's speed factor applies as well. A heavy vehicle never wants to go faster than its cap, whatever the limit. <!-- verified: src/sim/vehicleTypes.ts:104, src/sim/vehicle.ts:32 -->
The type figures are starting values and judgement, not measurements. <!-- verified: src/sim/vehicleTypes.ts:6 -->

The "Cape Town typical" mix in the app is 80% cars, 12% taxis, 1% buses, 4% light trucks and 3% heavy trucks. It is a guess. <!-- verified: src/sim/vehicleTypes.ts:190, src/app/ui/demand.ts:164 -->

### Stops

You can mark taxi stops and bus stops on a road. A bus stops at every bus stop. A taxi stops at a marked stop half the time. It also stops for hails on any road that is not a motorway: on average 1.5 hails for every kilometre driven. <!-- verified: src/sim/params.ts:283, src/sim/params.ts:287, src/sim/stops.ts:169 -->
A stopped vehicle waits, on average, 15 s (taxi) or 25 s (bus). The wait is never under 5 s. <!-- verified: src/sim/params.ts:289, src/sim/params.ts:293 -->

A stop in the lane blocks the kerb lane. The cars behind queue, or pass on the right if there is a second lane. A stop in a bay lets the vehicle pull out of the lane and rejoin when there is a safe gap. <!-- verified: src/sim/physics.ts:1275, src/sim/physics.ts:1317 -->
A vehicle only stops where the kerb lane suits its route. <!-- verified: src/sim/physics.ts:1107 -->

The hail rate and the dwell times are guesses to be tuned by calibration. <!-- verified: src/sim/params.ts:277 -->

### For the curious: stops

- The dwell is the larger of 5 s and a normal random number with the mean above and a spread of 40% of the mean. <!-- verified: src/sim/params.ts:294 -->
- A driver decides about a marked stop when it is within 150 m of it. <!-- verified: src/sim/params.ts:296 -->
- A stop closer than 12 m to the start of a road, or 15 m to its end, is not used. <!-- verified: src/sim/params.ts:298, src/sim/params.ts:300 -->
- Hails and stop chances come from a vehicle's own random stream, so they do not move other cars' arrivals. <!-- verified: src/sim/physics.ts:1012 -->

## Warm-up

A run starts with an empty map. The first part of it, while the roads fill up, is not typical. The simulator leaves this part out of every average. This is the [warm-up](glossary.md#warm-up). <!-- verified: src/sim/metrics.ts:20 -->

When you set no warm-up, it is 10% of the run length, and never more than 300 s (5 minutes). When the length is not known, as in a live run you watch, it is 300 s. <!-- verified: src/sim/metrics.ts:83, src/sim/params.ts:269 -->
The Fast run box starts with a 5-minute warm-up and a 30-minute run. <!-- verified: index.html#fast-warmup, index.html#fast-duration -->

A warm-up does not cure an overloaded map. If more cars arrive than a junction can pass, queues keep growing and there is no steady state to wait for. See [what the numbers mean](11-what-the-numbers-mean.md#warm-up-and-run-length).

## Fast runs and comparing scenarios

### A Fast run

A Fast run does not draw anything. It runs the same simulation code in the background, in steps of 0.1 s, as fast as the computer can. Given the same run number, it gives the same figures as a run you watch. <!-- verified: src/sim/runner.ts:139, src/app/headless.ts:23 -->
It reports progress every 10 simulated seconds and can be cancelled. <!-- verified: src/sim/runner.ts:95 -->

### Why several runs are averaged

One run is one roll of the dice. It has one set of arrival times and one set of drivers. A second run with another run number gives different figures, even on the same map. A single run can sit well above or below the typical value.

On the two-junction test map at 35% of its trips (about 1,090 veh/h in all), ten runs of 30 minutes gave a mean delay between 11.6 and 15.8 s. The average was 13.7 s. At 50% of its trips, the ten runs ranged from 24 to 69 s around an average of 52 s. The numbers are in [what the numbers mean](11-what-the-numbers-mean.md).

So the simulator averages many runs and gives a [95% range](glossary.md#95-range) for the average.

### Comparing scenarios

The Compare box runs the base map and the scenarios you tick, each on run numbers 1 to N. You choose N from 3 to 50, and it starts at 10. <!-- verified: src/app/compareRun.ts:14, src/app/compareRun.ts:12, src/app/compareRun.ts:13 -->

Every scenario gets the same run numbers. So run 4 of the base map and run 4 of a proposal have the same arrival times and the same drivers. They are [paired runs](glossary.md#paired-runs), so a difference between them comes from the change you made, not from luck. <!-- verified: src/sim/stats.ts:4, src/app/ui/compareText.ts:132 -->

For each figure the app takes the difference for each run number. It averages those differences and works out a 95% range. It says "Better" or "Worse" only when that range is wholly on one side of zero and the average difference is big enough to matter (for example at least 0.5 s for a delay, or 1% of the baseline). Otherwise it says "No clear difference". <!-- verified: src/sim/stats.ts:185-217, src/app/ui/compareText.ts:19 -->

A run that [gridlocked](glossary.md#gridlock), or that ended with a large queue still waiting to enter the map, is left out of the averages. A figure that needs it shows "Unreliable". <!-- verified: src/sim/compare.ts:26, src/app/ui/compareText.ts:20 -->

### For the curious: the statistics

- The 95% range uses the t distribution, because with 5 or 10 runs the normal-curve value of 1.96 would be too narrow. With 10 runs the multiplier is 2.262. <!-- verified: src/sim/stats.ts:13, src/sim/stats.ts:95 -->
- A percentage is shown only when the base average is big enough, so a mean near zero does not give silly percentages. <!-- verified: src/sim/stats.ts:121 -->
- Gridlock means no car crossed any junction or finished its trip for 300 s while cars were on the roads. <!-- verified: src/sim/params.ts:271 -->
- A "large queue" means at least 10 cars still waiting to enter and more than a quarter of all cars made. <!-- verified: src/sim/compare.ts:23, src/sim/compare.ts:24 -->
- The signal optimiser uses the same runs and the same test. It keeps a new plan only if the verdict on fresh run numbers is "Better". See [optimising signal timings](16-optimising-signal-timings.md). <!-- verified: src/sim/optimise.ts:370 -->

## Where to go next

- [Limits and known issues](10-limits-and-known-issues.md)
- [What the numbers mean and do not mean](11-what-the-numbers-mean.md)
- [Lanes and turn arrows](12-lanes-and-turn-arrows.md)
- [Vehicle types and stops](13-vehicle-types-and-stops.md)
- [Actuated lights and green waves](15-actuated-lights-and-green-waves.md)
