import { translate, type MessageKey } from '../../../i18n';
import { playerDims } from '../../core/prelude';
import { normalizeRadioMode, type RadioVoiceMode } from '../radio-dsp';
import {
  REBINDABLE_ACTIONS,
  formatKeyCode,
  primaryCodeForAction,
  type InputAction,
} from '../keybinds';
import type { HudSettings } from './types';

const hudSettingsKey = 'cordon.settings.v1',
  hudDefaultSettings: HudSettings = {
    quality: 'auto',
    sens: 1,
    invertY: false,
    aimAssist: false,
    volume: 0.8,
    voice: 'signal',
    mutations: false,
    fov: playerDims.fov,
  },
  hudQualityLevels = ['low', 'medium', 'high', 'ultra'],
  hudVoiceModes: readonly RadioVoiceMode[] = ['signal', 'voice', 'off'];
const hudLoadSettings = function hudLoadSettings() {
  const settings = { ...hudDefaultSettings };
  try {
    const stored = JSON.parse(localStorage.getItem(hudSettingsKey) || 'null');
    if (stored && typeof stored === 'object') {
      if (stored.quality === 'auto' || hudQualityLevels.includes(stored.quality)) {
        settings.quality = stored.quality;
      }
      if (Number.isFinite(stored.sens)) {
        settings.sens = Math.min(3, Math.max(0.2, stored.sens));
      }
      settings.invertY = Boolean(stored.invertY);
      settings.aimAssist = stored.aimAssist === true;
      if (Number.isFinite(stored.volume)) {
        settings.volume = Math.min(1, Math.max(0, stored.volume));
      }
      if (Number.isFinite(stored.fov)) {
        settings.fov = Math.min(95, Math.max(60, stored.fov));
      }
      if ('voice' in stored) {
        settings.voice = normalizeRadioMode(stored.voice);
      }
      if (typeof stored.mutations === 'boolean') {
        settings.mutations = stored.mutations;
      }
    }
  } catch {
    // localStorage is unavailable or holds malformed JSON; fall back to the defaults built above
  }
  return settings;
};
/** The quality preset the player saved in the menu ('' for auto), so boot bakes materials at its size. */
export const savedQualityName = (): string => {
  const { quality } = hudLoadSettings();
  return quality === 'auto' ? '' : quality;
};
const hudSaveSettings = function hudSaveSettings(settings: HudSettings): void {
  try {
    localStorage.setItem(hudSettingsKey, JSON.stringify(settings));
  } catch {
    // localStorage is unavailable or full; settings just do not persist
  }
};

const qualityLabel = (id: string): string => {
  switch (id) {
    case 'low':
      return translate('ui.qualityLow');
    case 'medium':
      return translate('ui.qualityMedium');
    case 'high':
      return translate('ui.qualityHigh');
    case 'ultra':
      return translate('ui.qualityUltra');
    default:
      return translate('ui.qualityDefault');
  }
};
const actionLabelKey = (action: InputAction): MessageKey => {
  switch (action) {
    case 'forward':
      return 'ui.actionForward';
    case 'back':
      return 'ui.actionBack';
    case 'left':
      return 'ui.actionLeft';
    case 'right':
      return 'ui.actionRight';
    case 'jump':
      return 'ui.jump';
    case 'sprint':
      return 'ui.sprint';
    case 'crouch':
      return 'ui.crouch';
    case 'reload':
      return 'ui.reload';
    case 'interact':
      return 'ui.cutRelay';
    case 'melee':
      return 'ui.melee';
    case 'firemode':
      return 'ui.fireMode';
    case 'launcher':
      return 'ui.launcher';
    case 'emp':
      return 'ui.emp';
    case 'pause':
      return 'ui.pause';
    default:
      return 'ui.controls';
  }
};

const hudRebindHtml = (): string => {
  const rows = REBINDABLE_ACTIONS.map((action): string => {
    const code = primaryCodeForAction(action) ?? '—';
    const label = translate(actionLabelKey(action));
    return `<div class="rebind-row"><dt data-i18n="${actionLabelKey(action)}">${label}</dt><dd><button type="button" class="kbd-bind" data-rebind="${action}" aria-label="${label}"><kbd>${formatKeyCode(code)}</kbd></button></dd></div>`;
  }).join('');
  return `<dl class="keys rebind">${rows}</dl>
<p class="panel-note" data-i18n="ui.rebindHint">${translate('ui.rebindHint')}</p>
<r-button class="btn small" data-act="reset-binds" data-i18n="ui.resetBinds">${translate('ui.resetBinds')}</r-button>`;
};

const hudKeysHtml = (): string => `
<div class="keys-static">
<dl class="keys">
  <div><dt data-i18n="ui.look">${translate('ui.look')}</dt><dd data-i18n="ui.lookMouse">${translate('ui.lookMouse')}</dd></div>
  <div><dt data-i18n="ui.fire">${translate('ui.fire')}</dt><dd data-i18n="ui.fireLmb">${translate('ui.fireLmb')}</dd></div>
  <div><dt data-i18n="ui.aim">${translate('ui.aim')}</dt><dd data-i18n="ui.aimRmb">${translate('ui.aimRmb')}</dd></div>
</dl>
</div>
<h4 data-i18n="ui.rebind">${translate('ui.rebind')}</h4>
${hudRebindHtml()}`,
  hudTouchHelpHtml = (): string => `
<dl class="keys">
  <div><dt data-i18n="ui.move">${translate('ui.move')}</dt><dd data-i18n="ui.touchMoveDd">${translate('ui.touchMoveDd')}</dd></div>
  <div><dt data-i18n="ui.look">${translate('ui.look')}</dt><dd data-i18n="ui.touchLookDd">${translate('ui.touchLookDd')}</dd></div>
  <div><dt data-i18n="ui.fire">${translate('ui.fire')}</dt><dd data-i18n="ui.touchFireDd">${translate('ui.touchFireDd')}</dd></div>
  <div><dt data-i18n="ui.aim">${translate('ui.aim')}</dt><dd data-i18n="ui.touchAimDd">${translate('ui.touchAimDd')}</dd></div>
  <div><dt data-i18n="ui.reload">${translate('ui.reload')}</dt><dd data-i18n="ui.touchReloadDd">${translate('ui.touchReloadDd')}</dd></div>
  <div><dt data-i18n="ui.jump">${translate('ui.jump')}</dt><dd data-i18n="ui.touchJumpDd">${translate('ui.touchJumpDd')}</dd></div>
  <div><dt data-i18n="ui.cutRelay">${translate('ui.cutRelay')}</dt><dd data-i18n="ui.touchCutDd">${translate('ui.touchCutDd')}</dd></div>
  <div><dt data-i18n="ui.sprint">${translate('ui.sprint')}</dt><dd data-i18n="ui.touchSprintDd">${translate('ui.touchSprintDd')}</dd></div>
</dl>`;

export {
  hudSettingsKey,
  hudDefaultSettings,
  hudQualityLevels,
  hudVoiceModes,
  hudLoadSettings,
  hudSaveSettings,
  qualityLabel,
  actionLabelKey,
  hudRebindHtml,
  hudKeysHtml,
  hudTouchHelpHtml,
};
