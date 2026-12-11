# Exhaustive changelogs + no privacy/security material

## Background

Sibling repos (atlas / auth) raised the changelog bar to exhaustive detail and forbade tokens, secrets, and personal data in process notes. Owner asked other projects to match. Cordon already had `changelogs/`; `AGENTS.md` only said “add an entry when done,” without an explicit no-secrets rule.

## Thinking

| Option                                         | Decision     | Why                                 |
| ---------------------------------------------- | ------------ | ----------------------------------- |
| README-only tweak                              | **Rejected** | Agents follow `AGENTS.md`           |
| Strengthen AGENTS + changelogs/README together | **Chosen**   | Align with atlas/auth/bybrowser/arc |
| Backfill every historical entry                | **Deferred** | Forward-looking standard            |

## What we did

- `AGENTS.md` — required exhaustive changelogs; forbid privacy/security material.
- `changelogs/README.md` — exhaustive structure + never-put-secrets subsection.
- This index entry.

## Problems

- None (docs-only).

## Verification

- Docs-only; no build/deploy in this commit.

## Leftovers

- Future work must meet the exhaustive bar; never paste secrets into changelogs.
