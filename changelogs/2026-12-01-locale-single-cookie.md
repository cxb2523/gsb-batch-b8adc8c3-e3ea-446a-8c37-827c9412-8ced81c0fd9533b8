# 2026-12-01 — Fix duplicate host-only and `.chaxus.com` `ran-locale` cookies

## Context

Users reported that opening `https://cordon.chaxus.com/` sometimes rendered in Chinese and sometimes in English. Inspecting `src/i18n/locale.ts` revealed that `writeLocaleCookie` always wrote a host-only `ran-locale` cookie **and** then wrote a second `Domain=.chaxus.com` `ran-locale` cookie whenever `location.hostname.endsWith('chaxus.com')`. When another `*.chaxus.com` site updated the `.chaxus.com` cookie, the stale host-only cookie on `cordon.chaxus.com` remained, leaving two `ran-locale` entries in `document.cookie` so `readCookie` picked whichever came first.

## Thinking and evaluation

| Option                                                                                                                                                                            | Decision     | Reason                                                                                                                                                                                                         |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| On `chaxus.com` / `*.chaxus.com`, expire any legacy host-only cookie (`Max-Age=0`) and write only the `Domain=.chaxus.com` cookie; keep host-only for `localhost` / preview hosts | **Chosen**   | Guarantees a single authoritative `ran-locale` cookie across all `*.chaxus.com` sites, automatically cleans up stale host-only cookies for existing visitors, and keeps local dev/preview persistence working. |
| Drop cross-site `.chaxus.com` cookie sharing entirely                                                                                                                             | **Rejected** | Breaks the intentional shared `ran-locale` sync with `chaxus.com` and `ran.chaxus.com` documented in `AGENTS.md`.                                                                                              |

## Approach

- **`src/i18n/locale.ts`**: Updated `writeLocaleCookie` to check `location.hostname === 'chaxus.com' || location.hostname.endsWith('.chaxus.com')`. On shared `chaxus.com` hosts, it clears any legacy host-only `ran-locale` cookie (`Max-Age=0`) and writes only the `Domain=.chaxus.com` cookie. On `localhost` and preview domains, it writes a single host-only cookie.
- **`src/i18n/locale.test.ts`**: Added unit tests verifying cookie scoping on both `cordon.chaxus.com` (`https:`) and `localhost` (`http:`).

## Problems and fixes

- None.

## Verification

- `pnpm fmt` / `pnpm fmt:check`: passed.
- `pnpm typecheck`: passed (0 errors).
- `pnpm lint`: passed (0 warnings, 0 errors).
- `pnpm build`: passed (zero circular chunk warnings).
- `pnpm test`: 98/98 test files, 564/564 tests passed (including 2 new tests in `src/i18n/locale.test.ts`).

## Leftovers

- Deploy `main` via `pnpm deploy` (or `deploy-pages`) so existing visitors' stale host-only cookie is cleared on next load.
