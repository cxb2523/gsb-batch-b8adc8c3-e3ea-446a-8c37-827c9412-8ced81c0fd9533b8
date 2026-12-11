import {
  LOCALES,
  getLocale,
  isAppLocale,
  onLocaleChange,
  setLocale,
  translate,
  type MessageKey,
} from '../../../i18n';
import { LEVEL_STORAGE_KEY, listLevelIds } from '../../world/levels';
import { readDefined, atKey, qualityPresets } from '../../core/prelude';
import { log } from '../../core/log';
import { GameEvents } from '../../core/events';
import { a11y, loadA11y, setA11y } from '../a11y';
import { DAILY_STRIPPED, dailyDate, isDailyDate } from '../daily';
import {
  CHALLENGES,
  LOADOUT,
  loadChallengeState,
  saveChallengeState,
  unlockedLoadout,
  type LoadoutId,
} from '../challenges';
import { bindActionToCode, onKeybindsChange, resetKeybinds } from '../keybinds';
import { normalizeRadioMode } from '../radio-dsp';
import type { MenuActions, MenuRoot } from './types';
import { getCurrentLevelId, levelKey } from './copy';
import {
  hudKeysHtml,
  hudLoadSettings,
  hudQualityLevels,
  hudSaveSettings,
  hudTouchHelpHtml,
  hudVoiceModes,
  qualityLabel,
} from './settings';

/**
 * Source chrome — same mono / sep language as the title topbar (was WEBGPU / LIVE FEED).
 * Not an icon badge; not a muted footnote.
 */
