import { readDefined, playerDims } from '../core/prelude';
import type { GameContext } from '../context';
import { handfeel, onHandfeelChange } from './handfeel';
import { getActionForCode, loadKeybinds } from './keybinds';
import { loadA11y } from './a11y';

import { log } from '../core/log';
import { onLocaleChange, translate, type MessageKey } from '../../i18n';
import { GameEvents } from '../core/events';

/** Radians of look per pixel of pointer-lock / drag mouse movement, before the sensitivity setting. */
const MOUSE_LOOK_PER_PX = 0.0021;
/** Radians of look per pixel of touch-drag look, before the sensitivity setting. */
const TOUCH_LOOK_PER_PX = 0.0052;
/** Keyboard turn keys: radians per second (vertical uses 0.6 of it). */
const KEY_TURN_RATE = 2.1;
/** Gamepad right stick: radians per second at full deflection (squared response; vertical uses 0.7 of it), before sensitivity. */
const PAD_LOOK_RATE = 3;
/** Touch move stick: travel radius in CSS px; full deflection at this distance. */
const STICK_RADIUS_PX = 58;

type InputMode = 'lock' | 'drag' | 'touch';
type SourceKind = 'key' | 'mouse' | 'touch' | 'pad';
interface TouchButtons {
  fire: HTMLElement;
  ads: HTMLElement;
  reload: HTMLElement;
  jump: HTMLElement;
  interact: HTMLElement;
  pause: HTMLElement;
  firemode: HTMLElement;
}
interface TouchUi {
  root: HTMLElement;
  stick: HTMLElement;
  nub: HTMLElement;
  btn: TouchButtons;
}

/** Actions that still fire while not in gameplay (menus, pause). */
const gameFlags: Record<string, number> = { pause: 1 };
loadKeybinds();
loadA11y();

