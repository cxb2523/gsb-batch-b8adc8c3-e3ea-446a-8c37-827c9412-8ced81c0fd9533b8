'use client';
import {
  useEffect,
  useCallback,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  Maximize2,
  RotateCcw,
  Piano,
  Sun,
  Moon,
  AudioLines,
  ArrowUpRight,
  VolumeX,
  Play,
  Square,
  ChevronLeft,
  ChevronRight,
  Keyboard,
  CircleHelp,
  Headphones,
  SlidersHorizontal,
  X,
  Layers,
  Check,
  Music2,
  Upload,
} from 'lucide-react';
import Link from 'next/link';
import { REPERTOIRE } from '@/lib/repertoire';
import { browserLocale, pieceTitle, translate, type Locale } from '@/lib/piano-i18n';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import type { PianoWorld, View } from '@/lib/piano-world';
import {
  PianoState,
  KEY_MAP,
  KEY_LABELS,
  PEDAL_KEYS,
  type PianoSnapshot,
} from '@/lib/piano-state';
import { GrandAudio, type AudioStatus } from '@/lib/piano-audio';
import { BLACK, noteName, midiFrequency } from '@/lib/music';
import {
  originalScore,
  parsePianoMidi,
  formatTime,
  type PianoScore,
} from '@/lib/piano-score';
import { PianoTransport } from '@/lib/piano-transport';

