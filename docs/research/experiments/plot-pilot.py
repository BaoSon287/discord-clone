#!/usr/bin/env python3
"""Plot measured pilot outputs. Install matplotlib==3.10.9 in a virtualenv."""

import argparse
import csv
import json
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

ACTIONS = ["PLAY", "PAUSE", "SEEK", "LATE_JOIN", "RECONNECT"]
CONDITIONS = ["baseline", "delay"]
LABELS = {"baseline": "Baseline", "delay": "+75 ms/chiều"}
COLORS = {"baseline": "#176e94", "delay": "#a3422a"}


def configure():
    plt.rcParams.update({
        "font.family": "DejaVu Sans", "font.size": 10, "axes.spines.top": False,
        "axes.spines.right": False, "axes.grid": True, "grid.color": "#dce4ea",
        "axes.axisbelow": True, "axes.labelcolor": "#23313c", "text.color": "#192b3a",
        "figure.facecolor": "#ffffff", "savefig.facecolor": "#ffffff"
    })


def drift_chart(directory, rows):
    fig, axes = plt.subplots(2, len(ACTIONS), figsize=(13.2, 5.2), sharex=True, sharey=True)
    for row_index, condition in enumerate(CONDITIONS):
        condition_letter = "b" if condition == "baseline" else "d"
        run_id = f"s7-2-{condition_letter}1"
        for column, action in enumerate(ACTIONS):
            ax = axes[row_index, column]
            data = [row for row in rows if row["runId"] == run_id and row["action"] == action]
            if not data:
                ax.text(.5, .5, "Thiếu dữ liệu", transform=ax.transAxes, ha="center")
            for client, color in [(1, "#176e94"), (2, "#a3422a")]:
                samples = [row for row in data if int(row["client"]) == client]
                ax.plot([int(row["offsetMs"]) / 1000 for row in samples],
                        [float(row["driftMs"]) if row["driftMs"] else float("nan") for row in samples],
                        "o-", ms=2.4, lw=1.1, color=color, label=f"Client {client}")
            ax.axhline(0, color="#5f7180", linewidth=0.7)
            ax.axhspan(-1500, 1500, facecolor="#eaf2f6", zorder=0)
            ax.set_xlim(0, 10)
            ax.set_xticks([0, 5, 10])
            if column == 0:
                ax.set_ylabel(f"{LABELS[condition]}\nDrift (ms)")
            if row_index == 0:
                ax.set_title(action.replace("_", " "))
            else:
                ax.set_xlabel("Giây")
    axes[0, -1].legend(loc="lower right", frameon=False, fontsize=8)
    fig.suptitle("Playback drift theo thời gian · lượt đầu mỗi điều kiện (2 client)", x=.065, ha="left", fontweight="bold")
    fig.text(.065, .025, "Drift có dấu (quan sát trừ kỳ vọng). Khoảng đứt cho biết không có mẫu phù hợp. Vùng tô là ±1.500 ms.", fontsize=9)
    fig.tight_layout(rect=(.03, .07, .99, .93))
    fig.savefig(directory / "drift-timeseries.png", dpi=190)
    plt.close(fig)


def aggregate_chart(directory, summary):
    groups = sorted(summary, key=lambda g: (g["clients"], CONDITIONS.index(g["condition"])))
    labels = [f'{group["clients"]} client\n{LABELS[group["condition"]]}\n{group["runs"]} lượt' for group in groups]
    colors = [COLORS[group["condition"]] for group in groups]
    indexes = range(len(groups))
    fig, axes = plt.subplots(1, 3, figsize=(12.8, 4.2))
    for ax, metric, title, unit in zip(axes[:2], ("rtt", "convergence"),
                                     ("RTT Watch (Socket.IO)", "Thời gian hội tụ nhóm"), ("ms", "giây")):
        divisor = 1 if metric == "rtt" else 1000
        for index, group, color in zip(indexes, groups, colors):
            data = group[metric]
            if data["count"]:
                p50, p95 = (data[key] / divisor for key in ("p50", "p95"))
                ax.vlines(index, p50, p95, colors=color, linewidth=2)
                ax.scatter(index, p50, c=color, s=34, marker="o")
                ax.scatter(index, p95, c=color, s=36, marker="_")
            if metric == "convergence":
                attempts = sum(group["status"].values())
                ax.text(index, .96, f'{data["count"]}/{attempts}', transform=ax.get_xaxis_transform(),
                        va="top", ha="center", fontsize=8)
        ax.set_title(title, loc="left")
        ax.set_ylabel(unit)
        ax.set_ylim(bottom=0)
        if metric == "convergence":
            ax.set_ylim(top=max(1, ax.get_ylim()[1] * 1.16))
    ax = axes[-1]
    rates = [group["hardSeeksPerClientMinute"] for group in groups]
    for index, rate, group, color in zip(indexes, rates, groups, colors):
        if rate is not None:
            ax.bar(index, rate, color=color, width=.52)
            ax.annotate(str(group["hardSeeks"]), (index, rate), xytext=(0, 5),
                        textcoords="offset points", ha="center", fontsize=9)
    ax.set_title("Tần suất Hard Seek", loc="left")
    ax.set_ylabel("Lần / client-phút")
    ax.set_ylim(0, max(0.1, max((rate for rate in rates if rate is not None), default=0) * 1.22))
    for ax in axes:
        ax.set_xticks(list(indexes), labels, fontsize=8)
        ax.set_xlim(-.45, len(groups) - .55)
    fig.suptitle("So sánh theo điều kiện đo · YouTube IFrame thật và LiveKit local", x=.045, ha="left", fontweight="bold")
    fig.text(.045, .024, "Chấm: P50. Gạch: P95. Hội tụ: số hội tụ / số theo kế hoạch. Trên cột Hard Seek: số lần ghi được.", fontsize=9)
    fig.tight_layout(rect=(.025, .08, 1, .91))
    fig.savefig(directory / "condition-comparison.png", dpi=190)
    plt.close(fig)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    directory = parser.parse_args().directory
    configure()
    with (directory / "timeseries.csv").open(newline="") as handle:
        rows = list(csv.DictReader(handle))
    drift_chart(directory, rows)
    aggregate_chart(directory, json.loads((directory / "summary.json").read_text()))


if __name__ == "__main__":
    main()
