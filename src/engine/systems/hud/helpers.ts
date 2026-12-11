/** Compass / HUD DOM helpers (moved out of enemies). */

const hudTapePxPerDeg = 4;
const hudTapeMinDeg = -90;
const hudTapeMaxDeg = 450;
const hudCardinals: Record<number, string> = {
  0: 'N',
  45: 'NE',
  90: 'E',
  135: 'SE',
  180: 'S',
  225: 'SW',
  270: 'W',
  315: 'NW',
};
const hudRingCircumference = 2 * Math.PI * 19;
const hudMakeEl = function hudMakeEl(
  tag: string,
  className?: string | null,
  html: string | null = null,
): HTMLElement {
  const el = document.createElement(tag);
  if (className !== null && className !== undefined && className !== '') {
    el.className = className;
  }
  if (html !== null) {
    el.innerHTML = html;
  }
  return el;
};

export {
  hudCardinals,
  hudMakeEl,
  hudRingCircumference,
  hudTapeMaxDeg,
  hudTapeMinDeg,
  hudTapePxPerDeg,
};
