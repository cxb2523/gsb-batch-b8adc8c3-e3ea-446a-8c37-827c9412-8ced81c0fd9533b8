// In-game move reference (repo issue #5): nobody was told how to fight.
// Openable from the start/character-select screen and, without ending
// the match, from inside one. Descriptions come from
// move-reference-data.ts, derived from the roster's own frame numbers --
// see that file for why.
import { ALL_CHARACTERS } from '@bash-fighter/content';
import { DEFAULT_P1_BINDING, loadPersistedBindings } from '@bash-fighter/input';
import { moveReferenceFor } from '../move-reference-data.ts';
import { codeLabel } from './settings-panel.ts';

export class MoveReferencePanel {
  readonly root: HTMLDivElement;
  private readonly titleEl: HTMLDivElement;
  private readonly tabsEl: HTMLDivElement;
  private readonly listEl: HTMLDivElement;
  private selectedIndex = 0;

  constructor(parent: HTMLElement) {
    this.root = document.createElement('div');
    this.root.id = 'move-reference-panel';
    this.root.className = 'move-reference-panel hidden';
    this.root.innerHTML = `
      <div class="move-reference-inner">
        <div class="move-reference-header">
          <div class="move-reference-title">Move reference</div>
          <button type="button" class="move-reference-close" aria-label="Close">Close</button>
        </div>
        <div class="local-match-running-warning hidden" role="status">Match continues while this is open.</div>
        <div class="move-reference-tabs"></div>
        <div class="move-reference-list"></div>
      </div>
    `;
    this.titleEl = this.root.querySelector('.move-reference-title') as HTMLDivElement;
    this.tabsEl = this.root.querySelector('.move-reference-tabs') as HTMLDivElement;
    this.listEl = this.root.querySelector('.move-reference-list') as HTMLDivElement;
    (this.root.querySelector('.move-reference-close') as HTMLButtonElement).addEventListener('click', () =>
      this.hide(),
    );
    this.root.addEventListener('click', (e) => {
      if (e.target === this.root) this.hide();
    });
    ALL_CHARACTERS.forEach((entry, i) => {
      const tab = document.createElement('button');
      tab.type = 'button';
      tab.className = 'move-reference-tab';
      tab.textContent = entry.character.name;
      tab.addEventListener('click', () => this.select(i));
      this.tabsEl.appendChild(tab);
    });
    parent.appendChild(this.root);
  }

  /** Open focused on a specific character -- used from character select,
   * where the player already has one highlighted and the panel should
   * answer "what does *this* one do" without extra clicks. */
  private readonly dismissHandler = (e: KeyboardEvent) => {
    if (e.code !== 'Escape') return;
    e.preventDefault();
    this.hide();
  };

  show(characterId?: string, localMatchActive = false): void {
    const warningEl = this.root.querySelector('.local-match-running-warning') as HTMLDivElement;
    warningEl.classList.toggle('hidden', !localMatchActive);
    const idx = characterId ? ALL_CHARACTERS.findIndex((c) => c.id === characterId) : -1;
    this.select(idx >= 0 ? idx : this.selectedIndex);
    this.root.classList.remove('hidden');
    window.addEventListener('keydown', this.dismissHandler);
  }

  hide(): void {
    this.root.classList.add('hidden');
    window.removeEventListener('keydown', this.dismissHandler);
  }

  get isOpen(): boolean {
    return !this.root.classList.contains('hidden');
  }

  private select(index: number): void {
    this.selectedIndex = index;
    const entry = ALL_CHARACTERS[index];
    if (!entry) return;
    this.titleEl.textContent = `Move reference — ${entry.character.name}`;
    Array.from(this.tabsEl.children).forEach((el, i) => el.classList.toggle('active', i === index));
    const moves = moveReferenceFor(entry.character);
    this.listEl.innerHTML = '';
    for (const move of moves) {
      const row = document.createElement('div');
      row.className = 'move-reference-row';
      row.innerHTML = `
        <div class="move-reference-name">${move.name}</div>
        <div class="move-reference-input">${move.input}</div>
        <div class="move-reference-desc">${move.description}</div>
      `;
      this.listEl.appendChild(row);
    }
    // Shield is a held button, not a move, but it is the one defensive action a player can
    // do in the reference; the text is true to the sim (grounded hold, damage to shield
    // health, break stun). The input shows the player's own binding, like the settings panel.
    // All interpolated values are controlled: move names come from repo content data and the
    // key label from a validated binding (a KeyboardEvent.code or the shipped default).
    const shieldCode = loadPersistedBindings()?.p1.shield ?? DEFAULT_P1_BINDING.shield;
    const shieldRow = document.createElement('div');
    shieldRow.className = 'move-reference-row move-reference-shield';
    shieldRow.innerHTML = `
      <div class="move-reference-name">Shield</div>
      <div class="move-reference-input">${codeLabel(shieldCode)}</div>
      <div class="move-reference-desc">Hold on the ground to block incoming hits; a blocked hit drains shield instead of health, and a broken shield leaves you stunned.</div>
    `;
    this.listEl.appendChild(shieldRow);
  }
}
