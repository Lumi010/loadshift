# Portfolio notes

## Project description

**LoadShift — load-shedding and battery dispatch simulator**

A browser-based decision-support simulator that compares solar-first, backup-first and optimized battery dispatch under user-specified outage windows and electricity rates. It uses dynamic programming on discrete state of charge, reports reliability/cost trade-offs, and includes an offline build and a reproducible experiment suite.

## Academic CV wording

**LoadShift · Independent software project (AI-assisted)**

Built an offline-capable simulator for comparing household battery dispatch during planned load shedding. Modeled dispatch with dynamic programming over discrete battery states, including energy balance, power limits and a reserve. Benchmarked three strategies across 120 synthetic scenarios. With full forecasts, optimized dispatch met essential demand in 86 scenarios versus 24 for the strongest rule-based baseline.

The results describe simulated scenarios. The Karachi historical profile uses NASA POWER irradiance and illustrative demand, outages and prices.

## Walkthrough outline

1. Start with the evening preset and point out the two outage windows and three identical starting conditions.
2. Switch from solar-first to outage-aware. Compare the essential shortfall and higher adjusted cost.
3. Paste a utility-style range and show how the planner previews half-hour rounding.
4. Inspect a slot and explain the energy balance, why the minimum reserve is preserved, and which loads were served.
5. Open forecast stress. Explain why late outages still affected the reactive policy and how perfect foresight changes the result.
6. Show the [engine](../src/engine/) and [independent exhaustive test](../tests/engine.test.js) so the audience can follow the implementation and reproduce the result.