const SOURCE_LINKS = `<a href="https://github.com/chaxus/cordon" target="_blank" rel="noopener">GITHUB</a><span class="m-sep" aria-hidden="true">/</span><a href="https://github.com/chaxus/cordon" target="_blank" rel="noopener">chaxus/cordon</a><span class="m-sep" aria-hidden="true">/</span><a href="https://chaxus.com/" target="_blank" rel="noopener author">chaxus.com</a>`;
const SOURCE_ROW = `<p class="m-source">${SOURCE_LINKS}</p>`;
function mTitleMain(root: MenuRoot, title: MenuActions) {
  // Story order is LEVEL_DEFS order; the last level has no next
  const dailyParam = isDailyDate(root.params.daily) ? root.params.daily : null;
  const levelIds = listLevelIds();
  // Daily runs replace the level from the date: no Continue there (it would reload the same daily map)
  const nextLevelId = dailyParam
    ? null
    : (levelIds[levelIds.indexOf(getCurrentLevelId()) + 1] ?? null);
  const nextLevelActions = nextLevelId
    ? `<r-button class="btn primary" type="primary" data-act="next-level" data-level="${nextLevelId}"><span data-i18n="ui.continue">${translate('ui.continue')}</span> — <span data-i18n="ui.map.${nextLevelId}">${translate(`ui.map.${nextLevelId}` as MessageKey)}</span></r-button>
      <p class="m-note m-next-brief" data-i18n="${levelKey('ui.nextBrief')}">${translate(levelKey('ui.nextBrief'))}</p>`
    : '';
  /** The UTC date for one round a day (boot has been verified); normally it is nul. */
  const uiRoot = document.getElementById('ui'),
    menuSettings = hudLoadSettings(),
    menu = document.createElement('div');
  menu.className = 'menu';
  menu.dataset['screen'] = 'none';
  menu.innerHTML = `
  <div class="m-veil"></div>

  <section class="m-screen m-title" data-s="title" data-i18n-aria="ui.wordmark" aria-label="${translate('ui.wordmark')}">
    <div class="m-frame" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
    <header class="m-topbar">
      <div class="m-eyebrow"><span class="m-live-dot" aria-hidden="true"></span><span class="m-tag" data-i18n="${levelKey('ui.levelTag')}">${translate(levelKey('ui.levelTag'))}</span><span class="m-eyebrow-code" data-i18n="ui.tag">${translate('ui.tag')}</span><span class="m-sep" aria-hidden="true">/</span><span class="m-dim" data-i18n="${levelKey('ui.dim')}">${translate(levelKey('ui.dim'))}</span>${dailyParam ? `<span class="m-tag m-daily"><span data-i18n="ui.daily">${translate('ui.daily')}</span> ${dailyParam}</span>` : ''}</div>
      <div class="m-telemetry">${SOURCE_LINKS}</div>
    </header>
    <div class="m-title-body">
      <div class="m-title-main">
        <h1 class="m-word" data-i18n="ui.wordmark">${translate('ui.wordmark')}</h1>
        <div class="m-rule" aria-hidden="true"><span></span></div>
        <p class="m-premise" data-i18n="ui.premise">${translate('ui.premise')}</p>
        <nav class="m-actions" aria-label="${translate('ui.wordmark')}">
          <r-button class="btn primary" type="primary" data-act="deploy" data-i18n="ui.deploy">${translate('ui.deploy')}</r-button>
          <r-button class="btn m-nav-item" data-index="01" data-act="daily" data-i18n="${dailyParam ? 'ui.dailyLeave' : 'ui.daily'}">${translate(dailyParam ? 'ui.dailyLeave' : 'ui.daily')}</r-button>
          <r-button class="btn m-nav-item" data-index="02" data-act="challenges" data-i18n="ui.challenges">${translate('ui.challenges')}</r-button>
          <r-button class="btn m-nav-item" data-index="03" data-act="settings" data-i18n="ui.settings">${translate('ui.settings')}</r-button>
          <r-button class="btn m-nav-item m-only-narrow" data-index="04" data-act="controls" data-i18n="ui.controls">${translate('ui.controls')}</r-button>
        </nav>
        <p class="m-note" data-i18n="ui.note">${translate('ui.note')}</p>
        ${SOURCE_ROW}
      </div>
      <aside class="m-legend" data-i18n-aria="ui.legendAria" aria-label="${translate('ui.legendAria')}">
        <div><span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> <span data-i18n="ui.move">${translate('ui.move')}</span></span><span><kbd>Mouse</kbd> <span data-i18n="ui.look">${translate('ui.look')}</span></span><span><kbd>LMB</kbd> <span data-i18n="ui.fire">${translate('ui.fire')}</span></span><span><kbd>RMB</kbd> <span data-i18n="ui.aim">${translate('ui.aim')}</span></span><span><kbd>R</kbd> <span data-i18n="ui.reload">${translate('ui.reload')}</span></span></div>
        <div><span><kbd>E</kbd> <span data-i18n="ui.cutRelay">${translate('ui.cutRelay')}</span></span><span><kbd>Space</kbd> <span data-i18n="ui.jump">${translate('ui.jump')}</span></span><span><kbd>Shift</kbd> <span data-i18n="ui.sprint">${translate('ui.sprint')}</span></span><span><kbd>C</kbd> <span data-i18n="ui.crouch">${translate('ui.crouch')}</span></span><span><kbd>Esc</kbd> <span data-i18n="ui.pause">${translate('ui.pause')}</span></span></div>
        <div class="lg-touch"><em data-i18n="ui.touch">${translate('ui.touch')}</em><span data-i18n="ui.touchMove">${translate('ui.touchMove')}</span><span data-i18n="ui.touchLook">${translate('ui.touchLook')}</span><span data-i18n="ui.touchButtons">${translate('ui.touchButtons')}</span></div>
      </aside>
    </div>
  </section>

  <section class="m-screen m-card" data-s="paused" data-i18n-aria="ui.paused" aria-label="${translate('ui.paused')}">
    <div class="m-k" data-i18n="ui.pausedKicker">${translate('ui.pausedKicker')}</div>
    <h2 class="m-h" data-i18n="ui.paused">${translate('ui.paused')}</h2>
    <p class="m-line" data-f="lookmode"></p>
    <div class="m-actions col">
      <r-button class="btn primary" type="primary" data-act="resume" data-i18n="ui.resume">${translate('ui.resume')}</r-button>
      <r-button class="btn" data-act="settings" data-i18n="ui.settings">${translate('ui.settings')}</r-button>
      <r-button class="btn" data-act="controls" data-i18n="ui.controls">${translate('ui.controls')}</r-button>
      <r-button class="btn" data-act="restart" data-i18n="ui.restart">${translate('ui.restart')}</r-button>
    </div>
    ${SOURCE_ROW}
  </section>

  <section class="m-screen m-card m-dead" data-s="dead" data-i18n-aria="ui.dead" aria-label="${translate('ui.dead')}">
    <div class="m-k" data-i18n="ui.deadKicker">${translate('ui.deadKicker')}</div>
    <h2 class="m-h" data-i18n="ui.dead">${translate('ui.dead')}</h2>
    <p class="m-line m-take" data-f="dead-take"></p>
    <dl class="m-stats"><div><dt data-i18n="ui.timeSurvived">${translate('ui.timeSurvived')}</dt><dd data-f="dead-time">00:00</dd></div><div><dt data-i18n="ui.relaysCut">${translate('ui.relaysCut')}</dt><dd data-f="dead-relays">0/3</dd></div></dl>
    <div class="m-actions col"><r-button class="btn primary" type="primary" data-act="retry" data-i18n="ui.retry">${translate('ui.retry')}</r-button>
      <p class="m-note m-act-hint" data-i18n="ui.retryHint">${translate('ui.retryHint')}</p></div>
    ${SOURCE_ROW}
  </section>

  <section class="m-screen m-card m-debrief" data-s="complete" data-i18n-aria="ui.debrief" aria-label="${translate('ui.debrief')}">
    <div class="m-k" data-i18n="${levelKey('ui.debriefKicker')}">${translate(levelKey('ui.debriefKicker'))}</div>
    <h2 class="m-h" data-i18n="ui.debrief">${translate('ui.debrief')}</h2>
    <p class="m-line m-take" data-f="takeaway"></p>
    <div class="m-rating"><span data-i18n="ui.rating">${translate('ui.rating')}</span><b data-f="rating">${translate('ui.ratingClean')}</b></div>
    <dl class="m-grades">
      <div><dt data-i18n="ui.time">${translate('ui.time')}</dt><dd data-f="g-time">B</dd></div>
      <div><dt data-i18n="ui.gradeStealth">${translate('ui.gradeStealth')}</dt><dd data-f="g-stealth">B</dd></div>
      <div><dt data-i18n="ui.accuracy">${translate('ui.accuracy')}</dt><dd data-f="g-acc">B</dd></div>
      <div><dt data-i18n="ui.gradeDamage">${translate('ui.gradeDamage')}</dt><dd data-f="g-dmg">B</dd></div>
    </dl>
    <dl class="m-stats">
      <div><dt data-i18n="ui.time">${translate('ui.time')}</dt><dd data-f="time">00:00</dd></div>
      <div><dt data-i18n="ui.accuracy">${translate('ui.accuracy')}</dt><dd data-f="acc">0%</dd></div>
      <div><dt data-i18n="ui.kills">${translate('ui.kills')}</dt><dd data-f="kills">0</dd></div>
      <div><dt data-i18n="ui.retries">${translate('ui.retries')}</dt><dd data-f="retries">0</dd></div>
      <div><dt data-i18n="ui.score">${translate('ui.score')}</dt><dd><em class="m-mult" data-f="score-mult"></em><span data-f="score">0</span></dd></div>
    </dl>
    <p class="m-cards" data-f="score-cards" hidden></p>
    <p class="m-ch" data-f="ch-new" hidden></p>
    <div class="m-best" data-f="best" hidden>
      <div class="m-best-k" data-f="best-k"></div>
      <dl class="m-stats">
        <div><dt data-i18n="ui.bestTime">${translate('ui.bestTime')}</dt><dd><em class="m-new" data-f="best-time-new" data-i18n="ui.newRecord" hidden>${translate('ui.newRecord')}</em><span data-f="best-time">00:00</span></dd></div>
        <div><dt data-i18n="ui.bestScore">${translate('ui.bestScore')}</dt><dd><em class="m-new" data-f="best-score-new" data-i18n="ui.newRecord" hidden>${translate('ui.newRecord')}</em><span data-f="best-score">0</span></dd></div>
        <div><dt data-i18n="ui.bestRating">${translate('ui.bestRating')}</dt><dd><em class="m-new" data-f="best-tier-new" data-i18n="ui.newRecord" hidden>${translate('ui.newRecord')}</em><span data-f="best-rating"></span></dd></div>
      </dl>
    </div>
    <div class="m-actions col">${nextLevelActions}<r-button class="btn${nextLevelId ? '' : ' primary'}"${nextLevelId ? '' : ' type="primary"'} data-act="redeploy" data-i18n="ui.redeploy">${translate('ui.redeploy')}</r-button>
      <p class="m-note m-act-hint" data-i18n="ui.redeployHint">${translate('ui.redeployHint')}</p></div>
    ${SOURCE_ROW}
  </section>

  <div class="panel" role="dialog" aria-modal="true" data-i18n-aria="ui.panelAria" aria-label="${translate('ui.panelAria')}" tabindex="-1" hidden>
    <header class="panel-h">
      <div class="tabs" role="tablist">
        <button class="tab" role="tab" data-tab="settings" aria-selected="true" data-i18n="ui.settings">${translate('ui.settings')}</button>
        <button class="tab" role="tab" data-tab="controls" aria-selected="false" data-i18n="ui.controls">${translate('ui.controls')}</button>
        <button class="tab" role="tab" data-tab="challenges" aria-selected="false" data-i18n="ui.challenges">${translate('ui.challenges')}</button>
      </div>
      <r-button class="btn small" data-act="close-panel" data-i18n="ui.close">${translate('ui.close')}</r-button>
    </header>
    <div class="panel-b" data-pane="settings">
      <div class="row row-lang"><label id="l-lang" data-i18n="ui.language">${translate('ui.language')}</label>
        <r-select id="s-lang" class="locale-select" data-act="locale" trigger="click" dropdownsurface="solid" dropdownclass="locale-select-dropdown" value="${getLocale()}" defaultvalue="${getLocale()}" aria-labelledby="l-lang">
          ${LOCALES.map(
            (l) => `<r-option value="${l.code}" lang="${l.code}">${l.label}</r-option>`,
          ).join('')}
        </r-select>
      </div>
      <div class="row"><label id="l-map" data-i18n="ui.map">${translate('ui.map')}</label>
        <div class="seg" role="group" aria-labelledby="l-map">
          ${listLevelIds()
            .map(
              (id) =>
                // The map of a daily game is determined by the date.
                `<button type="button" data-act="level-pick" data-level="${id}" data-i18n="ui.map.${id}" aria-pressed="${id === getCurrentLevelId()}"${dailyParam ? ' disabled' : ''}>${translate(`ui.map.${id}` as MessageKey)}</button>`,
            )
            .join('')}
        </div>
      </div>
      <div class="row"><label id="l-q" data-i18n="ui.graphics">${translate('ui.graphics')}</label>
        <div class="seg" role="group" aria-labelledby="l-q">${hudQualityLevels.map((level: string): string => `<button data-q="${level}" data-i18n-q="${level}" aria-pressed="false">${qualityLabel(level)}</button>`).join('')}</div></div>
      <div class="row"><label for="s-sens" data-i18n="ui.sensitivity">${translate('ui.sensitivity')}</label><div class="slider"><input id="s-sens" type="range" min="0.2" max="3" step="0.05"><output data-o="sens"></output></div></div>
      <div class="row"><label id="l-inv" data-i18n="ui.invertY">${translate('ui.invertY')}</label><button class="toggle" data-act="invert" aria-labelledby="l-inv" aria-pressed="false"><i></i><span>${translate('ui.off')}</span></button></div>
      <div class="row"><label id="l-aim" data-i18n="ui.aimAssist">${translate('ui.aimAssist')}</label><button class="toggle" data-act="aim-assist" aria-labelledby="l-aim" aria-pressed="false"><i></i><span>${translate('ui.off')}</span></button></div>
      <div class="row"><label for="s-vol" data-i18n="ui.volume">${translate('ui.volume')}</label><div class="slider"><input id="s-vol" type="range" min="0" max="100" step="1"><output data-o="vol"></output></div></div>
      <div class="row"><label id="l-voice" data-i18n="ui.radioVoice">${translate('ui.radioVoice')}</label>
        <div class="seg" role="group" aria-labelledby="l-voice">${hudVoiceModes
          .map((mode) => {
            const key: MessageKey =
              mode === 'signal' ? 'ui.radioSignal' : mode === 'voice' ? 'ui.radioSpeech' : 'ui.off';
            return `<button data-vmode="${mode}" data-i18n="${key}" aria-pressed="${mode === 'signal'}">${translate(key)}</button>`;
          })
          .join('')}</div></div>
      <div class="row"><label id="l-mut" data-i18n="ui.mutations">${translate('ui.mutations')}</label><button class="toggle" data-act="mutations" aria-labelledby="l-mut" aria-pressed="false"><i></i><span>${translate('ui.off')}</span></button></div>
      <div class="row"><label for="s-fov" data-i18n="ui.fov">${translate('ui.fov')}</label><div class="slider"><input id="s-fov" type="range" min="60" max="95" step="1"><output data-o="fov"></output></div></div>
      <div class="row" data-row="fs"><label id="l-fs" data-i18n="ui.display">${translate('ui.display')}</label><r-button class="btn small" data-act="fullscreen" aria-label="${translate('ui.display')} ${translate('ui.enterFs')}"><span id="fs-t">${translate('ui.enterFs')}</span></r-button></div>
      <h3 data-i18n="ui.a11y">${translate('ui.a11y')}</h3>
      <div class="row"><label id="l-hc" data-i18n="ui.highContrast">${translate('ui.highContrast')}</label><button class="toggle" data-act="a11y-contrast" aria-labelledby="l-hc" aria-pressed="false"><i></i><span>${translate('ui.off')}</span></button></div>
      <div class="row"><label id="l-rm" data-i18n="ui.reduceMotion">${translate('ui.reduceMotion')}</label><button class="toggle" data-act="a11y-motion" aria-labelledby="l-rm" aria-pressed="false"><i></i><span>${translate('ui.off')}</span></button></div>
      <p class="panel-note" data-f="qnote"></p>
      <p class="panel-note"><a href="/licenses.txt" target="_blank" rel="noopener" data-i18n="ui.licences">${translate('ui.licences')}</a></p>
      ${SOURCE_ROW}
    </div>
    <div class="panel-b" data-pane="controls" hidden>
      <h3 data-i18n="ui.kbMouse">${translate('ui.kbMouse')}</h3>${hudKeysHtml()}
      <p class="panel-note" data-i18n-html="ui.controlsNote">${translate('ui.controlsNote')}</p>
      <h3 data-i18n="ui.touch">${translate('ui.touch')}</h3>${hudTouchHelpHtml()}
      <h3 data-i18n="ui.gamepad">${translate('ui.gamepad')}</h3>
      <p class="panel-note" data-i18n="ui.gamepadNote">${translate('ui.gamepadNote')}</p>
      ${SOURCE_ROW}
    </div>
    <div class="panel-b" data-pane="challenges" data-f="ch-pane" hidden></div>
  </div>

  <div class="loc-card" aria-hidden="true"><i></i><b data-i18n="${levelKey('ui.locTitle')}">${translate(levelKey('ui.locTitle'))}</b><span data-i18n="ui.locSub">${translate('ui.locSub')}</span><small class="loc-note" data-i18n="${levelKey('ui.locNote')}">${translate(levelKey('ui.locNote'))}</small><em class="loc-mut" data-f="loc-mut" hidden></em></div>
`;
  readDefined(uiRoot).appendChild(menu);
  loadA11y();
  const query = (selector: string) => menu.querySelector(selector) as HTMLElement,
    queryAll = (selector: string) => [...menu.querySelectorAll(selector)] as HTMLElement[],
    panel = query('.panel'),
    locationCardEl = query('.loc-card'),
    field = (name: string) => menu.querySelector<HTMLElement>(`[data-f="${name}"]`),
    sensInput = query('#s-sens') as HTMLInputElement,
    volumeInput = query('#s-vol') as HTMLInputElement,
    fovInput = query('#s-fov') as HTMLInputElement;
  let currentScreen = 'none',
    returnFocus: HTMLElement | null = null,
    listeningAction: string | null = null;
  const syncSettingsFromDom = function syncSettingsFromDom(only: string | null = null): void {
    if (!only || only === 'sens') {
      root.input.sensitivity = menuSettings.sens;
    }
    if (!only || only === 'invertY') {
      root.input.invertY = menuSettings.invertY;
    }
    if (!only || only === 'aimAssist') {
      root.input.aimAssist = menuSettings.aimAssist;
    }
    if (!only || only === 'volume') {
      try {
        if (root.audio && root.audio.setVolume) {
          root.audio.setVolume(menuSettings.volume);
        }
      } catch (error: unknown) {
        log.error(error);
      }
    }
    if (!only || only === 'voice') {
      root.audio?.setVoice?.(menuSettings.voice);
    }
    if ((!only || only === 'fov') && root.player && root.player.setFov) {
      root.player.setFov(menuSettings.fov);
    }
    if (
      only === 'quality' ||
      (!only &&
        menuSettings.quality !== 'auto' &&
        !root.params.shot &&
        !root.params.q &&
        menuSettings.quality !== (root.quality && root.quality.name))
    ) {
      const preset = atKey(qualityPresets, menuSettings.quality);
      if (preset) {
        try {
          if (root.render && root.render.setQuality) {
            root.render.setQuality({ ...preset });
          } else {
            root.quality = { ...preset };
          }
        } catch (error: unknown) {
          log.error('[game] setQuality failed', error);
        }
      }
    }
  };
  const applyQualityLabel = function applyQualityLabel(): void {
    const activeQuality =
      menuSettings.quality === 'auto' ? root.quality && root.quality.name : menuSettings.quality;
    for (const button of queryAll('.seg button[data-q]')) {
      button.setAttribute('aria-pressed', String(button.dataset['q'] === activeQuality));
    }
    sensInput.value = String(menuSettings.sens);
    volumeInput.value = String(Math.round(menuSettings.volume * 100));
    fovInput.value = String(menuSettings.fov);
    query('[data-o="sens"]').textContent = menuSettings.sens.toFixed(2) + '×';
    query('[data-o="vol"]').textContent = Math.round(menuSettings.volume * 100) + '%';
    query('[data-o="fov"]').textContent = Math.round(menuSettings.fov) + '°';
    const syncToggle = (sel: string, on: boolean): void => {
      const btn = menu.querySelector<HTMLElement>(sel);
      if (!btn) {
        return;
      }
      btn.setAttribute('aria-pressed', String(on));
      const span = btn.querySelector('span');
      if (span) {
        span.textContent = on ? translate('ui.on') : translate('ui.off');
      }
    };
    syncToggle('[data-act="invert"]', menuSettings.invertY);
    syncToggle('[data-act="aim-assist"]', menuSettings.aimAssist);
    for (const button of queryAll('.seg button[data-vmode]')) {
      button.setAttribute('aria-pressed', String(button.dataset['vmode'] === menuSettings.voice));
    }
    syncToggle('[data-act="mutations"]', menuSettings.mutations);
    syncToggle('[data-act="a11y-contrast"]', a11y.highContrast);
    syncToggle('[data-act="a11y-motion"]', a11y.reduceMotion);
    readDefined(field('qnote')).textContent = ((): string => {
      if (menuSettings.quality === 'auto') {
        return translate('ui.qnoteAuto', { quality: qualityLabel(activeQuality || 'default') });
      }
      return translate('ui.qnoteManual');
    })();
  };
  sensInput.addEventListener('input', (): void => {
    menuSettings.sens = +sensInput.value;
    syncSettingsFromDom('sens');
    applyQualityLabel();
    hudSaveSettings(menuSettings);
  });
  volumeInput.addEventListener('input', (): void => {
    menuSettings.volume = +volumeInput.value / 100;
    syncSettingsFromDom('volume');
    applyQualityLabel();
    hudSaveSettings(menuSettings);
  });
  fovInput.addEventListener('input', (): void => {
    menuSettings.fov = +fovInput.value;
    syncSettingsFromDom('fov');
    applyQualityLabel();
    hudSaveSettings(menuSettings);
  });
  const fullscreenRow = query('[data-row="fs"]'),
    fullscreenLabel = query('#fs-t'),
    getFullscreenElement = () =>
      document.fullscreenElement ?? document.webkitFullscreenElement ?? null,
    fullscreenTarget = document.getElementById('app') ?? document.documentElement;
  if (
    !(
      fullscreenTarget &&
      document.fullscreenEnabled !== false &&
      document.webkitFullscreenEnabled !== false
    )
  ) {
    fullscreenRow.hidden = true;
  }
  const showFullscreenUnavailable = function showFullscreenUnavailable(): void {
    fullscreenLabel.textContent = translate('ui.fsUnavailable');
  };
  const toggleFullscreen = function toggleFullscreen(): void {
    try {
      if (getFullscreenElement()) {
        if (document.exitFullscreen) {
          void document.exitFullscreen();
        } else if (document.webkitExitFullscreen) {
          void document.webkitExitFullscreen();
        }
        return;
      }
      const request = fullscreenTarget.requestFullscreen
        ? fullscreenTarget.requestFullscreen()
        : fullscreenTarget.webkitRequestFullscreen
          ? fullscreenTarget.webkitRequestFullscreen()
          : undefined;
      void Promise.resolve(request).catch(showFullscreenUnavailable);
    } catch {
      showFullscreenUnavailable();
    }
  };
  const syncFullscreenLabel = (): void => {
    fullscreenLabel.textContent = ((): string => {
      if (getFullscreenElement()) {
        return translate('ui.exitFs');
      }
      return translate('ui.enterFs');
    })();
    // r-button passes the host's a Nauru-label only to the inside role=button, aria-labelledby Go on.
    fullscreenLabel.parentElement?.setAttribute(
      'aria-label',
      `${translate('ui.display')} ${fullscreenLabel.textContent}`,
    );
  };
  document.addEventListener('fullscreenchange', syncFullscreenLabel);
  document.addEventListener('webkitfullscreenchange', syncFullscreenLabel);
  /** Change the map to restart (physical, level-building at start-up): Write down the selection, take ?level= reload. */
  const pickLevel = (id: string): void => {
    if (!id || !listLevelIds().includes(id)) {
      return;
    }
    try {
      localStorage.setItem(LEVEL_STORAGE_KEY, id);
    } catch {
      // Unable to save and switch, this time on URL parameters
    }
    // Point is the current map: write down the selection only (?level= Clearly different from stored) and not reopen
    if (id === getCurrentLevelId()) {
      return;
    }
    const url = new URL(location.href);
    url.searchParams.set('level', id);
    location.assign(url.toString());
  };
  const syncLocaleSelect = (): void => {
    const loc = getLocale();
    const select = menu.querySelector<HTMLElement & { value?: string }>(
      'r-select[data-act="locale"]',
    );
    if (select !== null && select.value !== loc) {
      select.value = loc;
      select.setAttribute('value', loc);
    }
  };
  const refreshMenuCopy = (): void => {
    for (const node of menu.querySelectorAll<HTMLElement>('[data-i18n]')) {
      const key = node.getAttribute('data-i18n');
      if (key !== null) {
        node.textContent = translate(key as MessageKey);
      }
    }
    for (const node of menu.querySelectorAll<HTMLElement>('[data-i18n-html]')) {
      const key = node.getAttribute('data-i18n-html');
      if (key !== null) {
        node.innerHTML = translate(key as MessageKey);
      }
    }
    for (const node of menu.querySelectorAll<HTMLElement>('[data-i18n-aria]')) {
      const key = node.getAttribute('data-i18n-aria');
      if (key !== null) {
        node.setAttribute('aria-label', translate(key as MessageKey));
      }
    }
    for (const node of menu.querySelectorAll<HTMLElement>('[data-i18n-q]')) {
      const q = node.getAttribute('data-i18n-q');
      if (q !== null) {
        node.textContent = qualityLabel(q);
      }
    }
    refreshControlsPane();
    for (const node of document.querySelectorAll<HTMLElement>('[data-i18n-hud]')) {
      const key = node.getAttribute('data-i18n-hud');
      if (key !== null) {
        node.textContent = translate(key as MessageKey);
      }
    }
    syncFullscreenLabel();
    applyQualityLabel();
    syncLocaleSelect();
    root.events.emit(GameEvents.LocaleChanged, { locale: getLocale() });
  };
  const refreshControlsPane = (): void => {
    const kbPane = menu.querySelector('[data-pane="controls"]');
    if (!kbPane) {
      return;
    }
    const wasHidden = (kbPane as HTMLElement).hidden;
    kbPane.innerHTML = `<h3 data-i18n="ui.kbMouse">${translate('ui.kbMouse')}</h3>${hudKeysHtml()}
      <p class="panel-note" data-i18n-html="ui.controlsNote">${translate('ui.controlsNote')}</p>
      <h3 data-i18n="ui.touch">${translate('ui.touch')}</h3>${hudTouchHelpHtml()}
      <h3 data-i18n="ui.gamepad">${translate('ui.gamepad')}</h3>
      <p class="panel-note" data-i18n="ui.gamepadNote">${translate('ui.gamepadNote')}</p>`;
    (kbPane as HTMLElement).hidden = wasHidden;
    if (listeningAction) {
      const btn = kbPane.querySelector<HTMLElement>(`[data-rebind="${listeningAction}"]`);
      if (btn) {
        btn.classList.add('listening');
        const kbd = btn.querySelector('kbd');
        if (kbd) {
          kbd.textContent = translate('ui.rebindListening');
        }
      }
    }
  };
  onLocaleChange(refreshMenuCopy);
  onLocaleChange(renderChallenges);
  onKeybindsChange(() => {
    refreshControlsPane();
  });
  syncLocaleSelect();
  const openPanel = function openPanel(tab: string): void {
    returnFocus = (() => {
      if (document.activeElement instanceof HTMLElement) {
        return document.activeElement;
      }
      return null;
    })();
    panel.hidden = false;
    selectTab(tab || 'settings');
    try {
      panel.focus({ preventScroll: true });
    } catch {
      // focus() can throw on detached elements; focus is cosmetic here
    }
  };
  const closePanel = function closePanel(): boolean {
    return ((): boolean => {
      if (panel.hidden) {
        return false;
      }
      return (
        (panel.hidden = true),
        ((): void => {
          if (returnFocus && menu.contains(returnFocus)) {
            return returnFocus.focus();
          }
          return focusPrimaryBtn();
        })(),
        true
      );
    })();
  };
  /** Challenge panel: progress, start-up equipment (to be unlocked 19. Each time you open, cut, and change your equipment, redraw. */
  function renderChallenges(): void {
    const pane = field('ch-pane');
    if (!pane) {
      return;
    }
    const state = loadChallengeState(),
      unlocked = unlockedLoadout(state.done.length);
    const gear = LOADOUT.map(({ id, need }) => {
      const open = unlocked.includes(id),
        on = state.equipped.includes(id);
      return `<div class="row"><label id="l-g-${id}">${translate(`ui.gear.${id}` as const)}<small>${
        open ? translate(`ui.gearDesc.${id}` as const) : translate('ui.unlocksAt', { n: need })
      }</small></label><button class="toggle" data-act="gear" data-gear="${id}" aria-labelledby="l-g-${id}" aria-pressed="${on}"${
        open ? '' : ' disabled'
      }><i></i><span>${translate(on ? 'ui.on' : 'ui.off')}</span></button></div>`;
    }).join('');
    const list = CHALLENGES.map(({ id }) => {
      const done = state.done.includes(id);
      return `<li class="${done ? 'done' : ''}"><i aria-hidden="true">${done ? '✓' : ''}</i>${translate(`ui.ch.${id}` as const)}</li>`;
    }).join('');
    pane.innerHTML = `<h3>${translate('ui.loadout')}</h3>${gear}<p class="panel-note">${translate(
      'ui.loadoutNote',
    )}</p><h3>${translate('ui.challengesDone', { n: state.done.length, total: CHALLENGES.length })}</h3><ul class="ch-list">${list}</ul>${SOURCE_ROW}`;
  }
  function toggleGear(id: LoadoutId): void {
    const state = loadChallengeState();
    if (!unlockedLoadout(state.done.length).includes(id)) {
      return;
    }
    const equipped = state.equipped.includes(id)
      ? state.equipped.filter((g) => g !== id)
      : [...state.equipped, id];
    saveChallengeState({ ...state, equipped });
    renderChallenges();
    // Redraw the button. Focus back on the button. Keyboard operation doesn't lose position.
    menu.querySelector<HTMLElement>(`[data-act="gear"][data-gear="${id}"]`)?.focus();
  }
  function selectTab(tab: string): void {
    if (tab === 'challenges') {
      renderChallenges();
    }
    for (const tabButton of queryAll('.tab')) {
      tabButton.setAttribute('aria-selected', String(tabButton.dataset['tab'] === tab));
    }
    for (const pane of queryAll('.panel-b')) {
      pane.hidden = pane.dataset['pane'] !== tab;
    }
  }
  function focusPrimaryBtn(): void {
    const primary = menu.querySelector<HTMLElement>(
      `.m-screen[data-s="${currentScreen}"] .btn.primary`,
    );
    if (primary) {
      try {
        primary.focus({ preventScroll: true });
      } catch {
        // focus() can throw on detached elements; focus is cosmetic here
      }
    }
  }
  const localeSelect = menu.querySelector<HTMLElement>('r-select[data-act="locale"]');
  // r-select `change` is element-only (does not bubble); bind on the host.
  localeSelect?.addEventListener('change', (event: Event): void => {
    const detail = (event as CustomEvent<{ value?: string }>).detail;
    const code = detail?.value ?? localeSelect.getAttribute('value') ?? '';
    if (isAppLocale(code) && code !== getLocale()) {
      setLocale(code);
      syncLocaleSelect();
    }
  });
  // ranui options carry native `title` tooltips; inject a sheet so selected = bone chip like `.seg`.
  const localeOptionSheet = [
    '.ranui-dropdown-option-selected{background-color:var(--bone)!important;color:var(--ink)!important}',
    '.ranui-dropdown-option-selected .ranui-dropdown-option-item-content{color:var(--ink)!important}',
    '.ranui-dropdown-option-selected:after{background-color:var(--ink)!important}',
    '.ranui-dropdown-option-active:not(.ranui-dropdown-option-selected){background-color:rgba(255,255,255,.08)!important;color:var(--bone)!important}',
    '.ranui-dropdown-option-active:not(.ranui-dropdown-option-selected) .ranui-dropdown-option-item-content{color:var(--bone)!important}',
  ].join('');
  localeSelect?.addEventListener('show', (): void => {
    for (const item of document.querySelectorAll<HTMLElement>(
      'r-dropdown.locale-select-dropdown r-dropdown-item',
    )) {
      item.removeAttribute('title');
      if (item.getAttribute('sheet') !== localeOptionSheet) {
        item.setAttribute('sheet', localeOptionSheet);
      }
    }
  });
  menu.addEventListener('click', (event: MouseEvent): void => {
    const button = (() => {
      if (event.target instanceof Element) {
        return event.target.closest<HTMLElement>('button, r-button');
      }
      return null;
    })();
    if (!button || !menu.contains(button)) {
      return;
    }
    root.events.emit(GameEvents.UiClick, {});
    if (button.dataset['q']) {
      menuSettings.quality = button.dataset['q'] || menuSettings.quality;
      syncSettingsFromDom('quality');
      applyQualityLabel();
      hudSaveSettings(menuSettings);
      return;
    }
    if (button.dataset['vmode']) {
      menuSettings.voice = normalizeRadioMode(button.dataset['vmode']);
      syncSettingsFromDom('voice');
      applyQualityLabel();
      hudSaveSettings(menuSettings);
      return;
    }
    if (button.dataset['tab']) {
      selectTab(button.dataset['tab']);
      return;
    }
    const act = button.dataset['act'];
    if (act === 'challenges') {
      openPanel('challenges');
      return;
    }
    if (act === 'gear') {
      toggleGear(button.dataset['gear'] as LoadoutId);
      return;
    }
    if (act === 'settings') {
      openPanel('settings');
    } else {
      if (act === 'controls') {
        openPanel('controls');
      } else {
        if (act === 'close-panel') {
          closePanel();
        } else {
          if (act === 'invert') {
            menuSettings.invertY = !menuSettings.invertY;
            syncSettingsFromDom('invertY');
            applyQualityLabel();
            hudSaveSettings(menuSettings);
          } else if (act === 'aim-assist') {
            menuSettings.aimAssist = !menuSettings.aimAssist;
            syncSettingsFromDom('aimAssist');
            applyQualityLabel();
            hudSaveSettings(menuSettings);
          } else if (act === 'mutations') {
            // Effective at the next deployment and this is the same.
            menuSettings.mutations = !menuSettings.mutations;
            applyQualityLabel();
            hudSaveSettings(menuSettings);
          } else if (act === 'a11y-contrast') {
            setA11y({ highContrast: !a11y.highContrast });
            applyQualityLabel();
          } else if (act === 'a11y-motion') {
            setA11y({ reduceMotion: !a11y.reduceMotion });
            applyQualityLabel();
          } else if (act === 'reset-binds') {
            listeningAction = null;
            resetKeybinds();
          } else if (button.dataset['rebind']) {
            listeningAction = button.dataset['rebind'] ?? null;
            refreshControlsPane();
          } else {
            if (act === 'fullscreen') {
              toggleFullscreen();
            } else if (act === 'daily') {
              // Every day, every round in and out institute is reloaded: seeds, maps are set at startup.
              const url = new URL(location.href);
              for (const key of ['seed', 'level', ...DAILY_STRIPPED]) {
                url.searchParams.delete(key);
              }
              if (dailyParam) {
                url.searchParams.delete('daily');
              } else {
                url.searchParams.set('daily', dailyDate(new Date()));
              }
              location.assign(url.toString());
            } else if (act === 'level-pick' || act === 'next-level') {
              pickLevel(button.dataset['level'] ?? '');
            } else {
              if (act && typeof atKey(title, act) === 'function') {
                try {
                  readDefined(atKey(title, act))(event);
                } catch (err: unknown) {
                  log.error(`[menu] action "${act}" failed`, err);
                }
              }
            }
          }
        }
      }
    }
  });
  menu.addEventListener('mouseover', (event: MouseEvent): void => {
    const button = (() => {
      if (event.target instanceof Element) {
        return event.target.closest<HTMLElement>('button, r-button');
      }
      return null;
    })();
    if (button && event.relatedTarget instanceof Node && !button.contains(event.relatedTarget)) {
      root.events.emit(GameEvents.UiHover, {});
    }
  });
  window.addEventListener(
    'keydown',
    (ev: KeyboardEvent): void => {
      if (!listeningAction) {
        return;
      }
      if (ev.code === 'Escape') {
        listeningAction = null;
        refreshControlsPane();
        ev.preventDefault();
        ev.stopPropagation();
        return;
      }
      const action = listeningAction;
      listeningAction = null;
      bindActionToCode(action, ev.code);
      refreshControlsPane();
      ev.preventDefault();
      ev.stopPropagation();
    },
    true,
  );
  // r-button triggers a click while keydown and does not look at automatic repetition: hold on to Space / Enter 55.
  menu.addEventListener(
    'keydown',
    (event: KeyboardEvent): void => {
      if (event.repeat && event.target instanceof Element && event.target.closest('r-button')) {
        event.preventDefault();
        event.stopPropagation();
      }
    },
    true,
  );
  menu.addEventListener('keydown', (event: KeyboardEvent): void => {
    if (listeningAction) {
      return;
    }
    if (event.code === 'Escape' && !panel.hidden) {
      closePanel();
      event.stopPropagation();
      event.preventDefault();
    }
    if (event.code === 'Tab' && !panel.hidden) {
      const focusable = [...panel.querySelectorAll('button, input, r-button, r-select')].filter(
        (el): el is HTMLElement => el instanceof HTMLElement && el.offsetParent !== null,
      );
      if (!focusable.length) {
        return;
      }
      const first = focusable[0],
        last = focusable[focusable.length - 1];
      if (first && last) {
        ((): false | void => {
          if (event.shiftKey && document.activeElement === first) {
            return (last.focus(), event.preventDefault());
          }
          return (
            !event.shiftKey &&
            document.activeElement === last &&
            (first.focus(), event.preventDefault())
          );
        })();
      }
    }
  });
  const formatTime = (seconds: number): string => (
      (seconds = Math.max(0, Math.floor(seconds))),
      String(Math.floor(seconds / 60)).padStart(2, '0') +
        ':' +
        String(seconds % 60).padStart(2, '0')
    ),
    menuApi = {
      root: menu,
      settings: menuSettings,
      fmtTime: formatTime,
      get screen() {
        return currentScreen;
      },
      get panelOpen() {
        return !panel.hidden;
      },
      closePanel: closePanel,
      show(next: string): void {
        if (next !== currentScreen) {
          currentScreen = next;
          menu.dataset['screen'] = next;
          closePanel();
          menu.classList.toggle('open', next !== 'none');
          (() => {
            if (next !== 'none') {
              return (applyQualityLabel(), setTimeout(focusPrimaryBtn, 30));
            }
            return (
              document.activeElement &&
              menu.contains(document.activeElement) &&
              document.activeElement instanceof HTMLElement &&
              document.activeElement.blur()
            );
          })();
        }
      },
      /** Opening Lessons Cards and Clearing Pages for this game; empty string indicates none. */
      setMutations(names: string): void {
        const el = field('loc-mut');
        if (el) {
          el.hidden = !names;
          el.textContent = names ? `${translate('ui.mutations')} · ${names}` : '';
        }
      },
      locationCard(on: boolean): void {
        locationCardEl.classList.toggle('on', on);
      },
      setLookMode(text: string): void {
        readDefined(field('lookmode')).textContent = text || '';
      },
      setDead({
        time,
        relays,
        total,
        take: deadTake,
      }: {
        time: number;
        relays: number;
        total: number;
        take?: string;
      }): void {
        readDefined(field('dead-time')).textContent = formatTime(time);
        readDefined(field('dead-relays')).textContent = `${relays}/${total}`;
        const deadTakeEl = field('dead-take');
        if (deadTakeEl) {
          deadTakeEl.textContent = deadTake || '';
        }
      },
      setDebrief({
        time,
        accuracy,
        kills,
        retries,
        rating,
        take: debriefTake,
        best,
        grades,
        score,
        challenges,
      }: {
        time: number;
        accuracy: number | null;
        kills: number;
        retries: number;
        rating: string | undefined;
        take?: string;
        /** This map, the best score of the propressure Infrastructure; newTime/newTier means the game is updated. */
        best?: {
          kicker: string;
          time: number;
          rating: string;
          newTime: boolean;
          newTier: boolean;
          score: number;
          newScore: boolean;
        };
        /** Scores, numbers and card names for this game. */
        score?: { score: number; multiplier: number; cards: string };
        /** Newly completed challenges, new unlocked equipment. */
        challenges?: { done: readonly string[]; unlocked: readonly string[] };
        /** Four tranches of letters. */
        grades?: { time: string; stealth: string; accuracy: string; damage: string };
      }): void {
        const chEl = field('ch-new');
        if (chEl) {
          const done = (challenges?.done ?? []).map((id) => translate(`ui.ch.${id}` as MessageKey));
          const gear = (challenges?.unlocked ?? []).map((id) =>
            translate(`ui.gear.${id}` as MessageKey),
          );
          chEl.hidden = !done.length && !gear.length;
          chEl.textContent = [
            done.length ? `${translate('ui.newChallenges')} · ${done.join(' · ')}` : '',
            gear.length ? `${translate('ui.unlockedGear')} · ${gear.join(' · ')}` : '',
          ]
            .filter(Boolean)
            .join('  ／  ');
        }
        if (score) {
          readDefined(field('score')).textContent = String(score.score);
          readDefined(field('score-mult')).textContent =
            score.multiplier > 1 ? `×${score.multiplier.toFixed(2)}` : '';
          const cardsEl = readDefined(field('score-cards'));
          cardsEl.hidden = !score.cards;
          cardsEl.textContent = score.cards;
        }
        if (grades) {
          for (const [f, letter] of [
            ['g-time', grades.time],
            ['g-stealth', grades.stealth],
            ['g-acc', grades.accuracy],
            ['g-dmg', grades.damage],
          ] as const) {
            const el = readDefined(field(f));
            el.textContent = letter;
            el.dataset['g'] = letter;
          }
        }
        const bestEl = field('best');
        if (bestEl) {
          bestEl.hidden = !best;
          if (best) {
            readDefined(field('best-k')).textContent = best.kicker;
            readDefined(field('best-time')).textContent = formatTime(best.time);
            readDefined(field('best-rating')).textContent = best.rating;
            readDefined(field('best-time-new')).hidden = !best.newTime;
            readDefined(field('best-score')).textContent = String(best.score);
            readDefined(field('best-score-new')).hidden = !best.newScore;
            readDefined(field('best-tier-new')).hidden = !best.newTier;
          }
        }
        readDefined(field('time')).textContent = formatTime(time);
        readDefined(field('acc')).textContent =
          accuracy === null ? '—' : Math.round(accuracy * 100) + '%';
        readDefined(field('kills')).textContent = String(kills);
        readDefined(field('retries')).textContent = String(retries);
        readDefined(field('rating')).textContent = rating ?? '';
        const takeEl = field('takeaway');
        if (takeEl) {
          takeEl.textContent = debriefTake || '';
        }
      },
      applySettings: syncSettingsFromDom,
    };
  return (applyQualityLabel(), menuApi);
}

export { mTitleMain };
