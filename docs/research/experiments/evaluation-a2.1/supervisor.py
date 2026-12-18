"""Production block planner. The controller supplies the real runner and sealed inventory."""
import subprocess


def batch_size(plan, closed):
    if not 0 <= closed < len(plan):
        raise ValueError("schedule exhausted")
    block = plan[closed]["blockId"]
    if not block:
        raise ValueError("missing blockId")
    end = closed + 1
    while end < len(plan) and plan[end]["blockId"] == block:
        end += 1
    if end - closed > 3:
        raise ValueError("invalid block length")
    return end - closed


def supervise(plan, *, check, prefix, checkpoint, stop, launch, transition, progress, report):
    check()
    n = prefix(True)
    checkpoint(n)
    while n < len(plan):
        if stop.exists():
            transition("PAUSED · giữ mọi lượt đã mở")
            return False
        check()
        limit = batch_size(plan, n)
        ordinal = 1 + sum(a["blockId"] != b["blockId"] for a, b in zip(plan[:n], plan[1:n+1]))
        transition(f"RUN A2.1 block {ordinal}/276 · slots {n+1}–{n+limit}")
        if stop.exists():
            transition("PAUSED · dừng trước batch")
            return False
        proc = launch(limit)
        while True:
            try:
                status = proc.wait(timeout=15)
                break
            except subprocess.TimeoutExpired:
                progress()
        m = prefix((n+limit) % 36 == 0)
        if m < n or m > n + limit:
            raise ValueError("unexpected cursor")
        checkpoint(m)
        report(plan[n:m])
        if status or (m != n + limit and not stop.exists()):
            transition(f"REVIEW · runner={status} · slot {m}, xem log trước resume")
            return False
        n = m
    return True
