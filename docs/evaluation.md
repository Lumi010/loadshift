# Reproducible evaluation

## Question

Does scheduling the battery around planned outages improve essential-load service under the same storage, solar, demand and tariff assumptions? How much of the result depends on a correct forecast?

## Deterministic suite

Run:

```bash
npm run benchmark -- --seed 42891 --per-preset 40
```

This evaluates 40 variations for each of three synthetic profiles: a home with evening cuts, a low-solar home and a shop with daytime cuts. The seed generates solar multipliers between 0.35 and 1.05, demand multipliers between 0.85 and 1.35, and a common daily outage shift between −1 and +1 hour. The same variants go through all three dispatch strategies. Profiles and rates illustrate behavior rather than representing measured Pakistani households.

![Bar charts comparing essential coverage, mean shortfall and adjusted cost across the three policies](media/benchmark.png)

| Metric across 120 days | Solar-first | Backup-first | Outage-aware |
| --- | ---: | ---: | ---: |
| Days with zero essential shortfall | 11 | 24 | 86 |
| Mean essential shortfall (kWh/day) | 1.323 | 0.820 | 0.069 |
| 95th-percentile essential shortfall (kWh/day) | 2.584 | 2.052 | 0.458 |
| Mean adjusted grid cost (PKR/day) | 327.57 | 391.95 | 388.47 |

The outage-aware strategy is designed to improve the first two objectives when events are known. The benchmark quantifies the trade-off on the fixture suite and does not establish field effectiveness. Its mean adjusted cost is higher than solar-first in this suite. Absolute cost changes with the user’s rates and scenario. Runtime is reported separately for the current machine and varies independently of the energy outcomes.

To redraw the figure, run `python scripts/plot-benchmark.py` with Matplotlib available in your Python environment. The script reads the result of the same Node benchmark.

## Forecast stress on the evening scenario

```bash
npm run simulate -- --preset evening --stress
```

| Perturbation | Fixed plan (essential kWh missed) | React at each slot | Perfect foresight |
| --- | ---: | ---: | ---: |
| Solar falls 35% | 0.460 | 0 | 0 |
| Outages start 1 hour later | 0.460 | 0.460 | 0 |
| Essential demand rises 25% | 0.195 | 0.111 | 0 |

A controller that can respond to current conditions can still run short later. In the delayed-outage scenario, seeing a single interval cannot reveal the timing of the rest of the outage. Compare these cases before presenting the perfect-forecast result as achievable with imperfect schedules.

### Repeat the experiment under forecast errors

```bash
npm run benchmark -- --seed 42891 --per-preset 40 --forecast
```

The fixed and reactive policies start with the original, unperturbed forecast for each preset. They face the same 120 realized scenarios used in the first benchmark. The fixed policy clips its original actions to feasible limits. The reactive policy sees the current interval, with no update to its later forecast. The perfect-foresight run uses the entire realized day.

| Metric across 120 days | Fixed schedule | Reactive schedule | Perfect foresight |
| --- | ---: | ---: | ---: |
| Days with zero essential shortfall | 7 | 34 | 86 |
| Mean essential shortfall (kWh/day) | 0.563 | 0.348 | 0.069 |
| 95th-percentile essential shortfall (kWh/day) | 1.216 | 1.250 | 0.458 |
| Mean adjusted grid cost (PKR/day) | 351.02 | 386.18 | 388.47 |

Reacting reduced average shortfall and increased cost. Its 95th-percentile shortfall was slightly higher than the fixed plan’s. The modeled forecast errors deliberately include lower solar days, so the figures describe this test suite.

## Planning across midnight

Use the browser's **Overnight outage** tab for a quick two-day comparison. Day two repeats day one's demand, solar, prices and outages, with a configurable outage added at midnight. The command below instead uses a separate second-day profile with higher overnight demand.

![LoadShift chart comparing two battery plans across midnight with identical hardware and starting charge](media/overnight.webp)

```bash
npm run simulate-sequence -- --preset evening --file scenarios/home-midnight.json
```

The second day adds a synthetic midnight-to-03:00 outage. The rolling planner enters day two with **0.30 kWh** (its reserve) and misses **1.11 kWh** of essential demand across the two days. With the complete two-day forecast, the optimizer brings **1.80 kWh** into day two and serves all essential demand. It costs **Rs 496.73** versus **Rs 435.39** for rolling day-ahead. The two strategies use identical equipment and start day one at the same charge. Daily replacement-rate incentives affect the rolling plan, so this is a comparison of the specified planning policies under their respective forecasts.

## Verification

- Every tested interval must satisfy energy conservation, valid battery limits, mutually exclusive charging and discharging, and zero import when the grid is off.
- A tiny asymmetric scenario is solved independently by enumerating every feasible path. The dynamic program must return the same lexicographic objective.
- Seeded property tests compare the optimal objective against both feasible baselines and validate all flows.
- A causality test checks that changing future observations leaves all prior reactive actions unchanged.
- Import/export tests check the strict units, 48-slot schema and user-editable CSV paths.