function createInput(ctx: GameContext) {
  const view = (ctx.renderer && ctx.renderer.domElement) ?? document.getElementById('view');
  if (!view) {
    throw new Error('[cordon] missing view element');
  }
  const viewEl = view;
  const uiRoot = document.getElementById('ui'),
    held = new Set<string>(),
    pressedThisFrame = new Set<string>(),
    heldBySource: Record<SourceKind, Set<string>> = {
      key: new Set(),
      mouse: new Set(),
      touch: new Set(),
      pad: new Set(),
    };
  let gameplay = false,
    lockedOnce = false,
    lockRequestedAt = 0;
  const modeListeners: ((mode: InputMode) => void)[] = [],
    input = {
      move: { x: 0, y: 0 },
      look: { dx: 0, dy: 0 },
      fire: false,
      ads: false,
      sprint: false,
      crouch: false,
      locked: false,
      touch: false,
      gamepad: false,
      sensitivity: 1,
      invertY: false,
      aimAssist: false,
      mode: 'lock' as InputMode,
      down(action: string): boolean {
        return held.has(action) && (gameplay || gameFlags[action] === 1);
      },
      pressed(action: string): boolean {
        return pressedThisFrame.has(action) && (gameplay || gameFlags[action] === 1);
      },
      update: updateInput,
      endFrame: endInputFrame,
      requestLock: requestPointerLock,
      exitLock: exitPointerLock,
      setGameplay(on: boolean): void {
        if (on !== gameplay) {
          gameplay = on;
          // Clear on both edges so Deploy/menu clicks cannot sticky-fire into play.
          clearAllInputs();
          if (touchUi) {
            touchUi.root.classList.toggle('on', on && input.touch);
          }
        }
      },
      setPrompt(visible: boolean): void {
        if (touchUi) {
          touchUi.btn.interact.classList.toggle('on', visible);
        }
      },
      onModeChange(listener: (mode: InputMode) => void): void {
        modeListeners.push(listener);
      },
      describeMode(): string {
        if (input.mode === 'touch') {
          return translate('ui.modeTouch');
        }
        if (input.mode === 'drag') {
          return translate('ui.modeDrag');
        }
        if (input.locked) {
          return translate('ui.modeLocked');
        }
        return translate('ui.modeClick');
      },
    };
  const setInputMode = function setInputMode(mode: InputMode): void {
    if (input.mode !== mode) {
      input.mode = mode;
      for (const listener of modeListeners) {
        try {
          listener(mode);
        } catch (error: unknown) {
          log.error(error);
        }
      }
    }
  };
  const setInputSource = function setInputSource(
    kind: SourceKind,
    code: string | null | undefined,
    down: boolean,
  ): void {
    if (!code) {
      return;
    }
    const sourceSet = heldBySource[kind];
    if (down) {
      if (sourceSet.has(code)) {
        return;
      }
      sourceSet.add(code);
      if (!held.has(code)) {
        held.add(code);
        pressedThisFrame.add(code);
      }
    } else {
      if (!sourceSet.delete(code)) {
        return;
      }
      if (
        !heldBySource.key.has(code) &&
        !heldBySource.mouse.has(code) &&
        !heldBySource.touch.has(code) &&
        !heldBySource.pad.has(code)
      ) {
        held.delete(code);
      }
    }
  };
  function clearAllInputs(): void {
    for (const source of Object.keys(heldBySource) as SourceKind[]) {
      heldBySource[source].clear();
    }
    held.clear();
    adsToggled = false;
    if (touchUi) {
      touchUi.btn.ads.classList.remove('active');
      resetStick();
      lookTouchId = -1;
      fireTouchId = -1;
    }
  }
  addEventListener('keydown', (event: KeyboardEvent): void => {
    const action = getActionForCode(event.code);
    if (!action) {
      return;
    }
    const target = event.target;
    const field = (() => {
      if (target instanceof HTMLElement) {
        return target;
      }
      return null;
    })();
    if (
      !(
        (field &&
          (field.tagName === 'INPUT' ||
            field.tagName === 'SELECT' ||
            field.tagName === 'TEXTAREA')) ||
        (field &&
          field.closest('button, r-button') &&
          (event.code === 'Space' || event.code === 'Enter' || event.code === 'NumpadEnter'))
      )
    ) {
      if (
        gameplay &&
        (event.code === 'Space' || event.code.startsWith('Arrow') || event.code === 'ControlLeft')
      ) {
        event.preventDefault();
      }
      if (!event.repeat) {
        setInputSource('key', action, true);
      }
    }
  });
  addEventListener('keyup', (event: KeyboardEvent): void => {
    setInputSource('key', getActionForCode(event.code), false);
  });
  addEventListener('blur', (): void => {
    clearAllInputs();
  });
  const mouseButtonAction = (button: number): null | 'fire' | 'ads' | 'melee' =>
    button === 0 ? 'fire' : button === 2 ? 'ads' : button === 1 ? 'melee' : null;
  viewEl.addEventListener('mousedown', (event: MouseEvent): void => {
    if (!(input.touch && performance.now() - lastTouchAt < 800) && gameplay) {
      if (!input.locked && input.mode === 'lock') {
        requestPointerLock();
        event.preventDefault();
        return;
      }
      setInputSource('mouse', mouseButtonAction(event.button), true);
      event.preventDefault();
    }
  });
  addEventListener('mouseup', (event: MouseEvent): void => {
    setInputSource('mouse', mouseButtonAction(event.button), false);
  });
  addEventListener('contextmenu', (event: MouseEvent): void => {
    if (event.target === viewEl || gameplay) {
      event.preventDefault();
    }
  });
  let lastWheelAt = 0;
  viewEl.addEventListener(
    'wheel',
    (event: WheelEvent): void => {
      if (!gameplay || Math.abs(event.deltaY) < 4) {
        return;
      }
      event.preventDefault();
      const now = performance.now();
      if (now - lastWheelAt < 90) {
        return;
      }
      lastWheelAt = now;
      pressedThisFrame.add(event.deltaY > 0 ? 'weaponNext' : 'weaponPrev');
    },
    { passive: false },
  );
  addEventListener('mousemove', (event: MouseEvent): void => {
    if (
      gameplay &&
      (input.mode === 'drag' &&
        ((cursorX = event.clientX / Math.max(1, innerWidth)),
        (cursorY = event.clientY / Math.max(1, innerHeight)),
        (cursorInside = true)),
      input.locked || input.mode === 'drag')
    ) {
      const moveX = event.movementX || 0,
        moveY = event.movementY || 0;
      if (Math.abs(moveX) > 400 || Math.abs(moveY) > 400) {
        return;
      }
      input.look.dx += moveX * MOUSE_LOOK_PER_PX * input.sensitivity;
      input.look.dy += moveY * MOUSE_LOOK_PER_PX * input.sensitivity * (input.invertY ? -1 : 1);
    }
  });
  document.addEventListener('pointerlockchange', (): void => {
    input.locked = document.pointerLockElement === viewEl;
    if (input.locked) {
      lockedOnce = true;
      lockRequestedAt = 0;
      if (!input.touch) {
        setInputMode('lock');
      }
    } else {
      heldBySource.mouse.clear();
      held.delete('fire');
      held.delete('ads');
      for (const code of heldBySource.key) {
        held.add(code);
      }
    }
    ctx.events?.emit(GameEvents.InputLock, { locked: input.locked });
  });
  document.addEventListener('pointerlockerror', (): void => {
    onLockFailed();
  });
  let cursorX = 0.5,
    cursorY = 0.5;
  let cursorInside = false;
  document.addEventListener('mouseleave', (): void => {
    cursorInside = false;
  });
  function onLockFailed(): void {
    lockRequestedAt = 0;
    if (!(input.locked || input.touch)) {
      if (!lockedOnce) {
        setInputMode('drag');
      }
    }
  }
  function requestPointerLock(): void {
    if (!(input.touch || input.locked)) {
      if (!viewEl.requestPointerLock) {
        onLockFailed();
        return;
      }
      try {
        lockRequestedAt = performance.now();
        const lockResult = viewEl.requestPointerLock();
        void Promise.resolve(lockResult).catch((): void => {
          onLockFailed();
        });
      } catch {
        onLockFailed();
      }
      try {
        viewEl.focus({ preventScroll: true });
      } catch {
        // focus() can throw on detached elements; focus is cosmetic here
      }
    }
  }
  function exitPointerLock(): void {
    try {
      if (document.pointerLockElement) {
        document.exitPointerLock();
      }
    } catch {
      // exitPointerLock() can throw while the document is not active; nothing to undo
    }
  }
  let touchUi: TouchUi | null = null,
    lastTouchAt = 0,
    stickTouchId = -1,
    stickOriginX = 0,
    stickOriginY = 0,
    stickX = 0,
    stickY = 0,
    lookTouchId = -1,
    lookTouchX = 0,
    lookTouchY = 0,
    fireTouchId = -1,
    fireTouchX = 0,
    fireTouchY = 0,
    adsToggled = false;
  const buildTouchUi = function buildTouchUi() {
    const root = document.createElement('div');
    root.className = 'touch';
    const paintTouchLabels = (): void => {
      const map: Array<[string, string, string]> = [
        ['.t-fire span', 'ui.touchFire', 'ui.ariaFire'],
        ['.t-ads span', 'ui.touchAim', 'ui.ariaAim'],
        ['.t-reload span', 'ui.touchReload', 'ui.ariaReload'],
        ['.t-jump span', 'ui.touchJump', 'ui.ariaJump'],
        ['.t-interact span', 'ui.touchUse', 'ui.ariaInteract'],
        ['.t-pause span', 'ui.touchPause', 'ui.ariaPause'],
        ['.t-mode span', 'ui.touchMode', 'ui.ariaFireMode'],
      ];
      for (const [sel, labelKey, ariaKey] of map) {
        const span = root.querySelector(sel);
        const btn = span?.parentElement;
        if (span) {
          span.textContent = translate(labelKey as MessageKey);
        }
        if (btn) {
          btn.setAttribute('aria-label', translate(ariaKey as MessageKey));
        }
      }
    };
    root.innerHTML =
      '<div class="t-stick"><ctx class="t-ring"></ctx><ctx class="t-nub"></ctx></div><button class="t-btn t-fire" data-a="fire" aria-label="Fire"><span>FIRE</span></button><button class="t-btn t-ads" data-a="ads" aria-label="Aim"><span>AIM</span></button><button class="t-btn t-reload" data-a="reload" aria-label="Reload"><span>RLD</span></button><button class="t-btn t-jump" data-a="jump" aria-label="Jump"><span>JUMP</span></button><button class="t-btn t-interact" data-a="interact" aria-label="Interact"><span>USE</span></button><button class="t-btn t-pause" data-a="pause" aria-label="Pause"><span>II</span></button><button class="t-btn t-mode" data-a="firemode" aria-label="Fire mode"><span>MODE</span></button>';
    paintTouchLabels();
    onLocaleChange(paintTouchLabels);
    readDefined(uiRoot).appendChild(root);
    const pick = (selector: string) => {
        const found = root.querySelector(selector);
        if (!(found instanceof HTMLElement)) {
          throw new Error(`[cordon] missing ${selector}`);
        }
        return found;
      },
      ui: TouchUi = {
        root: root,
        stick: pick('.t-stick'),
        nub: pick('.t-nub'),
        btn: {
          fire: pick('.t-fire'),
          ads: pick('.t-ads'),
          reload: pick('.t-reload'),
          jump: pick('.t-jump'),
          interact: pick('.t-interact'),
          pause: pick('.t-pause'),
          firemode: pick('.t-mode'),
        },
      };
    const buttonNames = ['fire', 'ads', 'reload', 'jump', 'interact', 'pause', 'firemode'] as const;
    for (const name of buttonNames) {
      const button = ui.btn[name];
      button.addEventListener(
        'touchstart',
        (event: TouchEvent): void => {
          event.preventDefault();
          event.stopPropagation();
          lastTouchAt = performance.now();
          const touch = event.changedTouches[0];
          if (!touch) {
            return;
          }
          if (name === 'ads') {
            adsToggled = !adsToggled;
            button.classList.toggle('active', adsToggled);
            return;
          }
          if (name === 'fire') {
            fireTouchId = touch.identifier;
            fireTouchX = touch.clientX;
            fireTouchY = touch.clientY;
          }
          button.classList.add('active');
          setInputSource('touch', name, true);
        },
        { passive: false },
      );
      const onButtonRelease = (event: TouchEvent): void => {
        event.preventDefault();
        event.stopPropagation();
        if (name !== 'ads') {
          if (name === 'fire') {
            let released = false;
            for (const touch of event.changedTouches) {
              if (touch.identifier === fireTouchId) {
                released = true;
              }
            }
            if (!released) {
              return;
            }
            fireTouchId = -1;
          }
          button.classList.remove('active');
          setInputSource('touch', name, false);
        }
      };
      button.addEventListener('touchend', onButtonRelease, { passive: false });
      button.addEventListener('touchcancel', onButtonRelease, { passive: false });
      button.addEventListener(
        'touchmove',
        (event: TouchEvent): void => {
          event.preventDefault();
          if (name === 'fire') {
            for (const touch of event.changedTouches) {
              if (touch.identifier === fireTouchId) {
                addLookDelta(touch.clientX - fireTouchX, touch.clientY - fireTouchY);
                fireTouchX = touch.clientX;
                fireTouchY = touch.clientY;
              }
            }
          }
        },
        { passive: false },
      );
      button.addEventListener('contextmenu', (event: Event): void => {
        event.preventDefault();
      });
    }
    return ui;
  };
  function addLookDelta(dx: number, dy: number): void {
    input.look.dx += dx * TOUCH_LOOK_PER_PX * input.sensitivity;
    input.look.dy += dy * TOUCH_LOOK_PER_PX * input.sensitivity * (input.invertY ? -1 : 1);
  }
  const enableTouch = function enableTouch(): void {
    if (!input.touch) {
      input.touch = true;
      exitPointerLock();
      if (!touchUi) {
        touchUi = buildTouchUi();
      }
      touchUi.root.classList.toggle('on', gameplay);
      document.documentElement.classList.add('is-touch');
      setInputMode('touch');
    }
  };
  function resetStick(): void {
    stickTouchId = -1;
    stickX = stickY = 0;
    if (touchUi) {
      touchUi.stick.classList.remove('on');
    }
  }
  addEventListener(
    'touchstart',
    (): void => {
      lastTouchAt = performance.now();
      enableTouch();
    },
    { passive: true, capture: true },
  );
  // Touch weapon switch: a tap on a slot in the HUD's weapon strip selects it (the slot action the number keys use).
  // Captured at the window and stopped there, so the tap does not also start a look drag on the view. Passive: the
  // slots are touch-action: none already, and a non-passive window listener would hold every page scroll. Pressed and
  // released at once: the press stays for this frame, and nothing is left held if the strip is rebuilt mid-tap.
  addEventListener(
    'touchstart',
    (event: TouchEvent): void => {
      if (!gameplay) return;
      for (const touch of event.changedTouches) {
        const slot = (touch.target as Element | null)
          ?.closest?.('[data-slot]')
          ?.getAttribute('data-slot');
        if (!slot) continue;
        event.stopPropagation();
        setInputSource('touch', `slot${slot}`, true);
        setInputSource('touch', `slot${slot}`, false);
      }
    },
    { passive: true, capture: true },
  );
  viewEl.addEventListener(
    'touchstart',
    (event: TouchEvent): void => {
      event.preventDefault();
      if (gameplay) {
        for (const touch of event.changedTouches) {
          if (touch.clientX < innerWidth * 0.45 && stickTouchId < 0) {
            stickTouchId = touch.identifier;
            stickOriginX = touch.clientX;
            stickOriginY = touch.clientY;
            stickX = stickY = 0;
            if (touchUi) {
              touchUi.stick.style.transform = `translate3d(${stickOriginX}px,${stickOriginY}px,0)`;
              touchUi.nub.style.transform = 'translate3d(0,0,0)';
              touchUi.stick.classList.add('on');
            }
          } else {
            if (lookTouchId < 0) {
              lookTouchId = touch.identifier;
              lookTouchX = touch.clientX;
              lookTouchY = touch.clientY;
            }
          }
        }
      }
    },
    { passive: false },
  );
  viewEl.addEventListener(
    'touchmove',
    (event: TouchEvent): void => {
      event.preventDefault();
      if (gameplay) {
        for (const touch of event.changedTouches) {
          if (touch.identifier === stickTouchId) {
            let offsetX = touch.clientX - stickOriginX,
              offsetY = touch.clientY - stickOriginY;
            const distance = Math.hypot(offsetX, offsetY);
            if (distance > STICK_RADIUS_PX) {
              offsetX *= STICK_RADIUS_PX / distance;
              offsetY *= STICK_RADIUS_PX / distance;
            }
            stickX = offsetX / STICK_RADIUS_PX;
            stickY = -offsetY / STICK_RADIUS_PX;
            if (touchUi) {
              touchUi.nub.style.transform = `translate3d(${offsetX.toFixed(1)}px,${offsetY.toFixed(1)}px,0)`;
            }
          } else {
            if (touch.identifier === lookTouchId) {
              addLookDelta(touch.clientX - lookTouchX, touch.clientY - lookTouchY);
              lookTouchX = touch.clientX;
              lookTouchY = touch.clientY;
            }
          }
        }
      }
    },
    { passive: false },
  );
  const onViewTouchEnd = (event: TouchEvent): void => {
    for (const touch of event.changedTouches) {
      if (touch.identifier === stickTouchId) {
        resetStick();
      } else {
        if (touch.identifier === lookTouchId) {
          lookTouchId = -1;
        }
      }
    }
  };
  viewEl.addEventListener('touchend', onViewTouchEnd, { passive: false });
  viewEl.addEventListener('touchcancel', onViewTouchEnd, { passive: false });
  const padButtonActions: Record<number, string> = {
    0: 'jump',
    1: 'crouch',
    2: 'reload',
    3: 'interact',
    // Left shoulder
    4: 'launcher',
    5: 'melee',
    6: 'ads',
    7: 'fire',
    9: 'pause',
    10: 'sprint',
    11: 'melee',
    // D-pad up
    12: 'emp',
    // D-pad left
    14: 'firemode',
    // D-pad down: the weapon used before; D-pad right: the next one
    13: 'lastWeapon',
    15: 'weaponNext',
  };
  // Poll gamepads only when the API exists; the old guard was inverted so browsers with the API never read pads
  let gamepadSupported =
      typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function',
    padMoveX = 0,
    padMoveY = 0;
  const deadzone = (value: number): number => {
    const magnitude = Math.abs(value);
    return magnitude < 0.16 ? 0 : (Math.sign(value) * (magnitude - 0.16)) / 0.84;
  };
  const pollGamepad = function pollGamepad(dt: number): void {
    padMoveX = padMoveY = 0;
    if (!gamepadSupported) {
      return;
    }
    let pads;
    try {
      pads = navigator.getGamepads();
    } catch {
      gamepadSupported = false;
      return;
    }
    let pad = null;
    const gamepads = pads;
    if (!gamepads) {
      return;
    }
    for (let i = 0; i < gamepads.length; i += 1) {
      if (
        gamepads[i] &&
        readDefined(gamepads[i]).connected &&
        readDefined(gamepads[i]).mapping === 'standard'
      ) {
        pad = gamepads[i];
        break;
      }
    }
    if (!pad) {
      if (input.gamepad) {
        input.gamepad = false;
        heldBySource.pad.clear();
      }
      return;
    }
    input.gamepad = true;
    padMoveX = deadzone(pad.axes[0] || 0);
    padMoveY = -deadzone(pad.axes[1] || 0);
    const lookX = deadzone(pad.axes[2] || 0),
      lookY = deadzone(pad.axes[3] || 0);
    if (gameplay) {
      input.look.dx += lookX * Math.abs(lookX) * PAD_LOOK_RATE * dt * input.sensitivity;
      input.look.dy +=
        lookY *
        Math.abs(lookY) *
        PAD_LOOK_RATE *
        0.7 *
        dt *
        input.sensitivity *
        (input.invertY ? -1 : 1);
    }
    for (const key of Object.keys(padButtonActions)) {
      const index = Number(key);
      const action = padButtonActions[index];
      const button = pad.buttons[index];
      if (!action) {
        continue;
      }
      setInputSource(
        'pad',
        action,
        button !== undefined && button !== null && (button.pressed || button.value > 0.4),
      );
    }
  };
  function updateInput(dt: number): void {
    pollGamepad(dt);
    if (lockRequestedAt && performance.now() - lockRequestedAt > 1_200 && !input.locked) {
      onLockFailed();
    }
    if (input.mode === 'drag' && gameplay && cursorInside && !input.locked) {
      const edgeX =
          cursorX < 0.12 ? -(0.12 - cursorX) / 0.12 : cursorX > 0.88 ? (cursorX - 0.88) / 0.12 : 0,
        edgeY = cursorY < 0.1 ? -(0.1 - cursorY) / 0.1 : cursorY > 0.9 ? (cursorY - 0.9) / 0.1 : 0;
      input.look.dx += edgeX * 2.4 * dt * input.sensitivity;
      input.look.dy += edgeY * 1.2 * dt * input.sensitivity * (input.invertY ? -1 : 1);
    }
    let moveX = 0,
      moveY = 0,
      wantSprint = false;
    if (gameplay) {
      moveX =
        ((): 0 | 1 => {
          if (held.has('right')) {
            return 1;
          }
          return 0;
        })() -
        ((): 0 | 1 => {
          if (held.has('left')) {
            return 1;
          }
          return 0;
        })();
      moveY =
        ((): 0 | 1 => {
          if (held.has('forward')) {
            return 1;
          }
          return 0;
        })() -
        ((): 0 | 1 => {
          if (held.has('back')) {
            return 1;
          }
          return 0;
        })();
      wantSprint = held.has('sprint');
      if (stickTouchId >= 0) {
        moveX += stickX;
        moveY += stickY;
        if (Math.hypot(stickX, stickY) > 0.93 && stickY > 0.8) {
          wantSprint = true;
        }
      }
      moveX += padMoveX;
      moveY += padMoveY;
      const length = Math.hypot(moveX, moveY);
      if (length > 1) {
        moveX /= length;
        moveY /= length;
      }
      const turnX =
          ((): 0 | 1 => {
            if (held.has('turnR')) {
              return 1;
            }
            return 0;
          })() -
          ((): 0 | 1 => {
            if (held.has('turnL')) {
              return 1;
            }
            return 0;
          })(),
        turnY =
          ((): 0 | 1 => {
            if (held.has('turnD')) {
              return 1;
            }
            return 0;
          })() -
          ((): 0 | 1 => {
            if (held.has('turnU')) {
              return 1;
            }
            return 0;
          })();
      if (turnX) {
        input.look.dx += turnX * KEY_TURN_RATE * dt;
      }
      if (turnY) {
        input.look.dy += turnY * KEY_TURN_RATE * 0.6 * dt;
      }
    }
    input.move.x = moveX;
    input.move.y = moveY;
    input.fire = gameplay && held.has('fire');
    input.ads = gameplay && (held.has('ads') || adsToggled);
    input.sprint = gameplay && wantSprint;
    input.crouch = gameplay && held.has('crouch');
  }
  function endInputFrame(): void {
    pressedThisFrame.clear();
    input.look.dx = 0;
    input.look.dy = 0;
  }
  return input;
}

