# Repository rulesets

The branch policy, kept as files so it is reviewed like code. To apply them on a fresh repository:

```bash
gh api -X POST repos/germanbustamante/ticketsplit/rulesets --input .github/rulesets/main-history.json
gh api -X POST repos/germanbustamante/ticketsplit/rulesets --input .github/rulesets/main-pull-requests.json
```

To change one, `PUT repos/germanbustamante/ticketsplit/rulesets/{id}` with the edited file
(`gh api repos/germanbustamante/ticketsplit/rulesets` lists the ids).

- `main-history`: `main` can't be deleted or force-pushed.
- `main-pull-requests`: `main` only moves through a pull request, rebased, with
  `App lint, types and tests`, `Packages types, tests and build` and
  `Server lint, types and tests` green. Approvals are 0 while the team is one person. Nobody bypasses it,
  the owner included.

When the app is about to reach the stores, the release flow of fuelvo-app (`development` →
`release/X.Y.Z` → `main`) is added in its own ticket and ADR.
