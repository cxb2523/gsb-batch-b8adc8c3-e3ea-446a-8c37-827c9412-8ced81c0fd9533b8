import { en, getLocale, onLocaleChange, translate, type MessageKey } from '../../../i18n';
import { resolveLevelDef } from '../../world/levels';
import { Vector3 } from '../../three/binds';
import type { GameContext } from '../../context';
import { readDefined } from '../../core/prelude';
import {
  hudCardinals,
  hudTapeMaxDeg,
  hudRingCircumference,
  hudMakeEl,
  hudTapeMinDeg,
  hudTapePxPerDeg,
} from './helpers';
import './ranui';
import { GameEvents } from '../../core/events';
import { hitMarkerProfile, resolveHitMarkerKind, type HitMarkerKind } from '../handfeel';
import type { RadioMood } from '../radio-dsp';
import type { ArcMark, FeedLine, HudHost, HudMarker, MarkerIn, RadioLine } from './types';
import { hudCompassPoints, hudRadioCopy, hudRadioLines, levelKey, setCurrentLevelId } from './copy';
import {
  hudDefaultSettings,
  hudKeysHtml,
  hudLoadSettings,
  hudQualityLevels,
  hudSaveSettings,
  hudSettingsKey,
  hudTouchHelpHtml,
  savedQualityName,
} from './settings';
import { mTitleMain } from './menus';

