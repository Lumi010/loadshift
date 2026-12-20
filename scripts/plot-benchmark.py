"""Generate an annotated benchmark figure from the project CLI."""
import argparse
import json
from pathlib import Path
import subprocess

import matplotlib.pyplot as plt
from matplotlib.ticker import MaxNLocator

ROOT = Path(__file__).resolve().parents[1]
POLICIES = {
    "solarFirst": ("Solar-first", "#748d86"),
    "backupFirst": ("Backup-first", "#be8351"),
    "outageAware": ("Outage-aware", "#14624f"),
}
METRICS = [
    ("daysWithoutEssentialShortfall", "Days fully served", "out of {days} days", "{:.0f}"),
    ("meanEssentialShortfallKWh", "Mean essential shortfall", "kWh per day", "{:.3f}"),
    ("meanAdjustedCostPKR", "Mean adjusted grid cost", "PKR per day", "{:,.2f}"),
]


def render(data, output):
    suite = data["suite"]
    days = suite["numberOfDays"]
    paper = "#f3f5f1"
    ink = "#182a25"
    plt.rcParams.update({
        "font.family": "DejaVu Sans",
        "figure.facecolor": paper,
        "axes.facecolor": paper,
        "text.color": ink,
        "axes.labelcolor": ink,
        "xtick.color": "#50645b",
        "ytick.color": "#334c41",
    })
    figure, axes = plt.subplots(1, 3, figsize=(12, 3.4), sharey=True)
    figure.subplots_adjust(left=.125, right=.976, top=.73, bottom=.24, wspace=.3)
    figure.text(.075, .91, "How the three strategies performed", fontsize=18, fontweight="bold")
    figure.text(.075, .832, f"{days} simulated days with the same modeled inputs for each strategy",
                fontsize=10.5, color="#50645b")

    labels = [label for label, _ in POLICIES.values()]
    colors = [color for _, color in POLICIES.values()]
    for index, (axis, (metric, title, units, pattern)) in enumerate(zip(axes, METRICS)):
        values = [suite[policy][metric] for policy in POLICIES]
        bars = axis.barh(labels, values, color=colors, height=.52, zorder=3)
        axis.set_title(title, fontweight="bold", fontsize=10.5, loc="left", pad=11)
        axis.set_xlabel(units.format(days=days), fontsize=9)
        axis.set_xlim(0, max(values) * 1.23)
        axis.bar_label(bars, labels=[pattern.format(value) for value in values], padding=5, fontsize=9)
        axis.grid(axis="x", color="#d6e0d6", linewidth=.6, zorder=0)
        axis.tick_params(axis="both", length=0, labelsize=9)
        axis.tick_params(axis="y", labelleft=(index == 0))
        axis.xaxis.set_major_locator(MaxNLocator(4))
        for spine in axis.spines.values():
            spine.set_visible(False)
    axes[0].invert_yaxis()
    figure.text(.075, .067,
                f"Seed {data['seed']}  ·  Synthetic profiles  ·  Outage-aware knows the full forecast",
                fontsize=9, color="#4f6659")
    figure.savefig(output, dpi=150)
    plt.close(figure)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=ROOT / "docs" / "media" / "benchmark.png")
    parser.add_argument("--seed", type=int, default=42891)
    parser.add_argument("--per-preset", type=int, default=40)
    args = parser.parse_args()
    command = ["node", "scripts/benchmark.mjs", "--seed", str(args.seed), "--per-preset", str(args.per_preset)]
    result = subprocess.run(command, cwd=ROOT, capture_output=True, text=True, encoding="utf-8", check=True)
    render(json.loads(result.stdout), args.output)


if __name__ == "__main__":
    main()
