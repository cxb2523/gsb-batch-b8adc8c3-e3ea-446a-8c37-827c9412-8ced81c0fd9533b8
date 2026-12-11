"""Pure functions that turn recorded camera frames and state samples into numbers."""
import math

JERK_PAN_PX_PER_S = 1000
MAX_FRAME_GAP_S = 1.0    # longer gaps are stalls (tab hidden, GC), not camera motion
EDGE_MARGIN = 0.10       # "near the edge" = within 10% of the viewport on any side


def percentile(values, p):
    if not values:
        return None
    ordered = sorted(values)
    pos = (len(ordered) - 1) * p / 100
    low, high = math.floor(pos), math.ceil(pos)
    return ordered[low] + (ordered[high] - ordered[low]) * (pos - low)


def mean(values):
    return sum(values) / len(values) if values else None


def camera_metrics(frames, start_ms, end_ms):
    """frames: [time_ms, centerX, centerY, scale, renderer_id] rows for one match.

    Pan is how far the drawn camera centre moved on screen (world distance * scale).
    Zoom rate is |d ln(scale)| per second. Both are summed per whole second.
    """
    rows = [f for f in frames if start_ms <= f[0] <= end_ms]
    pan_by_second, zoom_by_second, frame_ms = {}, {}, []
    jerks, worst_frame_pan = 0, 0.0
    for (t1, x1, y1, s1, _), (t2, x2, y2, s2, _) in zip(rows, rows[1:]):
        gap = (t2 - t1) / 1000
        frame_ms.append(t2 - t1)
        if gap <= 0:
            continue
        pan_px = math.hypot(x2 - x1, y2 - y1) * s2
        second = int((t2 - start_ms) / 1000)
        pan_by_second[second] = pan_by_second.get(second, 0.0) + pan_px
        zoom_by_second[second] = zoom_by_second.get(second, 0.0) + abs(math.log(s2 / s1))
        if gap <= MAX_FRAME_GAP_S:
            worst_frame_pan = max(worst_frame_pan, pan_px / gap)
            jerks += pan_px / gap > JERK_PAN_PX_PER_S
    seconds = sorted(pan_by_second)[:-1]  # the last second is usually partial
    pan = [pan_by_second[s] for s in seconds]
    zoom = [zoom_by_second[s] for s in seconds]
    return {
        "pan_mean_px_s": mean(pan), "pan_p95_px_s": percentile(pan, 95), "pan_max_px_s": max(pan, default=None),
        "pan_frame_max_px_s": worst_frame_pan if rows else None,
        "zoom_mean_per_s": mean(zoom), "zoom_p95_per_s": percentile(zoom, 95),
        "count_jerks": jerks,
        "frame_p50_ms": percentile(frame_ms, 50), "frame_p95_ms": percentile(frame_ms, 95),
        "frames": len(rows),
        "_pan_by_second": pan_by_second, "_zoom_by_second": zoom_by_second,
    }


def screen_position(fighter, cam, view):
    """Mirror of render's worldToScreen: world (y up) to canvas pixels."""
    return (view["w"] / 2 + (fighter["x"] - cam["x"]) * cam["scale"],
            view["h"] / 2 - (fighter["y"] - cam["y"]) * cam["scale"])


def edge_metrics(positions):
    """positions: [(sx, sy, view_w, view_h)] sampled while the local fighter is alive."""
    if not positions:
        return {"local_near_edge_pct": None, "local_offscreen_pct": None,
                "local_screen_x_median": None, "local_screen_y_median": None}
    near = off = 0
    for sx, sy, w, h in positions:
        inside = 0 <= sx <= w and 0 <= sy <= h
        off += not inside
        near += (not inside) or not (EDGE_MARGIN * w <= sx <= (1 - EDGE_MARGIN) * w
                                     and EDGE_MARGIN * h <= sy <= (1 - EDGE_MARGIN) * h)
    n = len(positions)
    return {"local_near_edge_pct": 100 * near / n, "local_offscreen_pct": 100 * off / n,
            "local_screen_x_median": percentile([p[0] / p[2] for p in positions], 50),
            "local_screen_y_median": percentile([p[1] / p[3] for p in positions], 50)}
