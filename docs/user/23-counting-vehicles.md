---
title: "Counting vehicles with your phone"
audience: [advocate]
status: ready
applies_to: "0.5"
last_verified: 2026-12-12
needs: []
time: "14 min read"
task: DOC-05
---

# Counting vehicles with your phone

To put real traffic into the simulator, you need a count of how many vehicles use each turn at the junction, every 15 minutes, for the busy hour. You can collect it from the pavement with a printed sheet and a pencil, or from a phone video that you count later.

This page covers when to count, how to count, how to find the peak hour and what to type into the simulator. It starts at the question, because the question decides what you count. The sheet is in the [count sheet appendix](appendix-count-sheet.md). On this page, "traffic light (robot)" means the signal at a junction, and "taxi" means a [minibus taxi](glossary.md#minibus-taxi).

Read [safety, ethics and privacy](22-safety-ethics-privacy.md) before you go out. Your safety comes first.

## Start with a question, not a complaint

"The robot at Main Road is terrible" cannot be counted. "Does the right turn out of Murray Road back up past the next side street between 07:15 and 08:00?" can be counted. Write your question in one sentence before you collect anything. [From annoyance to question](20-from-annoyance-to-question.md) helps with this, and [study area and period](21-study-area-and-period.md) helps you choose the junction and the hours.

The simulator is only as good as what you give it. A good count of one junction, for one busy hour, is worth more than a rough count of ten.

## What a turning-movement count is

A [turning movement](glossary.md#turning-movement) count records, for each [approach](glossary.md#approach), how many vehicles turn left, go straight on and turn right.

| Junction | Approaches | Movements |
|---|---|---|
| T-junction | 3 | 6 |
| Four-way junction | 4 | 12 |

The six for a T-junction and twelve for a four-way junction ignore U-turns. Write a U-turn in a note if you see one. In South Africa we drive on the left, so a right turn crosses the oncoming traffic. It is often the movement that causes the queue, so count it carefully.

The simulator also names the three turns as left, through and right. <!-- verified: src/sim/observations.ts:15 -->

## Choose when to count

1. **Count the busy hour plus 30 minutes on each side.** That is two hours, for example 06:30 to 08:30. You need the extra time to find where the peak starts and ends. You do not know the peak hour until you have counted.
2. **Count on a Tuesday, Wednesday or Thursday.** Mondays and Fridays are often different. This is a rule of thumb, not a standard.
3. **Avoid public holidays and the days next to them.** Avoid school holidays unless your question is about them. School terms change Cape Town traffic a lot, so write down whether schools were open.
4. **Count the morning and the afternoon peaks separately.** They often use the junction in opposite directions. Each is its own count.
5. **Count a second day if you can.** The second day shows how much one day differs from another. The calibration tool can use one day to fit and a second day to check. <!-- verified: src/sim/observations.ts:24 -->
6. **Write down the date, the weather and anything unusual.** Note a crash, roadworks, an event or a traffic light that was out. A count taken on a bad day is not a normal-day count.

## What you need

- A printed [count sheet](appendix-count-sheet.md) on a clipboard, and two pencils. Paper does not run out of battery and does not freeze.
- A watch or phone with the clock showing. You will start a new column every 15 minutes.
- A free tally-counter app or a spreadsheet on the phone, if you prefer. Paper is better in rain and glare.
- A hat, water and a high-visibility vest. Put them on before you start.
- Two people for a four-way junction: one person watches two approaches. One person can count a T-junction, but slowly and with more errors.

## What to count: classes

Count each vehicle in one class. Use these:

| Your class | What it includes | The simulator's name |
|---|---|---|
| Car | Cars, bakkies, light vans | car |
| Taxi | Minibus taxis | taxi |
| Bus | One bus, including MyCiTi buses | bus, or articulated bus for a long bus that bends in the middle |
| Heavy vehicle | Light and heavy trucks | light truck, heavy truck |

<!-- verified: src/sim/vehicleTypes.ts:71, src/sim/vehicleTypes.ts:85, src/sim/vehicleTypes.ts:99, src/sim/vehicleTypes.ts:113, src/sim/vehicleTypes.ts:127, src/sim/vehicleTypes.ts:141 -->

Count **motorcycles**, **cyclists** and **pedestrians crossing** on separate lines, so that your sheet matches what you saw. The simulator has no motorcycles, cyclists or pedestrians. <!-- verified: docs/user/10-limits-and-known-issues.md:40, src/sim/vehicleTypes.ts:71 --> Leave them out of the numbers you type in, and say so when you write up your results. Pedestrians still matter: a busy crossing can stop right-turners, and the model will not show it.

If you are alone and the junction is busy, count only cars and taxis in the first pass, and "everything else" as one tally. Cars and taxis are usually most of the traffic and behave differently.

## Count step by step

1. **Pick a safe place.** You need to see every approach and the signal heads. A pavement across from the junction, or a shop doorway, is better than a corner where you block pedestrians. See [safety, ethics and privacy](22-safety-ethics-privacy.md).
2. **Label the approaches.** Name each one by the road, and the direction it comes from, for example "Main Road from the north". Use the same names on every sheet. Use the names the map in the simulator shows, so that your counts match when you enter them. <!-- verified: src/sim/observations.ts:19 -->
3. **Fill in the header.** Date, start time, weather, your name, school open or closed, anything unusual.
4. **Start at a round time.** Start at 06:30, not 06:33. Quarter-hour columns are then easy to line up.
5. **For each vehicle that crosses the stop line, make one stroke.** Count it in the row for the movement it makes (left, through or right), in the column for its class. Count it when it crosses the stop line, not when it joins the queue.
6. **Use groups of five.** Make four upright strokes and a diagonal one through them.
7. **Change column every 15 minutes.** Do it on the minute, even in the middle of a vehicle. Late ones go in the next column.
8. **Do not stop.** If you miss a vehicle, carry on and write "missed about 5" in the margin. A rough note is better than a gap.
9. **Take a break only between two-hour blocks.** If you need to rest, ask the second person to cover your approaches.
10. **Add up each column before you leave the pavement.** If a number looks odd, you can still ask yourself why.

## The video method

You can film the junction and count later. This is easier to do well, and you can slow the video down.

1. Film from a safe, public place, with the whole junction in the frame. A wide shot from a higher spot, such as a footbridge or an upper floor you may use, is best.
2. Show the clock on the phone at the start, or note the real start time. Check at the end that the video is still the length you expect.
3. Keep the phone still. Use a tripod or a clamp if you have one, and keep the phone on charge. Two hours of video uses a lot of storage and battery.
4. Count afterwards at half speed, one approach at a time. Pause the video at the end of each 15 minutes, using the clock on the video, and write the tally.
5. Count the same video twice if you can, or ask a friend to count it. If the two counts differ by more than a few vehicles per quarter hour, count it again.

Filming raises questions about permission and about number plates. [Safety, ethics and privacy](22-safety-ethics-privacy.md) covers them. Do not film in a way that makes number plates or faces readable, and delete the video when you have the numbers, unless you have a reason and permission to keep it.

## Find the peak hour and the peak-hour factor

Add the three or four vehicle classes in each 15-minute column to get one total for each quarter hour. Then:

1. Add every run of four quarter hours in a row, for example 06:30 to 07:30, then 06:45 to 07:45, and so on.
2. The run with the highest total is the **peak hour**. The [peak hour](glossary.md#peak-hour) is the busiest 60 minutes of your count. It does not have to start on the hour.
3. Find the busiest single quarter hour inside it.
4. Divide the peak-hour total by four times that busiest quarter hour. The answer is the [peak-hour factor](glossary.md#peak-hour-factor).

Here is an invented example, so you can check your arithmetic. These numbers are not from a real junction.

| Quarter hour starting | Vehicles (all classes, all approaches) |
|---|---|
| 06:30 | 340 |
| 06:45 | 380 |
| 07:00 | 410 |
| 07:15 | 470 |
| 07:30 | 520 |
| 07:45 | 495 |
| 08:00 | 450 |
| 08:15 | 400 |

The highest run of four is 07:15 to 08:15: 470 + 520 + 495 + 450 = 1,935 vehicles. The busiest quarter hour in it is 520. So the peak-hour factor is 1,935 divided by (4 times 520), which is 1,935 divided by 2,080, or about 0.93.

A factor of 1.00 means the traffic was steady across the hour. A lower number means traffic came in a surge. This definition is the one used in the Highway Capacity Manual and in many textbooks. Some sources write it differently, so check which one you are using. See the [University of Idaho traffic lab manual](https://www.webpages.uidaho.edu/niatt_labmanual/Chapters/capacityandlos/theoryandconcepts/PeakHourFactor.htm) for a worked explanation (checked 12 December 2026).

What to do with it:

- Use the **peak-hour total** (1,935 here) as the demand for your baseline run. It is an hourly average.
- A low factor means the worst quarter hour is much heavier than the hour average. A run at the hourly average will understate the worst quarter hour. If your factor is well below 1, you can also try the busiest quarter hour times four as a stress test, and label it as that. There is no agreed "too low" figure that we could verify.

## Convert counts to what the simulator needs

The simulator takes trips as vehicles per hour (veh/h). <!-- verified: public/help.md:81 --> Fractions are fine, and an empty box means none. <!-- verified: public/help.md:81 -->

- Vehicles in 15 minutes, times 4, gives veh/h. For example, 120 vehicles in 15 minutes is 480 veh/h.
- Veh/h divided by 60 gives vehicles per minute (veh/min). 480 veh/h is 8 veh/min.
- Vehicles in the hour already give veh/h. Use the peak-hour total directly.

At **one junction**, the count gives you the trips. Each approach is an entry and an exit. A vehicle that enters from the north and leaves to the east is one trip from the north point to the east point. Add up its through, left and right tallies for the peak hour, and type that number as the rate of each trip. The simulator asks "Where do cars from here go?" for each spawn/exit point and lists the others. <!-- verified: public/help.md:81 -->

For a **corridor** with several junctions, a count at one junction cannot tell you where trips began and ended. Count at every junction. The **Trips from counts** button in the calibration window then makes trips from your counts. <!-- verified: public/help.md:221 --> [Entering your data](27-entering-your-data.md) and [calibration](28-calibration.md) explain how.

For the mix of vehicles, work out the percentage of each class in the peak hour. Each trip has a **Vehicle mix** box where you can type them. <!-- verified: public/help.md:87 --> The app also offers "Cape Town typical (a guess)", which is an estimate, not a count. Your own counts are better. <!-- verified: public/help.md:87 -->

To use the counts for calibration, you can also write them to a CSV file with one row per count: the columns `kind`, `site`, `from`, `to`, `class`, `date`, `start`, `end`, `value` and `set`. <!-- verified: src/sim/observations.ts:11 --> A count row needs a junction (`site`), a start and an end time like 07:15 and 07:30, and a whole number of vehicles. <!-- verified: src/sim/observations.ts:292 --> The `to` column can be a road, or `left`, `through` or `right`. <!-- verified: src/sim/observations.ts:15 --> [Entering your data](27-entering-your-data.md) has the full steps.

## Check your totals

Do these checks before you trust the sheet:

1. **What goes in should come out.** Over the whole period, the total entering the junction should be close to the total leaving it. Compare each exit with the sum of the movements that feed it. A few vehicles will differ, because some were inside the junction at the start or the end. As a rule of thumb, more than about 5% apart means you missed one approach or double-counted another.
2. **Quarter hours should look sensible.** A column that is half the size of its neighbours may mean you looked away.
3. **Classes should look sensible.** If you counted no taxis on a road that you know is full of them, check the sheet.
4. **Compare two counters.** If two of you counted the same approach for 15 minutes, the totals should be within a few vehicles.
5. **Keep the raw sheets.** The numbers you type in are a summary. If someone asks, you can show the paper.

## What is approximate

- Hand counts are usually a little low in heavy traffic, because it is hard to keep up.
- Class decisions are quick. A large bakkie, a minibus that is not a taxi and a small truck can look the same.
- One day is one sample. The same junction on another Tuesday will differ.
- The simulator's view is of an average hour. It cannot show a surge inside a quarter hour unless you test it.

For more, see [what the numbers mean](11-what-the-numbers-mean.md).

## Common mistakes

- Counting only the peak hour, so you cannot tell where the peak is.
- Starting at an odd time, so the columns do not line up.
- Counting vehicles in the queue instead of vehicles that cross the line.
- Using different names for the approaches on different sheets.
- Counting on a day with load-shedding, roadworks or an event, and not writing it down. A signal that is out behaves like a four-way stop, so the count is not a normal day. See [timing the lights](24-timing-the-lights.md).
- Forgetting to keep the counts of each class apart.

## Checklist

- [ ] I wrote my question in one sentence.
- [ ] I chose a Tuesday, Wednesday or Thursday that is not a holiday.
- [ ] I will count for two hours around the expected peak.
- [ ] I have a printed sheet, two pencils and a clock.
- [ ] I read the page on safety and privacy.
- [ ] I wrote the date, weather and anything unusual.
- [ ] I counted in 15-minute columns and added them up before leaving.
- [ ] I found the peak hour and the peak-hour factor.
- [ ] Vehicles in matched vehicles out, to within a few per cent.
- [ ] I converted to veh/h, and I kept the paper sheets.

## Where to go next

- [Timing the lights](24-timing-the-lights.md)
- [Queues and travel times](25-queues-and-travel-times.md)
- [Sanity checks with map apps](26-sanity-checks.md)
- [Entering your data](27-entering-your-data.md)
