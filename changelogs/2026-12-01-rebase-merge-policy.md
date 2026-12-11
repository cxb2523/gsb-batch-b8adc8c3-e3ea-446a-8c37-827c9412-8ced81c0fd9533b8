# 2026-12-01 — Rebase-and-merge only

## Context

History on `main` still had older “Merge pull request …” commits. The preferred land path is GitHub **Rebase and
merge** (linear history), not merge commits or squash. Agent tokens cannot PATCH repository merge-button settings
(API 403), so policy is documented for humans and agents, and open PRs are landed with `gh pr merge --rebase`.

## Thinking and evaluation

| Option                                   | Verdict  | Why                                           |
| ---------------------------------------- | -------- | --------------------------------------------- |
| Rebase and merge only                    | Chosen   | Linear history; matches owner request         |
| Keep merge commits                       | Rejected | Creates noisy merge bubbles on main           |
| Squash and merge                         | Rejected | Collapses intentional multi-commit PR history |
| PATCH `allow_merge_commit=false` via API | Rejected | Integration token returns 403 on repo update  |

## Approach

- `AGENTS.md` Commits: land with Rebase and merge (`gh pr merge --rebase`); update branches with `git rebase
  origin/main` (not merge).
- Operator still needs GitHub Settings → Pull Requests: only “Allow rebase merging” enabled (merge + squash off).

## Problems and fixes

- `gh api -X PATCH repos/...` → 403 Resource not accessible by integration; documented operator step instead.
- After README i18n landed on main, `cursor/ci-parallel-dc38` conflicted on `changelogs/README.md`; resolved by keeping
  both index rows and continuing the rebase.

## Verification

- PR #38 landed as a single-parent commit on `main` (rebase merge), not a merge commit.
- Not verified: repo UI toggles flipped by a human yet.

## Leftovers

- Human: disable merge commits and squash on cordon (and sibling chaxus repos) in GitHub Settings.
- Apply the same AGENTS wording on atlas / bybrowser / arc / auth.
