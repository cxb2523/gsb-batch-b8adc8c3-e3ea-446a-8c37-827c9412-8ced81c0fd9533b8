import type { MatchOverlay } from '../ui/match-overlay.ts';

/** How long a renderer gets to become able to draw before we stop waiting.
 * Observed on production: `app.init()` can simply never settle when the
 * browser has no context left to give, so neither a rejection nor the
 * frames-presented watchdog (which is only armed once a match starts) ever
 * fires, and the player sits in front of a permanently black page. Eight
 * seconds is far longer than a cold init on a slow phone. */
export const RENDERER_INIT_TIMEOUT_MS = 8000;

/** The renderer events both Match and NetMatch accept. */
export interface RendererFailureEvents {
  onContextLost: () => void;
  onContextRestored: () => void;
  onRenderStalled: () => void;
}

export interface RendererFailureHandling {
  events: RendererFailureEvents;
  /** Resolves true once the renderer is ready, false (after showing the
   * Reload overlay) if init rejected or never settled. */
  initWithTimeout(init: Promise<void>, where: string): Promise<boolean>;
}

/** One shared context-lost overlay for the online (NetMatch) and local
 * (Match) wiring: both fire the exact same onContextLost/onContextRestored
 * events for the exact same reason. */
export function createRendererFailureHandling(matchOverlay: MatchOverlay): RendererFailureHandling {
  // WebGL context loss (2026-09-14): a lost context is a normal browser
  // event (GPU switch, phone backgrounding the tab, driver reset, a
  // second live context competing for GPU memory), not a crash -- but
  // left unhandled it used to turn the whole canvas into a permanently
  // black rectangle with no explanation and no way out. Reload is the
  // honest primary action -- see Renderer.onContextRestored's doc comment
  // for what recovery is and is not attempted automatically.
  function showContextLostOverlay(): void {
    matchOverlay.show({
      // Deliberately no eyebrow label. An uppercase micro-caps line above a heading is
      // exactly the generic-template look this project's design language
      // rules out, and this is the first and only caller that would use one.
      // The heading carries the message on its own.
      title: 'The game stopped drawing',
      message:
        "Your browser dropped this tab's graphics, usually because memory ran " +
        'short or the device switched graphics chips. Reload to carry on.',
      tone: 'danger',
      actions: [{ label: 'Reload', onClick: () => location.reload() }],
    });
  }

  // True only while the context-lost overlay (not some other overlay --
  // elimination, disconnect, etc.) is the thing on screen, so restoration
  // never blindly hides a message it didn't put up itself.
  let contextLostOverlayShowing = false;

  function onRendererContextLost(): void {
    contextLostOverlayShowing = true;
    showContextLostOverlay();
  }

  function onRendererContextRestored(): void {
    if (contextLostOverlayShowing) {
      matchOverlay.hide();
      contextLostOverlayShowing = false;
    }
  }

  // Covers the other half of the same symptom (2026-09-14, see wiki): a
  // renderer that never becomes able to draw at all -- no webglcontextlost
  // event ever fires for onContextLost to catch, because from the
  // renderer's own point of view nothing is wrong. There is no restore
  // counterpart to this one: a renderer that has not drawn a single frame
  // in several seconds is not "lost", it never worked, so Reload is the
  // only honest action either way. Guarded against ever stacking a second
  // overlay on top of an already-shown context-lost one for the same
  // underlying failure.
  function onRendererRenderStalled(): void {
    if (contextLostOverlayShowing) return;
    contextLostOverlayShowing = true;
    showContextLostOverlay();
  }

  // A renderer that never gets off the ground at all: `Renderer.init()`
  // rejects, usually because the browser refused or immediately lost the
  // WebGL context. Before this, the rejection propagated out of the match
  // start and the player was left looking at an empty #canvas-root -- a
  // black screen with no canvas in it, no event to catch and nothing said.
  // Observed on production 2026-09-14. Same overlay, same honest Reload.
  function onRendererInitFailed(where: string, error: unknown): void {
    console.error(`renderer init failed (${where})`, error);
    if (contextLostOverlayShowing) return;
    contextLostOverlayShowing = true;
    showContextLostOverlay();
  }

  async function initWithTimeout(init: Promise<void>, where: string): Promise<boolean> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(
        () => reject(new Error(`renderer init did not settle within ${RENDERER_INIT_TIMEOUT_MS}ms`)),
        RENDERER_INIT_TIMEOUT_MS,
      );
    });
    try {
      await Promise.race([init, timeout]);
      return true;
    } catch (error) {
      onRendererInitFailed(where, error);
      return false;
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  return {
    events: {
      onContextLost: onRendererContextLost,
      onContextRestored: onRendererContextRestored,
      onRenderStalled: onRendererRenderStalled,
    },
    initWithTimeout,
  };
}
