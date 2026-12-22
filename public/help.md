## Operating modes

The application operates in two distinct modes, toggled via the buttons on the left-hand control panel:
- **Edit Mode:** Used for constructing and modifying your road network.
- **Simulation Mode:** Used to run the traffic simulation and view metrics.

---

## Messages

Short messages (saved, deleted, a map that would not load) appear in a line just under the Edit Mode and Simulation Mode buttons. They fade after six seconds, except errors, which stay until the next message. Press **Escape** to close this Help window. Messages about deleting a node or road remind you that **Undo** brings it back.

The small **?** beside a control (a junction's type, its light phases and trips, a road's speed limit, and the dashboard figures) opens the matching page of the full guide in a new tab.

---

## Searching for a place

Type a suburb, town or street into **Search for a place** at the top left of the map and press **Enter** or the **Search** button. Pick one of the results (up to five) and the map moves there. Searching is limited to South Africa.

- The search runs only when you press Enter or Search, not as you type, and it waits at least a second between searches.
- Only the text you typed is sent, to the free Nominatim search service run by OpenStreetMap. Your map, your roads and your position are not sent. Your browser also tells the service which website the request came from, as it does for every web request.
- Search by Nominatim, © OpenStreetMap contributors.
- Results are remembered in your browser, so searching for the same place again sends nothing.
- If the service refuses a request, the box says "Search is unavailable right now" and stops trying for an hour. Panning and zooming the map still work.

## On a phone or tablet

- **Phone (a narrow screen):** the map fills the screen and the control panel is a sheet at the bottom. Press **Hide panel** to see the whole map and **Show panel** to bring it back. Pan with one finger and zoom by pinching or with the **+** and **-** buttons.
- **What a phone does:** open an example map from **Example maps**, press **Start** in Simulation Mode, read the Dashboard and change values. Tap a junction or road with the **Select** tool and its speed limit or light timings show in the sheet.
- **Drawing roads is switched off on a phone.** The Edit Tools say "Edit tools need a larger screen". Press **Edit anyway** if you want to draw, drag, delete or import roads there. It works by touch, but fingers are clumsy for precise work.
- **Tablet or touch laptop:** everything works. Tap the map to place junctions in **Draw Road**, tap a junction and then another to join them, and press **Finish road** to end a road (a touch screen has no Enter key). Drag a junction or a blue dot with one finger. Pan with one finger on empty ground. On a selected road, **Add curve point** puts a bend point in the middle of its longest stretch, ready to drag.
- Buttons and the things you can grab on the map are bigger on a touch screen. A mouse keeps the compact layout.

---

## Building the road network (Edit Mode)

In **Edit Mode**, you interact directly with the map to draw your network.

### Adding intersections (nodes)
1. Select **Draw Road** from the Edit Tools panel.
2. Click anywhere on the map to place a new Node. This acts as an intersection or an endpoint.

### Connecting roads (edges)
1. While in the **Draw Road** tool, click on an existing Node to start drawing a road.
2. Click on a second Node to connect them. This creates a directed road segment (Edge) between the two nodes.
3. *Note: By default, drawing a road creates a one-way street. You can change this to two-way in the selection properties.*
4. A dashed line follows your pointer from the start of the road. A ring shows what a click would do: on a junction it joins that junction (it never places a second one on top of it), on empty ground it places a new junction.
5. **Side roads:** click on an existing road (it lights up) and the road is split there by a new junction, then carry on drawing from it. Both directions of a two-way road are split, and the speed limit and bends stay on the right halves. The split and the first side road are one undo step.
6. **Finish a road:** double-click, press **Enter** or press **Esc**. The next click starts a new road.

### Shaping roads (curves)
1. Switch to the **Select** tool.
2. Click on a road to select it. You will see blue "Control Points" appear along the road.
3. Drag a small **+** in the middle of any part of the road to add a bend point and shape the road in one move. Clicking a **+** adds a bend point right there. Double-clicking the road also adds one.
4. Drag a blue dot to move it. Click a dot to select it (it gets bigger and turns yellow).
5. To remove a bend point, double-click it, or select it and press **Delete** or **Remove bend point**. On a two-way road, both directions change together. Undo (**Ctrl+Z**) puts it back.
6. The road runs in a smooth curve through its bend points, not in straight lines between them. Cars follow the curve you see, and its length is the length the simulation uses. Gentle and ordinary bends round off at any length, and a right angle rounds off too. Only a bend so sharp that a smooth curve would swing far outside the corner (a hairpin or a zig-zag on short stretches) stays straight. Move the points further apart or add one more point to round it off.

### Modifying properties
Using the **Select** tool, you can click on Nodes or Roads to modify their properties in the left-hand panel.

**Road (Edge) Properties:**
- **Speed Limit:** Set the maximum speed limit (in km/h).
- **Direction:** Toggle between **One-Way** and **Two-Way**. Setting it to two-way will automatically create a reverse road mirroring your curve control points. A two-way road is drawn as two lines side by side, one for each direction, with cars on the left of their own direction. Click either line to select the road; both light up. Cars are drawn to scale, so zoom in to see them at their real length.
- **Sign at the end:** **None**, **Stop** or **Give way**, a sign where the road meets its end junction. At a junction with no light and no 4-Way Stop, a road with a sign gives way to every road without one, and a **Stop** car also halts at the line and holds for a second first. At a traffic light or a 4-Way Stop the sign has no effect.
- **Lanes this way** and **Lanes the other way:** how many lanes the road has in each direction, 1 to 4. **Lanes the other way** only shows on a two-way road. Each lane is 3.5 m wide, the road is drawn that much wider, and once you zoom in far enough the lanes are split by dashed white lines. Each change is one undo step. See **What lanes do** below.

#### What lanes do

