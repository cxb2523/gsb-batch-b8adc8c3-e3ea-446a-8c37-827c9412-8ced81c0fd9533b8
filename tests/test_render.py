import os

import numpy as np
import pytest
import soundfile as sf

from autodeck.config import EASE_BARS
from autodeck.library import Analysis, Song, song_dir
from autodeck.planner import Transition
from autodeck.render import TimeMap, render, time_map_for


def make_song(bpm=120.0, ps=2.0, pe=62.0, downbeats=None):
    bar = 240 / bpm
    db = downbeats or [ps + i * bar for i in range(int((pe - ps) / bar))]
    an = Analysis(1, bpm, db, db, True, None, None, [0.5] * 60, [], ps, pe, None, None)
    return Song("sid", "t", "c", pe + 2, "ready", analysis=an)


def tr(song, ratio=1.05, length=8.0, in_at=None, out_at=40.0):
    return Transition("blend", "x", song.id, out_at, in_at if in_at is not None else song.analysis.play_start,
                      length, ratio)


def test_identity_map():
    s = make_song()
    tm = time_map_for(s, None)
    assert tm.to_rendered(2.0) == 0 and tm.to_rendered(32.0) == pytest.approx(30.0)
    assert tm.speed_at(10) == 1.0


def test_speed_profile():
    s = make_song()
    t = tr(s)
    tm = time_map_for(s, t)
    ov_end = 2.0 + 8.0 * 1.05
    bar = 2.0
    assert tm.speed_at(2.0) == 1.05 and tm.speed_at(ov_end - 0.01) == 1.05
    # linear-ish ramp: strictly between, decreasing
    sp = [tm.speed_at(ov_end + (i + 0.5) * bar) for i in range(EASE_BARS)]
    assert all(1.0 < a <= 1.05 for a in sp) and sp == sorted(sp, reverse=True)
    assert tm.speed_at(ov_end + EASE_BARS * bar + 0.1) == 1.0
    # whole overlap is `length` seconds of rendered time
    assert tm.to_rendered(ov_end) == pytest.approx(8.0)


def test_ease_compressed_by_outgoing():
    s = make_song()
    t = tr(s)
    ov_end = 2.0 + 8.4
    tm = time_map_for(s, t, tr(s, out_at=ov_end + 10.0))  # 10 s room < 32 s ease
    assert tm.speed_at(ov_end + 10.01) == 1.0
    assert 1.0 < tm.speed_at(ov_end + 9.0) < 1.05
    # overlap reaches the exit: jump straight to 1.0
    tm2 = time_map_for(s, t, tr(s, out_at=ov_end))
    assert tm2.speed_at(ov_end + 0.1) == 1.0 and tm2.speed_at(ov_end - 0.1) == 1.05


def test_downbeats_strictly_increasing():
    s = make_song()
    tm = time_map_for(s, tr(s))
    r = [tm.to_rendered(d) for d in s.analysis.downbeats]
    assert all(b > a for a, b in zip(r, r[1:])) and r[0] == pytest.approx(0)
    assert tm.to_rendered(0.0) < 0 < tm.to_rendered(100.0)  # extrapolates, stays monotonic


def _put_audio(tmp_library, song, sr=22050, secs=70, freq=100.0, clicks=True):
    t = np.arange(int(secs * sr)) / sr
    y = 0.3 * np.sin(2 * np.pi * freq * t)
    if clicks:  # 2 clicks/s (120 BPM)
        for k in range(int(secs * 2)):
            y[int(k * 0.5 * sr): int(k * 0.5 * sr) + 200] += 0.6
    d = song_dir(song.id)
    d.mkdir(parents=True, exist_ok=True)
    sf.write(d / "audio.flac", np.stack([y, y], 1).astype(np.float32), sr)


