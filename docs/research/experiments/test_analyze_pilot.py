import importlib.util
import math
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location("analysis", Path(__file__).with_name("analyze-pilot.py"))
analysis = importlib.util.module_from_spec(spec)
spec.loader.exec_module(analysis)


def sample(time, position, expected, *, offset=10, revision=3, state="playing", video="public"):
    return {
        "kind": "playback-sample", "clientSampleMs": time - offset, "offsetMs": offset,
        "clientMonotonicMs": time - 5000 - offset, "partyId": "fixture-party", "revision": revision,
        "commandId": "fixture-command", "targetVideoId": "public", "observedVideoId": video,
        "playerState": state, "observedPositionMs": position, "expectedPositionMs": expected,
        "driftMs": position - expected, "buffering": state == "buffering"
    }


class PilotAnalysisTests(unittest.TestCase):
    def test_descriptive_statistics(self):
        self.assertEqual(analysis.describe([])["p95"], None)
        stats = analysis.describe([40, 10, 30, 20])
        self.assertEqual((stats["count"], stats["mean"], stats["p50"], stats["max"]), (4, 25, 25, 40))
        self.assertTrue(math.isclose(stats["p95"], 38.5))

    def test_clock_sign_drift_and_two_frame_convergence(self):
        traces = {
            1: [sample(10100, 990, 1000, offset=80), sample(10590, 1500, 1500, offset=80)],
            2: [sample(10200, 1200, 1100, offset=-40), sample(10640, 1640, 1600, offset=-40)]
        }
        samples = {key: analysis.playback_samples(rows) for key, rows in traces.items()}
        self.assertEqual([row["serverSampleMs"] for row in samples[2]], [10200, 10640])
        self.assertEqual(samples[1][0]["signedDriftMs"], -10)
        frames = analysis.aligned_frames(samples, 10000, 11500, 2, "public", "playing")
        self.assertEqual([frame[1] for frame in frames], [210, 140, None])
        self.assertEqual(analysis.first_convergence(frames), 500)

    def test_wrong_video_revision_state_and_buffering_do_not_bridge_missing_frame(self):
        traces = {
            1: [sample(time, 500, 500) for time in range(10000, 12500, 500)],
            2: [
                sample(10010, 520, 500), sample(10510, 500, 500, video="old"),
                sample(11010, 500, 500, revision=2), sample(11510, 500, 500, state="buffering"),
                sample(12010, 500, 500, state="paused")
            ]
        }
        frames = analysis.aligned_frames({k: analysis.playback_samples(v) for k, v in traces.items()},
                                        10000, 12500, 2, "public", "playing", ("fixture-command", 3))
        self.assertEqual([frame[1] for frame in frames], [20, None, None, None, None])
        self.assertIsNone(analysis.first_convergence(frames))

    def test_pairwise_threshold_blocks_individually_acceptable_samples(self):
        traces = {1: [sample(10000, 200, 1100)], 2: [sample(10010, 2000, 1100)]}
        frames = analysis.aligned_frames({k: analysis.playback_samples(v) for k, v in traces.items()},
                                        10000, 10500, 2, "public", "playing")
        self.assertEqual(frames[0][:3], (0, 1800, False))

    def test_convergence_cannot_bridge_a_revision_change(self):
        traces = {
            client: [sample(10000, 1000, 1000), sample(10500, 1500, 1500, revision=4),
                     sample(11000, 2000, 2000, revision=4)]
            for client in (1, 2)
        }
        frames = analysis.aligned_frames({k: analysis.playback_samples(v) for k, v in traces.items()},
                                        10000, 11500, 2, "public", "playing")
        self.assertEqual(analysis.first_convergence(frames), 1000)

    def test_convergence_cannot_bridge_a_buffering_or_blocked_sample(self):
        for state in ("buffering", "blocked"):
            with self.subTest(state=state):
                traces = {
                    1: [sample(10000, 1000, 1000), sample(10500, 1500, 1500), sample(11000, 2000, 2000)],
                    2: [sample(10000, 1000, 1000), sample(10240, 1000, 1000, state=state),
                        sample(10500, 1500, 1500), sample(11000, 2000, 2000)]
                }
                frames = analysis.aligned_frames({k: analysis.playback_samples(v) for k, v in traces.items()},
                                                10000, 11500, 2, "public", "playing")
                self.assertEqual(analysis.first_convergence(frames), 1000)

    def test_correction_exposure_begins_at_driver_marker_not_server_acceptance(self):
        marker = {"name": "PLAY", "actor": 1, "localEpochMs": 10000, "status": "dispatched"}
        manifest = {"runId": "fixture", "condition": "delay", "clientsExpected": 2,
                    "disposition": "actions-recorded", "windowMs": 10000, "video": "public", "actions": [marker]}
        exports = {1: [
            {"kind": "clock", "clientMonotonicMs": 4999, "offsetMs": 0, "rttMs": 150},
            {"kind": "command-send", "action": "PLAY", "commandId": "fixture-command", "clientSendMs": 10010},
            {"kind": "hard-seek", "clientMonotonicMs": 5050, "reason": "alignment"},
            {"kind": "state-delivery", "commandId": "fixture-command", "acceptedServerMs": 10100, "revision": 3},
            sample(10600, 1000, 1000, offset=0),
        ]}
        result, _, _ = analysis.analyze_run(manifest, exports)
        measured = result["actions"][0]
        self.assertEqual(measured["clientMinutes"], 2 * 10000 / 60000)
        self.assertEqual(measured["hardSeeks"], 1)
        self.assertEqual(measured["acceptedServerMs"], 10100)

    def test_csv_formula_prefix_matches_recorder_for_strings_only(self):
        self.assertEqual(analysis.canonical_csv("-videoId123"), "'-videoId123")
        self.assertEqual(analysis.canonical_csv(-1), "-1")

    def test_ack_without_server_acceptance_is_kept_as_missing_evidence(self):
        manifest = {"runId": "fixture", "condition": "baseline", "clientsExpected": 2,
                    "disposition": "actions-recorded", "windowMs": 10000, "video": "public",
                    "actions": [{"name": "PLAY", "actor": 1, "localEpochMs": 10000, "status": "dispatched"}]}
        exports = {1: [{"kind": "command-send", "action": "PLAY", "commandId": "fixture-command", "clientSendMs": 10010},
                       {"kind": "command-ack", "action": "PLAY", "commandId": "fixture-command", "ackLatencyMs": 70}]}
        result, _, _ = analysis.analyze_run(manifest, exports)
        self.assertEqual(result["actions"][0]["status"], "missing-command-evidence")
        self.assertEqual(result["actions"][0]["expectedFrameCount"], 20)
        self.assertEqual(len([action for action in result["actions"] if action["status"] == "not-run"]), 4)

    def test_recovery_requires_disconnect_and_rejoin_evidence(self):
        marker = {"name": "RECONNECT", "actor": 2, "localEpochMs": 10000}
        gap = {"reason": "disconnected"}
        events = {2: [(10500, {**gap, "kind": "gap-end"})]}
        self.assertIsNone(analysis.verified_lifecycle(marker, {}, events, 20000))
        events[2].insert(0, (9998, {**gap, "kind": "gap-start"}))
        self.assertEqual(analysis.verified_lifecycle(marker, {}, events, 20000), 10500)

    def test_late_join_needs_a_clock_aligned_snapshot(self):
        marker = {"name": "LATE_JOIN", "actor": 2, "localEpochMs": 10000}
        snapshot = {"kind": "snapshot-received", "deliverySource": "join", "clientReceiveMs": 10004}
        self.assertIsNone(analysis.verified_lifecycle(marker, {2: [snapshot]}, {}, 20000))
        snapshot["offsetMs"] = 2
        self.assertEqual(analysis.verified_lifecycle(marker, {2: [snapshot]}, {}, 20000), 10006)

    def test_correction_rate_counts_missing_client_minutes_and_zero_rtt(self):
        run = {
            "count": 2, "condition": "baseline", "exports": 1, "rawRows": 4,
            "rtt": [0, 20], "offsets": [-2, 4], "actions": [
                {"name": "PLAY", "status": "censored", "hardSeeks": 2, "driftHardSeeks": 1, "clientMinutes": 1,
                 "alignmentCues": 1, "expectedFrameCount": 4, "measuredFrameCount": 2,
                 "drift": [200, 300], "pairwise": [400, 500], "convergenceMs": None, "recoveries": []},
                {"name": "PAUSE", "status": "not-run"}
            ],
            "gapStarts": {"buffering": 1}, "gapEnds": {}, "gapDurationMs": {}, "commandAckErrors": {},
            "dropped": 1, "playbackSamples": 4, "eligiblePlaybackSamples": 2, "playerErrors": 0, "commandTimeouts": 0
        }
        summary = analysis.summarize([run])[0]
        self.assertEqual(summary["rtt"]["p50"], 10)
        self.assertEqual(summary["hardSeeksPerClientMinute"], 2)
        self.assertEqual(summary["driftHardSeeks"], 1)
        self.assertEqual(summary["comparableFrames"], 2)
        self.assertEqual(summary["status"], {"censored": 1, "not-run": 1})
        self.assertEqual(summary["gapStarts"], {"buffering": 1})


if __name__ == "__main__":
    unittest.main()
