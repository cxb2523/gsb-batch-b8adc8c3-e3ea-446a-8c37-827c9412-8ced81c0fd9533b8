"""summary.json aggregation, summary.md rendering and the --compare diff."""
import json

from metrics import mean

# (key, label). Aggregation across matches: keys starting "count_" are summed,
# "max_"/"pan_max"/"pan_frame_max" take the maximum, booleans become a rate, the rest are averaged.
SLOW_FRAME_MS = 100

ROWS = [
    ("duration_s", "Match length (s)"),
    ("ended_by", "Ended by"),
    ("pan_mean_px_s", "Camera pan mean (px/s)"),
    ("pan_p95_px_s", "Camera pan p95 (px/s)"),
    ("pan_max_px_s", "Camera pan max (px/s)"),
    ("pan_frame_max_px_s", "Camera pan worst single frame (px/s)"),
    ("zoom_mean_per_s", "Zoom change mean (|dln scale|/s)"),
    ("zoom_p95_per_s", "Zoom change p95 (|dln scale|/s)"),
    ("count_jerks", "Camera jerks (frames > 1000 px/s)"),
    ("local_near_edge_pct", "Local fighter near edge or off-screen (% of time)"),
    ("local_offscreen_pct", "Local fighter off-screen (% of time)"),
    ("local_screen_x_median", "Local fighter median screen x (0-1)"),
    ("local_screen_y_median", "Local fighter median screen y (0-1, 0 = top)"),
    ("frame_p50_ms", "Frame time p50 (ms)"),
    ("frame_p95_ms", "Frame time p95 (ms)"),
    ("first_input_s", "Time to first input (s)"),
    ("first_hit_s", "Time to first hit landed (s)"),
    ("damage_before_first_hit", "Damage taken before first hit (%)"),
    ("deaths_before_first_hit", "Deaths before first hit"),
    ("count_hits", "Hits landed"),
    ("count_deaths", "Deaths"),
    ("second_match_started", "Second match started on its own"),
    ("count_bugs", "Bugs detected"),
    ("count_console_errors", "Console/page errors"),
    ("count_disconnects", "Websocket disconnects"),
]


def aggregate(matches):
    overall = {}
    for key, _ in ROWS:
        values = [m["metrics"][key] for m in matches if m["metrics"].get(key) is not None]
        if not values:
            overall[key] = None
        elif key == "ended_by":
            overall[key] = ", ".join(sorted(set(values)))
        elif isinstance(values[0], bool):
            overall[key] = sum(values) / len(values)
        elif key.startswith("count_"):
            overall[key] = sum(values)
        elif "max" in key:
            overall[key] = max(values)
        else:
            overall[key] = mean(values)
    return overall


def fmt(value):
    if value is None:
        return "n/a"
    if isinstance(value, bool):
        return "yes" if value else "no"
    if isinstance(value, float):
        return f"{value:.2f}" if abs(value) < 10 else f"{value:.1f}"
    return str(value)


def table(rows):
    lines = ["| Metric | Value |", "|---|---|"]
    lines += [f"| {label} | {fmt(value)} |" for label, value in rows]
    return "\n".join(lines)


def render_markdown(summary):
    args = summary["config"]
    out = [f"# Playtest summary {summary['timestamp']}", "",
           f"Profile `{args['profile']}`, {'phone 390x844 touch' if args['phone'] else 'desktop 1280x720'}, "
           f"{len(summary['matches'])} match(es), url {args['url']}", ""]
    slow = [m["index"] for m in summary["matches"] if (m["metrics"]["frame_p50_ms"] or 0) > SLOW_FRAME_MS]
    if slow:
        out += [f"> Warning: match {slow} rendered slower than {1000 // SLOW_FRAME_MS} fps (software GL?), so camera numbers "
                "are coarse. Compare only runs made on the same machine.", ""]
    out += ["## Overall", "", table([(label, summary["overall"][key]) for key, label in ROWS]), ""]
    for match in summary["matches"]:
        out += [f"## Match {match['index']}", "", table([(label, match["metrics"].get(key)) for key, label in ROWS]), ""]
        out += [f"Video: `{match['video']}`  ", f"Screenshots: `{match['dir']}`", ""]
        if match["bugs"]:
            out += ["Bugs:", ""]
            out += [f"- **{b['type']}** at {b['t']:.0f}s: {b['detail']} (`{b['screenshot']}`)" for b in match["bugs"]]
            out.append("")
    return "\n".join(out)


def render_compare(path_a, path_b):
    a = json.load(open(path_a))["overall"]
    b = json.load(open(path_b))["overall"]
    lines = [f"| Metric | A ({path_a}) | B ({path_b}) | Change |", "|---|---|---|---|"]
    for key, label in ROWS:
        lines.append(f"| {label} | {fmt(a.get(key))} | {fmt(b.get(key))} | {change(a.get(key), b.get(key))} |")
    return "\n".join(lines)


def change(a, b):
    if isinstance(a, (int, float)) and isinstance(b, (int, float)) and not isinstance(a, bool):
        delta = b - a
        pct = f" ({100 * delta / a:+.0f}%)" if a else ""
        return f"{delta:+.2f}{pct}"
    return "" if a == b else "changed"
