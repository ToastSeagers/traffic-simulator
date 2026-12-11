---
title: "What's new"
audience: [resident, advocate, student, hobbyist]
status: ready
applies_to: "0.5"
last_verified: 2026-12-11
needs: []
time: "3 min read"
---

# What's new

This page lists the changes you can see in the Traffic Simulator, newest first. Each entry says what changed for you, so you can tell whether an old result still means what you think it means.

## 11 December 2026

- **Easier road drawing.** In the Draw Road tool a dashed line follows your pointer, and a ring shows what a click will do. Clicking a junction reuses it, and clicking on a road splits it with a new junction so you can start a side road from the middle. Double-click or press Enter to finish a road. Undo takes back a split together with the road drawn from it.
- **Changes in the Selection panel save as you go, and there is a Map contents list.** The Update Node and Update Road buttons are gone: a change saves when you leave the box, Undo reverts it, and a number outside the allowed range snaps to the nearest allowed value with a message. Under the panel, Map contents lists every junction and road in words; pick one with the keyboard (Tab, then the arrow keys and Enter) or the mouse and the map moves to it.
- **Cars no longer drive through each other at junctions.** A car now looks ahead past the end of its road, so a queue that backs up through a junction makes the cars behind stop in time, and cars joining one road from two roads keep a gap. Cars still do not give way to each other yet, so numbers on busy junctions will shift as that arrives.
- **A welcome and example maps.** The first time you open the simulator, a welcome says what it does and offers three maps to start from: the real Kenilworth roads around Murray Road, one crossing with a traffic light, and a T-junction. You can also start with a blank map. The Example maps list in the panel has those and two more (a loop of one-way roads and a merge, which do not have give-way rules yet), and the Welcome button shows the welcome again. Loading an example is one step, so Undo brings your old map back. On an empty map, a hint now says how to place your first intersection and road.
- **Your map is saved as you work.** The simulator keeps your map and where you were looking in this browser, so a refresh or a closed tab no longer loses it. When you come back it says "Restored your map from ...", and Start fresh clears it. If you open the page in a second tab and change the map in one, the other asks before it replaces anything. This is not a backup: the browser can clear its storage, so still use Export Map to keep a copy.
- **Search for a place.** Type a suburb, town or street into the box at the top left of the map, press Enter, and pick a result to move the map there. Only the text you typed is sent to OpenStreetMap's Nominatim search, and only when you press Enter or Search.
- **Easier curve editing.** A selected road shows a small + in the middle of each part: drag it to add a bend point and shape the road at once. Double-click a blue dot, or select it and press Delete or Remove bend point, to take it away. Each of these is one undo step, and on a two-way road both directions change together.
- **Cars now drive to a destination.** Cars no longer wander and turn at random. Select a Spawn/Exit Point and use "Where do cars from here go?" to say how many cars an hour drive to each other spawn/exit point (fractions are fine). Each car takes the quickest road to its destination, by road length and speed limit, with a small cost for turning, and it leaves only when it gets there. A destination no road leads to is shown in red and no cars start for it, and Start tells you if some or all of your trips cannot run. Maps saved before this had one "inflow per minute" on each spawn point. When you open one, that traffic is spread evenly over the other spawn/exit points it can reach, and you are told to check it. Saved maps are now file version 4. Because cars now start at random gaps and follow routes, numbers from older runs will not match new ones.
- **Undo and redo.** Press Undo (or Ctrl+Z, Cmd+Z on a Mac) to take back your last change, and Redo (Ctrl+Shift+Z or Ctrl+Y) to put it back. A whole drag of a node or bend point is one step, and so is pressing Update Node or Update Road. You can go back 100 steps. Because of this, deleting a node or road, and importing a map, no longer ask "are you sure?". They tell you that Undo brings it back.
- **Keyboard shortcuts.** V picks the Select tool, D the Draw Road tool, 1 and 2 switch between Edit and Simulation Mode, Space starts or pauses a run, Ctrl+S exports the map and Ctrl+O imports one. Press ? (or the Shortcuts button) to see the whole list. Keys do nothing while you are typing in a box, and each button's tooltip shows its key.
- **Sharper roads on high-resolution screens.** Roads, junctions and cars are drawn crisply on laptops and phones with sharp displays, and the page does no drawing work while nothing is moving.
- **Amber and start-up at traffic lights.** On amber, a car now goes through if it cannot stop comfortably before the line, and stops if it can. It no longer slams on the brakes right at the line. When a light turns green, stopped cars take a moment to react before moving off, one after another, so a queue pulls away like a real one: about one car every 2 seconds. Traffic that used to clear instantly now clears a little slower, so journey times and queues on signalised roads will be somewhat longer.
- **Run number.** Under the speed buttons, the run number decides the traffic's random choices. Use the same number and you get exactly the same run, on any computer. Change it, or press Pick random, to see a different run. It is saved with your map, and older maps open with number 1.
- **Messages instead of pop-ups.** Saved, deleted and error messages now appear in a line under the Help button and fade after six seconds (errors stay until the next message). They use names, such as "Road from Junction A to Junction B deleted", not codes. The Selection line also uses names. A bad map file shows its reason there, not in a pop-up. Pressing Start on a map with no roads, or no spawn point with traffic above 0, tells you why nothing will happen. Changing a node's type reminds you to press Update Node. The hint under Select and Draw Road now says what each tool does.
- **Easier to read and use without a mouse.** Buttons now have stronger colours so white text is easy to read, and boxes have clearer edges. Every control shows a ring when you Tab to it. Help is a proper dialog: Tab stays inside it, Escape closes it, and focus goes back to the Help button. The mode and tool buttons tell a screen reader which one is on, and the green-time boxes have labels.
- **Speed control.** Choose 1x, 5x, 20x or Max under Simulation Controls. The simulation now runs in fixed 0.1 second steps, so a run gives the same numbers whatever your computer or speed. Pausing, or switching to another tab, no longer makes traffic jump when you come back, and the one-minute flow counts and signal timings follow simulated time. The page tells you when your computer cannot keep up with the speed you asked for.
- **Importing a map checks the file first.** If the file is broken, your current map stays as it is and you see a message saying why. If the app can repair something, it still loads the map and tells you what it changed. Import asks you to confirm before it replaces your map.
- **Reset clears every figure.** The dashboard numbers start again from zero, not just the vehicle count.
- **Editing pauses and resets the run.** Entering Edit Mode pauses the run. Changing the map resets the run, so the figures always belong to the map you can see.
- **Pause keeps the traffic light phase.** Start after Pause carries on from the same phase instead of jumping back to the start.
- **The map library ships with the app.** Leaflet, the library that draws the map, now loads with the app and not from an outside website.
- **Long frames are capped.** If the browser stalls, for example when the tab is in the background, the simulation moves on by at most 100 ms when it comes back. Cars no longer jump, and a burst of cars does not appear all at once.
- **Safer editing.**
  - A drag ends when you let go of the mouse, even outside the map.
  - A double-click while drawing no longer starts an extra road.
  - Delete and Backspace do nothing while you are typing in a box or while Help is open.
  - Deleting a road asks you to confirm. Deleting one direction of a two-way road removes both directions.
  - Toggling a road to two-way pairs it with the road in the opposite direction.
  - Speed, inflow and green time boxes refuse blank, negative, zero, non-number and absurd values, and say what range they accept.
- **Current map tiles and zoom buttons.** The map uses the current OpenStreetMap tile address, shows the attribution, and has zoom buttons at the bottom right. If the tiles cannot load, a notice says so. The simulation still runs.
- **Green times are kept per road.** Each light's green time is stored against the road that enters the junction, so adding or removing a road does not move the other timings. Saved maps are now file version 2. Older version 1 maps still open and are converted when you load them.
- **Diagonal roads point the right way.** Road directions now allow for the fact that a degree of longitude is shorter than a degree of latitude in Cape Town. Cars on diagonal roads are drawn along the road, and traffic lights pair up approaches that really are opposite each other.
- **Waiting to enter.** Entry points now let in their full inflow rate. A car that cannot get in straight away waits in an entry queue, and the dashboard counts it as "Waiting to enter".