def test_render_identity_length_and_cache(tmp_library):
    s = make_song()
    _put_audio(tmp_library, s)
    p = render(s, time_map_for(s, None))
    info = sf.info(p)
    assert abs(info.duration - 60.0) < 0.01 and info.channels == 2
    m = os.stat(p).st_mtime_ns
    assert render(s, time_map_for(s, None)) == p and os.stat(p).st_mtime_ns == m


@pytest.mark.slow
def test_render_stretch_keeps_pitch(tmp_library):
    s = make_song(ps=0.0, pe=60.0)
    _put_audio(tmp_library, s)
    t = tr(s, ratio=1.05, length=10.0, in_at=0.0, out_at=60.0)
    p = render(s, time_map_for(s, t))
    y, sr = sf.read(p)
    y = y[:, 0]
    # onsets in the first 10 s: spacing 0.5 s / 1.05
    env = np.abs(np.diff(y, prepend=0))
    on = np.flatnonzero((env > 0.3) & (np.arange(len(y)) % 1 == 0))
    on = on[np.insert(np.diff(on) > sr * 0.1, 0, True)] / sr
    on = on[on < 9]
    assert np.median(np.diff(on)) == pytest.approx(0.5 / 1.05, rel=0.02)
    seg = y[sr * 12: sr * 20]  # steady-ish part; the tone must still be ~100 Hz
    f = np.fft.rfftfreq(len(seg), 1 / sr)
    assert f[np.argmax(np.abs(np.fft.rfft(seg * np.hanning(len(seg)))))] == pytest.approx(100.0, rel=0.01)


def test_time_map_for_warns_on_exit_inside_overlap(caplog):
    from autodeck.planner import Transition
    from autodeck.render import time_map_for
    from tests.test_planner import make_song
    s = make_song(122, duration=70)
    inc = Transition("blend", "x", s.id, 0, s.analysis.play_start, 20.0, 0.95)
    out = Transition("cut", s.id, "y", s.analysis.play_start + 5, 1.0, 0.0, 1.0)
    time_map_for(s, inc, out)  # must not raise
    assert "before overlap end" in caplog.text


def test_time_map_for_degrades_when_overlap_passes_play_end():
    from autodeck.planner import Transition
    from autodeck.render import time_map_for
    from tests.test_planner import make_song
    s = make_song(122, duration=70)
    inc = Transition("blend", "x", s.id, 0, s.analysis.play_start, 80.0, 0.95)
    out = Transition("cut", s.id, "y", s.analysis.play_end, 1.0, 0.0, 1.0)
    time_map_for(s, inc, out)  # must not raise


def test_renders_are_loudness_matched(tmp_library):
    # Owner: every transition at a similar level. A quiet and a loud master must come out
    # at the same integrated loudness (EBU R128), within a dB, and never clip.
    import pyloudnorm
    from autodeck.render import LOUDNESS_TARGET
    quiet, loud = make_song(), make_song()
    quiet.id, loud.id = "quiet000001", "loud0000001"
    sr = 22050
    t = np.arange(60 * sr + sr * 2) / sr
    base = np.sin(2 * np.pi * 220 * t) * (0.6 + 0.4 * np.sin(2 * np.pi * 0.5 * t))
    for s, amp in ((quiet, 0.03), (loud, 0.5)):
        d = song_dir(s.id)
        d.mkdir(parents=True, exist_ok=True)
        sf.write(d / "audio.flac", np.stack([amp * base] * 2, 1).astype(np.float32), sr)
    out = []
    for s in (quiet, loud):
        y, r = sf.read(render(s, time_map_for(s, None)))
        out.append(pyloudnorm.Meter(r).integrated_loudness(y))
        assert np.max(np.abs(y)) < 1.0
    assert abs(out[0] - out[1]) < 1.0
    assert abs(out[1] - LOUDNESS_TARGET) < 1.0


