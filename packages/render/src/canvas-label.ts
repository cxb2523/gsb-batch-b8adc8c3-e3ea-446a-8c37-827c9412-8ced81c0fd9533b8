// A canvas is opaque to screen readers. A role and a short label at least
// announce the game area and point at where the controls are written down.
export const CANVAS_LABEL = 'Bash Fighter arena. Controls are listed in Settings.';

export function labelCanvas(canvas: Pick<Element, 'setAttribute'>): void {
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', CANVAS_LABEL);
}
