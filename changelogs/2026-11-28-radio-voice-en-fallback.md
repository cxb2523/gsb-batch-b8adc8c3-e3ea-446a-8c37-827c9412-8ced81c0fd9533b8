# Radio TTS falls back to English

## Context

Cordon radio lines use the browser SpeechSynthesis API with a per-locale voice tag (`fa-IR`, `ja-JP`, …). Many machines ship only a few voice packs; Persian and some others often have none. The previous picker returned `null` and left `utterance.lang` on the missing locale, so the engine either stayed silent or mangled the line with a random default voice.

## Thinking and evaluation

Options: (1) keep localized text and hope the engine muddles through; (2) fall back to any available voice; (3) fall back specifically to English voice **and** English copy, while subtitles stay in the UI locale. (3) matches “兜底英文”: audible English, readable localized captions.

## Approach

- `src/i18n/voice.ts`: preferred locale → English (`en-US` / `en*`); never a third language. Optional `fallbackText` replaces the spoken string when the preferred pack is missing.
- HUD `radio()` / `RadioLine` / `RadioLine` event carry `fallbackText`.
- Mission and chatter call sites pass English via `translateFor('en', …)` / `hudRadioCopy`.

## Verification

- `pnpm exec vitest run src/i18n/voice.test.ts`
- `pnpm typecheck` (expected after wiring)

## Leftovers

Browser still needs at least one English voice pack installed; if even that is missing, TTS stays silent as before.
