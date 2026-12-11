import { en, translate, translateFor, type MessageKey } from '../../../i18n';
import { DEFAULT_LEVEL_ID } from '../../world/levels';

/** Current level (set at startup by createHud): place, radio, etc. */
let currentLevelId = DEFAULT_LEVEL_ID;

export const getCurrentLevelId = (): string => currentLevelId;
export const setCurrentLevelId = (id: string): void => {
  currentLevelId = id;
};

/** The level has a `key.<id>` override when defined; falls back to the base key. */
export const levelKey = (key: MessageKey): MessageKey => {
  const own = `${key}.${currentLevelId}`;
  return Object.hasOwn(en, own) ? (own as MessageKey) : key;
};

const hudCompassPoints = (): string[] => [
    translate('ui.compassN'),
    translate('ui.compassNE'),
    translate('ui.compassE'),
    translate('ui.compassSE'),
    translate('ui.compassS'),
    translate('ui.compassSW'),
    translate('ui.compassW'),
    translate('ui.compassNW'),
  ],
  hudRadioCopy = (
    key: Parameters<typeof translate>[0],
    params?: Parameters<typeof translate>[1],
  ) => ({
    text: translate(key, params),
    fallbackText: translateFor('en', key, params),
  }),
  hudRadioLines = (): {
    intro: ReturnType<typeof hudRadioCopy>;
    contact: ReturnType<typeof hudRadioCopy>;
    cut: [ReturnType<typeof hudRadioCopy>, ReturnType<typeof hudRadioCopy>];
    all: ReturnType<typeof hudRadioCopy>;
    hold: ReturnType<typeof hudRadioCopy>;
    low: ReturnType<typeof hudRadioCopy>;
    done: ReturnType<typeof hudRadioCopy>;
  } => ({
    intro: hudRadioCopy(levelKey('ui.radioIntro')),
    contact: hudRadioCopy('ui.radioContact'),
    cut: [hudRadioCopy(levelKey('ui.radioCut0')), hudRadioCopy(levelKey('ui.radioCut1'))],
    all: hudRadioCopy(levelKey('ui.radioAll')),
    hold: hudRadioCopy(levelKey('ui.radioHold')),
    low: hudRadioCopy('ui.radioLow'),
    done: hudRadioCopy('ui.radioDone'),
  });

export { hudCompassPoints, hudRadioCopy, hudRadioLines };