const syncCameraHandfeel = (): void => {
  const cam = handfeel.camera;
  inputMt.recoilKeep = cam.recoilKeep;
  inputMt.recoilApply = cam.recoilApply;
  inputMt.recoilRecover = cam.recoilRecover;
  inputMt.recoilHold = cam.recoilHold;
  inputMt.shakeDecay = cam.shakeDecay;
  inputMt.shakePitch = cam.shakePitch;
  inputMt.shakeYaw = cam.shakeYaw;
  inputMt.shakeRoll = cam.shakeRoll;
};

const inputMt = {
    walk: 3.8,
    sprint: 6.4,
    crouch: 1.9,
    ads: 2.4,
    accelGround: 34,
    decelGround: 26,
    accelAir: 9,
    gravity: 21,
    jumpApex: 1,
    coyote: 0.12,
    jumpBuffer: 0.13,
    standHeight: playerDims.height,
    crouchHeight: 1.15,
    eyeRate: 11,
    stride: { walk: 1.55, sprint: 2.1, crouch: 1.05 },
    bobY: 0.024,
    bobX: 0.013,
    bobSprint: 1.9,
    bobAds: 0.22,
    rollStrafe: 0.02,
    landDip: 0.36,
    landDipMax: 0.2,
    fovSprint: 6,
    fovAds: 52,
    adsLook: 0.6,
    regenDelay: 4,
    regenRate: 25,
    recoilKeep: handfeel.camera.recoilKeep,
    recoilApply: handfeel.camera.recoilApply,
    recoilRecover: handfeel.camera.recoilRecover,
    recoilHold: handfeel.camera.recoilHold,
    shakeDecay: handfeel.camera.shakeDecay,
    shakePitch: handfeel.camera.shakePitch,
    shakeYaw: handfeel.camera.shakeYaw,
    shakeRoll: handfeel.camera.shakeRoll,
    pitchLimit: 1.5,
  },
  inputRC = Math.sqrt(2 * inputMt.gravity * inputMt.jumpApex);

onHandfeelChange(syncCameraHandfeel);

export { createInput, inputMt, inputRC };
