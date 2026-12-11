"""Bug detectors fed one state sample at a time (about 10 per second)."""
import math

STUCK_SECONDS = 5
STUCK_MOVE_UNITS = 1.0       # less movement than this counts as "no position change"
OUT_OF_BLAST_GRACE_S = 2.0   # respawns and the shrinking ring briefly put fighters outside
OUT_OF_BLAST_MARGIN = 50     # world units
OVERLAY_GRACE_S = 2.0
BLANK_MAX_COLOURS = 2
# Panels that must never cover a live player's screen.
PANELS_BLOCKING_PLAY = {"match-overlay", "win-screen", "timed-brawl-end-screen", "waiting-screen",
                        "start-screen", "leave-prompt", "exit-intent", "character-select", "replay-screen"}


class StateDetectors:
    """Each check returns a list of (bug_type, detail) when it fires."""

    def __init__(self):
        self.outside_since = {}
        self.overlay_since = None
        self.stuck_anchor = None  # (time_s, x, y) while a move key has been held continuously
        self.fall_through_platform = None

    def check(self, now_s, state, move_held, panels):
        bugs = []
        me = state["fighters"][state["localSlot"]] if state["localSlot"] >= 0 else None
        bugs += self._bad_positions(now_s, state)
        bugs += self._overlay(now_s, me, panels)
        bugs += self._stuck(now_s, me, move_held)
        bugs += self._fall_through(me, state["platforms"])
        return bugs

    def _bad_positions(self, now_s, state):
        bugs, blast = [], state["blast"]
        for slot, f in enumerate(state["fighters"]):
            if not (math.isfinite(f["x"]) and math.isfinite(f["y"])):
                bugs.append(("nan_position", f"fighter {slot} position is not finite"))
                continue
            outside = (f["x"] < blast["minX"] - OUT_OF_BLAST_MARGIN or f["x"] > blast["maxX"] + OUT_OF_BLAST_MARGIN
                       or f["y"] < blast["minY"] - OUT_OF_BLAST_MARGIN or f["y"] > blast["maxY"] + OUT_OF_BLAST_MARGIN)
            if not outside or f["eliminated"]:
                self.outside_since.pop(slot, None)
                continue
            first = self.outside_since.setdefault(slot, now_s)
            if now_s - first > OUT_OF_BLAST_GRACE_S:
                bugs.append(("outside_blast_zone", f"fighter {slot} at ({f['x']:.0f}, {f['y']:.0f}) outside blast zone, not eliminated"))
        return bugs

    def _overlay(self, now_s, me, panels):
        blocking = sorted(PANELS_BLOCKING_PLAY.intersection(panels))
        if me is None or me["eliminated"] or not blocking:
            self.overlay_since = None
            return []
        self.overlay_since = self.overlay_since or now_s
        if now_s - self.overlay_since > OVERLAY_GRACE_S:
            return [("overlay_during_play", f"{', '.join(blocking)} visible while the local fighter is alive")]
        return []

    def _stuck(self, now_s, me, move_held):
        if me is None or me["eliminated"] or not move_held:
            self.stuck_anchor = None
            return []
        if self.stuck_anchor is None or math.hypot(me["x"] - self.stuck_anchor[1], me["y"] - self.stuck_anchor[2]) > STUCK_MOVE_UNITS:
            self.stuck_anchor = (now_s, me["x"], me["y"])
            return []
        if now_s - self.stuck_anchor[0] > STUCK_SECONDS:
            self.stuck_anchor = (now_s, me["x"], me["y"])
            return [("local_fighter_stuck", f"no movement for {STUCK_SECONDS}s while a move key was held, at ({me['x']:.0f}, {me['y']:.0f})")]
        return []

    def _fall_through(self, me, platforms):
        if me is None or me["eliminated"]:
            self.fall_through_platform = None
            return []

        if me["grounded"]:
            self.fall_through_platform = next(
                (p for p in platforms
                 if p["kind"] == "solid" and p["minX"] <= me["x"] <= p["maxX"] and me["y"] == p["y"]),
                None,
            )
            return []

        platform = self.fall_through_platform
        if platform is None:
            return []
        if me["y"] < platform["y"] and platform["minX"] <= me["x"] <= platform["maxX"]:
            self.fall_through_platform = None
            return [("fall_through", f"local fighter fell below solid platform at y={platform['y']:.0f}")]
        if me["y"] > platform["y"] or not platform["minX"] <= me["x"] <= platform["maxX"]:
            self.fall_through_platform = None
        return []