- A road with two lanes carries about twice the traffic of one lane: in a queue at a green light each lane lets about one car through every 2 seconds, and on an open road each lane carries about 1,770 cars an hour.
- Lane 1 is the kerb lane, on the left. Cars that arrive pick the lane with the most room, and so do cars coming onto a road that has more lanes than the one they came from.
- **Cars change lanes.** On a road with two or more lanes a car looks every half second at the lane next to it. It moves over when it would get on faster there and nobody behind would have to brake hard, and it leaves the other cars a little room (some drivers are more polite than others, and minibus taxis not at all). Just after the point where one road joins the next, the car behind may still be on the road before, and it counts too. We keep left and pass on the right, so a car stuck behind a slow truck goes out to the right lane, passes, and comes back to the left lane. A car never passes a slower car on its left, except in slow, bunched-up traffic. A change takes about 2 seconds, the car is drawn sliding across, and it counts as being in both lanes while it does. A car does not change lane again within 3 seconds. The Fast run results show **Lane changes per car** once any car has changed lane.
- Where a road carries on with fewer lanes than the one before it, cars in a lane that ends move over early when there is a safe gap, and the rest merge in turn, like a zip, at the end of the lane.
- **Turn lanes.** Each lane has arrows for what it may do at the end of the road. Unless you change them, the kerb lane (lane 1, on the left) may turn left or go straight on, middle lanes go straight on, and the right-hand lane may go straight on or turn right. A road with one lane allows everything. Arrows the junction has no road for are ignored, and a lane left with nothing may do anything the junction allows. A road that turns less than 30 degrees counts as straight on. At a freeway split where every exit does, the arrows you paint are matched to the exits from left to right. Select a road with two or more lanes and use **Turn arrows**: a row for each lane with **Left**, **Through** and **Right** (a lit button means allowed). **Use the usual arrows** puts them back. The arrows are drawn on the road just before the stop line when you zoom in. Imported roads take their arrows from the map's turn lane tags where there are some.
- **A car picks a lane that suits its turn, and changes lane early to get into it.** If it cannot get across in time, for example because the lane next to it is full of waiting cars, it stops at the end of the road and waits for a gap to merge. It never turns from a lane that does not allow the turn, and it does not disappear. The cars behind it wait too, so a lane painted for a turn that few cars make can cause a queue.
- Traffic lights and banned turns work as before. A light's phase can also give green to some lanes of a movement only (a lane group). In the light's panel, a movement that two or more lanes can make has a **Green for** row of lane buttons (**Lane 1** is the kerb lane, on the left); a lit button has green, and the phase list says for example "Heading North: right, lane 3 only". Only lanes whose arrows allow the turn are offered, and at least one lane must stay lit. Cars choose a lane that gets green for their turn, so if only lane 3 has green for a right turn, those cars use lane 3 only (the panel says so). If you later change the arrows so a chosen lane can no longer make the turn, the light ignores that lane and the panel warns you; pick the lanes again to clear it. A light that reacts to traffic only looks at the lanes its phase serves.
- A map where every road has one lane gives exactly the same results as before.

**Intersection (Node) Properties:**
- **Type:** Change the node type.
  - *None:* A plain junction with no light or all-way stop. The simulator picks a main road (the higher speed limit, then the straighter road). Cars on it do not stop, and cars on the other roads wait for a gap.
  - *Spawn/Exit Point (Inflow/Outflow):* Sets this node as a place where cars start and finish their trips. The form then asks **Where do cars from here go?** and lists every other spawn/exit point. Type how many cars an hour should drive to each one (fractions are fine, empty means none). Cars take the quickest road, work out when they start, and leave only at the place they were heading for, never at a spawn/exit point they just pass. A destination marked red has no road leading to it, so no cars start for it. Hover a row to see the road they will take.
  - *Traffic Light:* Converts the intersection into a controlled traffic light junction.
  - *4-Way Stop:* Every car stops at the line for a second, then cars take turns: the one that stopped first goes first, and if two stopped together the one on the right goes first. Cars whose paths do not cross can go together.

### Vehicle mix: cars, taxis, buses and trucks

Every trip is all cars until you say otherwise. Under the rate of each trip in **Where do cars from here go?** there is a folded **Vehicle mix**. Open it and type the percentage of minibus taxis, buses, articulated buses, light trucks and heavy trucks. Cars are the rest, so the total is always 100%. If the others add up to more than 100% the box is marked and nothing is saved. **Cape Town typical (a guess)** fills in about 80% cars, 12% taxis, 1% buses, 4% light trucks and 3% heavy trucks: it is an estimate, not a count, so replace it with your own numbers if you have them. **All cars** clears it. The boxes are greyed out until the trip has a rate.

Each kind of vehicle has its own length, width and way of driving: taxis follow closely, brake hard and drive a little over the limit, buses and trucks accelerate slowly, keep a longer gap and never go faster than 70 or 80 km/h, and a heavy truck is 22 m long, so it takes longer to clear a junction. Every driver, whatever the vehicle, also has a preferred speed of their own. The figures for each kind are starting values from the literature and judgement, not measurements of local traffic.

On the map each kind is drawn to scale in its own colour, and a key in the top right corner names them once the run has more than cars. The Dashboard and the Fast run results show finished vehicles, journey time and delay for each kind, and the CSV file has matching rows. The mix is saved with the map, and in a scenario a changed mix counts as a change to that trip. Older maps open as all cars.

### Banned turns
Some turns are not allowed in real life, such as no right turn from a road into a busy street. A **banned turn** tells the simulator that no car may make that turn at a junction, so cars find another way round.

