# ADR 0006: Two repositories: the app, and the server with the shared packages

- Status: accepted
- Date: 2026-12-10
- Supersedes: ADR 0003

## Context

ADR 0003 put the app, the server and their shared code in one repository with npm workspaces.
It worked, but the product owner wants each side to stand on its own: the app as a plain Expo
project that anyone can clone and run, and the server as a service with its own history, issues
and checks. The shared code (`@ticketsplit/split-core`, `@ticketsplit/contract`) still has to be
one copy: a drift there is money (ADR 0003) or a broken request.

## Decision

1. **Two repositories.**
   - [`ticketsplit`](https://github.com/germanbustamante/ticketsplit): the Expo app (iOS, Android
     and the guest web page) at the root, the product docs (market research, roadmap, ADRs that
     concern the whole product) and the **TicketSplit** board.
   - [`ticketsplit-server`](https://github.com/germanbustamante/ticketsplit-server): the NestJS
     server and the shared packages, in npm workspaces (`server`, `packages/*`), with the server's
     own ADRs and the `TSB-1` epic.
   - Both keep their history: each was cut from the monorepo with `git filter-repo`.
2. **The shared packages live with the server**, because the server owns the contract: a new
   request or event is written next to the code that serves it (`TSB-4` adds its events there), and
   the app takes it when it is released. `split-core` goes with them so the server recomputes with
   the code it tests.
3. **Released as versioned tarballs on GitHub Releases.** Pushing a tag `contract-vX.Y.Z` or
   `split-core-vX.Y.Z` runs the server repository's release workflow: it checks that the tag
   matches the package's version, runs the package's tests, builds it and attaches the
   `npm pack` tarball to a release. The app depends on the tarball's URL; `package-lock.json`
   records its integrity hash, so an install can never take different bytes.
4. **Packages ship compiled.** `dist/` holds ES modules and declaration files, and `exports`
   points every consumer there. Metro, Jest and `tsc` in the app read them like any library; the
   source condition of ADR 0003 only made sense inside one workspace.
   - *Amended 2026-12-10 (`TSB-9`):* they shipped CommonJS until `contract` 2.0.0 and
     `split-core` 2.0.0. A CommonJS `contract` `require`d zod while its consumers imported it, so
     each consumer loaded both of zod's builds: about 540 KB more in the guest web page, before
     compression. Both consumers (Metro and the ESM server) take ES modules; Jest in the app
     transforms them like the rest of `node_modules` it compiles.
5. Each repository has its own CI, ruleset and Dependabot. Tickets keep their prefixes: `TSA-N`
   issues live in `ticketsplit`, `TSB-N` issues in `ticketsplit-server`; one board shows both.

## Consequences

- A contract change is two pull requests: release it from `ticketsplit-server`, then bump the URL
  in the app. That is the price of the split, and it is also the review point where an app change
  meets an API change.
- Editing `split-core` no longer reloads the app; it is a release like any other dependency.
- Dependabot does not follow tarball URLs: the packages are bumped by hand, with the ticket that
  needs the new version.
- Rejected: **GitHub Packages** (its npm registry asks for a token even to install a public
  package, on every clone, CI run and EAS build); **the public npm registry** (publishing under the
  owner's account is a step this project does not need); **git dependencies** (npm cannot install
  a package from a subdirectory, so it would mean one repository per package); **a third
  repository for the packages** (one more place to change for every contract change, with a single
  producer).
