#!/usr/bin/env python3
"""Plays real online Bash Fighter matches like a new human and reports camera,
confusion and bug numbers. See README.md."""
import argparse
import base64
import json
import os
import re
import sys
import time
from datetime import datetime

from playwright.sync_api import sync_playwright

import detectors
import inputs
import metrics
import page_js
import report
from stack import REPO_ROOT, LocalStack, wait_for_url

TICK_S = 0.1
SCREENSHOT_EVERY_S = 10
MATCH_START_TIMEOUT_S = 60
NEXT_MATCH_WAIT_S = 20
MAX_BUGS_PER_TYPE = 3
HISTORY_S = 2
CHROMIUM_ARGS = ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"]


class MatchRun:
    """Plays one match in a fresh browser context (so it is a first-time visitor)."""

    def __init__(self, browser, args, index, out_dir):
        self.args, self.index = args, index
        self.dir = os.path.join(out_dir, f"match{index}")
        os.makedirs(self.dir)
        size = {"width": 390, "height": 844} if args.phone else {"width": 1280, "height": 720}
        self.context = browser.new_context(
            viewport=size, has_touch=args.phone, is_mobile=args.phone,
            record_video_dir=self.dir, record_video_size=size)
        self.context.add_init_script(page_js.SAMPLER)
        self.page = self.context.new_page()
        self.bugs, self.console_errors, self.disconnects = [], [], []
        self.frames, self.positions, self.history = [], [], []
        self.hits = self.deaths_before_hit = 0
        self.first_hit_s = self.first_input_s = None
        self.damage_before_hit = 0.0
        self.damage_taken = 0.0
        self.deaths = 0
        self.last_shot_s = -SCREENSHOT_EVERY_S
        self.rid, self.play_ended_at = None, 0
        self.reported_errors = self.reported_disconnects = 0
        self.watch_page()

    def watch_page(self):
        self.page.on("console", lambda m: self.console_errors.append(m.text) if m.type == "error" else None)
        self.page.on("pageerror", lambda e: self.console_errors.append(f"pageerror: {e}"))
        self.page.on("websocket", self.watch_socket)

    def watch_socket(self, ws):
        ws.on("close", lambda _: self.disconnects.append(time.time()))  # filtered to in-play ones in finish()
        ws.on("socketerror", lambda err: self.console_errors.append(f"websocket error: {err}"))

    # --- running the match -------------------------------------------------

    def run(self):
        url = self.args.url + ("&" if "?" in self.args.url else "?") + "qa=1"
        self.page.goto(url)
        self.page.get_by_role("button", name=re.compile("play online", re.I)).click()
        first = self.wait_for_match_start()
        if first is None:
            self.add_bug(0, "match_never_started", f"no fighters after {MATCH_START_TIMEOUT_S}s in the lobby")
            return self.finish(0, 0, "never_started", False)
        self.rid, self.start_ms = first["rid"], first["now"]
        end_ms, ended_by = self.play(first)
        self.play_ended_at = time.time()
        second = self.wait_for_next_match()
        return self.finish(self.start_ms, end_ms, ended_by, second)

    def poll(self):
        sample = self.page.evaluate(page_js.POLL)
        self.frames += sample["frames"]
        return sample

    def wait_for_match_start(self):
        deadline = time.time() + MATCH_START_TIMEOUT_S
        while time.time() < deadline:
            sample = self.poll()
            if sample["state"] and sample["rid"] and sample["state"]["localSlot"] >= 0:
                return sample
            time.sleep(0.25)
        return None

    def play(self, first):
        controller = (inputs.TouchController if self.args.phone else inputs.KeyboardController)(self.page)
        player = inputs.Player(self.args.profile, controller, seed=self.args.seed + self.index)
        det = detectors.StateDetectors()
        prev, ended_by, sample = None, "timeout", first
        while True:
            now_s = (sample["now"] - self.start_ms) / 1000
            state = sample["state"]
            self.history.append((now_s, state))
            self.history = [h for h in self.history if now_s - h[0] <= HISTORY_S]
            player.tick(now_s, 0.0, self.history)
            self.record(now_s, sample, prev, player)
            for bug_type, detail in det.check(now_s, state, player.move_direction != 0, sample["panels"]):
                self.add_bug(now_s, bug_type, detail)
            if now_s - self.last_shot_s >= SCREENSHOT_EVERY_S:
                self.last_shot_s = now_s
                self.screenshot(f"t{now_s:03.0f}s", check_blank=True, now_s=now_s)
            self.check_page_events(now_s)
            prev = state
            ended_by = self.end_reason(sample)
            if ended_by or now_s > self.args.max_seconds:
                break
            time.sleep(TICK_S)
            sample = self.poll()
            if sample["rid"] != self.rid:
                ended_by = "next_match_began"
                break
        player.stop()
        self.first_input_s = player.first_input_at
        return sample["now"], ended_by or "timeout"

    def check_page_events(self, now_s):
        if len(self.console_errors) > self.reported_errors:
            self.add_bug(now_s, "console_error", self.console_errors[self.reported_errors][:200])
            self.reported_errors = len(self.console_errors)
        if len(self.disconnects) > self.reported_disconnects:
            self.add_bug(now_s, "websocket_disconnect", "a websocket closed while the match was being played")
            self.reported_disconnects = len(self.disconnects)

    @staticmethod
    def end_reason(sample):
        state = sample["state"]
        me = state["fighters"][state["localSlot"]]
        if me["eliminated"]:
            return "eliminated"
        if {"win-screen", "timed-brawl-end-screen", "match-overlay"} & set(sample["panels"]):
            return "match_overlay"
        return None

    def record(self, now_s, sample, prev, player):
        state = sample["state"]
        slot = state["localSlot"]
        me = state["fighters"][slot]
        if not me["eliminated"] and sample["cam"] and sample["view"]:
            sx, sy = metrics.screen_position(me, sample["cam"], sample["view"])
            self.positions.append((sx, sy, sample["view"]["w"], sample["view"]["h"]))
        if prev is None:
            return
        taken = max(0.0, me["percent"] - prev["fighters"][slot]["percent"])
        self.damage_taken += taken
        died = state["fighters"][slot]["deathCount"] > prev["fighters"][slot]["deathCount"]
        self.deaths += died
        attacked_lately = player.last_attack_at is not None and now_s - player.last_attack_at < 1.5
        landed = attacked_lately and any(
            f["percent"] > p["percent"] and f["lastAttacker"] == slot
            for i, (f, p) in enumerate(zip(state["fighters"], prev["fighters"])) if i != slot)
        if landed:
            self.hits += 1
            if self.first_hit_s is None:
                self.first_hit_s = now_s
                self.damage_before_hit, self.deaths_before_hit = self.damage_taken - taken, self.deaths - died
        if self.first_hit_s is None:
            self.damage_before_hit, self.deaths_before_hit = self.damage_taken, self.deaths

    def wait_for_next_match(self):
        """After the match ends, does the game start another one without the player clicking?"""
        deadline = time.time() + NEXT_MATCH_WAIT_S
        while time.time() < deadline:
            sample = self.poll()
            if sample["rid"] and sample["rid"] != self.rid:
                return True
            time.sleep(0.25)
        self.screenshot("after_match")
        return False

    # --- evidence ------------------------------------------------------------

    def screenshot(self, name, check_blank=False, now_s=0):
        path = os.path.join(self.dir, f"{name}.png")
        png = self.page.screenshot(path=path)
        if check_blank:
            colours = self.page.evaluate(page_js.DISTINCT_COLOURS, base64.b64encode(png).decode())
            if colours <= detectors.BLANK_MAX_COLOURS:
                self.add_bug(now_s, "blank_canvas", f"screenshot has only {colours} distinct colours", shot=path)
        return path

    def add_bug(self, now_s, bug_type, detail, shot=None):
        if sum(b["type"] == bug_type for b in self.bugs) >= MAX_BUGS_PER_TYPE:
            return
        shot = shot or self.screenshot(f"bug_{bug_type}_{now_s:03.0f}s")
        self.bugs.append({"type": bug_type, "t": now_s, "detail": detail, "screenshot": os.path.relpath(shot, self.dir)})

    # --- results ---------------------------------------------------------------

    def finish(self, start_ms, end_ms, ended_by, second_match):
        video = self.page.video
        self.context.close()
        video_path = os.path.join(self.dir, "match.webm")
        os.replace(video.path(), video_path)
        in_play_disconnects = [t for t in self.disconnects if t < self.play_ended_at]
        match_frames = [f for f in self.frames if f[4] == self.rid]
        result = metrics.camera_metrics(match_frames, start_ms, end_ms)
        by_second = {k: result.pop(k) for k in ("_pan_by_second", "_zoom_by_second")}
        result.update(metrics.edge_metrics(self.positions))
        result.update({
            "duration_s": (end_ms - start_ms) / 1000, "ended_by": ended_by,
            "first_input_s": self.first_input_s, "first_hit_s": self.first_hit_s,
            "damage_before_first_hit": self.damage_before_hit, "deaths_before_first_hit": self.deaths_before_hit,
            "count_hits": self.hits, "count_deaths": self.deaths,
            "second_match_started": second_match,
            "count_bugs": len(self.bugs), "count_console_errors": len(self.console_errors),
            "count_disconnects": len(in_play_disconnects),
        })
        timeline = [{"second": s, "pan_px": by_second["_pan_by_second"][s],
                     "zoom": by_second["_zoom_by_second"].get(s, 0.0)} for s in sorted(by_second["_pan_by_second"])]
        return {"index": self.index, "dir": self.dir, "video": video_path, "metrics": result, "bugs": self.bugs,
                "console_errors": self.console_errors[:20], "timeline": timeline}


