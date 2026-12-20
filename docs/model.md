# Model and implementation

## Input contract

The version-1 scenario contains 48 half-hour intervals in local time. Each interval supplies essential demand, flexible demand and solar generation in whole watt-hours, a grid on/off flag, and an energy rate in paisa per kWh. The battery specifies capacity, starting and minimum state of charge in multiples of 50 Wh, bus-side power limits in watts, charge/discharge efficiencies in permille, and a replacement-energy rate.

The profile CSV carries the three energy series and PKR/kWh rate. Its time column is `HH:MM`, with exactly one row for each point from `00:00` through `23:30`. Grid availability comes from the scenario editor. The pasted schedule accepts midnight wrapping, merges overlapping time ranges and marks every half-hour touched by an outage as unavailable. Rounding outward can overstate interruption time. The preview gives the original and modeled durations before applying them.

The appliance editor builds the two demand series from wattage, start minute, run time and priority. Each appliance contributes watt-minutes to every interval it overlaps, wrapping at midnight. Each priority series converts cumulative watt-minutes to whole Wh, then differences consecutive cumulative totals. This keeps the daily total within half a Wh of the entered schedule even if many individual intervals contain fractional Wh. Exported scenarios retain the resulting demand series. Appliance names and timing drafts stay in the open editor session.

## Transition and energy balance

At interval `t`, state `s` represents stored energy between minimum reserve and capacity on a 50 Wh lattice. A signed action `d` moves the battery to `s + d`. A positive action consumes `ceil(50 × d / chargeEfficiency)` Wh at the modeled household energy bus. A negative action produces `floor(50 × −d × dischargeEfficiency)` Wh at the bus. Efficiencies in these formulas are fractions between 0.5 and 1. Leading powers are divided by two for the interval limits.

Solar and discharge supply the load. Surplus can charge the battery. When available and configured, the grid can supply the load and additional charging. During an outage, essential demand is served before flexible demand. The model conserves energy per step:

```text
solar + grid import + battery discharge
  = served essential + served flexible + battery charge + unused energy
```

Battery loss is the difference between energy at the bus and the change in stored charge. Export receives no credit. A small excess caused by action granularity appears as unused energy.

The absolute reserve is enforced even during outages. A 50 Wh action step can leave a small unmet load that a continuous controller could cover. The same lattice, efficiencies, reserve and power limits apply to every strategy.

## Dynamic programming

The cost for a path is the ordered tuple of unserved essential Wh, unserved flexible Wh, adjusted grid cost, and total battery movement. Compare tuples lexicographically. This expresses a strict priority for reliability and avoids combining unlike quantities with arbitrary weights.

```text
V[t, s] = lexicographic_min over feasible d:
          immediate_outcome[t, s, d] + V[t + 1, s + d]
```

The terminal value charges for hypothetically replacing energy below the starting charge. It uses the configured rate and the charge efficiency. An ending surplus receives zero terminal credit. The adjustment makes depletion visible in comparisons. It does not claim a real bill or require the terminal charge to equal the starting charge.

The planner computes values backward and reconstructs the schedule forward from the starting state. For a horizon of T intervals, S battery states and at most A feasible actions per state, time is bounded by O(T × S × A). The basic solver retains two rows of values and a T × S policy. For forecast stress it retains all T + 1 value rows so a reactive policy can cheaply evaluate the current observation against the original forecast for the rest of the day.

Integer units preserve exact costs within input bounds. Multiplying grid Wh by paisa/kWh produces thousandths of a paisa. Division and formatting are postponed to display or export. The closure cost and unused battery energy remain visible in the trace.

The **Flexible load** analysis keeps essential shortfall first. It then varies the value assigned to each kWh of flexible load that is missed and minimizes that penalty plus adjusted grid cost. If two schedules tie on cost plus penalty, less flexible shortfall wins. The interface reports the actual adjusted cost separately from the penalty. A sweep of these values shows sample trade-offs; the lexicographic schedule is shown as the "Serve all possible" endpoint.

## Experiment controls

- **Fixed schedule.** Replay original battery actions under changed inputs, clipping actions that are physically infeasible. It cannot replace the planned action with an independently chosen response.
- **React each slot.** See only the current interval’s measurements. Choose today’s action using its actual conditions and the original forecast value for all later intervals.
- **Perfect foresight.** Replan using the full altered scenario. This comparison provides an achievable lower bound on essential shortfall within the model and common initial state.
- **Capacity sweep.** Scale initial charge and reserve as proportions while comparing each candidate size. This is a separate experiment from the minimum-size search.
- **Minimum modeled capacity.** Hold absolute starting charge, reserve and power limits fixed. Increasing capacity adds battery states without invalidating existing schedules, so binary search finds the first feasible size for the specified essential shortfall target.

## Multi-day experiment

The command-line sequence takes two to seven day profiles with shared battery settings. The first profile specifies the starting charge. Every strategy carries its ending charge into the next day. The full-horizon planner solves the concatenated intervals in one pass. The rolling planner solves each day using that day's forecast, with its usual closing replacement adjustment at the day's starting charge. For reporting, all strategies count actual modeled imports across the whole sequence and apply a single closing adjustment on the final day. CSV export records both the day index and local slot time.

## Deliberate limits

The simulator assumes AC-side solar availability during a grid interruption. A grid-tied installation can behave differently. Efficiency and battery power limits are constant throughout the day. When available, the grid can supply any modeled demand; individual household connection limits are outside the model. Charging and discharging are mutually exclusive per interval. The model treats loads as energy demands rather than scheduling appliance start times. It excludes reserve policy changes, temperature, battery chemistry, maintenance and installation constraints. Measurements from an actual system would be needed to compare modeled output with operation in a home.
