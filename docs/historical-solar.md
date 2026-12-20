# Karachi historical solar fixture

The Karachi preset uses the public NASA POWER `ALLSKY_SFC_SW_DWN` series for **12 June 2025 in Pakistan time** at **24.86° N, 67.01° E**. This location is a public city reference point. The source supplies hourly horizontal irradiance in Wh/m². NASA POWER derives this gridded series from earth-observation and modeling products. [Hourly method and query options](https://power.larc.nasa.gov/docs/services/api/temporal/hourly/) · [Direct data response](https://power.larc.nasa.gov/api/temporal/hourly/point?parameters=ALLSKY_SFC_SW_DWN&community=RE&latitude=24.86&longitude=67.01&start=20250611&end=20250612&format=JSON&time-standard=UTC)

The [versioned sample](../src/engine/karachi-solar.js) stores the 24 source values. A Pakistan calendar day starts at 19:00 UTC on the prior date. The converter selects those 24 UTC hours explicitly, rejects fill values or mismatched units, and estimates hourly PV energy as:

```text
estimated Wh = hourly Wh/m² × array Watts at standard conditions / 1,000 × performance factor
```

This example uses a hypothetical **2,000 W** array and constant **0.78** performance factor. The converted integer Wh is split between the two half-hour intervals, preserving every hourly total. Orientation, shading, cloud variation within an hour, temperature and inverter behavior are outside the approximation. The household load, outage windows, battery and rate remain illustrative. This example is outside the synthetic benchmark suite.

## Recreate the import

```bash
npm run power-profile -- --date 2025-06-12 --raw
npm run power-profile -- --date 2025-06-12 --out karachi-profile.csv
npm run simulate -- --preset karachi
```

Import the CSV in **Load, solar and advanced inputs → Edit 48-slot profile**. The CLI can fetch another date or coordinates and accept other array and performance settings. The website uses the bundled data and makes no automatic NASA API requests.

Solar data are credited to the NASA Langley Research Center POWER Project, funded through NASA’s Earth Science/Applied Science program. [Acknowledgements and reference guidance](https://power.larc.nasa.gov/docs/referencing/)