def test_stem_renders_follow_the_same_time_map(tmp_library):
    """A stem goes through the main render's path: same map, same gain, same length, aligned."""
    from autodeck import stems

    s = make_song(ps=0.0, pe=60.0)
    _put_audio(tmp_library, s, sr=48000, secs=62)
    y, sr = sf.read(song_dir(s.id) / "audio.flac", dtype="float32")
    sf.write(stems.path(s.id, "vocals"), 0.5 * y, sr, format="OGG", subtype="OPUS")
    tm = time_map_for(s, tr(s, ratio=1.05, length=10.0, in_at=0.0, out_at=60.0))
    main = render(s, tm)
    voc = render(s, tm, stem="vocals")
    assert voc != main and voc.name == main.name.replace(".wav", "-vocals.wav")
    m, _ = sf.read(main)
    v, _ = sf.read(voc)
    assert len(v) == len(m)
    # Same gain as the song: the stem renders at half the main's level, not normalised up.
    mid = slice(sr * 5, sr * 50)
    assert np.std(v[mid, 0]) / np.std(m[mid, 0]) == pytest.approx(0.5, rel=0.05)
    # Sample-aligned: the clicks line up (cross-correlation peaks at lag 0, within a few samples).
    a, b = np.abs(np.diff(m[mid, 0])), np.abs(np.diff(v[mid, 0]))
    lags = range(-200, 201)
    best = max(lags, key=lambda k: float(np.dot(a[200:-200], np.roll(b, k)[200:-200])))
    assert abs(best) <= 3
    assert render(s, tm, stem="vocals") == voc  # cached like the main render


# --- Environment-independent render checks ------------------------------------------------
# The real path calls the `rubberband` CLI (pyrubberband). These tests stub it with a numpy
# linear time-map stretch so the alignment / caching / dedup logic runs anywhere (CI has no
# rubberband binary). The CLI itself is covered by the slow onset test above on a Mac.

def _linear_stretch(y, sr, time_map, rbargs=None):
    """Stand-in for pyrubberband.timemap_stretch: sample the source at the rendered frame
    positions the map asks for (linear interpolation). Enough to check lengths and alignment."""
    src = np.asarray(time_map, dtype=float)[:, 0]
    dst = np.asarray(time_map, dtype=float)[:, 1]
    n_out = int(round(dst[-1]))
    pos = np.interp(np.arange(n_out), dst, src)
    i0 = np.clip(np.floor(pos).astype(int), 0, len(y) - 1)
    i1 = np.clip(i0 + 1, 0, len(y) - 1)
    frac = (pos - i0).reshape((-1,) + (1,) * (y.ndim - 1))
    y0, y1 = y[i0], y[i1]
    return (y0 * (1 - frac) + y1 * frac).astype(y.dtype)


@pytest.fixture
def fake_rb(monkeypatch):
    monkeypatch.setattr("pyrubberband.timemap_stretch", _linear_stretch)
    return _linear_stretch


def test_stem_render_is_exactly_as_long_as_the_main_render(tmp_library, fake_rb, monkeypatch):
    """The stems must be padded/trimmed to the main render's sample count, even when the
    stem file (Opus) has a slightly different length: Voice + Beat only line up if the
    buffers are the same length."""
    from autodeck import stems

    s = make_song(ps=0.0, pe=60.0)
    _put_audio(tmp_library, s, sr=48000, secs=62, clicks=False)
    y, sr = sf.read(song_dir(s.id) / "audio.flac", dtype="float32")
    sf.write(stems.path(s.id, "vocals"), 0.5 * y, sr, format="OGG", subtype="OPUS")
    # A stem a few samples short of the song (as Opus framing can leave it).
    pad = np.zeros((7, y.shape[1]), dtype="float32")
    sf.write(stems.path(s.id, "instrumental"), np.vstack([0.5 * y, pad]), sr, format="OGG", subtype="OPUS")
    tm = time_map_for(s, tr(s, ratio=1.04, length=10.0, in_at=0.0, out_at=60.0))
    main = sf.info(render(s, tm))
    for name in stems.NAMES:
        st = sf.info(render(s, tm, stem=name))
        assert st.frames == main.frames and st.samplerate == main.samplerate, name