def parse_args():
    p = argparse.ArgumentParser(description="Automated playtest of online Bash Fighter matches.")
    p.add_argument("--url", help="app URL of an already-running stack (default: start `npm run dev`)")
    p.add_argument("--matches", type=int, default=3)
    p.add_argument("--profile", choices=["idle", "novice", "active"], default="novice")
    p.add_argument("--phone", action="store_true", help="390x844 viewport with touch controls")
    p.add_argument("--max-seconds", type=int, default=240, help="give up on a match after this long")
    p.add_argument("--seed", type=int, default=1, help="seed for the input profile's randomness")
    p.add_argument("--out", default=os.path.join(REPO_ROOT, "out", "playtest"))
    p.add_argument("--compare", nargs=2, metavar=("A", "B"), help="diff two summary.json files and exit")
    return p.parse_args()


def run_all(args, out_dir):
    matches = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(args=CHROMIUM_ARGS)
        for index in range(1, args.matches + 1):
            print(f"match {index}/{args.matches} ({args.profile})...", flush=True)
            matches.append(MatchRun(browser, args, index, out_dir).run())
        browser.close()
    return matches


def main():
    args = parse_args()
    if args.compare:
        print(report.render_compare(*args.compare))
        return 0
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    out_dir = os.path.join(args.out, stamp)
    os.makedirs(out_dir)
    stack = None
    if not args.url:
        stack = LocalStack(os.path.join(out_dir, "stack.log"))
        args.url = stack.start()
    try:
        wait_for_url(args.url)
        matches = run_all(args, out_dir)
    finally:
        if stack:
            stack.stop()
    summary = {"timestamp": stamp, "config": {k: getattr(args, k) for k in ("url", "profile", "phone", "matches", "seed")},
               "overall": report.aggregate(matches), "matches": matches}
    with open(os.path.join(out_dir, "summary.json"), "w") as f:
        json.dump(summary, f, indent=2)
    markdown = report.render_markdown(summary)
    with open(os.path.join(out_dir, "summary.md"), "w") as f:
        f.write(markdown)
    print(markdown)
    print(f"\nWrote {out_dir}")
    return 1 if summary["overall"]["count_bugs"] else 0


if __name__ == "__main__":
    sys.exit(main())