function createHud(raw: GameContext) {
  setCurrentLevelId(resolveLevelDef(raw.params).id);
  const ctx = raw as unknown as HudHost;
  const uiRoot = document.getElementById('ui'),
    hudRoot = hudMakeEl('div', 'hud');
  hudRoot.setAttribute('aria-hidden', 'true');
  const compass = hudMakeEl('div', 'h-compass'),
    compassTape = hudMakeEl('div', 'h-tape');
  let tapeHtml = '';
  for (let deg = hudTapeMinDeg; deg <= hudTapeMaxDeg; deg += 5) {
    const tickX = (deg - hudTapeMinDeg) * hudTapePxPerDeg,
      heading = ((deg % 360) + 360) % 360,
      isMajor = heading % 45 === 0,
      isMid = heading % 15 === 0;
    tapeHtml += `<i class="${isMajor ? 'mj' : isMid ? 'md' : 'mn'}" style="left:${tickX}px"></i>`;
    if (isMajor) {
      tapeHtml += `<b class="${heading % 90 === 0 ? 'card' : 'ic'}" style="left:${tickX}px">${hudCardinals[heading]}</b>`;
    } else {
      if (heading % 15 === 0) {
        tapeHtml += `<b class="num" style="left:${tickX}px">${String(heading).padStart(3, '0')}</b>`;
      }
    }
  }
  compassTape.innerHTML = tapeHtml;
  const tapeWrap = hudMakeEl('div', 'h-tape-wrap');
  tapeWrap.appendChild(compassTape);
  const compassMarks = hudMakeEl('div', 'h-cmarks'),
    headingLabel = hudMakeEl('div', 'h-heading', '000');
  compass.append(tapeWrap, hudMakeEl('i', 'h-needle'), compassMarks, headingLabel);
  const objectivePanel = hudMakeEl(
      'div',
      'h-obj',
      `<div class="h-k" data-i18n-hud="ui.hudObjective">${translate('ui.hudObjective')}</div><div class="h-obj-t"></div><div class="h-relays"><span data-i18n-hud="${levelKey('ui.hudRelays')}">${translate(levelKey('ui.hudRelays'))}</span><i></i><i></i><i></i><b>0/3</b></div><div class="h-timer"></div>`,
    ),
    objectiveText = objectivePanel.querySelector('.h-obj-t'),
    relaysRow = objectivePanel.querySelector('.h-relays'),
    relaysCount = readDefined(relaysRow).querySelector('b');
  const timerEl = readDefined(objectivePanel.querySelector('.h-timer')),
    relaysLabel = readDefined(relaysRow).querySelector('span');
  let timerShown = '';
  let relayPips: Element[] = [...readDefined(relaysRow).querySelectorAll('i')];
  const warnBanner = hudMakeEl('div', 'h-warn'),
    crosshair = hudMakeEl(
      'div',
      'h-cross',
      '<i class="c-t"></i><i class="c-b"></i><i class="c-l"></i><i class="c-r"></i><i class="c-dot"></i>',
    ),
    crosshairArms = crosshair.querySelectorAll('i'),
    hitMarker = hudMakeEl('div', 'h-hit', '<i></i><i></i><i></i><i></i>'),
    damageArcs = hudMakeEl('div', 'h-arcs'),
    arcMarks: ArcMark[] = [];
  for (let arcIndex = 0; arcIndex < 4; arcIndex += 1) {
    const arcEl = hudMakeEl(
      'div',
      'h-arc',
      '<svg viewBox="-100 -100 200 200"><path d="M -38 -84 A 92 92 0 0 1 38 -84" /><path class="tip" d="M -7 -97 L 0 -106 L 7 -97" /></svg>',
    );
    damageArcs.appendChild(arcEl);
    arcMarks.push({ el: arcEl, life: 0, src: new Vector3(), ang: -1, rot: 1e9 });
  }
  const promptEl = hudMakeEl(
      'div',
      'h-prompt',
      `<svg viewBox="-24 -24 48 48"><circle class="bg" r="19"/><circle class="fg" r="19" stroke-dasharray="${hudRingCircumference.toFixed(2)}" stroke-dashoffset="${hudRingCircumference.toFixed(2)}" transform="rotate(-90)"/></svg><span class="h-key">E</span><span class="h-plabel"></span>`,
    ),
    promptRing = promptEl.querySelector('.fg'),
    promptKeyLabel = promptEl.querySelector('.h-key'),
    promptLabel = promptEl.querySelector('.h-plabel'),
    // Hold-zone meter under the crosshair: charge while inside, the way back while outside (game.ts updateHold)
    zoneEl = hudMakeEl(
      'div',
      'h-zone',
      '<span class="h-zlabel"></span><span class="h-zbar"><i></i></span><span class="h-zpct"></span>',
    ),
    zoneLabel = zoneEl.querySelector('.h-zlabel'),
    zoneFill = zoneEl.querySelector<HTMLElement>('.h-zbar i'),
    zonePct = zoneEl.querySelector('.h-zpct'),
    // Pickup prompt (tap the use key) where the hold prompt sits; the two never show together
    pickEl = hudMakeEl(
      'div',
      'h-pick',
      '<span class="h-pkey"></span><span class="h-plabel"></span>',
    ),
    pickKey = pickEl.querySelector('.h-pkey'),
    pickLabel = pickEl.querySelector('.h-plabel'),
    feedEl = hudMakeEl('div', 'h-feed'),
    messageEl = hudMakeEl('div', 'h-msg'),
    // Scope: black surround with a round eyepiece, duplex reticle with mil dots (SVG scales with the viewport)
    scopeEl = hudMakeEl(
      'div',
      'h-scope',
      '<svg viewBox="-100 -100 200 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true">' +
        '<defs><radialGradient id="h-scope-edge" r="0.5"><stop offset="0.86" stop-color="#000" stop-opacity="0"/>' +
        '<stop offset="1" stop-color="#000" stop-opacity="0.85"/></radialGradient>' +
        '<mask id="h-scope-hole"><rect x="-1000" y="-1000" width="2000" height="2000" fill="#fff"/>' +
        '<circle r="46" fill="#000"/></mask></defs>' +
        '<rect x="-1000" y="-1000" width="2000" height="2000" fill="#000" mask="url(#h-scope-hole)"/>' +
        '<circle r="46" fill="url(#h-scope-edge)"/>' +
        '<g class="h-scope-ret"><path d="M-46 0H-14M14 0H46M0 -46V-14M0 14V46" stroke-width="1.6"/>' +
        '<path d="M-14 0H-1.2M1.2 0H14M0 -14V-1.2M0 1.2V14" stroke-width="0.35"/>' +
        [-10, -6, -3, 3, 6, 10]
          .map((d) => `<circle cx="${d}" r="0.55"/><circle cy="${d}" r="0.55"/>`)
          .join('') +
        '</g></svg>',
    ),
    healthPanel = hudMakeEl(
      'div',
      'h-health',
      `<div class="h-k" data-i18n-hud="ui.hudVitals">${translate('ui.hudVitals')}</div><div class="h-hp-row"><b class="h-hp-n">100</b><div class="h-hp-bar">${'<i></i>'.repeat(10)}` +
        '</div></div>',
    ),
    healthNumber = healthPanel.querySelector('.h-hp-n'),
    healthSegments = [...healthPanel.querySelectorAll('.h-hp-bar i')],
    ammoPanel = hudMakeEl(
      'div',
      'h-ammo',
      '<div class="h-cue"></div><div class="h-ammo-row"><b class="h-ammo-n">30</b><span class="h-ammo-r">120</span></div><div class="h-pips"></div><div class="h-wname"></div><div class="h-fmode"></div><div class="h-slots"></div>',
    ),
    ammoCount = ammoPanel.querySelector('.h-ammo-n'),
    reserveCount = ammoPanel.querySelector('.h-ammo-r'),
    ammoPipsEl = ammoPanel.querySelector('.h-pips'),
    weaponNameEl = ammoPanel.querySelector('.h-wname'),
    fireModeEl = ammoPanel.querySelector('.h-fmode'),
    weaponSlotsEl = ammoPanel.querySelector('.h-slots'),
    ammoCueEl = ammoPanel.querySelector('.h-cue'),
    worldMarks = hudMakeEl('div', 'h-marks');
  hudRoot.append(
    worldMarks,
    compass,
    objectivePanel,
    warnBanner,
    damageArcs,
    scopeEl,
    crosshair,
    hitMarker,
    promptEl,
    pickEl,
    zoneEl,
    feedEl,
    messageEl,
    healthPanel,
    ammoPanel,
  );
  readDefined(uiRoot).appendChild(hudRoot);
  const comms = hudMakeEl(
    'div',
    'comms',
    `<span class="comms-who" data-i18n-hud="ui.hudControl">${translate('ui.hudControl')}</span><span class="comms-t"></span>`,
  );
  comms.setAttribute('role', 'status');
  comms.setAttribute('aria-live', 'polite');
  const commsText = comms.querySelector('.comms-t');
  readDefined(uiRoot).appendChild(comms);
  let visible = false,
    compassWidth = 420,
    viewWidth = innerWidth,
    viewHeight = innerHeight;
  const lastDrawn: {
    scoped: boolean;
    ammo: number;
    mag: number;
    reserve: number;
    name: string | null;
    fireMode: string | null;
    slotsKey: string | null;
    cue: string | null;
    low: boolean | null;
    hp: number;
    hpSeg: number;
    hurt: boolean | null;
    head: number;
    tapeX: number;
    gap: number;
    crossOn: boolean | null;
    promptOn: boolean | null;
    promptText: string | null;
    promptT: number;
    promptKey: string | null;
    zone: string;
    modeBtn: string | null;
    pick: string;
    marksOn: boolean | null;
    done: number;
    total: number;
  } = {
    scoped: false,
    ammo: -1,
    mag: -1,
    reserve: -1,
    name: null,
    fireMode: null,
    slotsKey: null,
    cue: null,
    low: null,
    hp: -1,
    hpSeg: -1,
    hurt: null,
    head: -1,
    tapeX: 1e9,
    gap: -1,
    crossOn: null,
    promptOn: null,
    promptText: null,
    promptT: -1,
    promptKey: null,
    zone: '',
    modeBtn: null,
    pick: '',
    marksOn: null,
    done: -1,
    total: -1,
  };
  let ammoPips: Element[] = [],
    objective = '',
    objectiveShown = 0,
    objectiveTyped = 0;
  const radioQueue: RadioLine[] = [];
  let currentRadio: RadioLine | null = null,
    radioShown = 0,
    radioTyped = 0,
    radioHold = 0,
    warnTimer = 0,
    messageTimer = 0;
  const feedLines: FeedLine[] = [];
  let markers: HudMarker[] = [];
  const projected = new Vector3();
  /** The use key as the player's device shows it (touch button, gamepad Y, keyboard E). */
  const useKeyLabel = (): string => {
    if (ctx.input.touch) {
      return translate('ui.touchUse');
    }
    if (ctx.input.gamepad && !ctx.input.locked) {
      return 'Y';
    }
    return 'E';
  };
  /** One marker per pickup over the item, shown near and on screen only (updatePickupMarks). */
  const pickMarks: { el: HTMLElement; last: string }[] = [];
  const PICK_MARK_RANGE = 12;
  const updatePickupMarks = (camera: NonNullable<typeof ctx.camera>): void => {
    const items = ctx.pickups?.items ?? [];
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i]!;
      let mark = pickMarks[i];
      if (!mark) {
        const el = hudMakeEl('div', `h-pm ${item.kind === 'med' ? 'med' : 'ammo'}`, '<i></i>');
        worldMarks.appendChild(el);
        mark = pickMarks[i] = { el, last: '' };
      }
      const dist = Math.hypot(item.x - ctx.player.pos.x, item.z - ctx.player.pos.z);
      let key = 'off';
      // The one the prompt is about gets the prompt instead (they would overlap)
      if (!item.taken && dist < PICK_MARK_RANGE && item !== ctx.pickups?.focus.item) {
        projected.set(item.x, item.y + 0.55, item.z).project(camera);
        if (projected.z < 1 && Math.abs(projected.x) < 0.95 && Math.abs(projected.y) < 0.95) {
          const x = Math.round((projected.x * 0.5 + 0.5) * viewWidth),
            y = Math.round((-projected.y * 0.5 + 0.5) * viewHeight),
            // Full strength within 4 m, gone at the range edge
            fade =
              Math.round(Math.min(1, (PICK_MARK_RANGE - dist) / (PICK_MARK_RANGE - 4)) * 20) / 20;
          key = `${x},${y},${fade}`;
          if (key !== mark.last) {
            mark.el.style.transform = `translate3d(${x}px,${y}px,0)`;
            mark.el.style.opacity = String(fade);
          }
        }
      }
      if (key !== mark.last) {
        mark.el.classList.toggle('on', key !== 'off');
        mark.last = key;
      }
    }
    // Prompt for the pickup in reach: take it, or why not
    const focus = ctx.pickups?.focus;
    const kind = focus?.item?.kind === 'med' ? 'med' : 'ammo';
    const pickKeyText =
      !focus?.item || lastDrawn.promptOn ? '' : `${kind}|${focus.needed}|${useKeyLabel()}`;
    if (pickKeyText !== lastDrawn.pick) {
      lastDrawn.pick = pickKeyText;
      pickEl.classList.toggle('on', pickKeyText !== '');
      // The touch use button lights only when tapping it would do something
      ctx.input.setPrompt?.(Boolean(focus?.needed && pickKeyText) || Boolean(lastDrawn.promptOn));
      if (pickKeyText && focus) {
        const label = useKeyLabel();
        pickEl.classList.toggle('full', !focus.needed);
        readDefined(pickKey).textContent = label;
        readDefined(pickKey).classList.toggle('wide', label.length > 1);
        readDefined(pickLabel).textContent = translate(
          focus.needed
            ? kind === 'med'
              ? 'ui.pickUp.med'
              : 'ui.pickUp.ammo'
            : kind === 'med'
              ? 'ui.pickFull.med'
              : 'ui.pickFull.ammo',
        );
      }
    }
  };
  let lastKillLine: FeedLine | null = null,
    lastKillFrame = -1;
  const onResize = function onResize(): void {
    viewWidth = innerWidth;
    viewHeight = innerHeight;
    compassWidth = compass.clientWidth || Math.min(420, viewWidth * 0.6);
    lastDrawn.tapeX = 1e9;
    lastDrawn.gap = -1;
    for (const marker of markers) {
      marker.lastC = 1e9;
      marker.lastW = '';
    }
  };
  addEventListener('resize', onResize);
  ctx.events.on(GameEvents.PlayerHitTarget, (payload): void => {
    hud.hitmarker((payload as { destroyed?: boolean } | undefined)?.destroyed ? 'kill' : 'hit');
  });
  ctx.events.on(GameEvents.PlayerHitEnemy, (payload): void => {
    const hit = payload as { killed?: boolean; weak?: boolean; part?: string } | undefined;
    hud.hitmarker(resolveHitMarkerKind(hit));
    if (
      hit &&
      hit.killed &&
      hit.weak &&
      lastKillLine &&
      lastKillFrame === ctx.time.frame &&
      !lastKillLine.weak
    ) {
      lastKillLine.weak = true;
      lastKillLine.el.innerHTML += `<em>${translate('ui.weakPoint')}</em>`;
    }
  });
  ctx.events.on(GameEvents.EnemyKilled, (payload): void => {
    const kill = payload as
      | { type?: string; enemy?: { type?: string; elite?: string | null } }
      | undefined;
    const rawType = (kill && (kill.type || (kill.enemy && kill.enemy.type))) || 'machine',
      nameKey = `ui.enemy.${rawType}`,
      baseType = Object.hasOwn(en, nameKey) ? translate(nameKey as MessageKey) : rawType;
    // "elite" before "elite."
    const enemyType = (
      kill?.enemy?.elite
        ? translate('ui.eliteName', { elite: translate('ui.elite'), name: baseType })
        : baseType
    ).toUpperCase();
    lastKillLine = hud.feed(translate('ui.destroyed', { type: enemyType }));
    lastKillFrame = ctx.time.frame;
  });
  // The touch mode button is relabelled by input on a language change; the next frame puts the fire mode back
  onLocaleChange((): void => {
    lastDrawn.modeBtn = null;
  });
  // Phones play best in landscape: say so once per visit when a mission starts in portrait on touch
  let rotateHinted = false;
  ctx.events.on(GameEvents.GameState, (payload): void => {
    const p = payload as { state?: string; prev?: string } | undefined;
    if (p?.state !== 'playing' || p.prev === 'paused' || rotateHinted || !ctx.input.touch) return;
    if (!matchMedia('(orientation: portrait)').matches) return;
    rotateHinted = true;
    hud.message(translate('ui.rotateHint'), 4);
  });
  ctx.events.on(GameEvents.Pickup, (payload): void => {
    const pickup = payload as { kind?: string; amount?: number } | undefined;
    const key = pickup?.kind === 'med' ? 'ui.pickup.med' : 'ui.pickup.ammo';
    hud.feed(translate(key, { amount: String(pickup?.amount ?? 0) }));
  });
  ctx.events.on(GameEvents.PlayerHit, (payload): void => {
    const hit = payload as { fromPos?: Vector3 } | undefined;
    if (!hit || !hit.fromPos) {
      return;
    }
    let arc = arcMarks[0];
    if (!arc) {
      return;
    }
    for (const candidate of arcMarks) {
      if (candidate.life <= 0) {
        arc = candidate;
        break;
      }
      if (candidate.life < arc.life) {
        arc = candidate;
      }
    }
    arc.src.copy(hit.fromPos);
    arc.life = 1.5;
    arc.max = 1.5;
  });
  const hud = {
    root: hudRoot,
    show(shouldShow: boolean): void {
      if (shouldShow !== visible) {
        visible = shouldShow;
        hudRoot.classList.toggle('on', shouldShow);
        if (shouldShow) {
          onResize();
        }
      }
    },
    setObjective(text: string, silent = false): void {
      text = text || '';
      if (text !== objective) {
        objective = text;
        if (silent && text && objectivePanel.classList.contains('has')) {
          objectiveShown = text.length;
          objectiveTyped = text.length;
          readDefined(objectiveText).textContent = text;
          return;
        }
        objectiveShown = 0;
        objectiveTyped = 0;
        readDefined(objectiveText).textContent = '';
        objectivePanel.classList.toggle('has', Boolean(text));
        objectivePanel.classList.remove('flash');
        void objectivePanel.offsetWidth;
        objectivePanel.classList.add('flash');
      }
    },
    /** LabelKey: Replaces the text key for the line name of progress (final number core); defaults to use the level. Press this button to retranslate when you cut the language. */
    setRelays(done: number, total: number, labelKey?: string): void {
      const key = labelKey ?? levelKey('ui.hudRelays');
      if (relaysLabel && relaysLabel.getAttribute('data-i18n-hud') !== key) {
        relaysLabel.setAttribute('data-i18n-hud', key);
        relaysLabel.textContent = translate(key as Parameters<typeof translate>[0]);
      }
      if (!(done === lastDrawn.done && total === lastDrawn.total)) {
        if (total !== lastDrawn.total) {
          relayPips.forEach((pip): void => {
            pip.remove();
          });
          relayPips = [];
          for (let pipIndex = 0; pipIndex < total; pipIndex += 1) {
            const pipEl = document.createElement('i');
            readDefined(relaysRow).insertBefore(pipEl, relaysCount);
            relayPips.push(pipEl);
          }
        }
        lastDrawn.done = done;
        lastDrawn.total = total;
        relayPips.forEach((pip, pipIndex): boolean => pip.classList.toggle('cut', pipIndex < done));
        readDefined(relaysCount).textContent = `${done}/${total}`;
        readDefined(relaysRow).classList.toggle('all', done >= total && total > 0);
      }
    },
    /** Among other things, I'm not sure if I'm going to be able to do this. Among other things, 15 seconds turned into a warning color. */
    setTimer(seconds: number | null): void {
      const whole = Math.ceil(Math.max(0, seconds ?? 0)),
        text =
          seconds === null
            ? ''
            : `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
      if (text !== timerShown) {
        timerShown = text;
        timerEl.textContent = text;
        timerEl.classList.toggle('on', seconds !== null);
        timerEl.classList.toggle('low', seconds !== null && seconds <= 15);
      }
    },
    setMarkers(markerList: MarkerIn[] | null): void {
      for (const marker of markers) {
        marker.cEl.remove();
        marker.wEl.remove();
      }
      markers = (markerList ?? []).map((marker) => {
        const compassMark = hudMakeEl(
            'div',
            `h-cm ${marker.kind || 'relay'}`,
            `<i></i><b>${marker.short || ''}</b><span></span>`,
          ),
          worldMark = hudMakeEl(
            'div',
            `h-wm ${marker.kind || 'relay'}`,
            `<i></i><b>${marker.short || ''}</b><span></span>`,
          );
        return (
          compassMarks.appendChild(compassMark),
          worldMarks.appendChild(worldMark),
          Object.assign({}, marker, {
            cEl: compassMark,
            wEl: worldMark,
            cDist: compassMark.querySelector('span'),
            wDist: worldMark.querySelector('span'),
            lastD: -1,
            lastC: 1e9,
            lastW: '',
            vis: null,
          })
        );
      });
    },
    setPrompt(label: string | null, progress: number = 0): void {
      const isOn = Boolean(label);
      if (isOn !== lastDrawn.promptOn) {
        lastDrawn.promptOn = isOn;
        promptEl.classList.toggle('on', isOn);
        ctx.input.setPrompt?.(isOn || Boolean(lastDrawn.pick && ctx.pickups?.focus.needed));
      }
      if (!isOn) {
        return;
      }
      const keyLabel = useKeyLabel();
      if (keyLabel !== lastDrawn.promptKey) {
        lastDrawn.promptKey = keyLabel;
        readDefined(promptKeyLabel).textContent = keyLabel;
        readDefined(promptKeyLabel).classList.toggle('wide', keyLabel.length > 1);
      }
      const promptText = translate('ui.holdPrompt', { key: keyLabel, action: label ?? '' });
      if (promptText !== lastDrawn.promptText) {
        lastDrawn.promptText = promptText;
        readDefined(promptLabel).textContent = promptText;
      }
      const progressStep = Math.round(progress * 200) / 200;
      if (progressStep !== lastDrawn.promptT) {
        lastDrawn.promptT = progressStep;
        readDefined(promptRing).setAttribute(
          'stroke-dashoffset',
          (hudRingCircumference * (1 - progressStep)).toFixed(2),
        );
        promptEl.classList.toggle('busy', progressStep > 0);
      }
    },
    /**
     * Hold-zone meter: `label` with the charge (0..1); `outside` is the label to show while the player is out of the
     * zone (the charge then drains), null while inside. Null label hides it.
     */
    /** True while the hold-to-interact prompt is up (pickups leave the use key to it). */
    interactPrompt(): boolean {
      return Boolean(lastDrawn.promptOn);
    },
    setZone(label: string | null, share: number = 0, outside: string | null = null): void {
      const pct = Math.floor(Math.min(1, Math.max(0, share)) * 100);
      const key = label === null ? '' : `${label}|${outside ?? ''}|${pct}`;
      if (key === lastDrawn.zone) return;
      lastDrawn.zone = key;
      zoneEl.classList.toggle('on', label !== null);
      // The pickup prompt steps below the meter while it shows (they share the space under the crosshair)
      pickEl.classList.toggle('low', label !== null);
      if (label === null) return;
      // Alarm colour only while charge is being lost; before any progress the way there is plain directions
      zoneEl.classList.toggle('out', outside !== null && pct > 0);
      readDefined(zoneLabel).textContent = outside ?? label;
      readDefined(zoneFill).style.width = `${pct}%`;
      readDefined(zonePct).textContent = `${pct.toLocaleString(getLocale())}%`;
    },
    /** If Idle says "radio" only when it's empty (challenging without interruption or crowding in on the mission line), then he says "no". */
    radio(
      text: string,
      secs: number = 4.5,
      opts: { ifIdle?: boolean; fallbackText?: string; mood?: RadioMood } = {},
    ): boolean {
      if (!text || (opts.ifIdle && (currentRadio || radioQueue.length))) {
        return false;
      }
      radioQueue.push({
        text,
        secs,
        ...(opts.fallbackText !== undefined ? { fallbackText: opts.fallbackText } : {}),
        ...(opts.mood !== undefined ? { mood: opts.mood } : {}),
      });
      return true;
    },
    clearRadio(): void {
      radioQueue.length = 0;
      currentRadio = null;
      comms.classList.remove('on');
    },
    warn(text: string, secs: number = 3): void {
      warnBanner.textContent = text;
      warnTimer = secs;
      warnBanner.classList.remove('on');
      void warnBanner.offsetWidth;
      warnBanner.classList.add('on');
    },
    message(text: string, secs: number = 3): void {
      messageEl.textContent = text || '';
      messageTimer = text ? secs : 0;
      messageEl.classList.toggle('on', Boolean(text));
    },
    feed(html: string) {
      const lineEl = hudMakeEl('div', 'h-fl', html);
      feedEl.appendChild(lineEl);
      const line = { el: lineEl, life: 4.2, weak: false };
      for (feedLines.push(line); feedLines.length > 4;) {
        feedLines.shift()?.el.remove();
      }
      return line;
    },
    hitmarker(requested: string = 'hit'): void {
      const kind: HitMarkerKind =
        requested === 'kill' || requested === 'weak' || requested === 'hit' ? requested : 'hit';
      hitMarker.className = `h-hit ${kind}`;
      const profile = hitMarkerProfile(kind);
      try {
        hitMarker.animate(
          [
            { opacity: 1, transform: `translate(-50%,-50%) scale(${profile.scale})` },
            {
              opacity: 1,
              transform: 'translate(-50%,-50%) scale(1)',
              offset: 0.35,
            },
            { opacity: 0, transform: 'translate(-50%,-50%) scale(0.92)' },
          ],
          {
            duration: profile.durationMs,
            easing: 'ease-out',
          },
        );
      } catch {
        // Element.animate() is missing or throws in some embedders; the flash is cosmetic
      }
    },
    reset(): void {
      radioQueue.length = 0;
      currentRadio = null;
      comms.classList.remove('on');
      for (const line of feedLines) {
        line.el.remove();
      }
      feedLines.length = 0;
      for (const arc of arcMarks) {
        arc.life = 0;
      }
      warnTimer = 0;
      warnBanner.classList.remove('on');
      hud.message('');
      hud.setPrompt(null);
      hud.setObjective('');
      lastDrawn.hp = -1;
    },
    update: updateHudGameplay,
  };
  function updateHudGameplay(dt: number): void {
    updateRadioTyper(dt);
    if (!visible) {
      return;
    }
    const player = ctx.player,
      weapon = ctx.weapon ?? {},
      camera = ctx.camera,
      ads = player.ads || 0;
    if (Boolean(weapon.scoped) !== lastDrawn.scoped) {
      lastDrawn.scoped = Boolean(weapon.scoped);
      scopeEl.classList.toggle('on', lastDrawn.scoped);
    }
    let heading = ((-player.yaw * 180) / Math.PI) % 360;
    if (heading < 0) {
      heading += 360;
    }
    const tapeX =
      Math.round((compassWidth / 2 - (heading - hudTapeMinDeg) * hudTapePxPerDeg) * 2) / 2;
    if (tapeX !== lastDrawn.tapeX) {
      lastDrawn.tapeX = tapeX;
      compassTape.style.transform = `translate3d(${tapeX}px,0,0)`;
    }
    const headingDeg = Math.round(heading) % 360;
    if (headingDeg !== lastDrawn.head) {
      lastDrawn.head = headingDeg;
      headingLabel.textContent = String(headingDeg).padStart(3, '0');
    }
    const marksOn = ads < 0.5;
    if (marksOn !== lastDrawn.marksOn) {
      lastDrawn.marksOn = marksOn;
      worldMarks.classList.toggle('off', !marksOn);
    }
    if (markers.length) {
      camera.updateMatrixWorld();
      camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
      const markEdge = compassWidth / 2 - 14;
      for (const marker of markers) {
        const dx = marker.pos.x - player.pos.x,
          dz = marker.pos.z - player.pos.z,
          distance = Math.round(Math.hypot(dx, dz));
        if (distance !== marker.lastD) {
          marker.lastD = distance;
          const distanceText = distance + 'm';
          if (marker.cDist) {
            marker.cDist.textContent = distanceText;
          }
          if (marker.wDist) {
            marker.wDist.textContent = distanceText;
          }
        }
        let bearing = (Math.atan2(dx, -dz) * 180) / Math.PI - heading;
        bearing = ((bearing + 540) % 360) - 180;
        const compassX = Math.round(
          Math.max(-markEdge, Math.min(markEdge, bearing * hudTapePxPerDeg)),
        );
        if (compassX !== marker.lastC) {
          marker.lastC = compassX;
          marker.cEl.style.transform = `translate3d(${compassX}px,0,0)`;
          marker.cEl.classList.toggle('edge', Math.abs(compassX) >= markEdge);
        }
        projected
          .set(marker.pos.x, marker.pos.y + (marker.kind === 'extract' ? 1.2 : 1.9), marker.pos.z)
          .project(camera);
        let offscreen = false;
        if (projected.z > 1) {
          offscreen = true;
          projected.x = -projected.x;
          projected.y = -projected.y;
        }
        if (offscreen || Math.abs(projected.x) > 0.9 || Math.abs(projected.y) > 0.82) {
          offscreen = true;
          const edgeScale = Math.max(
            Math.abs(projected.x) / 0.9,
            Math.abs(projected.y) / 0.82,
            0.001,
          );
          projected.x /= edgeScale;
          projected.y /= edgeScale;
          if (projected.z > 1) {
            const rescale = Math.max(Math.abs(projected.x) / 0.9, Math.abs(projected.y) / 0.82);
            if (rescale < 0.999) {
              projected.x /= rescale;
              projected.y /= rescale;
            }
          }
        }
        const screenX = Math.round((projected.x * 0.5 + 0.5) * viewWidth);
        const screenY = Math.round((-projected.y * 0.5 + 0.5) * viewHeight);
        const nearCenter = !offscreen && Math.hypot(projected.x, projected.y * 0.6) < 0.16,
          screenKey =
            screenX +
            ',' +
            screenY +
            (offscreen ? 'o' : '') +
            (distance < 3 ? 'n' : '') +
            (nearCenter ? 'd' : '');
        if (screenKey !== marker.lastW) {
          marker.lastW = screenKey;
          marker.wEl.style.transform = `translate3d(${screenX}px,${screenY}px,0)`;
          marker.wEl.classList.toggle('offscreen', offscreen);
          marker.wEl.classList.toggle('near', distance < 3);
          marker.wEl.classList.toggle('dim', nearCenter);
        }
      }
    }
    if (ctx.pickups) {
      updatePickupMarks(camera);
    }
    const crossOn = ads <= 0.6 && player.alive && weapon.state !== 'reloading_hidden';
    if (crossOn !== lastDrawn.crossOn) {
      lastDrawn.crossOn = crossOn;
      crosshair.classList.toggle('off', !crossOn || Boolean(weapon.scoped));
    }
    if (crossOn) {
      const spread = typeof weapon.spread === 'number' ? weapon.spread : 0.012,
        halfFov = (camera.fov * Math.PI) / 360;
      let gap =
        (Math.tan(spread) / Math.tan(halfFov)) * (viewHeight / 2) + 4 + (player.sprinting ? 10 : 0);
      gap = Math.round(Math.max(4, Math.min(70, gap)) * 2) / 2;
      if (gap !== lastDrawn.gap) {
        lastDrawn.gap = gap;
        readDefined(crosshairArms[0]).style.transform =
          `translate3d(-50%,${-gap}px,0) translateY(-100%)`;
        readDefined(crosshairArms[1]).style.transform = `translate3d(-50%,${gap}px,0)`;
        readDefined(crosshairArms[2]).style.transform =
          `translate3d(${-gap}px,-50%,0) translateX(-100%)`;
        readDefined(crosshairArms[3]).style.transform = `translate3d(${gap}px,-50%,0)`;
      }
    }
    const magSize = Math.max(1, Math.min(60, (weapon.magSize ?? 0) | 0 || 30)),
      ammo = Math.max(0, (weapon.ammo ?? 0) | 0),
      reserve = Math.max(0, (weapon.reserve ?? 0) | 0);
    if (magSize !== lastDrawn.mag) {
      lastDrawn.mag = magSize;
      readDefined(ammoPipsEl).innerHTML = '<i></i>'.repeat(magSize);
      ammoPips = [...readDefined(ammoPipsEl).children];
      lastDrawn.ammo = -1;
    }
    if (ammo !== lastDrawn.ammo) {
      lastDrawn.ammo = ammo;
      readDefined(ammoCount).textContent = String(ammo).padStart(2, '0');
      for (let pipIndex = 0; pipIndex < ammoPips.length; pipIndex += 1) {
        const pip = ammoPips[pipIndex];
        if (pip) {
          pip.className = pipIndex < ammo ? '' : 'off';
        }
      }
    }
    if (reserve !== lastDrawn.reserve) {
      lastDrawn.reserve = reserve;
      readDefined(reserveCount).textContent = String(reserve).padStart(3, '0');
    }
    if (weapon.name !== lastDrawn.name) {
      lastDrawn.name = weapon.name ?? null;
      readDefined(weaponNameEl).textContent = weapon.name || '';
    }
    // Take the words in the current language and cut the language and change it.
    const loadout = (ctx as { loadout?: { launcher?: boolean; grenades?: number; emps?: number } })
      .loadout;
    const modeKey =
      (weapon as { weaponClass?: string }).weaponClass === 'shotgun'
        ? 'ui.firePump'
        : weapon.fireMode === 'semi'
          ? 'ui.fireSemi'
          : 'ui.fireAuto';
    const fireModeText =
      translate(modeKey) +
      (loadout?.launcher ? ` · ${translate('ui.launcher')} ${loadout.grenades ?? 0}` : '') +
      (loadout ? ` · ${translate('ui.emp')} ${loadout.emps ?? 0}` : '');
    // Touch mode button: only for a weapon with two fire modes, labelled with the one in use
    const modeBtn = weapon.fireModes && weapon.fireModes.length > 1 ? (weapon.fireMode ?? '') : '';
    const btn =
      modeBtn !== lastDrawn.modeBtn ? document.querySelector<HTMLElement>('.t-mode') : null;
    // The touch UI is built on the first touch, possibly mid-mission: remember the state only once it is drawn
    if (btn) {
      lastDrawn.modeBtn = modeBtn;
      btn.classList.toggle('none', !modeBtn);
      const label = btn.querySelector('span');
      if (label && modeBtn)
        label.textContent = translate(modeBtn === 'semi' ? 'ui.fireSemi' : 'ui.fireAuto');
    }
    if (fireModeText !== lastDrawn.fireMode) {
      lastDrawn.fireMode = fireModeText;
      readDefined(fireModeEl).textContent = fireModeText;
    }
    const weaponSlots = (
      weapon as {
        slots?: readonly {
          slot: number;
          shortName: string;
          ammo: number;
          reserve: number;
          active: boolean;
        }[];
      }
    ).slots;
    if (weaponSlots && weaponSlots.length > 1 && weaponSlotsEl) {
      let slotsKey = '';
      for (let i = 0; i < weaponSlots.length; i += 1) {
        const s = weaponSlots[i]!;
        slotsKey += `${s.slot}:${s.active ? 1 : 0}:${s.ammo + s.reserve > 0 ? 1 : 0}|`;
      }
      if (slotsKey !== lastDrawn.slotsKey) {
        lastDrawn.slotsKey = slotsKey;
        if (weaponSlotsEl.children.length !== weaponSlots.length) {
          weaponSlotsEl.textContent = '';
          for (let i = 0; i < weaponSlots.length; i += 1) {
            const s = weaponSlots[i]!;
            const el = document.createElement('span');
            const num = document.createElement('b');
            num.textContent = String(s.slot);
            el.append(num, ` ${s.shortName}`);
            // input.ts: on touch a tap on the slot selects it
            el.dataset['slot'] = String(s.slot);
            weaponSlotsEl.appendChild(el);
          }
        }
        for (let i = 0; i < weaponSlots.length; i += 1) {
          const s = weaponSlots[i]!;
          const el = weaponSlotsEl.children[i];
          if (el) {
            el.className = s.active ? 'on' : s.ammo + s.reserve <= 0 ? 'empty' : '';
          }
        }
      }
    }
    const lowAmmo = ammo <= Math.ceil(magSize * 0.27),
      cue = ((): string => {
        if (weapon.state === 'reloading') {
          return translate('ui.reloading');
        }
        if (ammo === 0) {
          if (reserve > 0) {
            if (ctx.input.touch) {
              return translate('ui.reloadHint');
            }
            return translate('ui.reloadKeyHint');
          }
          return translate('ui.empty');
        }
        if (lowAmmo) {
          return translate('ui.lowAmmo');
        }
        return '';
      })();
    if (cue !== lastDrawn.cue) {
      lastDrawn.cue = cue;
      readDefined(ammoCueEl).textContent = cue;
      readDefined(ammoCueEl).className =
        `h-cue${cue ? ' on' : ''}` + (ammo === 0 && weapon.state !== 'reloading' ? ' urgent' : '');
    }
    if (lowAmmo !== lastDrawn.low) {
      lastDrawn.low = lowAmmo;
      ammoPanel.classList.toggle('low', lowAmmo);
    }
    const hp = Math.max(0, Math.ceil(player.health)),
      hurt = player.health < player.maxHealth - 0.5;
    if (hp !== lastDrawn.hp) {
      lastDrawn.hp = hp;
      readDefined(healthNumber).textContent = String(hp);
      const litSegments = Math.ceil((hp / player.maxHealth) * healthSegments.length);
      if (litSegments !== lastDrawn.hpSeg) {
        lastDrawn.hpSeg = litSegments;
        for (let segIndex = 0; segIndex < healthSegments.length; segIndex += 1) {
          readDefined(healthSegments[segIndex]).className = segIndex < litSegments ? '' : 'off';
        }
        healthPanel.classList.toggle('crit', litSegments <= 3);
      }
    }
    if (hurt !== lastDrawn.hurt) {
      lastDrawn.hurt = hurt;
      healthPanel.classList.toggle('on', hurt);
    }
    for (const arc of arcMarks) {
      if (arc.life <= 0) {
        if (arc.ang !== 0) {
          arc.ang = 0;
          arc.el.style.opacity = '0';
        }
        continue;
      }
      arc.life -= dt;
      const angle = Math.atan2(arc.src.x - player.pos.x, -(arc.src.z - player.pos.z)) + player.yaw,
        rotation = Math.round((angle * 180) / Math.PI);
      if (rotation !== arc.rot) {
        arc.rot = rotation;
        arc.el.style.transform = `translate(-50%,-50%) rotate(${rotation}deg)`;
      }
      const opacity = Math.round(Math.min(1, Math.max(0, arc.life / 0.6)) * 20) / 20;
      if (opacity !== arc.ang) {
        arc.ang = opacity;
        arc.el.style.opacity = String(opacity);
      }
    }
    if (objectiveShown < objective.length) {
      objectiveTyped += dt * 46;
      const typed = Math.min(objective.length, Math.floor(objectiveTyped));
      if (typed !== objectiveShown) {
        objectiveShown = typed;
        readDefined(objectiveText).textContent = objective.slice(0, typed);
      }
    }
    if (warnTimer > 0) {
      warnTimer -= dt;
      if (warnTimer <= 0) {
        warnBanner.classList.remove('on');
      }
    }
    if (messageTimer > 0) {
      messageTimer -= dt;
      if (messageTimer <= 0) {
        messageEl.classList.remove('on');
      }
    }
    for (let lineIndex = feedLines.length - 1; lineIndex >= 0; lineIndex -= 1) {
      const line = feedLines[lineIndex];
      if (!line) {
        continue;
      }
      line.life -= dt;
      if (line.life <= 0) {
        line.el.remove();
        feedLines.splice(lineIndex, 1);
      } else {
        if (line.life < 0.6 && !line.out) {
          line.out = true;
          line.el.classList.add('out');
        }
      }
    }
  }
  function updateRadioTyper(dt: number): void {
    if (!currentRadio) {
      if (!radioQueue.length) {
        return;
      }
      currentRadio = radioQueue.shift() ?? null;
      if (!currentRadio) {
        return;
      }
      radioShown = 0;
      radioTyped = 0;
      radioHold = currentRadio.secs;
      readDefined(commsText).textContent = '';
      comms.classList.add('on');
      ctx.events.emit(GameEvents.RadioLine, {
        text: currentRadio.text,
        ...(currentRadio.fallbackText !== undefined
          ? { fallbackText: currentRadio.fallbackText }
          : {}),
        ...(currentRadio.mood !== undefined ? { mood: currentRadio.mood } : {}),
      });
    }
    const text = currentRadio.text;
    if (radioShown < text.length) {
      radioTyped += dt * 58;
      const typed = Math.min(text.length, Math.floor(radioTyped));
      if (typed !== radioShown) {
        radioShown = typed;
        readDefined(commsText).textContent = text.slice(0, typed);
      }
    } else {
      radioHold -= dt;
      if (radioHold <= 0) {
        currentRadio = null;
        if (!radioQueue.length) {
          comms.classList.remove('on');
        }
      }
    }
  }
  return (onResize(), hud);
}

export {
  createHud,
  mTitleMain,
  savedQualityName,
  hudLoadSettings,
  hudSaveSettings,
  hudDefaultSettings,
  hudQualityLevels,
  hudSettingsKey,
  hudKeysHtml,
  hudTouchHelpHtml,
  hudCompassPoints,
  hudRadioCopy,
  hudRadioLines,
  levelKey,
};
