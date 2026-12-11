# Align Cordon i18n with ran.chaxus.com (eight locales + shared cookie)

## Context

Atlas and Cordon needed the same multilingual set as [ran.chaxus.com](https://ran.chaxus.com/) so a language choice can travel across `*.chaxus.com`.

## Thinking and evaluation

localStorage alone is per-origin, so `cordon-locale` could never sync with atlas or ran. Ran docs already use BCP-47 tags (`zh-CN`, `en`, …) and URL dirs (`cn`, `ja`, …); the ranuts default storage key is `ran-locale`. Cookie on `.chaxus.com` is the piece that actually interconnects subdomains.

## Approach

- Locale registry: eight codes matching ran (`en`, `zh-CN`, `ja`, `es`, `pt`, `ko`, `de`, `fa`)
- Persist key `ran-locale` (migrates legacy `cordon-locale`); also write a `.chaxus.com` cookie
- Full 信达雅 UI catalogs per locale under `src/i18n/locales/`
- Settings language control is a native `<select>` of native labels

## Verification

- `pnpm exec vitest run src/i18n/messages.test.ts src/engine/guards.test.ts`

## Docs

- `AGENTS.md` — Locales section (registry, cookie, how to add a language)
- `README.md` — Languages blurb + `?lang=` debug note

## Leftovers

- Ran docs site still resolves language from the URL path; it does not yet read the shared cookie on first paint (atlas/cordon do).