- **Imported roads bring their bans with them.** When you import roads from OpenStreetMap, the turn restrictions in the map data become banned turns, and the import summary says how many. Restrictions for buses, or for everyone except cars, are left out. A restriction that cannot be matched to the roads you imported is counted as **not imported**, so check those junctions and add the ban yourself if it matters. OpenStreetMap is not complete, so some real bans are missing too.
- **See and change them.** Select a junction. Under **Banned turns** the panel lists each one in plain words, such as "Heading North: right". Press **Allow** to let cars make that turn again. To ban another, choose it in **Ban a turn**. Both save at once and **Undo** takes them back.
- **What cars do.** A car never makes a banned turn. If there is another way to its destination it takes it, and a longer trip can mean more traffic on other roads. If a ban leaves a trip with no way to its destination at all, the trip is flagged as having no route, like any other trip that cannot be driven.
- **Lights.** A banned turn does not appear in a traffic light's **Add a movement** list, and the automatic light plan leaves it out.
- **Scenarios.** In a scenario you can ban or allow turns at a junction, which is a good way to test "what if we ban the right turn here". Changes are listed as "Banned turns at ...". If you close a road in a scenario, the bans that name it go too.
- **Saving.** Banned turns are saved in the map file (version 8). Older files still open and have none. If you delete a road, its bans go with it, and if you split a road with a new junction the ban stays on the piece next to the junction it belongs to.

### Taxi and bus stops
Minibus taxis and buses stop to pick up and drop off. A **stop** is a place on a road where they stand for a while.

- **Add one.** Choose the **Add stop** tool and click a road. Each click adds one stop, on the left (kerb) side of that road. Then select the road: the panel lists its stops. For each you can change the **Kind** (taxi or bus), **Metres from the start of the road**, **Average time stopped (s)** and **Chance a vehicle stops (%)**, tick **Bay beside the road** and **Delete stop**. Each change is one undo step. A stop is drawn as a small coloured block beside the kerb, yellow for a taxi stop and blue for a bus stop, with an outline when it is a bay.
- **Who stops.** A taxi stops at a taxi stop about half the time, and also at random places on any road that is not a motorway (about 1.5 times a kilometre), because a passenger hailed it. This second part happens on every map that has taxis, even with no stops marked, so a map with a taxi mix will give different results from before. A bus stops at every bus stop and nowhere else. A car never stops.
- **In the lane or in a bay.** A taxi stopped in the lane blocks that lane. On a road with one lane **everything behind it waits** until it leaves. With two or more lanes the cars behind move over and go past on the right. A **bay** takes the taxi out of the traffic: nobody waits for it, and it rejoins when there is a gap.
- **Turn lanes.** A taxi only stops where the kerb lane is a lane its route can use. It does not pull into a lane its turn cannot use.
- **Getting to the kerb.** On a road with two or more lanes, a taxi or bus moves across to the kerb lane only where it can brake safely behind the vehicle there. If there is no gap it slows down to look for one, and if it still cannot get across in time it drives past and misses the stop.
- **In the results.** After a run you see **Taxi and bus stops**, **Time taxis and buses stood at stops** and **Delay caused by stopped taxis and buses** (the time other vehicles spent stopped behind a stopped taxi or bus). They are in the CSV file too.
- **These numbers are guesses.** The chance of stopping, how often a taxi is hailed and how long it stands (15 s for a taxi, 25 s for a bus) are starting values, not measurements. Tune them by calibration against real counts before you rely on them.

### Scenarios: trying a change without losing today's map
A scenario is a copy of your map with a few changes, so you can ask "what if this light stayed green longer?" and still have the original. The **Scenario** box sits just below the tools of the mode you are in. It starts on **Base map**, which is your map as drawn.

- **New** makes a scenario with no changes yet and opens it. **Duplicate** copies the open scenario. **Rename** and **Delete** do what they say. Delete does not ask: **Undo** brings the scenario back.
- **Where your edits go.** With the Base map open, every edit changes the map itself, as before, and every scenario shows it. With a scenario open, these edits are saved in that scenario only: green times of a traffic light, the speed limit or lane count of a road, the trips from a spawn/exit point, and closing a road (select it and press **Close Road**, or Delete). The list under the box says what the scenario changes in plain words, and a closed road has a **Reopen** button.
- **What a scenario cannot do.** Adding, moving or deleting junctions, drawing roads and changing a junction's type are changes to the map. In a scenario they are refused with a message and nothing changes. Switch to the Base map to make them.
- If you remove a road or junction from the Base map that a scenario had changed, that change is dropped and a message says so. **Undo** brings it back.
- Opening another scenario restarts the run. The run number stays the same.
- **Undo** covers scenarios too, including creating, renaming, deleting and switching, so after you switch scenario Undo can take you back to the one you came from.
- Export Map and autosave keep every scenario, and which one was open. Older map files open as the Base map with no scenarios.

### Undoing mistakes
Made a mistake? Press **Undo** at the top of the Edit Tools (or **Ctrl+Z**, **Cmd+Z** on a Mac). **Redo** (or **Ctrl+Shift+Z**, or **Ctrl+Y**) puts it back. Each step is one finished action: placing a node, creating, renaming, deleting or switching a scenario, drawing a road, one whole drag of a node or bend point, changing a field in the Selection panel, deleting, or importing a map. Deleting and importing no longer ask first, because you can undo them. Undo remembers your last 100 steps, until you close or refresh the page. It does not change the run number or the map view, and it restarts the run, because the map changed.

---

## Configuring traffic lights

When you set a Node's type to **Traffic Light**, the simulator groups the incoming roads into opposite pairs, each pair a **phase** (for example north and south as one phase, east and west as another). You can leave that as it is or write your own plan.

