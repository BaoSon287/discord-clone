"""Only the loopback hop between the two TCP relays is shaped."""
import asyncio
import json
import socket
import statistics
import subprocess
import sys
import time
import threading
import os
from functools import partial

HOST = "127.0.0.1"
BASE = 17000
N = 2000


def tc(*args):
    return subprocess.check_output(["tc", *map(str, args)], text=True)


def counters():
    return [dict(lane=int(q["parent"].split(":")[1],16) - 2,
                 **{k: q[k] for k in ("packets", "drops", "bytes", "backlog")})
            for q in json.loads(tc("-j", "-s", "qdisc", "show", "dev", "lo"))
            if q["kind"] == "netem"]


def pace():
    # Docker Desktop can coalesce idle VM timers. Same idle wakeup on N0 and
    # all impairments. No traffic is generated and netem targets are unchanged.
    while True:
        time.sleep(.0005)


def configure(profile, count, seed):
    os.sched_setaffinity(0,{min(os.sched_getaffinity(0))})
    threading.Thread(target=pace,daemon=True).start()
    # Default band bypasses shaping. Each client has separate up/down queues.
    tc("qdisc", "replace", "dev", "lo", "root", "handle", "1:", "prio",
       "bands", 2 * count + 1, "priomap", *([0] * 16))
    for lane in range(2 * count):
        parent = f"1:{lane+2:x}"
        args = ["delay", f"{profile['delay']}ms"]
        if "jitter" in profile:
            args.extend([f"{profile['jitter']}ms", "distribution", "normal"])
        if "loss" in profile:
            args.extend(["loss", "random", f"{profile['loss']}%"])
        tc("qdisc", "add", "dev", "lo", "parent", parent, "handle", f"{20+lane}:",
           "netem", *args, "seed", seed + lane)
        tc("filter", "add", "dev", "lo", "protocol", "ip", "parent", "1:0",
           "prio", lane+1, "u32", "match", "ip", ["dport","sport"][lane % 2],
           BASE + lane//2, "0xffff", "flowid", parent)


def calibration():
    # Two real IP datagram streams on the same filters as the benchmark TCP hop.
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as a, socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as b:
        a.bind((HOST, BASE + 100))
        b.bind((HOST, BASE))
        for s in (a,b):
            s.setblocking(False)
            s.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, 1 << 20)
        delays = [dict(), dict()]
        begin = time.monotonic()
        i = 0
        while time.monotonic() - begin < N * .002 + 1:
            if i < N and time.monotonic() >= begin + i * .002:
                for src, dst in [(a,b),(b,a)]:
                    src.sendto(f"{i} {time.monotonic_ns()}".encode(), dst.getsockname())
                i += 1
            for j, s in enumerate([b,a]):
                try:
                    while True:
                        key, stamp = s.recv(100).split()
                        delays[j][int(key)] = (time.monotonic_ns() - int(stamp))/1e6
                except BlockingIOError:
                    pass
            time.sleep(.00025)
        if i != N:
            raise RuntimeError("sender starved")
        return [{"sent": i, "received": len(d), "medianMs": statistics.median(d.values()),
                 "sdMs": statistics.stdev(d.values()), "samples": [d.get(k) for k in range(i)]}
                for d in delays]


async def relay(reader, writer, host, port):
    async def pump(src, dst):
        while data := await src.read(65536):
            dst.write(data)
            await dst.drain()
    tasks = []
    try:
        other, upstream = await asyncio.open_connection(host, port)
        tasks = [asyncio.create_task(pump(reader, upstream)), asyncio.create_task(pump(other, writer))]
        await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
    finally:
        writer.close()
        if tasks:
            upstream.close()
            for task in tasks:
                task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)


async def serve(count):
    servers = []
    for i in range(count):
        for host, port, target, dest in [(HOST, BASE+i, "host.docker.internal", 3031),
                                         ("0.0.0.0", 15000+i, HOST, BASE+i)]:
            servers.append(await asyncio.start_server(partial(relay, host=target, port=dest), host, port))
    print("ready")
    await asyncio.gather(*(s.serve_forever() for s in servers))


if __name__ == "__main__":
    mode = sys.argv[1]
    if mode == "stats":
        print(json.dumps(counters()))
    else:
        count = int(sys.argv[2])
        configure(json.loads(sys.argv[3]), count, int(sys.argv[4]))
        if mode == "calibrate":
            print(json.dumps(dict(directions=calibration(), counters=counters())))
        else:
            asyncio.run(serve(count))
