# LoadShift

**Can a household keep its essential load running through a planned power cut?** LoadShift compares three battery dispatch strategies on the same 24-hour scenario. Enter an outage schedule, solar generation, electricity rates and essential or flexible demand. The simulator shows which energy was served, what the battery did and how much grid energy each strategy used.

[Open the live planner](https://lumi010.github.io/loadshift/) · [Start with the Karachi solar example](https://lumi010.github.io/loadshift/?preset=karachi)

![LoadShift planner showing the evening-outage scenario and its dispatch charts](docs/media/planner.webp)

## Run it

Requires **Node.js 22 or later**. The planner itself has no runtime dependencies.

```bash
npm start
```

Open [the local planner](http://127.0.0.1:4173). Start with **Home · evening cuts**, switch between the three strategy tabs, then change an outage or battery setting and rerun. **Paste schedule** accepts utility-style ranges such as `1035~1205`. It previews any increase in modeled outage time caused by rounding outward to half-hour boundaries.

- Build a demand profile from appliance wattages and run times, enter half-hour values directly, or import a [profile CSV](scenarios/home-profile.csv).
- Save scenarios to your browser or export a [scenario JSON](scenarios/home-evening.json) for a portable copy.
- Download the dispatch CSV to inspect every interval in a spreadsheet.
- Use the battery-size search to check a zero-shortfall target under fixed starting charge, reserve and power limits.
- Compare the cost of serving more flexible load while protecting essential demand.
- Use forecast stress to see how the schedule changes under clouds, a later outage or higher essential demand.
- Add an overnight outage to see how the amount of charge carried across midnight affects the next day. The two-day table and CSV compare the planners with different forecast horizons.
- Try **Karachi · historical solar** to compare policies using a satellite-derived irradiance profile. The [data note](docs/historical-solar.md) explains the PV approximation and how to recreate the import.

The static build caches its own assets for offline use after the first successful visit:

```bash
npm run build
node scripts/serve.mjs --dist --port 4175
```

## What the comparison shows

| Strategy | Decision rule |
| --- | --- |
| **Solar-first** | Use solar for the current load and store surplus. Discharge for shortages. |
| **Backup-first** | Hold battery energy when the grid is available. If grid charging is allowed, refill to the starting level. Discharge during outages. |
| **Outage-aware** | Use dynamic programming over 50 Wh battery states. Protect essential energy first, then flexible energy, then minimize adjusted grid cost. |

In the synthetic evening preset, unserved essential energy was **0.92 kWh** with solar-first, **0.23 kWh** with backup-first, and **0 kWh** with outage-aware dispatch. The outage-aware strategy’s adjusted grid cost was **Rs 235.27**, compared with **Rs 169.43** for solar-first. The reliability improvement came with higher modeled energy cost in that case.

Over **120 synthetic days**, the outage-aware plan served all essential demand on **86 days**, compared with **24** for backup-first and **11** for solar-first. Each strategy received the same scenario inputs. The outage-aware plan had access to that day’s full outage, load and solar schedule. See the [experiment protocol and results](docs/evaluation.md) for the forecast assumptions, case mix and reproducible command.

## Architecture

```mermaid
flowchart LR
  F["Scenario editor / CSV / JSON"] --> V["Scenario validation"]
  V --> W["Web Worker"]
  W --> D["Battery dispatch model"]
  D --> S["Three dispatch strategies"]
  S --> A["Results, stress tests and sizing"]
  A --> U["Dashboard and CSV export"]
  V --> I["Local IndexedDB storage"]
  C["Node CLI and tests"] --> D
```

- [Engine](src/engine/) handles validation, physical flows, dispatch policies, scenario analysis and export. It has no DOM or storage dependency.
- [Browser](src/ui/) owns forms, rendering, browser persistence and the worker boundary.
- [Command line](scripts/) reuses the same engine for experiments and supplies the static server and deployment build.
- [Technical notes](docs/model.md) describe the state model, units, recurrence, rounding and limits.

## Verify and reproduce

```bash
npm test
npm run simulate -- --preset evening --stress
npm run simulate-sequence -- --preset evening --file scenarios/home-midnight.json
npm run benchmark -- --seed 42891 --per-preset 40
```

The sequence command carries charge across midnight for two to seven days. The included example compares advance knowledge of a midnight outage with planning one day at a time. See the [two-day experiment](docs/evaluation.md#planning-across-midnight).

Add `--forecast` to the benchmark to compare fixed and reactive planners under the same forecast errors. The resulting reliability and cost figures are in the [forecast experiment](docs/evaluation.md#repeat-the-experiment-under-forecast-errors).

To run the browser tests:

```bash
npm ci
npx playwright install chromium
npm run test:browser
```

The engine tests cover energy conservation, independent exhaustive verification on a small case, bounded charge and discharge, CSV validation, and sizing. The browser suite covers editing, saving, reloading, downloading, running on a compact screen, and reloading the built app offline.

## Local context and scope

K-Electric publishes feeder-specific load-shedding and maintenance schedules. Use its official lookup to obtain the schedule for your feeder, then paste the time ranges here. LoadShift never needs an account number. [K-Electric schedule](https://ke.com.pk/load-shed-schedule/)

Preset demand, outage windows and PKR rates are illustrative. In the Karachi preset only the irradiance comes from historical data. The browser planner covers one day and treats outages as known inputs. The model excludes taxes, fixed fees, export credits, inverter standby load and battery ageing. Use the results to explore dispatch decisions and battery trade-offs. Household electrical design and billing depend on measurements, equipment and tariff details outside the model. Scenarios stay on your device unless you export and share them.