const EMPTY: PianoSnapshot = {
  held: [],
  sounding: [],
  pedals: [false, false, false],
  captured: [],
  lastNote: null,
};
const SCENES = ['音乐厅', '日光工作室', '月夜露台'];
const ENV_NAMES = [
  'THE CONCERT HALL',
  'THE DAYLIGHT STUDIO',
  'THE MOONLIT TERRACE',
];
const PRELUDE = originalScore();
const PEDALS = [
  {
    name: '柔音',
    en: 'UNA CORDA',
    key: '左 Shift',
    detail: '移动击弦机构，降低音量并柔化音色',
  },
  {
    name: '选择延音',
    en: 'SOSTENUTO',
    key: '右 Shift',
    detail: '仅保持踩下瞬间已按住的音符',
  },
  {
    name: '延音',
    en: 'SUSTAIN',
    key: 'Space',
    detail: '抬起全部制音器，松开后止音',
  },
];
export default function Home() {
  const [locale, setLocale] = useState<Locale>('en');
  const localeRef = useRef<Locale>('en');
  const t = (text: string) => translate(locale, text);
  const applyLocale = useCallback((next: Locale) => {
    localeRef.current = next;
    setLocale(next);
    document.documentElement.lang = next === 'zh' ? 'zh-CN' : 'en';
    document.title = next === 'zh' ? 'Grand Atelier | 指尖之下，万千共鸣' : 'Grand Atelier | A world of resonance';
  }, []);
  useEffect(() => {
    const update = () => {
      let saved: string | null = null;
      try { saved = localStorage.getItem('atelier-language'); } catch { /* Storage can be disabled. */ }
      if (saved === 'zh' || saved === 'en') { applyLocale(saved); return; }
      const next = browserLocale(navigator.languages?.length ? navigator.languages : [navigator.language]);
      applyLocale(next);
    };
    update();
    window.addEventListener('languagechange', update);
    return () => window.removeEventListener('languagechange', update);
  }, [applyLocale]);
  const toggleLanguage = () => {
    const next = locale === 'zh' ? 'en' : 'zh';
    applyLocale(next);
    try { localStorage.setItem('atelier-language', next); } catch { /* Switching still works without persistence. */ }
  };
  const host = useRef<HTMLDivElement>(null);
  const world = useRef<PianoWorld | null>(null);
  const [scene, setScene] = useState(0);
  const [error, setError] = useState('');
  const audio = useRef<GrandAudio | null>(null);
  const player = useRef<PianoState | null>(null);
  const [snapshot, setSnapshot] = useState(EMPTY);
  const [status, setStatus] = useState<AudioStatus>('idle');
  const [view, setView] = useState<View>('overview');
  const [volume, setVolume] = useState(65);
  const [reverb, setReverb] = useState(28);
  const [velocity, setVelocity] = useState(78);
  const [lid, setLid] = useState(true);
  const [slow, setSlow] = useState(false);
  const [help, setHelp] = useState(false);
  const [settings, setSettings] = useState(false);
  const [immersive, setImmersive] = useState(false);
  const [dockMinimized, setDockMinimized] = useState(true);
  const [immersiveControls, setImmersiveControls] = useState(false);
  const toggleImmersive = (value: boolean) => {
    setImmersive(value);
    setImmersiveControls(false);
    setSettings(false);
    world.current?.setImmersive(value);
  };
  const [octave, setOctave] = useState(4);
  const octaveRef = useRef(4);
  const velocityRef = useRef(0.78);
  const helpRef = useRef(false);
  const [demo, setDemo] = useState(false);
  const demoRef = useRef(false);
  const transport = useRef<PianoTransport | null>(null);
  const [selection, setSelection] = useState('prelude');
  const [builtin, setBuiltin] = useState<Record<string, PianoScore>>({});
  const [imported, setImported] = useState<PianoScore | null>(null);
  const [position, setPosition] = useState(0);
  const [scrubPosition, setScrubPosition] = useState<number | null>(null);
  const midiInput = useRef<HTMLInputElement>(null);
  const [recording, setRecording] = useState(false);
  const recordingTask = useRef<{ cancel: () => void } | null>(null);
  const videoUrlRef = useRef('');
  const [ready, setReady] = useState(false);
  const tooltip = useRef<HTMLDivElement>(null);
  const meter = useRef<HTMLCanvasElement>(null);
  const activePointers = useRef(new Map<number, number>());
  const keysDown = useRef(new Map<string, number>());
  const config = useRef({
    scene: 0,
    view: 'overview' as View,
    lid: true,
    slow: false,
  });
  const stopDemo = () => {
    demoRef.current = false;
    transport.current?.stop();
    setDemo(false);
  };
  const changeScene = (i: number) => {
    config.current.scene = i;
    setScene(i);
    world.current?.setEnvironment(i);
    audio.current?.setEnvironment(i);
  };
  const changeView = (v: View) => {
    config.current.view = v;
    setView(v);
    world.current?.setView(v);
  };
  const changeOctave = (n: number) => {
    const o = Math.max(1, Math.min(6, n));
    player.current?.releaseSource('key:');
    player.current?.releaseSource('ui:');
    keysDown.current.clear();
    activePointers.current.clear();
    octaveRef.current = o;
    setOctave(o);
  };
  const allOff = () => {
    recordingTask.current?.cancel();
    stopDemo();
    player.current?.allOff();
    world.current?.releasePointers();
    activePointers.current.clear();
    keysDown.current.clear();
  };
  useEffect(() => {
    let disposed = false;
    let frame = 0;
    const scoreAbort = new AbortController();
    const loadScore = async (piece: (typeof REPERTOIRE)[number]) => {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const response = await fetch(`/midi/${piece.file}`, {
            signal: AbortSignal.any([
              scoreAbort.signal,
              AbortSignal.timeout(15000),
            ]),
          });
          if (!response.ok) throw Error(`MIDI HTTP ${response.status}`);
          const score = parsePianoMidi(
            new Uint8Array(await response.arrayBuffer()),
            piece.title,
          );
          if (!disposed) setBuiltin(previous => ({ ...previous, [piece.id]: score }));
          return;
        } catch {
          if (disposed) return;
          if (attempt === 1)
            setError(localeRef.current === 'zh'
              ? `${pieceTitle('zh', piece.title)} 载入失败，请刷新重试；可先选择其他曲目。`
              : `${pieceTitle('en', piece.title)} failed to load. Refresh to retry, or choose another piece.`);
        }
      }
    };
    REPERTOIRE.forEach(piece => { void loadScore(piece); });
    const sound = new GrandAudio();
    audio.current = sound;
    sound.onStatus = setStatus;
    const state = new PianoState({
      attack: (m, v, soft) => {
        sound.attack(m, v, soft);
        if (!demoRef.current) world.current?.sheet.record(m, performance.now() / 1000);
      },
      release: m => sound.release(m),
      silence: () => sound.silenceManual(),
    });
    const demoState = new PianoState({ attack() {}, release() {}, silence() {} });
    player.current = state;
    transport.current = new PianoTransport(sound, demoState);
    sound.onEnd = (m) => state.ended(m);
    const refresh = () => {
      if (disposed) return;
      const manual = state.snapshot(), demo = demoState.snapshot();
      if (!demoRef.current) world.current?.sheet.syncManual(manual.held, manual.pedals, performance.now() / 1000);
      const s = {
        held: [...new Set([...manual.held, ...demo.held])],
        sounding: [...new Set([...manual.sounding, ...demo.sounding])],
        captured: [...new Set([...manual.captured, ...demo.captured])],
        pedals: manual.pedals.map((down, i) => down || demo.pedals[i]),
        lastNote: manual.held.length ? manual.lastNote : demo.lastNote,
      };
      setSnapshot(s);
      if (world.current) {
        world.current.held = new Set(s.held);
        world.current.sounding = new Set(s.sounding);
        world.current.pedal = s.pedals;
        world.current.captured = new Set(s.captured);
      }
    };
    state.onChange = refresh;
    demoState.onChange = refresh;
    state.onStrike = (m) => world.current?.model.strike(m);
    demoState.onStrike = state.onStrike;
    import('@/lib/piano-world')
      .then(({ PianoWorld }) => {
        if (!disposed && host.current) {
          const w = new PianoWorld(host.current);
          world.current = w;
          w.setEnvironment(config.current.scene);
          w.setView(config.current.view);
          w.model.lidOpen = config.current.lid;
          w.slow = config.current.slow;
          w.model.startEntrance(window.matchMedia('(prefers-reduced-motion: reduce)').matches);
          state.emit();
          setReady(true);
          w.onNoteOn = (m, s, v) => {
            if (recordingTask.current) return;
            state.noteOn(m, s, v);
          };
          w.onNoteOff = (m, s) => state.noteOff(m, s);
          w.onHover = (m, x, y) => {
            if (!tooltip.current) return;
            tooltip.current.style.opacity = m === null ? '0' : '1';
            tooltip.current.style.transform = `translate(${x + 15}px,${y - 38}px)`;
            tooltip.current.textContent =
              m === null
                ? ''
                : `${noteName(m)} · ${midiFrequency(m).toFixed(2)} Hz`;
          };
          if (process.env.NODE_ENV !== 'production')
            (window as unknown as Record<string, unknown>).__grandAtelier = {
              state,
              sound,
              world: w,
              transport: transport.current,
            };
        }
      })
      .catch((e) => {
        console.error(e);
        setError(
          '3D 场景不可用。请启用浏览器硬件加速并刷新；下方琴键仍可演奏。',
        );
      });
    const down = (e: KeyboardEvent) => {
      if (
        e.repeat ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        e.isComposing ||
        helpRef.current
      )
        return;
      // Panic must work no matter which control currently has focus.
      if (e.code === 'Escape') {
        allOff();
        return;
      }
      const target = e.target as HTMLElement;
      // Text entry keeps every key. Non-text controls (the seek slider is a
      // range input) keep only their own adjustment keys, so piano keys and
      // pedals still sound right after seeking or touching a control.
      const adjustment = /^(Arrow|Home|End|PageUp|PageDown)/.test(e.code);
      const field = target.closest(
        'input,textarea,select,[contenteditable="true"]',
      );
      if (field) {
        const nonText =
          field instanceof HTMLInputElement &&
          /^(range|checkbox|radio|button|file|hidden|color)$/i.test(field.type);
        if (!nonText || adjustment) return;
      } else if (target.closest('[role="slider"]') && adjustment) return;
      if (recordingTask.current) return;
      if (e.code in PEDAL_KEYS) {
        e.preventDefault();
        state.pedal(PEDAL_KEYS[e.code], true, `key:${e.code}`);
        return;
      }
      if (e.code in KEY_MAP) {
        e.preventDefault();
        const midi = (octaveRef.current + 1) * 12 + KEY_MAP[e.code];
        keysDown.current.set(e.code, midi);
        state.noteOn(midi, `key:${e.code}`, velocityRef.current);
      }
      if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
        e.preventDefault();
        changeOctave(octaveRef.current + (e.code === 'ArrowRight' ? 1 : -1));
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code in PEDAL_KEYS) {
        state.pedal(PEDAL_KEYS[e.code], false, `key:${e.code}`);
      }
      const midi = keysDown.current.get(e.code);
      if (midi !== undefined) {
        state.noteOff(midi, `key:${e.code}`);
        keysDown.current.delete(e.code);
      }
    };
    const blur = () => {
      // Only release physical input; the independent score clock keeps running.
      state.allOff();
      world.current?.releasePointers();
      activePointers.current.clear();
      keysDown.current.clear();
    };
    const visibility = () => {
      if (document.hidden) blur();
    };
    const focusIn = (e: FocusEvent) => {
      // An open <select> dropdown is a native popup: it can swallow the
      // matching keyup, leaving a note or pedal source stuck down. Release
      // physical input cleanly when focus moves into one.
      if ((e.target as HTMLElement | null)?.closest?.('select')) blur();
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    document.addEventListener('visibilitychange', visibility);
    document.addEventListener('focusin', focusIn);
    const data = new Uint8Array(256);
    const draw = () => {
      if (disposed) return;
      const c = meter.current;
      const ctx = c?.getContext('2d');
      if (c && ctx) {
        const w = c.width,
          h = c.height;
        ctx.clearRect(0, 0, w, h);
        if (sound.analyser) sound.analyser.getByteFrequencyData(data);
        ctx.fillStyle = '#c9b07a';
        for (let i = 0; i < 22; i++) {
          const height = Math.max(2, ((data[i * 3] || 0) / 255) * h * 0.95);
          ctx.fillRect(i * 5, (h - height) / 2, 2, height);
        }
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => {
      disposed = true;
      scoreAbort.abort();
      cancelAnimationFrame(frame);
      demoRef.current = false;
      recordingTask.current?.cancel();
      transport.current?.stop();
      if (videoUrlRef.current) URL.revokeObjectURL(videoUrlRef.current);
      sound.dispose();
      world.current?.dispose();
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
      document.removeEventListener('visibilitychange', visibility);
      document.removeEventListener('focusin', focusIn);
      delete (window as unknown as Record<string, unknown>).__grandAtelier;
    };
  }, []);
  const changeHelp = (open: boolean) => {
    helpRef.current = open;
    if (open) allOff();
    setHelp(open);
  };
  useEffect(() => {
    if (!ready) return;
    const context = (
      document as unknown as {
        modelContext?: {
          registerTool: (
            tool: unknown,
            options: unknown,
          ) => Promise<void> | void;
        };
      }
    ).modelContext;
    if (!context?.registerTool) return;
    const lifecycle = new AbortController();
    const register = (tool: unknown) => {
      try {
        void Promise.resolve(
          context.registerTool(tool, { signal: lifecycle.signal }),
        ).catch(() => {});
      } catch {}
    };
    register({
      name: 'read_piano_state',
      title: translate(localeRef.current, '读取钢琴状态'),
      description:
        'Read current held notes, ringing notes and three pedal states.',
      inputSchema: {
        type: 'object',
        properties: {},
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true },
      execute: () => player.current?.snapshot(),
    });
    register({
      name: 'configure_piano_room',
      title: translate(localeRef.current, '调整钢琴环境与视角'),
      description:
        'Change the visible piano environment and camera. Does not play audio.',
      inputSchema: {
        type: 'object',
        properties: {
          environment: { type: 'integer', minimum: 0, maximum: 2 },
          view: { type: 'string', enum: ['overview', 'perform', 'mechanism'] },
        },
        required: ['environment', 'view'],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false },
      execute: (input: unknown) => {
        const p = input as { environment: number; view: View };
        if (
          !p ||
          !Number.isInteger(p.environment) ||
          p.environment < 0 ||
          p.environment > 2 ||
          !['overview', 'perform', 'mechanism'].includes(p.view)
        )
          throw Error('Invalid environment or view');
        changeScene(p.environment);
        changeView(p.view);
        return { environment: translate(localeRef.current, SCENES[p.environment]), view: p.view };
      },
    });
    return () => lifecycle.abort();
  }, [ready]);
  const chosenScore = useMemo(() => {
    if (selection === 'imported') return imported;
    const score = selection === 'prelude' ? PRELUDE : builtin[selection];
    return score ? { ...score, title: pieceTitle(locale, score.title) } : null;
  }, [builtin, imported, selection, locale]);
  const startDemo = async () => {
    if (recordingTask.current) return;
    if (demoRef.current) {
      setPosition(transport.current?.pause() ?? position);
      demoRef.current = false;
      setDemo(false);
      return;
    }
    if (!chosenScore) {
      setError(t("内置乐谱尚未载入，请稍后重试。"));
      return;
    }
    demoRef.current = true;
    setDemo(true);
    try {
      await audio.current?.unlock();
    } catch {
      stopDemo();
      return;
    }
    if (!demoRef.current) return;
    world.current?.sheet.setScore(chosenScore);
    transport.current?.play(chosenScore, setPosition, () => {
      demoRef.current = false;
      setDemo(false);
    }, 0.15, position >= chosenScore.duration ? 0 : position);
  };
  useEffect(() => {
    if (chosenScore && world.current) world.current.sheet.setScore(chosenScore);
  }, [chosenScore, ready]);
  useEffect(() => {
    if (world.current) {
      world.current.sheetTime = position;
      world.current.sheetPlaying = demo || recording;
      world.current.setImmersive(immersive);
    }
  }, [position, demo, recording, immersive, ready]);
  const seekDemo = (seconds: number) => {
    if (!chosenScore) return;
    const target = Math.max(0, Math.min(chosenScore.duration, seconds));
    setScrubPosition(null);
    setPosition(target);
    if (demoRef.current) {
      transport.current?.play(chosenScore, setPosition, () => {
        demoRef.current = false;
        setDemo(false);
      }, 0.03, target);
    }
  };
  const importMidi = async (file?: File) => {
    if (!file) return;
    stopDemo();
    try {
      if (file.size > 2_000_000) throw Error(t("MIDI 最大 2 MB。"));
      const score = parsePianoMidi(
        new Uint8Array(await file.arrayBuffer()),
        file.name,
      );
      setImported(score);
      setSelection('imported');
      setPosition(0);
      setError(score.warnings.map(t).join(' '));
    } catch (e) {
      setError(e instanceof Error ? e.message : t("MIDI 读取失败，请检查文件。"));
    }
    if (midiInput.current) midiInput.current.value = '';
  };
  const recordVideo = async (rawScene = false) => {
    if (recordingTask.current) {
      recordingTask.current.cancel();
      return;
    }
    if (!chosenScore) {
      setError(t("请等待乐谱载入完成。"));
      return;
    }
    if (
      !world.current ||
      !audio.current ||
      !player.current ||
      !transport.current
    )
      return;
    stopDemo();
    const abort = new AbortController();
    recordingTask.current = { cancel: () => abort.abort() };
    setRecording(true);
    const previous = { ...config.current };
    try {
      await audio.current.unlock();
      const { recordPiano } = await import('@/lib/piano-capture');
      abort.signal.throwIfAborted();
      const score = selection === 'prelude' ? originalScore(3) : chosenScore;
      const blob = await recordPiano(
        world.current,
        audio.current,
        transport.current,
        score,
        {
          signal: abort.signal,
          onProgress: seconds => setPosition(Math.max(0, seconds - 1)),
          onScene: changeScene,
          onView: changeView,
          rawScene,
        },
      );
      if (videoUrlRef.current) URL.revokeObjectURL(videoUrlRef.current);
      videoUrlRef.current = URL.createObjectURL(blob);
      return videoUrlRef.current;
    } catch (e) {
      if (!abort.signal.aborted)
        setError(
          e instanceof Error
            ? e.message
            : t("录制失败，请使用支持 MediaRecorder 的浏览器。"),
        );
    } finally {
      recordingTask.current = null;
      setRecording(false);
      changeScene(previous.scene);
      changeView(previous.view);
    }
  };
  // Owner capture is available only in the local development build; it is not
  // a general-purpose recording control and is never shown to visitors.
  useEffect(() => {
    if (process.env.NODE_ENV === 'development') {
      const scope = window as unknown as { __recordAtelier?: typeof recordVideo };
      scope.__recordAtelier = recordVideo;
      return () => { delete scope.__recordAtelier; };
    }
  });
  const pointerNote = (
    event: ReactPointerEvent<HTMLElement>,
    down: boolean,
  ) => {
    const id = event.pointerId;
    const source = `ui:${id}`;
    if (!down) {
      const old = activePointers.current.get(id);
      if (old !== undefined) player.current?.noteOff(old, source);
      activePointers.current.delete(id);
      return;
    }
    if (recordingTask.current) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(id);
    const target = (event.target as HTMLElement).closest<HTMLElement>(
      '[data-midi]',
    );
    if (target) {
      const midi = Number(target.dataset.midi);
      activePointers.current.set(id, midi);
      player.current?.noteOn(midi, source, velocityRef.current);
    }
  };
  const slideNote = (event: ReactPointerEvent<HTMLElement>) => {
    const old = activePointers.current.get(event.pointerId);
    if (old === undefined) return;
    const target = document
      .elementFromPoint(event.clientX, event.clientY)
      ?.closest<HTMLElement>('[data-midi]');
    const midi = target ? Number(target.dataset.midi) : -1;
    if (midi !== old) {
      if (old >= 21) player.current?.noteOff(old, `ui:${event.pointerId}`);
      activePointers.current.set(event.pointerId, midi);
      if (midi >= 21)
        player.current?.noteOn(
          midi,
          `ui:${event.pointerId}`,
          velocityRef.current,
        );
    }
  };
  const screenKeys = [];
  let white = 0;
  for (let offset = 0; offset < 25; offset++) {
    const midi = (octave + 1) * 12 + offset;
    const black = BLACK.has(midi % 12);
    screenKeys.push({
      midi,
      offset,
      black,
      left: black ? white - 0.31 : white,
    });
    if (!black) white++;
  }
  return (
    <main className={`atelier environment-${scene} view-${view}${immersive ? ' immersive' : ''}${ready ? ' scene-ready' : error ? ' scene-error' : ''}`}>
      <input
        ref={midiInput}
        type="file"
        accept=".mid,.midi,audio/midi"
        hidden
        onChange={(e) => void importMidi(e.target.files?.[0])}
      />
      <div ref={host} className="world" aria-label={t("可交互三角钢琴 3D 场景")} />
      <div className="scene-vignette" />
      <header className="topbar">
        <Link className="brand" href="/">
          <b>g.</b>
          <span className="brand-divider" />
          GRAND ATELIER
        </Link>
        <span className="top-caption">THE INTERACTIVE PIANO EXPERIENCE</span>
        <div className="header-actions">
          <button className="language-switch" onClick={toggleLanguage}
            aria-label={locale === 'zh' ? 'Switch to English' : '切换为中文'}
            title={locale === 'zh' ? 'Switch to English' : '切换为中文'}>
            <span lang="zh-CN" className={locale === 'zh' ? 'active' : ''}>中</span>
            <span aria-hidden="true">/</span>
            <span lang="en" className={locale === 'en' ? 'active' : ''}>EN</span>
          </button>
          <button className="icon-button immersion-entry" aria-label={t("进入沉浸模式")} title={t("沉浸模式")} onClick={() => toggleImmersive(true)}>
            <Maximize2 size={17} />
            <span>{t("沉浸")}</span>
          </button>
          <button
            className={`sound-status ${status}`}
            onClick={() => void audio.current?.unlock().catch(() => {})}
          >
            <span />
            <span className="sound-status-label">{status === 'ready'
              ? t("立体声采样已就绪")
              : status === 'loading'
                ? t("音色加载中…")
                : status === 'error'
                  ? t("重试加载音色")
                  : t("开启声音")}</span>
            <Headphones size={14} />
          </button>
          <button
            className="icon-button"
            aria-label={t("演奏指南")}
            onClick={() => changeHelp(true)}
          >
            <CircleHelp size={17} />
          </button>
          <button
            className="icon-button"
            aria-label={t("全屏")}
            onClick={() => {
              const task = document.fullscreenElement
                ? document.exitFullscreen()
                : document.documentElement.requestFullscreen?.();
              void task?.catch(() =>
                setError(t("当前窗口不支持全屏，可在浏览器中打开演奏。")),
              );
            }}
          >
            <Maximize2 size={16} />
          </button>
        </div>
      </header>
      {immersive && <>
        <div className={`immersive-reveal${immersiveControls ? ' pinned' : ''}`}>
          <button className="immersive-handle" aria-label={t("显示沉浸模式控制")} aria-expanded={immersiveControls} onClick={() => setImmersiveControls(!immersiveControls)}><span /></button>
          <nav className="immersive-controls" aria-label={t("沉浸模式控制")}>
            <select aria-label={t("沉浸环境")} value={scene} onChange={e => changeScene(Number(e.target.value))}>
              {SCENES.map((name, i) => <option key={name} value={i}>{t(name)}</option>)}
            </select>
            <select aria-label={t("沉浸视角")} value={view} onChange={e => changeView(e.target.value as View)}>
              <option value="overview">{t("全景")}</option><option value="perform">{t("靠近演奏")}</option><option value="mechanism">{t("机械观察")}</option>
            </select>
            <button onClick={() => { setLid(!lid); config.current.lid = !lid; if (world.current) world.current.model.lidOpen = !lid; }} disabled={view === 'mechanism'}>{lid ? t("合盖") : t("开盖")}</button>
            <button onClick={() => void startDemo()} disabled={!chosenScore}>{demo ? t("暂停示奏") : position > 0 ? t("继续示奏") : t("聆听示奏")}</button>
          </nav>
        </div>
        <button className="immersive-exit" aria-label={t("退出沉浸模式")} title={t("退出沉浸模式")} onClick={() => toggleImmersive(false)}><X size={19} /></button>
      </>}
      <section className="instrument-heading">
        <p className="eyebrow">
          <span />
          THE CONCERT COLLECTION · 01
        </p>
        <h1>
          Concert
          <br />
          <em>Grand.</em>
        </h1>
        <p className="instrument-subtitle">{t("指尖之下，万千共鸣。")}</p>
        <div className="instrument-spec">
          <span>
            88 <small>KEYS</small>
          </span>
          <i />
          <span>
            3 <small>PEDALS</small>
          </span>
        </div>
      </section>
      <nav className="scene-selector" aria-label={t("环境选择")}>
        <p className="eyebrow">CHOOSE YOUR ATMOSPHERE</p>
        {SCENES.map((name, i) => (
          <button
            key={name}
            aria-pressed={scene === i}
            className={'scene-option ' + (scene === i ? 'selected' : '')}
            onClick={() => changeScene(i)}
          >
            <span className={'scene-icon scene-' + i}>
              {i === 0 ? (
                <AudioLines size={21} />
              ) : i === 1 ? (
                <Sun size={21} />
              ) : (
                <Moon size={21} />
              )}
            </span>
            <span>
              <strong>{t(name)}</strong>
              <small>{ENV_NAMES[i]}</small>
            </span>
            <span className="scene-index">
              {scene === i ? <Check size={13} /> : <>0{i + 1}</>}
            </span>
          </button>
        ))}
      </nav>
      <Tabs
        className="camera-bar"
        value={view}
        onValueChange={(v) => changeView(v as View)}
      >
        <TabsList>
          <TabsTrigger value="overview">{t("全景")}</TabsTrigger>
          <TabsTrigger value="perform">
            <Piano size={15} />{t("靠近演奏")}</TabsTrigger>
          <TabsTrigger value="mechanism">{t("机械观察")}<ArrowUpRight size={14} />
          </TabsTrigger>
        </TabsList>
      </Tabs>
      <button
        className={'settings-toggle icon-button ' + (settings ? 'active' : '')}
        aria-label={t("音色与琴盖设置")}
        aria-expanded={settings}
        onClick={() => setSettings(!settings)}
      >
        <SlidersHorizontal size={18} />
      </button>
      <aside
        className={'sound-panel ' + (settings ? 'expanded' : '')}
        inert={!settings}
        aria-hidden={!settings}
      >
        <div className="panel-heading">
          <span>{t("声音与细节")}</span>
          <button aria-label={t("关闭设置")} onClick={() => setSettings(false)}>
            <X size={15} />
          </button>
        </div>
        <div className="range-label">
          <span>{t("音量")}</span>
          <span>{volume}%</span>
        </div>
        <Slider
          aria-label={t("音量")}
          value={[volume]}
          min={0}
          max={100}
          onValueChange={(v) => {
            const n = Array.isArray(v) ? v[0] : v;
            setVolume(n);
            audio.current?.setVolume(n / 100);
          }}
        />
        <div className="range-label">
          <span>{t("空间混响")}</span>
          <span>{reverb}%</span>
        </div>
        <Slider
          aria-label={t("空间混响")}
          value={[reverb]}
          min={0}
          max={100}
          onValueChange={(v) => {
            const n = Array.isArray(v) ? v[0] : v;
            setReverb(n);
            audio.current?.setReverb(n / 100);
          }}
        />
        <div className="range-label">
          <span>{t("击键力度")}</span>
          <span>
            {velocity < 45 ? t("轻柔") : velocity < 80 ? t("适中") : t("有力")}
          </span>
        </div>
        <Slider
          aria-label={t("击键力度")}
          value={[velocity]}
          min={15}
          max={100}
          onValueChange={(v) => {
            const n = Array.isArray(v) ? v[0] : v;
            setVelocity(n);
            velocityRef.current = n / 100;
          }}
        />
        <label className="switch-row" htmlFor="lid-switch">
          <span>{t("开启琴盖")}</span>
          <Switch
            id="lid-switch"
            checked={lid}
            disabled={view === 'mechanism'}
            onCheckedChange={(v) => {
              setLid(v);
              config.current.lid = v;
              if (world.current) world.current.model.lidOpen = v;
            }}
            aria-label={t("开启琴盖")}
          />
        </label>
        <p className="settings-note">{t("环境切换会同步改变光照与空间声学。")}</p>
      </aside>
      {view === 'mechanism' && (
        <aside className="mechanism-panel">
          <p className="eyebrow">INSIDE THE INSTRUMENT</p>
          <h2>{t("看见声音的诞生")}</h2>
          <p>{t("外壳已揭开。按下琴键，观察击弦过程。")}</p>
          <ol>
            {[
              t("琴键下沉 · 后端抬起"),
              t("联动杆推动顶杆"),
              t("琴槌上击后回落"),
              t("制音器抬起 · 琴弦振动"),
            ].map((s, i) => (
              <li className={snapshot.held.length ? 'engaged' : ''} key={s}>
                <span>0{i + 1}</span>
                {s}
              </li>
            ))}
          </ol>
          <label className="switch-row" htmlFor="slow-switch">
            <span>{t("慢动作观察")}<small>{t("仅放慢机械动画")}</small>
            </span>
            <Switch
              id="slow-switch"
              checked={slow}
              aria-label={t("慢动作观察")}
              onCheckedChange={(v) => {
                setSlow(v);
                config.current.slow = v;
                if (world.current) world.current.slow = v;
              }}
            />
          </label>
        </aside>
      )}
      <div className="orbit-hint">
        <span>
          {view === 'perform'
            ? t("点击 3D 琴键即可弹奏 · 也可使用下方键盘")
            : t("拖动旋转 · 滚轮拉近 · 双指缩放")}
        </span>
        <button aria-label={t("重置视角")} onClick={() => changeView('overview')}>
          <RotateCcw size={15} />
        </button>
      </div>
      <section className={`performance-dock${dockMinimized ? ' minimized' : ''}`} aria-label={t("演奏控制台")}>
        <div className="repertoire-row">
          <label className="repertoire-select">
            <Music2 size={14} />
            <select
              aria-label={t("示奏曲目")}
              value={selection}
              disabled={recording}
              onChange={(e) => {
                stopDemo();
                setSelection(e.target.value);
                setPosition(0);
              }}
            >
              <option value="prelude">{t("Atelier Prelude · 原创示奏")}</option>
              {REPERTOIRE.map(piece => <option key={piece.id} value={piece.id}>{pieceTitle(locale, piece.title)}</option>)}
              {imported && (
                <option value="imported">{t("导入 ·")}{imported.title}</option>
              )}
            </select>
          </label>
          <span className="score-time">
            {formatTime(scrubPosition ?? position)} / {formatTime(chosenScore?.duration ?? 0)}
          </span>
          <button
            className="import-button"
            aria-label={t("导入 MIDI")}
            disabled={recording}
            onClick={() => midiInput.current?.click()}
            title={t("文件仅在当前浏览器会话中读取，不上传")}
          >
            <Upload size={13} />
            <span>{t("导入 MIDI")}</span>
          </button>
          <button
            className="dock-toggle"
            aria-label={dockMinimized ? t("展开演奏面板") : t("最小化演奏面板")}
            aria-expanded={!dockMinimized}
            title={dockMinimized ? t("展开演奏面板") : t("最小化演奏面板")}
            onClick={() => setDockMinimized(v => !v)}
          >
            {dockMinimized ? <Maximize2 size={15} /> : <span aria-hidden="true">−</span>}
          </button>
        </div>
        <Slider
          className="playback-seek"
          aria-label={t("示奏进度，可拖动跳转")}
          min={0}
          max={chosenScore?.duration || 1}
          step={0.1}
          disabled={!chosenScore || recording}
          value={[scrubPosition ?? position]}
          onValueChange={v => setScrubPosition(Array.isArray(v) ? v[0] : v)}
          onValueCommitted={v => seekDemo(Array.isArray(v) ? v[0] : v)}
        />
        <div className="dock-top">
          <div className="dock-title">
            <Keyboard size={17} />
            <span>{recording ? t("实录中") : demo ? t("自动演奏") : t("自由演奏")}</span>
            <span className="dock-separator" />
            <span className="note-output" aria-live="off">
              {snapshot.held.length
                ? snapshot.held.map(noteName).join(' · ')
                : snapshot.lastNote
                  ? noteName(snapshot.lastNote)
                  : `${noteName((octave + 1) * 12)} — ${noteName((octave + 3) * 12)}`}
            </span>
          </div>
          <div className="octave">
            <button
              aria-label={t("降低八度")}
              disabled={octave === 1}
              onClick={() => changeOctave(octave - 1)}
            >
              <ChevronLeft size={15} />
            </button>
            <span>
              OCTAVE <b>{octave}</b>
            </span>
            <button
              aria-label={t("升高八度")}
              disabled={octave === 6}
              onClick={() => changeOctave(octave + 1)}
            >
              <ChevronRight size={15} />
            </button>
          </div>
          <button
            className={'demo-button ' + (demo ? 'playing' : '')}
            disabled={recording || !chosenScore}
            onClick={() => void startDemo()}
          >
            {demo ? <Square size={12} /> : <Play size={12} />}
            <span>
              {demo ? t("暂停示奏") : !chosenScore ? t("乐谱载入中") : position > 0 && position < chosenScore.duration ? t("继续示奏") : t("聆听示奏")}
            </span>
          </button>
        </div>
        <div
          className="keyboard-surface"
          onPointerDown={(e) => pointerNote(e, true)}
          onPointerMove={slideNote}
          onPointerUp={(e) => pointerNote(e, false)}
          onPointerCancel={(e) => pointerNote(e, false)}
          onLostPointerCapture={(e) => pointerNote(e, false)}
        >
          {screenKeys.map((k) => (
            <button
              key={k.midi}
              data-midi={k.midi}
              tabIndex={-1}
              aria-label={`${locale === 'zh' ? '弹奏' : 'Play'} ${noteName(k.midi)}`}
              className={`piano-key ${k.black ? 'black-key' : 'white-key'} ${snapshot.held.includes(k.midi) ? 'pressed' : ''}`}
              style={{
                left: `${(k.left / white) * 100}%`,
                width: `${((k.black ? 0.62 : 1) / white) * 100}%`,
              }}
            >
              <span className="key-letter">{KEY_LABELS[k.offset] ?? ''}</span>
              {!k.black && <span className="key-note">{noteName(k.midi)}</span>}
            </button>
          ))}
        </div>
        <div className="dock-bottom">
          <span>
            <span className="status-dot" />{t("按住弹奏，松开止音")}</span>
          <div className="pedals">
            {PEDALS.map((p, i) => (
              <button
                key={p.name}
                title={t(p.detail)}
                aria-label={locale === 'zh' ? `${p.name}踏板，按住踩下，松开释放` : `${t(p.name)} pedal; hold to press, release to lift`}
                aria-pressed={snapshot.pedals[i]}
                className={'pedal ' + (snapshot.pedals[i] ? 'depressed' : '')}
                onPointerDown={(e) => {
                  if (recordingTask.current) return;
                  e.preventDefault();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  player.current?.pedal(i, true, `pedal-ui:${e.pointerId}`);
                }}
                onPointerUp={(e) =>
                  player.current?.pedal(i, false, `pedal-ui:${e.pointerId}`)
                }
                onPointerCancel={(e) =>
                  player.current?.pedal(i, false, `pedal-ui:${e.pointerId}`)
                }
                onLostPointerCapture={(e) =>
                  player.current?.pedal(i, false, `pedal-ui:${e.pointerId}`)
                }
              >
                <span className="pedal-led" />
                <span>{t(p.name)}</span>
                <kbd>{t(p.key)}</kbd>
              </button>
            ))}
          </div>
          <button
            className="panic"
            aria-label={t("释放全部音符与踏板")}
            title={t("Esc · 释放全部")}
            onClick={allOff}
          >
            <VolumeX size={14} />
          </button>
        </div>
      </section>
      <div className="live-meter">
        <canvas ref={meter} width={110} height={24} />
        <span>
          {snapshot.sounding.length
            ? `${snapshot.sounding.length} VOICES`
            : 'A4 = 440 Hz'}
        </span>
      </div>
      <div ref={tooltip} className="note-tooltip" />
      {!ready && !error && (
        <div className="scene-loading">
          <span />{t("正在调校琴弦与光线…")}</div>
      )}
      {error && (
        <div role="alert" className="load-error">
          {t(error)}
          <button aria-label={t("关闭提示")} onClick={() => setError('')}>
            <X size={16} />
          </button>
        </div>
      )}
      <footer className="bottom-signature">
        <span>created by <a href="https://github.com/Anionex" target="_blank" rel="noopener noreferrer">anionex</a> and astra</span>
        <button onClick={() => changeHelp(true)}>{t("演奏指南与音源")}<ArrowUpRight size={10} />
        </button>
      </footer>
      <Dialog open={help} onOpenChange={changeHelp}>
        <DialogContent className="help-dialog">
          <DialogTitle>{t("让每一次触键，都有回响。")}</DialogTitle>
          <DialogDescription>{t("Grand Atelier · 演奏与观察指南")}</DialogDescription>
          <div className="help-section">
            <h3>
              <Piano size={17} />{t("开始演奏")}</h3>
            <p>{t("先点击「开启声音」。选择「靠近演奏」，直接按住 3D 琴键，或点击下方屏幕琴键。拖过琴键可滑奏，多点触控可弹和弦。")}</p>
            <p>{t("从演奏者视角，左低右高。中央 C 是从左数第 40 个琴键、第 24 个白键：C4 / MIDI 60 / 261.63 Hz。琴键上有 C4 标记。")}</p>
            <p>
              <kbd>A S D F G H J K L ; &apos;</kbd>{t("对应白键；上排")}{' '}
              <kbd>W E T Y U O P ]</kbd>{t("对应黑键。方向键")}<kbd>← →</kbd>{' '}{t("切换八度，")}<kbd>Esc</kbd>{t("立即释放全部音符与踏板。")}</p>
          </div>
          <div className="help-section">
            <h3>
              <Music2 size={17} />{t("示奏曲目")}</h3>
            <p>{t("《Kiss the Rain》（Yiruma）已内置，选择后直接演奏，曲目文件由站点所有者提供。另可导入自己的钢琴 MIDI：保留原始音高、变速、音符起止、力度及三踏板，不量化、不自动移调。导入文件只在当前浏览器会话中读取，不上传。")}</p>
            <p>{t("谱架按小节显示 MIDI 转写谱：拍号、调号、临时升降与还原记号、休止符、附点、延音线及踏板线随曲目生成，按播放位置自动翻页。谱面以三十二分音符网格整理演奏时差，音频仍使用原始时间；未提供的调号按无升降调号显示，指法和表情不猜测。自由演奏记谱采用 120 BPM。")}</p>
          </div>
          <div className="help-section">
            <h3>
              <Music2 size={17} />{t("三枚踏板")}</h3>
            {PEDALS.map((p) => (
              <p key={p.name}>
                <strong>{t(p.name)}</strong> <kbd>{t(p.key)}</kbd> — {t(p.detail)}{t("。按住踩下，松开释放。")}</p>
            ))}
          </div>
          <div className="help-section">
            <h3>
              <Layers size={17} />{t("观察机械")}</h3>
            <p>{t("切换「机械观察」后，遮挡部件会揭开。每个音符都有独立的琴键、联动杆、顶杆、琴槌和制音器。慢动作仅放慢视觉，不改变音高或声音速度。高音区按真实结构不设制音器。")}</p>
            <p>{t("这是以真实工作原理搭建的可视化模型，并非某一品牌的工程复刻。琴弦振幅为便于观察有所放大。")}</p>
          </div>
          <p className="credits">{t("音源：")}<a
              href="https://sfzinstruments.github.io/pianos/salamander/"
              target="_blank"
              rel="noreferrer"
            >
              Salamander Grand Piano
            </a>{' '}
            · Alexander Holm ·{' '}
            <a
              href="https://creativecommons.org/licenses/by/3.0/"
              target="_blank"
              rel="noreferrer"
            >
              CC BY 3.0
            </a>{t("。采用 Tone.js 分发的 30 个 MP3 采样，经过实时移调、力度滤波与混响处理。Three.js 实时渲染。")}</p>
        </DialogContent>
      </Dialog>
    </main>
  );
}