1. Select the intersection using the **Select** tool.
2. Ensure the type is set to **Traffic Light**.
3. **Light phases** appear in the panel, one block per phase, in the order they run. Pointing at a block highlights the roads that have green in it. Until you change something the plan is the automatic one, and the panel says so.
4. Each block has a name, the **green**, **amber** and **all red** times in seconds (green 5 to 120, amber 1 to 10, all red 0 to 10), and a list of the **movements** that have green: a road and which way it goes, such as "Heading North: right". Use **Add a movement** to give a movement green in the phase, **Take out** to remove it, and **Move to** to put it in another phase. **Earlier** and **Later** change the order, **Remove** deletes the phase, and **Add phase** makes a new one. On a road with more than one lane, a movement that two or more lanes can make also has a **Green for** row of **Lane** buttons (lane 1 is the kerb lane): light only the lanes that should have green, and the list then reads, for example, "Heading North: right, lane 3 only".
5. **Starts this far into the cycle** delays a light's start by that many seconds, so two lights near each other can be staggered.
6. For a **right-turn arrow**, make a phase that holds only the right turns (take them out of the phase they were in) and put it before or after the through phase. While it shows, the oncoming through and left-turning traffic is red, so the turners do not wait for a gap. We drive on the left, so a right turn crosses the oncoming traffic.
7. A movement that is in no phase never gets green, and cars that need it wait forever. A road you draw into a junction that already has your own plan has no green until you add its movements. The panel warns about both, and about two movements in one phase that cross each other with nobody giving way (cars would drive through each other). **Use automatic plan** throws your plan away.
8. Your changes save as soon as you leave a box or press a button. There is no Update button. If you type a number that is too big or too small, it is moved to the nearest allowed value and a message says so. Plans are saved in the map file and, inside a scenario, belong to that scenario only, so you can compare a plan with and without an arrow.

### Lights that react to traffic (actuated)

Under **How this light runs**, choose **Actuated (detectors)** instead of **Fixed time**. The light then watches the road with detectors, like the loops cut into a real road: one at the stop line and one further back (set under **Detectors**, by default 2 m and 40 m back, in every lane). Each phase has:

- **Minimum green:** always served, even if nobody is there.
- **Extension:** the green ends once no car has crossed a detector for this many seconds, but only if cars are waiting on another road (a "gap out").
- **Maximum green:** the longest the green runs once another road is waiting (a "max out").
- **Recall:** **None** skips the phase when nobody is waiting. **Minimum** always brings it round, for at least its minimum. **Maximum** always brings it round and runs it to its maximum.

A road nobody is waiting on is skipped, and with nobody waiting anywhere the green stays where it is. Amber and all red work as before. An actuated light ignores the start offset and does not keep a group's cycle. Switching back to **Fixed time** brings back the greens you had.

### Green waves: lights that work together

The **Green waves** box in the panel (near Signal timings) sets up lights along one road so that a bunch of cars leaving one light meets green at the next.

1. Pick where the road **starts** and **ends** and press **Make a group along this route**. The traffic lights on the shortest route between them join the group. They now share one **cycle** and all start together. The box shows Webster's cycle for the busiest light as a hint only: it ignores the other lights, so use it as a starting point.
2. Press **Suggest offsets** for the direction you care about. Each light starts its main-road green later than the one before by the travel time between them (distance over the speed limit, repeated every cycle). The box says how wide the **green band** is, in seconds. If the cars in your map drive slower than the limit, lower **Speed (% of limit)** a little and try again. You can also type a start time for any light, or pick which of its phases runs along the road.
3. **Time-space diagram** draws the road down the side and time along the bottom. Each light is a bar of green, amber and red, and each car is a line: a line that runs straight through the green bars is a car that did not have to stop, and a flat bit is a car waiting. Dashed lines show where a car that left the first light as its green began would be at the speed limit. The diagram reports the average stops of the cars that drove the whole road, which is what a wave is for, and separately of all cars that finished a trip, including those that joined or left by a side road. A wave only helps the first group, so on a map where most cars turn off, the all-cars figure may barely move.
4. To see whether it helped, make a scenario with the offsets you want to test and use **Compare scenarios**: **Stops per car** is one of the measures.

Changes save as soon as you make them and are one step for Undo. A group is saved in the map file. In a scenario the lights' plans are saved with the scenario but the group itself is not, so make and delete groups on the Base map. The same offsets give traffic going the other way whatever band they happen to leave, so a wave for one direction can be poor for the other.

*Visual Indicator:* In simulation mode, the intersection node will display coloured wedges pointing towards each incoming road, indicating whether that specific approach currently has a green, amber, or red light.

---

## Running the simulation

Once your network is built, click **Simulation Mode** in the top-left panel.

### Controls
- **Start:** Begins the vehicle simulation and activates the traffic light cycles.
- **Pause:** Pauses the simulation while preserving the current state.
- **Reset:** Clears all vehicles from the network and resets the traffic light cycles, allowing you to start fresh. The same run number gives the same traffic again.
- **Run number:** The number under the speed buttons decides when each car starts its trip. Same number, same traffic, every time. Type another number or press Pick random to see a different run; this restarts the run. The number is saved with your map.
- **How cars drive:** Cars slow down for turns and tight bends. A car going straight on keeps its speed; one turning at a junction slows to about 25 km/h for a right angle (about 35 km/h for a gentle 45 degree turn, 10 km/h for a U-turn) and starts braking some 50 m before the junction, so a road with many turns carries fewer cars an hour and a turning car takes a few seconds longer to cross. A sharp bend in a road you have shaped slows cars too, in proportion to how tight it is. Each driver also has their own preferred speed, a little below or above the limit (most within about 10%), so a stream of cars is not perfectly even and a slower car can hold up the ones behind it.

### Fast run: numbers without watching
The **Fast run** box under Scenario runs the open map (the Base map or a scenario) without drawing it, so an hour of traffic takes seconds. Set the **Warm-up** and **Run length** in minutes (a scenario remembers its own), then press **Run now (fast)**. A bar shows the progress and **Cancel** stops it. The run uses the run number shown under the speed buttons, and the same number always gives the same figures as watching that run to the same moment. The page stays usable while it runs. When it finishes you see how long it simulated, how fast, and the main figures for the run, with the warm-up left out. If you change the map or a scenario afterwards, the result stays on screen with a note that the map has changed: it still describes the map as it was when you ran it.

### Compare scenarios: is the change real?
One run of each design is not enough: two runs of the same map can differ by more than the change you want to show. The **Compare scenarios** box (under Fast run) runs the Base map and the scenarios you tick several times each and tells you whether the difference is clear.

