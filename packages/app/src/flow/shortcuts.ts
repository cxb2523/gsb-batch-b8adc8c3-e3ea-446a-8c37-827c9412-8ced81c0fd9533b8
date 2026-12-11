import { shouldIgnoreKeydown } from '@bash-fighter/input';
import type { MoveReferencePanel } from '../ui/move-reference-panel.ts';
import type { SettingsPanel } from '../ui/settings-panel.ts';
import type { MatchSession } from './match-session.ts';

/** True when a keystroke belongs to whatever the player is typing into, so
 * no global shortcut may act on it.
 *
 * From real player feedback, 2026-09-14: "Writing on the feedback form
 * still toggles the (C)ontrol window". Typing "camera" into the feedback
 * box opened the Controls panel on the c, and an m opened the move
 * reference -- while the player was in the middle of telling us what was
 * wrong with the game. The fighter's own inputs already knew to stand
 * aside for text entry (`shouldIgnoreKeydown`); these window-level
 * shortcuts did not. */
function isTypingKeystroke(e: KeyboardEvent): boolean {
  return shouldIgnoreKeydown(e.target, e.code);
}

/** Window-level shortcuts: C (Controls), M (move reference), and the
 * developer keys F3 (debug overlay), TAB (cycle survivors) and O (overview)
 * while spectating a local match. */
export function installShortcuts(
  session: MatchSession,
  settingsPanel: SettingsPanel,
  movesPanel: MoveReferencePanel,
): void {
  window.addEventListener('keydown', (e) => {
    if (isTypingKeystroke(e)) return;
    if (e.key === 'c' || e.key === 'C') {
      if (settingsPanel.isOpen) settingsPanel.hide();
      else settingsPanel.show(session.isLocalMatchRunning());
    }
  });

  window.addEventListener('keydown', (e) => {
    if (isTypingKeystroke(e)) return;
    if (e.key === 'm' || e.key === 'M') {
      if (movesPanel.isOpen) movesPanel.hide();
      else movesPanel.show(undefined, session.isLocalMatchRunning());
    }
  });

  window.addEventListener('keydown', (e) => {
    if (isTypingKeystroke(e)) return;
    const spectator = session.spectator;
    if (e.code === 'F3') {
      e.preventDefault();
      session.match?.toggleDebug();
      session.netMatch?.toggleDebug();
    } else if (e.code === 'Tab' && spectator?.isActive) {
      e.preventDefault();
      spectator.cycleNext();
    } else if (e.code === 'KeyO' && spectator?.isActive) {
      e.preventDefault();
      spectator.toggleOverview();
    }
  });
}