def test_same_map_modes_share_one_stretch_and_are_cached(tmp_library, fake_rb, monkeypatch):
    """Requirement: re-requesting the three forms of one song under one time map must never
    re-run the time stretch. Once the main render exists, Both/Voice/Beat come from the same
    cached files; a second request of an existing one is a stat/touch, not a stretch."""
    from autodeck import stems
    calls = []
    real = fake_rb

    def counting(y, sr, pairs, rbargs=None):
        calls.append(sr)
        return real(y, sr, pairs, rbargs)

    monkeypatch.setattr("pyrubberband.timemap_stretch", counting)
    s = make_song(ps=0.0, pe=60.0)
    _put_audio(tmp_library, s, sr=48000, secs=62, clicks=False)
    y, sr = sf.read(song_dir(s.id) / "audio.flac", dtype="float32")
    for name in stems.NAMES:
        sf.write(stems.path(s.id, name), 0.5 * y, sr, format="OGG", subtype="OPUS")
    tm = time_map_for(s, tr(s, ratio=1.05, length=10.0, in_at=0.0, out_at=60.0))
    paths = {render(s, tm)} | {render(s, tm, stem=n) for n in stems.NAMES}
    after_first = len(calls)
    assert after_first == 3  # one pass per distinct output (main, vocals, instrumental)
    # Reset/repeat the exact same three forms: cached, so no further stretch.
    assert {render(s, tm), *(render(s, tm, stem=n) for n in stems.NAMES)} == paths
    assert len(calls) == after_first


def test_concurrent_same_render_stretches_once(tmp_library, fake_rb, monkeypatch):
    """The deck fetch and the exit plan can ask for the same map at the same second. The
    per-file lock makes the second wait and take the cached file: one stretch, not two."""
    import threading

    calls = []
    real = fake_rb

    def slow_counting(y, sr, pairs, rbargs=None):
        calls.append(1)
        return real(y, sr, pairs, rbargs)

    monkeypatch.setattr("pyrubberband.timemap_stretch", slow_counting)
    s = make_song(ps=0.0, pe=40.0)
    _put_audio(tmp_library, s, sr=48000, secs=42, clicks=False)
    tm = time_map_for(s, tr(s, ratio=1.05, length=8.0, in_at=0.0, out_at=40.0))
    out = []
    barrier = threading.Barrier(2)

    def go():
        barrier.wait()
        out.append(render(s, tm))

    ts = [threading.Thread(target=go) for _ in range(2)]
    for t in ts:
        t.start()
    for t in ts:
        t.join()
    assert len(calls) == 1 and len(set(out)) == 1


def test_mono_short_gridless_song_switches_without_crashing(tmp_library, fake_rb, monkeypatch):
    """Edge case: a mono, few-second, no-reliable-grid song still renders all three forms the
    same length. The switch must stay usable (no crash), even if the mix it came in on has no
    beat map. (Seeded stems stand in for htdemucs, which tests never run.)"""
    from autodeck import stems

    bar = 240 / 100.0
    db = [i * bar for i in range(6)]
    an = Analysis(1, 100.0, db, db, False, None, None, [0.5] * 6, [], 0.0, 5.0, None, None)
    s = Song("mono0000001", "short", "c", 7, "ready", analysis=an)
    d = song_dir(s.id)
    d.mkdir(parents=True, exist_ok=True)
    t = np.arange(int(5.0 * 48000)) / 48000
    mono = (0.2 * np.sin(2 * np.pi * 220 * t)).astype("float32")
    sf.write(d / "audio.flac", mono, 48000)  # mono, 5 s, ~one second of music
    for name in stems.NAMES:
        sf.write(stems.path(s.id, name), 0.5 * mono, 48000, format="OGG", subtype="OPUS")
    tm = time_map_for(s, None)  # identity: no beat map
    frames = {sf.info(render(s, tm)).frames}
    for name in stems.NAMES:
        frames.add(sf.info(render(s, tm, stem=name)).frames)
    assert len(frames) == 1 and frames.pop() > 0