1. Make a scenario with the change (for example a longer green at a light) and tick it in the box. The Base map is always the other side.
2. Set **Runs** (3 to 50, 10 by default), the **Warm-up** and the run **Length** in minutes, then press **Run comparison**. A bar shows progress and **Cancel** stops it. The page stays usable.
3. When it finishes, a results window opens. **Show results** opens it again until you change the map or a scenario.

Run 1 of every scenario uses the same run number and so the same traffic, run 2 the same as run 2, and so on. That is what makes the comparison fair: the only thing that differs is your change. The window shows, for each figure, the mean over the runs with a plus-or-minus (the 95% range the true mean probably lies in) and the lowest and highest run. The **Difference** is worked out run by run, with its own 95% range, and the **Verdict** reads it:

- **Better** or **Worse:** the whole range of the difference is on one side of zero, so the change is probably real. It also says how big it is.
- **No clear difference:** the range includes zero. The runs cannot tell the scenarios apart at this many runs. That is not proof they are the same: more runs may show a small difference.
- **Unreliable:** a run was left out (see below), so no verdict is given.

With few runs the ranges are wide, so a real but small change often shows as "No clear difference". Ten or more runs is better. A percentage is shown only when the Base figure is big enough for a percentage to mean something. Below the main table, each approach to a junction and each exit has its own figures, so a change that helps one road and hurts another shows up.

**Runs that are left out.** A run is left out of every average, and listed in a warning, when it **gridlocked** (no car crossed a junction or finished for 5 minutes) or ended with a **large backlog**: at least 10 cars, and more than a quarter of all the cars that started, still waiting to enter the map. That means the roads could not carry the traffic you asked for, so the figures describe a jammed map, not a steady one. Look at the trips and the lights, or lower the rates, before trusting a comparison. The results are simulated: the trips and rates are your inputs, not measurements.

### Signal timings: let the simulator look for better green times
The **Signal timings** box (under Compare scenarios) looks for a cycle length and green times that cut the mean delay at a traffic light, by running the simulation many times, and then checks honestly whether what it found is better than the plan you have now.

1. Pick the **Light**, or **All lights, with one shared cycle** when the map has two or more. You can also select a light and press **Find better timings for this light** under its phases. The search starts from the map that is open (the Base map or a scenario), as the box says.
2. Press **Find better timings**. A bar and a line show how far it has got and the best plan so far, with its mean delay. **Cancel** stops it and changes nothing. The page stays usable: every run happens in the background.
3. When it finishes, a results window opens. It shows the plan you have now, **Webster's** plan and the **optimised** plan side by side: a bar for each cycle (green, amber and all red in proportion, in running order) and a table of the green times.

What it may change: the **cycle length** (40 to 120 s, in 5 s steps) and each phase's **green** (at least 7 s). Amber, all red, the start offset, the order of the phases and which movements are in them stay exactly as they are.

**Webster's plan** is the classic textbook answer (Webster, 1958): a cycle of (1.5 L + 5) / (1 - Y) seconds, where L is the time lost each cycle (here the amber and all red of every phase) and Y adds up, for each phase, its busiest road's flow over about 1,800 cars an hour of green, worked out from your trips. The green is shared in proportion. It is shown as a check: when the optimised plan is far from it, look at why.

How the search works: it first tries the current plan, Webster's plan and every cycle length, each on 3 runs of 15 minutes, then moves a few seconds of green from one phase to another, or the cycle up or down, while that helps. It stops after 2 minutes, or sooner when nothing nearby is better. The best 3 plans are run again 10 times for 60 minutes. Every plan is tried on the same traffic, so the plans are compared fairly. A plan with a run that gridlocks or leaves a long queue waiting to enter the map is not chosen.

**The check.** The winner is then run against the plan you have now on fresh traffic the search never saw (run numbers 1 to 10, 60 minutes each, as Compare scenarios uses), and the window shows that comparison with the usual verdicts. Only **Better** on mean delay counts. If the range includes zero the box says **No clear improvement found** and your plan is kept; you can still press **Add it as a scenario anyway** to look at it. A clear improvement is added as a new scenario, **Optimised:** and the light's name, holding the new plan. It is not opened for you: press **Open the scenario** to see or change the plan, and tick it in Compare scenarios to run your own comparison.

The search refuses a light whose trips need more green than any cycle has (Y of 1 or more): lower the trip rates first. **Pedestrian time is not modelled**, so a real light may need longer greens than these. The results are only as good as the trip figures you typed in.

### Calibration: matching real counts
The **Calibration** box (under Green waves) compares the open map with what was seen on a real road, and tunes the trips and the drivers to match. **Open calibration** opens a window that takes you through it in order.

