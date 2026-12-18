"""Preflight only. Never touch the host's interfaces."""
from pathlib import Path
import json, csv, subprocess, sys, math

def check(data, profile):
    verdict = []
    for i, row in enumerate(data["directions"]):
        q = next(q for q in data["counters"] if q["lane"] == i)
        n, lost = row["sent"], row["sent"] - row["received"]
        p = profile.get("loss", 0) / 100
        # Score interval inversion (99%). Ensure missing packets were netem drops.
        if q["packets"] != row["received"] or q["drops"] != lost or n < 2000:
            verdict.append("counters")
        if abs(lost - n*p) > 2.576 * math.sqrt(n*p*(1-p)):
            verdict.append("loss")
        if profile.get("jitter") and not 15 <= row["sdMs"] <= 25:
            verdict.append("jitter")
    return verdict

if __name__ == "__main__":
    directory = Path(sys.argv[1])
    directory.mkdir(parents=True, exist_ok=False)
    profiles = json.loads(Path(__file__).resolve().parents[1].joinpath("profiles.json").read_text())
    failed = False
    with (directory / "calibration.csv").open("x") as handle:
        out = csv.writer(handle)
        out.writerow("profile direction sent received lossPct medianMs sdMs sumMediansMs status".split())
        for label, config in profiles.items():
            if label in ("R","F"):
                continue
            data = json.loads(subprocess.check_output(["docker","run","--rm","--network","none",
                "--cap-add","NET_ADMIN","watch-eval-net:1","calibrate","1",json.dumps(config),"74000"]))
            issues = check(data, config)
            total = sum(v["medianMs"] for v in data["directions"])
            if label == "N0":
                base = total
            if label.startswith("D") and abs(total-base-2*config["delay"]) > max(10,.1*2*config["delay"]):
                issues.append("delay")
            failed |= bool(issues)
            data.update(profile=config, seed=74000, issues=issues)
            (directory / (label+".json")).write_text(json.dumps(data))
            for i,v in enumerate(data["directions"]):
                out.writerow([label, i, v["sent"], v["received"], 100*(1-v["received"]/v["sent"]),
                              v["medianMs"], v["sdMs"], total, ",".join(issues) or "PASS"])
            print(label, round(total,2), issues, flush=True)
            handle.flush()
    sys.exit(int(failed))
