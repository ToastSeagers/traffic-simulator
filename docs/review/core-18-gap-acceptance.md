# CORE-18: why the side road passes fewer cars than gap acceptance theory

Investigation only. Nothing in `src/` changed. Run on 12 December 2026 against `main` at `69aa335`.

## Short answer

The model is mostly doing something defensible, and the formula assumes two things the model does not do. The 18 to 42% shortfall splits into two causes:

1. **The main stream is not Poisson (3% to 20% of the formula).** The formula assumes main-road cars arrive at random, with many very short headways and so many long gaps between bunches. In the model every car follows the one ahead at 1.6 s or more (IDM time gap 1.2 s plus the car's own length and 2 m). Fewer than 0.5% of main-road headways in any run were under 1.5 s. A Poisson stream at 800 veh/h would have 28% of them under 1.5 s. With bunching removed, fewer long gaps exist.
2. **A side car needs about 7.5 s from front to back, not 6.2 s (the rest of the shortfall).** The gap check only looks forward, at the next main car. Behind the previous main car, IDM makes the side car wait about 2.3 s (shortest 2.2 s) before it can pull out, because it follows that car onto the exit road. The HCM critical gap is the whole gap between two main cars, so it already contains that time. The model counts it a second time. The shortest gap a side car ever used was 7.5 s, which is `tc` plus 1.3 s.

Not causes: the gap definition (it is a time lag at the stop line, as theory says), needing gaps in both directions (only one stream conflicts), the follow-up rule (it is the HCM rule, and loosening it gains only 5 to 9%), and impatience (there is none, but adding it does not close the gap).

Lowering the critical gap closes most of cause 2, but it makes main-road cars brake hard. That is the price, so the recommendation is to **document the difference with the measured figures rather than change the rule** (section 6).

## 1. What "gap" means in the code

Files: `src/sim/junctions.ts` (`canEnter`, `requiredLag`, `gatherConflicting`), `src/sim/physics.ts` (`giveWayDistance`), `src/sim/params.ts` (`gap`).

- **It is a forecast lag, not a measured headway.** For each vehicle on a conflicting movement, `timeToLine` is the earliest time its front can reach its own stop line, from `arrivalTimeUnderLimit(distance, speed, v0, a, b, lineSpeed)`. That assumes the car accelerates at full `a` up to its desired speed `v0`, so it is the optimistic (earliest) arrival. The stop line is the node centre; there is no setback, so the stop line and the conflict point are the same place for a merge.
- **The test** (`canEnter`) is `other.timeToLine - own.timeToLine >= requiredLag` for every conflicting vehicle of a smaller rank. So it is the HCM "lag" (time until the next main car arrives), measured from when the side car reaches the line, not the gap between two main cars.
- **The asking car's own time.** Only the front car of a lane asks (`v.ahead === null`), once it is within its braking distance plus 10 m. A moving car uses its own arrival time. A stopped car uses the arrival time from `distance - s0` (it rests 2 m short, and that creep is not counted, CORE-16), so about 0, plus the 0.3 s start-up reaction.
- **The previous main car is not part of the test.** A main car already past the line (`inZone`) only blocks a crossing movement. A merge is skipped (`canEnter`, "Merging traffic is the leader search's business"). So the clearance behind it is left to IDM following, which `canEnter` does not know about.
- **Commitment.** When the answer is yes and the car cannot stop, is within 1 m, or is stopped within `s0 + 1` of the line, it commits and is never asked again.
- **Follow-up car.** A car that would reach the line less than `followUp + 1` s after the last one crossed counts as following. It needs `max(tc - tf, tc + n * tf - sinceFirst)`, which is the HCM rule: the gap must last to `tc + n * tf` after the first car went. A new follower is evaluated only after the car ahead has left the road, so it is asked from rest about 7 m back.
- **Impatience.** None. There is no waiting-time term anywhere in `src/sim` (searched for impatient, wait, waited).

Which main-road streams each side movement must clear (left-hand driving, T-junction example, `none`):

| Movement | Class | tc / tf | Gives way to |
|---|---|---|---|
| side to main west (left, a merge) | `minorLeft` | 6.2 / 3.3 s | main east to main west only (merge) |
| side to main east (right) | `minorRight` | 7.1 / 3.5 s | main west to main east (merge), main west to side (cross), main east to main west (cross) |

The exercise only sends side cars to main west, so only one stream conflicts. "Gaps in both directions at once" applies to the side right turn, which the exercise does not use. The script prints this table from the real junction builder.

## 2. Method

`scripts/core18-gap-acceptance.ts` (run `node scripts/core18-gap-acceptance.mjs` from the repository root; about 2 minutes in full, `--quick` is 3 seeds and 2 flows, `--only name,name` picks variants, `--runs n` sets the seeds).

- Set-up as in `docs/user/40-learning-traffic-engineering.md`, exercise 7: the **T-junction with a light** example (`public/examples/t-junction.json`) with the junction type set to `none`. Demand is main east to main west `q` veh/h and side to main west 600 veh/h; all other trips empty. 5 min warm-up, 30 min measured, seeds 1 to 10, `q` of 200, 400, 600 and 800.
- The runs use the real `Simulation`. Side cars passed are counted when a vehicle moves from the side road onto main west after the warm-up. The unpatched code gives 582, 535, 351 and 224 veh/h at 200, 400, 600 and 800: the figures on page 40 (439 at 500 was not re-run). The formula is `c = v e^(-v tc/3600) / (1 - e^(-v tf/3600))` with `tc` 6.2 s and `tf` 3.3 s (the side-left class, `params.ts:56`; the brief's 6.5 and 4.0 are the through class and give a different curve), which gives 846, 654, 505 and 388.
- Each variant changes one thing. The change is made on a **copy of `PhysicsEngine.giveWayDistance` that the script puts on the prototype at run time**. The copy with no change (`baseline`) matches the unpatched code to the last digit on every cell.
- A second set of runs asks for 1,800 veh/h from the side road, so the side road is always saturated. That gives the true capacity. The 600 veh/h runs are what page 40 shows; they cannot exceed 600, so at 200 veh/h they say nothing about capacity.
- Extra columns in the script's output: main cars that passed; "HCM on the gaps offered", which applies the HCM rule (a gap takes `1 + floor((g - tc) / tf)` cars) to the gaps between main cars that the run actually produced; the effective `tc` that would make the formula match; the shortest gap a side car used; the mean lag behind the main car before; the share of main cars that braked harder than 3 m/s squared and the hardest braking.

## 3. Results

Side cars passed in veh/h, mean of 10 runs. "Cap." is the 1,800 veh/h run; "600" is the page 40 run. The % is of the formula (for "600" at 200 veh/h, the formula is above demand, so 69% just means the side road passed all 600).

| Variant | | 200 | 400 | 600 | 800 |
|---|---|---|---|---|---|
| **Formula** | | 846 | 654 | 505 | 388 |
| **HCM rule on the gaps the model's main road offered** | cap. | 824 | 620 | 461 | 311 |
| **Unchanged (the finding)** | 600 | 582 | 535 | 351 | 224 |
| | cap. | 907 | 548 | 351 | 223 |
| Own start-up not charged to the gap | 600 | 582 | 539 | 359 | 230 |
| | cap. | 909 | 553 | 359 | 230 |
| Own time counted from 2 m short (before CORE-16) | 600 | 582 | 516 | 316 | 184 |
| | cap. | 900 | 526 | 316 | 184 |
| Follower needs a full critical gap | 600 | 582 | 563 | 375 | 235 |
| | cap. | 979 | 595 | 376 | 235 |
| Impatience (tc down 0.1 s per second waited, to 2 s less) | 600 | 582 | 554 | 390 | 268 |
| | cap. | 921 | 575 | 390 | 268 |
| Main car arrival at its present speed, not at best | 600 | 582 | 544 | 367 | 238 |
| | cap. | 915 | 562 | 367 | 238 |
| Main stream exact Poisson (injected as the test does) | 600 | 584 | 532 | 340 | 211 |
| | cap. | 895 | 539 | 340 | 212 |
| Side cars accelerate at 2.0 m/s squared (car: 1.5) | 600 | 583 | 561 | 376 | 238 |
| | cap. | 974 | 588 | 376 | 238 |
| Side cars accelerate at 3.0 m/s squared | 600 | 583 | 582 | 407 | 256 |
| | cap. | 1,048 | 647 | 408 | 256 |
| Decision asks tc - 1.0 s | 600 | 581 | 568 | 412 | 278 |
| | cap. | 942 | 599 | 412 | 278 |
| Decision asks tc - 1.8 s | 600 | 582 | 583 | 460 | 325 |
| | cap. | 971 | 644 | 460 | 325 |
| Decision asks tc - 2.2 s | 600 | 582 | 583 | 484 | 352 |
| | cap. | 984 | 669 | 484 | 352 |
| Decision asks tc - 2.6 s | 600 | 583 | 584 | 511 | 376 |
| | cap. | 1,001 | 692 | 513 | 376 |
| Side cars 2.5 m/s squared and tc - 1.0 s | 600 | 583 | 584 | 459 | 310 |
| | cap. | 1,053 | 681 | 459 | 310 |
| Decision asks tc + 1.0 s (control) | 600 | 582 | 490 | 298 | 183 |
| | cap. | 870 | 494 | 298 | 183 |

Read each suspect against the unchanged row:

| Suspect | Verdict |
|---|---|
| Gap measured to the conflict point, not as a headway at the line | **Not a cause.** The code measures a time lag at the stop line, which is the conflict point for this merge. Removing the 0.3 s start-up from the asking car gives 539, 359, 230: +1 to 3%. Charging the creep as well (the pre-CORE-16 rule) makes it worse. |
| Gaps needed in both directions at once | **Not a cause.** Only one stream conflicts (section 1), the other direction carries nothing. |
| Follower needs a full critical gap instead of the follow-up time | **Not a cause.** The code does not do this: a follower uses the HCM chain (the gap must last to `tc + n * tf` after the first car went). The variant tested is the opposite extreme, each follower treated as a fresh car needing only `tc` from its own arrival. It adds 5 to 9% (979, 595, 376, 235 saturated), so the whole follow-up rule is worth at most that. Measured follower headway is 2.6 to 3.0 s, below `tf` 3.3 s, so followers are not the bottleneck. |
| No impatience | **Real difference, not the cause.** There is no impatience, but adding a generous one lifts 224 to 268 only, and some main cars then brake at 9 m/s squared (section 5). |
| Acceleration from a standstill eating into the gap | **Small.** Faster side-car acceleration helps a little (2.0: +6%, 3.0: +14% at 800). The check already charges only 0.3 s of start-up. |
| Main stream shape | **A cause, 3 to 20%.** See section 4. |
| Previous main car's clearance not in the check | **The main cause.** See section 4. |
| Optimistic "at best" arrival for main cars | Small: +6% at 800. |

## 4. The cause, with the numbers

Take the saturated side road. The shortfall from the formula is made of two steps:

| Main veh/h | Formula | After the main stream's shape (HCM rule on the gaps offered) | Model | Step 1: stream shape | Step 2: clearance and merge |
|---|---|---|---|---|---|
| 200 | 846 | 824 | 907 | -3% | +10% |
| 400 | 654 | 620 | 548 | -5% | -12% |
| 600 | 505 | 461 | 351 | -9% | -24% |
| 800 | 388 | 311 | 223 | -20% | -28% |

**Step 1, stream shape.** Main headways in the model are shifted: under 0.5% are below 1.5 s (a Poisson stream has 8%, 15%, 22% and 28% at the four flows). The spread of headways (standard deviation over mean) is 0.99, 0.95, 0.90 and 0.86 against 1 for Poisson. At 800 veh/h that removes 20% of the capacity before any side car moves. The "exact Poisson" row confirms it is not the spawning: the injected stream gives no more (211, not 224), because it too is held to a 12 m minimum spacing and then to IDM following.

**Step 2, rear clearance.** The shortest gap any side car used was 7.5 s (7.6, 7.5, 7.5, 7.5 s) against `tc` 6.2 s, and the mean lag behind the main car that passed just before it was 2.3 s (shortest 2.2 s). The decision rule requires 6.2 s only ahead (plus 0.3 s start-up); IDM then adds roughly 2.3 s behind. Fitting the formula to each saturated result gives an effective `tc` of 8.0, 8.7 and 8.9 s at 400, 600 and 800 (with stream shape included). The capacity falls steeply with `tc` because `e^(-v tc/3600)` is exponential in it, so an extra 1.3 s costs 24% at 600 veh/h and 28% at 800.

At 200 veh/h the model is above the formula (+7%) because the follower headway (2.6 s) is shorter than the 3.3 s the formula assumes, and in long gaps the followers dominate. This does not appear in page 40, where the side road is demand limited.

## 5. What a fix costs: the main road brakes hard

Each row below lowers what the decision asks. Capacity improves, but main cars start to brake hard where the side car has pulled out too close.

| Decision asks | Side cars at 600 asked (200, 400, 600, 800) | Main cars braking harder than 3 m/s squared (at 800 veh/h) | Hardest braking seen |
|---|---|---|---|
| tc (as now) | 582, 535, 351, 224 | 0.0% | 2.5 |
| tc - 0.5 s | 582, 553, 382, 249 | 0.2% | 3.3 |
| tc - 1.0 s | 581, 568, 412, 278 | 2.4% | 4.7 |
| tc - 1.8 s | 582, 583, 460, 325 | 6.5% | 8.6 |
| tc - 2.2 s | 582, 583, 484, 352 | 8.5% | 9.0 (the cap) |
| tc - 2.6 s | 583, 584, 511, 376 | 10.7% | 9.0 |
| Side cars 2.5 m/s squared and tc - 1.0 s | 583, 584, 459, 310 | 0.1% | 3.3 |

A real driver would not take a gap that makes the main driver brake at 9 m/s squared. So the extra 1.3 s the model needs is largely the model keeping the main road undisturbed, from a car that starts from rest at 1.5 m/s squared and has to merge into traffic at 60 km/h. The HCM `tc` is an average of gaps drivers accepted in the field, where main-road drivers did slow down and the minor driver pulled away faster.

The main-road delay stays under 2 s in every row above (0.5 to 1.7 s). That was true before and is why page 40 says the main road "never noticed".

## 6. Recommendation

**Document the difference, do not change the rule.** This meets the second branch of CORE-18's "done when" (the difference is explained on pages 10 and 40 with the measured figures). The first branch (within about 10% across 200 to 800 veh/h) is reachable only by asking `tc - 2.4 s` or less, and that brings hard braking to 9 to 11% of main cars at 800 veh/h, which is a worse model.

What to write (for the follow-up edit to the user pages, not made here):

- Page 40, exercise 7: replace "We did not find out why" with the two causes and the table in section 4. Say the model needs about 7.5 s from front to back (shortest gap used), because the car behind a main car waits about 2.3 s for it to clear, and that main-road cars in the model keep at least about 1.6 s apart, so the stream has fewer long gaps than a random one. Replace "We did not find an impatience rule" with: there is none, and giving it one does not close the gap.
- Page 10 (limits): add a row "Side roads pass fewer cars than the textbook formula", 18 to 42% fewer at 400 to 800 veh/h main flow, accepted, with the measured figures.
- The test comment in `tests/sim/physics.test.ts` (the `it.fails` cases at 600 and 900) is still right; its explanation of "rear clearance of about 2.2 s" is this finding.

**If Toast wants it closer anyway,** the least risky change is to make side cars pull away faster and lower the decision's gap a little together: a minor-road acceleration of 2.5 m/s squared with `tc` less 1.0 s. Expected side cars at 600 asked: 584, 584, 459, 310 (400: 89% of the formula, 600: 91%, 800: 80%), with hard braking in 0.1% of main cars. Risks:

- It touches the car's acceleration for one class of movement, which the discharge calibration (1,680 veh/h per lane, page 40 exercise 1) does not cover, or it needs a new parameter in `params.ts` for the minor-road start-up, which is a behaviour change that needs its own task and tests.
- Any change to `tc` or to the minor-road start changes every priority junction. The bench network has six priority junctions (`scripts/bench.ts`), so the bench digest `7add7ff8` **would change** and must be updated deliberately. The golden snapshot (Kenilworth, `examples/kenilworth-murray-road.json`) has one traffic light and three entry and exit points and no priority junction, so a change limited to the `minorLeft`, `minorThrough` and `minorRight` values should leave it alone; a change to the shared check would not (the right turn on green uses the same check). I did not run either to confirm; any such change needs both run and its own `golden:` commit.
- Even then it would not reach the 10% target at 800 veh/h (80%).

A documentation-only change leaves the golden snapshot and the bench digest `7add7ff8` untouched (checked: `npm run bench` still prints `7add7ff8` on this branch).

## 7. How to reproduce

```
node scripts/core18-gap-acceptance.mjs                       # everything, 10 seeds
node scripts/core18-gap-acceptance.mjs --quick               # 3 seeds, flows 400 and 800
node scripts/core18-gap-acceptance.mjs --only baseline,tc-1.0 --runs 10
```

It prints the junction's movements, then one markdown table per variant. The list of variants is `VARIANTS` at the top of the script; add one with a name and a field. The script bundles itself with Vite (as `npm run bench` does) and reads only `public/examples/t-junction.json`.