1. **Load observations**: a CSV file of counts, queues and travel times (the window links an example for the **Corridor with three lights** map; its figures are made up). Each row names a `kind` (`count`, `queue` or `travel`), a `site` (the junction's name on the map, for example `Light 1`), `from` and `to` (the junctions at the other end of the roads, or `left`, `through`, `right`), an optional `class` (car, taxi, bus, truck), `start` and `end` times, the `value`, and optionally `set` (`fit`, or `check` to hold the row out). Rows that cannot be used are listed with their line numbers and the reason.
2. **Compare now** runs the open map 5 times for an hour and shows each measure next to what was observed: the **GEH** for a flow (under 5 is a good match), the error for a queue or travel time, and a bar with a mark at the target. The fitting set and the held-out set are summarised separately.
3. **Trips from counts** makes trips from the counts without running anything. **Fit demand** runs the map and scales the trips until the simulated flows match the counts. Trips that pass no count keep their rate.
4. **Calibrate drivers** searches the values you tick (car time headway, car acceleration, the mean speed factor, the start-up reaction time) for the best match, for up to 3 minutes, then checks the answer on fresh runs and on the held-out rows. **Never more values than observations**: it refuses to start if you tick more values than there are observations to fit, and one or two values is best. When the values it found do not also fit better on the fresh runs, it says so and does not offer them.
5. **Apply to the map** (one Undo step) or **Add as a scenario**. Calibrated driver values are saved in the map file and listed in the Details of every result, so a result always says which drivers it used.

**Measure discharge rate** shows how fast a queue of cars leaves a green light with the open map's drivers. The default cars give about 1,680 cars an hour per lane, a little under the 1,800 to 1,900 usually assumed for real lights.

A calibrated model matches the hours and places it was calibrated on. It is not a prediction for other times, much heavier traffic or a new layout. The full method, the GEH reference, the data sources checked for Cape Town and what to collect yourself are in [Calibrating against real counts](https://github.com/ToastSeagers/traffic-simulator/blob/main/docs/calibration.md).

### Saving results and printing a report
When a result is on screen you can keep it.

- **After a Fast run:** **Download figures (CSV)** saves the figures (overall, per approach and per exit), **Download minute by minute (CSV)** saves one reading a minute of cars, queue and delay, and **Print report** makes a report.
- **In the comparison results window:** **Download summary (CSV)** saves the mean, spread, 95% range, difference and verdict of every figure for every scenario, **Download every run (CSV)** saves one row for every scenario, run number and figure, and **Print report** makes a report.
- **Map name for downloads and reports** (in the panel, in the files and help group at the bottom) is the name used in the file names and at the top of the report. The map file has no name of its own, so type one. It is remembered in this browser only.

**The CSV files** open in Excel, Google Sheets and similar programs, one value to a cell. The first few lines start with `#` and say which map and scenarios, which run numbers, the warm-up, the length and the simulator version and commit the numbers came from, and when the file was made. Under them is the header row. Numbers use a dot as the decimal point and no thousands separator, and the unit is in the name, for example `mean_delay_s` (seconds) or `throughput_veh_per_h` (cars an hour). If you read a file with Python, use `pandas.read_csv(path, comment='#')` to skip the `#` lines. A run that was left out of a comparison has an empty value and `left_out` 1.

**Repeating a result.** Under a Fast run result, and at the bottom of the comparison results window, **Details and how to repeat this** lists what the figures came from: a **fingerprint** (a long code worked out from the map, the scenario changes, the physics values, the time step, the warm-up, the length and the run numbers), the run numbers, warm-up and length, and the simulator version and commit. The same lines are at the top of every CSV file and in the printed report. Two results with the same fingerprint and the same simulator version have the same figures, exactly. A different fingerprint means something that affects the run is different. **Re-run this** runs the same settings again on the map exactly as it was, even if you have edited the map since, and tells you whether the figures are identical. **Save the map as it was** downloads that old map as a file, with the run number and scenario set: open it with Import Map, set the same warm-up and length, and run it again to get the same fingerprint and figures. The same simulator version is needed, because a new version can change how cars drive.

**The report** opens your browser's print window with a plain black-on-white report: the map, the scenarios and what they change, the run numbers, warm-up and length, the figures (with the verdicts for a comparison), the charts for a Fast run, and a note on what the numbers mean. Choose **Save as PDF** as the printer to make a PDF. The report is simulated, not measured, and says so.

### Dashboard metrics
The dashboard updates four times a second while the simulation runs. It first says **Warming up**: the first 5 minutes (simulated time) of a run, while the empty roads fill with traffic, are left out of every average so the start does not flatter the figures. In a Fast run the warm-up is the one you set. After that the line says how long the figures cover.

- **Cars on the map** and **Waiting to enter:** cars on the roads now, and cars whose trip has started but whose entry road is full. Both are counts right now, not averages.
- **Mean delay:** the extra time a car takes to reach the stop line at a junction, compared with driving that road at its own desired speed with nobody in the way. For each car that crosses the line of a road that ends at a traffic light, a stop sign or a junction, delay is the time from entering that road to crossing the line, minus the time the free drive would take (never below zero). The mean is over every such crossing. Time waiting to enter the map is not delay. Slowing for a turn is not taken out, so a road that ends in a turn shows a few seconds of delay even when empty (a right angle costs about 1 to 2 seconds).
- **Worst approach:** the road into a junction with the highest mean delay, with that delay in brackets. It needs at least 5 cars to have crossed. The name is the junction and the direction the road comes from.
- **Queues:** once a second the simulator counts the cars on each approach that are slower than 5 km/h and within 7 m of the car ahead (or of the stop line, for the first car). "Now" is the total over all approaches; "longest" is the biggest count any one approach reached. These limits are this simulator's own choice, not a standard.
- **Stops per car:** a stop is when a car drops below 1 km/h after having been above 5 km/h since its last stop. Starting from standstill on entering is not a stop. The mean is over cars that finished their trip.
- **Throughput:** cars finishing their trip per hour (the count after the warm-up, scaled to an hour). The Fast run list gives it for the whole map; the figures per exit are in the data.
- **Avg journey:** for cars that finished, the time from when the trip started (including waiting to enter) to arriving. The Fast run list also gives the time on the roads only.
- **Gridlock:** a red warning appears if for 5 minutes cars were on the roads and none crossed a junction or finished. It stays up for the rest of the run, and the averages are still shown.

### Charts
Under the Dashboard, **Charts** opens three small graphs of the run so far: **Cars over time** (on the map and waiting to enter), **Queues over time** (all approaches, plus the three busiest roads) and **Mean delay, last 5 minutes** (the delay of cars crossing a stop line in the last 5 simulated minutes). The bottom axis is simulated time, so pausing stops the lines and Reset clears them. The grey band at the start is the warm-up. Lines differ by colour and by dash pattern, and the key above each graph names them. Move the pointer over a graph to read the values at that time, or open **Show the numbers** under it for a table. The charts update four times a second, and only while the box is open. After a Fast run, **Charts for this run** shows the same graphs with one point a minute (queues as one line).

Pausing changes none of these figures, because they run on simulated time only. The same run number gives the same figures every time.

---

## Saving and loading

You do not need to rebuild your network every time!
- **Export Map:** Downloads your current road network (including nodes, road curves, speed limits, and traffic light timings) as a `traffic_map.json` file.
- **Import Map:** Loads a previously exported `.json` file, instantly restoring your network configuration.
- **Copy link:** Copies a link that holds your whole project: the map, every scenario, the run number and the part of the map you are looking at. Paste it into a message, and whoever opens it is asked **Open shared project?** before anything changes. See *Sharing a link* below.

### Sharing a link
**Copy link** (next to Export Map) puts your project into the web address, after the `#`. Nothing is uploaded: the link is not stored on any server, and the part after the `#` is never even sent to this site. The link *is* the project, so **anyone who has the link can see the whole map and every scenario**. Share it only with people you trust, and do not post it somewhere public if the map is private.

- **Opening a link.** The page asks **Open shared project?** and says what is inside. **Open project** replaces your current map, and **Undo** brings your old map back. **Keep my map** leaves everything as it is. Either way, the link is taken out of the address bar, so refreshing the page does not ask again.
- **A broken link.** If the link was cut short or changed on the way (some chat apps do this), you get a message saying it could not be opened, and your map is not touched. Ask for the link again, or for the file.
- **The size limit.** A link can hold about 8,000 characters. Small and medium maps fit (the two-junction example is under 700, the Kenilworth example under 800), but a large imported map will not. Then the button says **This project is too big for a link. Download the file instead.** Use **Export Map** and send the file; the other person opens it with **Import Map**.
- **Older links.** Links keep working when the simulator is updated. A link made by a newer simulator than yours says so: reload the page to get the latest.
- **Old browsers.** Links need a browser that can compress data (any recent Chrome, Edge, Firefox or Safari). Where it cannot, use the file.

### Import roads from OpenStreetMap
In Edit Mode, open **Import roads from OpenStreetMap** in the panel. It turns the part of the map you can see into a road network, so you do not have to draw it.

1. Zoom and pan until the view covers the area you want. The line under the heading says how big the view is. Above 2 km² a warning says the import may be slow, and above 4 km² (or a side longer than 3 km) the button is switched off until you zoom in.
2. Under **Roads to bring in**, tick the kinds of road you want: **Main roads**, **Local through roads** and **Residential streets** start ticked. **Slow shared streets** and **Service lanes and car parks** start unticked, because service lanes add a lot of small roads. Untick **Residential streets** to get only the bigger roads. At least one kind must be ticked.
3. Under **Where a road has no speed limit, assume**, pick **Built-up area (60 km/h)** or **Open country (100 km/h)**. This only matters for roads where the map data has no speed limit.
4. Press **Find roads in view**. A bar shows while the roads are fetched, and **Cancel** stops it. Nothing on your map changes yet.
5. A **Preview** draws the roads that would come in as orange lines over your map. Under it, a summary says how many roads, junctions and boundary points were found, how many speed limits came from the map and how many were guessed, what was left out, how many turns were banned by turn restrictions, how many bus stops and taxi ranks were found and how many skipped, and lists things to check.
6. Choose what to do. **Cancel** (the button that has the focus) leaves your map exactly as it was. **Replace my map** swaps your map for the new roads and removes your own roads, trips and scenarios. **Add to my map** keeps everything you have and adds the new roads next to it. If your map is empty there is just **Import these roads**. **Undo** takes back either one, as one step.

**How adding to your map works.** Everything you have keeps its place and name, so your trips, scenarios and light timings carry on working. A new junction within 10 m of one of yours becomes that junction, and a new junction within 10 m of the middle of one of your roads cuts that road in two and joins it (the pieces keep the road's speed, scenario changes and light timings). A road that is already on your map, or that runs along one of your roads between junctions that joined up, is not added a second time. A boundary point of the new area that lands on your map stops being a boundary point, because the edge of the area is no longer the edge of the map, and a junction of yours keeps its own type: it only picks up an imported traffic light or stop sign if it had none. Boundary points of the new area that land on nothing stay boundary points, so you can add trips on both parts of the map. The preview lists how many roads and junctions would be new and how many joined up. Roads that only come close, say 15 m apart, are not joined: draw the link yourself.

The roads are tidied as they come in. A road that only changes its name in the data, not on the ground, becomes one road, and small bends that barely move a road are dropped. Two junctions less than 20 m apart, such as the two crossings of a dual carriageway, become one junction. Tiny dead ends under 15 m and small pieces of road that do not connect to the rest are left out. Roads with a different speed limit, lane count, name or one-way direction are never joined, and boundary points are never merged.

What you get: two-way and one-way roads, roundabouts as one-way rings, road names, lanes, and speed limits from the map data. Lanes come from the map's lane tags, at most 4 each way; a road with no lane count in the data gets one lane each way, and the summary says how many roads have more than one lane, so check the main roads. Where there is no speed limit in the data, the simulator guesses (60 km/h in town, 30 km/h on service roads) and says so, so check the main roads. Service roads (parking aisles, driveways), footpaths and private roads are left out. Roads that run past the edge of the view stop at it, and the end becomes a **boundary point**, a Spawn/Exit Point. **No cars appear until you add trips**: select a boundary point and use "Where do cars from here go?". **Traffic lights and stop signs** are imported too. A signal on a junction, or on the road a short way (up to 40 m) before it, makes that junction a traffic light. A signal further from any junction is in the middle of a block, usually a pedestrian crossing, so it is left out, and the summary counts those. Two signalised junctions less than 30 m apart (the two halves of a crossing with a dividing island) become one light. Real timings are not in the map data, so every imported light gets the default plan, 15 s of green per road, 3 s amber and 2 s all red, no right-turn arrow and no offset between neighbouring lights: check the ones that matter and set their plans. A stop sign marks the road it is on; where every road into a junction has one, the junction becomes a 4-Way Stop. A give way sign is stored on its road and works: that road gives way to the roads with no sign (see **Sign at the end** above). **Bus stops and taxi ranks** come in too. Each bus stop on the map (and each bus platform that has no bus stop beside it) becomes a bus stop on the nearest road within 25 m, on the side of the road where it stands, and each taxi rank (a point or an outlined area on the map) becomes a taxi stop. They are the same stops the **Add stop** tool makes, so you can select the road and change or delete them. A stop the map marks as a bay is made a bay. Stops closer than 8 m on one road become one. Stops more than 25 m from any road you imported are left out, and the summary says how many. **Many informal minibus taxi stops are not on OpenStreetMap at all**: the taxi stops you get are only the formal ranks, so add the rest yourself with the **Add stop** tool. **Add to my map** keeps the stops you already have and adds the new ones.

#### Where the roads come from
The roads come from **OpenStreetMap**, a map of the world that volunteers keep up to date. The data is © OpenStreetMap contributors and is shared under the Open Database Licence (ODbL), which is why the credit shows under the Import roads button and in the corner of the map once roads are imported. A saved map with imported roads carries that credit and where and when the data was fetched, and the simulator keeps it when you save. If you share such a map, keep the credit and share it under the same licence. Pictures and results from a run need the credit line but not the licence.

The roads are fetched from the OpenStreetMap **Overpass** service, which is free and shared by many people, so please be kind to it:

- Import only the area you need. Zoom in rather than importing a whole suburb you will not use.
- The same area is kept in this browser for a week, so importing it again is instant and sends nothing.
- The simulator sends one request at a time and waits a few seconds between requests. If both of its servers are busy it stops and asks you to wait about 30 seconds before trying again. It does not keep retrying by itself.
- If the answer is slow, a line says so. **Cancel** stops the request, and you can try again in a few minutes.
- OpenStreetMap may be wrong or out of date. Check the speed limits and one-way streets that matter to your results, and fix mistakes on openstreetmap.org so everyone benefits.

### Example maps
The **Example maps** list under Export and Import has six maps to open and try. Pick one and press **Load**; the map moves to it and a line says what it is good for. Loading is one step, so **Undo** brings your old map back.

- **Kenilworth, Murray Road:** a simple T-junction with one light, roughly where Murray Road meets Main Road in Kenilworth. For the real roads and lights of the area, use Import roads from OpenStreetMap. The trips are set below what the light can carry, so raising them shows the junction failing.
- **One crossing with a light:** a four-way crossing with one light and a spawn and exit point on each arm.
- **T-junction with a light:** a main road, a side road and a light, to see how long the side road waits.
- **Corridor with three lights:** a main road with three lights 300 m apart on a 60 s cycle, each crossed by a side road, with most cars driving the whole main road. It is for trying green waves (see Green waves below).
- **Loop** and **Merge:** a ring of one-way roads and two roads becoming one. Cars on a side road give way to the main road, and at the merge the car from the minor road waits for a gap, but there are no roundabout rules yet, so the loop is not a real roundabout.

The **Welcome** button (next to Shortcuts) shows the welcome again. It opens by itself only on your first visit to this browser.

### Autosave
As you work, the simulator keeps your map and the part of the map you are looking at in this browser, half a second after each change. Refresh the page or come back later and it says **Restored your map from** and the date, and your map is back. Press **Start fresh** in that notice to clear it. Undo brings the old map back.

- **It is not a backup.** The browser can clear its storage (a "clear browsing data", a private window, a full disk), so use **Export Map** for anything you want to keep.
- The saved map belongs to this browser on this computer, and to this web address. Another browser, or the same page on another address, has its own.
- If you open the page in two tabs and change the map in one, the other says **This map was changed in another tab**. It waits for you: **Reload it** shows the other tab's map, **Keep this one** keeps yours. Nothing is replaced until you choose.
- If the browser will not let the page save, a notice says **Autosave is off in this browser**. Everything else still works.
- Only while autosave is off does the page help you keep your map: **Unsaved changes** shows next to Export Map once the map differs from your last export, import or example, and closing or refreshing the page asks you to confirm.

---

## Keyboard shortcuts

Press **?** (or the **Shortcuts** button) for this list in a window of its own. On a Mac, use **Cmd** where it says **Ctrl**. Shortcuts do nothing while you are typing in a box.

| Keys | What they do | Where |
|---|---|---|
| **V** | Select tool | Edit Mode |
| **D** | Draw Road tool | Edit Mode |
| **1** | Edit Mode | Either mode |
| **2** | Simulation Mode | Either mode |
| **Space** | Start or pause the run | Simulation Mode |
| **Ctrl+Z** | Undo | Edit Mode |
| **Ctrl+Shift+Z** or **Ctrl+Y** | Redo | Edit Mode |
| **Delete** or **Backspace** | Delete the selected node or road | Edit Mode |
| **Enter** | Finish the road you are drawing (a double-click does too) | Edit Mode |
| **Esc** | Clear the selection and stop drawing a road | Either mode |
| **Ctrl+S** | Export the map | Either mode |
| **Ctrl+O** | Import a map | Either mode |
| **Arrow keys**, **+** and **-** | Move and zoom the map, once you have clicked it | Either mode |
| **?** | Show the shortcuts | Either mode |

Reset has no key on purpose, because it throws away the run.

---

## Privacy

This site uses Cloudflare Web Analytics to count visits. It sets no cookies and collects no personal data. The maps you draw stay in your browser (they are saved in this browser's own storage and are never uploaded). Map tiles are loaded from OpenStreetMap.

---

## Project info

- **Version:** 0.5
- **Last Updated:** 28 April 2026
- **Author:** Toast Seagers
- **Project Page:** [seagers.co.za/projects/traffic-simulator](https://www.seagers.co.za/projects/traffic-simulator/)
- **Source Code:** [github.com/ToastSeagers/traffic-simulator](https://github.com/ToastSeagers/traffic-simulator)

Have ideas, suggestions, or feedback? I'd love to hear from you! Visit the [project page](https://www.seagers.co.za/projects/traffic-simulator/) to get in touch.

---

&copy; 2026 Toast Seagers
