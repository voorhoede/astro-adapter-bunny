---
status: accepted; open (switching measured from one edge location only)
date: 2026-11-23, rewritten 2026-11-24, 2026-11-25 and 2026-11-27
---

# A storage zone, script and pull zone per build, and branch pull zones that move

## Context and problem statement

The adapter only builds. Developers need a way to publish a build, give every pull request its own preview, roll back, and remove what a closed pull request left behind, from GitHub Actions. bunny.net's dashboard shows every zone and script on its own, so a site with previews per pull request is hard to manage by hand.

Every build should have a URL that never changes and always answers that build, so a release can be checked before the visitors of its branch reach it. A rebuild of the same commit, such as for changed content, is a build of its own: content taken offline has to go offline, and a rollback has to be able to go back to the content before it.

Every release should be isolated in its own storage zone: a fault in cleaning up one release cannot reach another, each release has its own storage password, and bunny.net reports storage and traffic per zone, so each release can be observed on its own.

A pull zone names a storage zone as its origin and a script as its middleware, so it can only be made once both exist. The storage zone and the script do not refer to each other. A custom hostname belongs to one pull zone. A storage zone's tier and main region cannot be changed once it exists, and a replication region cannot be removed once it is added.

Measured on bunny.net on 2026-11-20:

- A new storage zone on the Edge tier in DE accepted its first upload after 2.4 to 4.8 s without replication regions (four zones), and after 1.3 to 3.7 s with SE, ES and CZ (two zones). A new pull zone on it served a file after 4.8 to 5.2 s.
- 30 files (116 KB) took 10 to 15 s to upload to a new zone, eight at a time.
- A pull zone whose origin is another pull zone passed 54 of the test app's 58 checks, against 58 directly. `Astro.clientAddress` named an edge server instead of the visitor, and a POST over http answered 403.

Measured on bunny.net on 2026-11-23, with every request reaching edge servers in DE:

- `POST /pullzone/{id}` with a new `StorageZoneId` and `MiddlewareScriptId` answered 204 but kept the old storage zone, while the script changed. With `OriginType: 2` in the same body, both were stored.
- Without a purge, the edge did not follow the change predictably: once the script changed after 33 s while the storage zone was still the old one after 12 minutes, and once neither changed in 120 s. Requests had unique query strings, so no cached file was involved.
- With `OriginType`, `StorageZoneId` and `MiddlewareScriptId` in one call followed by a purge, seven switches polled from six threads every 100 ms (about 4,500 requests) never answered a script with another release's storage zone. The new pair answered 2 to 7 s after the call, and old and new pairs overlapped across edge servers for at most 0.5 s.
- One middleware script served two pull zones at once, each from its own storage zone, and the script's `LinkedPullZones` listed both.
- After a storage zone was deleted, creating one with the same name was refused with `storagezone.name_taken`, "currently being deleted", for the 10 minutes tried.

Measured on bunny.net on 2026-11-27:

- Publishing an earlier release's script with a changed variable, and no new code, served the new value after a switch to that release.
- On a pull zone created moments before, its edge rules and script answered about 20 seconds after its first stored file.

bunny.net documents 500 pull zones per account by default, raised on request, and no limit on the number of storage zones or Edge Scripts (read on 2026-11-20).

## Considered options

For how a hostname reaches a release:

- **One storage zone per site with a folder per commit, and a pull zone and script per commit and per branch.** A rollback is one publish and the release history stays in bunny.net, but releases share a zone and its password, a fault in cleaning up a pull request's folders can reach production's, and storage and traffic cannot be told apart per release.
- **A front pull zone per branch whose origin is a release's pull zone.** Switching is one origin change and a purge, but every request takes a second hop, and the script loses the visitor's address and protocol unless it trusts headers the front pull zone sets.
- **A storage zone per release, chosen by the script instead of the pull zone.** A rollback stays one publish with full isolation, but the script has to read storage itself with a password per zone, and a static site has no script to choose with.
- **A storage zone and script per release, and only pull zones per branch.** A release has no URL of its own, so it is first checked on its branch's pull zone, after visitors of that branch already reach it.
- **A storage zone, script and pull zone per release, and a pull zone per branch that points at one.** Every release has a URL of its own, at the cost of a pull zone per kept release.

For what names a release:

- **The commit.** Readable, but a rebuild of the same commit writes into the release that is live, and files the new build no longer has stay online.
- **The commit and a counter of its builds.** Readable, but a counter taken from the releases that exist reuses the number of a deleted one, whose name bunny.net refuses for a while.
- **A hash of the workflow run and its attempt.** Never reused and of a fixed length; the commit is not in the name.

For how a project runs it:

- **A command line tool with a command per step.** It runs anywhere, but a project writes its workflow around commands and their flags, and the tool needs its own config for when to deploy and which branches count.
- **A GitHub Action per step.** The workflow decides when each step runs and with which environment; each action does one thing.

For the choices that are not about the build, such as storage region, tier and replication regions:

- **Options of the adapter, written into the build manifest.** One place, but the build then fixes where it goes, and a changed value suggests a change that bunny.net refuses.
- **Inputs of the actions.** Recorded in the workflow, but repeated in every workflow that makes or switches a release.
- **A config file in the project, typed by this package and read by the actions.**

## Decision outcome

**Releases.** A deploy makes a release of a build: a storage zone, a middleware Edge Script and a pull zone of its own, all named `{release}-{site}-{owner}`, where the release part is eight hex characters of a hash of the workflow run's id and attempt. A static site's release has no script. The storage zone and the script are made at the same time, the release's pull zone once both exist. While that pull zone is made, `dist/client` is uploaded to the zone's root and the script gets its code, variables and secrets and is published. A release is not changed after that, except that a rollback may set the current secrets on its script. Its own pull zone points at it for as long as it exists, so its URL never changes; a rule there sets `X-Robots-Tag: noindex` on that hostname only. `.bunny/release.json` at the zone's root names the release and nothing else, and every check reads it.

**Pull zones.** Each branch that deploys has a branch pull zone, which moves to its newest release. Production is the branch pull zone of the production branch, and the site's custom hostnames are added to it once by hand. Two branches whose names differ only in case or punctuation come to the same pull zone name; the branch that has it keeps it, and the other gets a name with a short hash of its own, which it keeps. Switching a pull zone to a release is one call that sets `OriginType`, `StorageZoneId` and `MiddlewareScriptId` together, sent at the same moment as the release's edge rules, then the deletes of rules it no longer has, then a purge, after which the pull zone is checked until it answers with the release. When a call fails or the pull zone does not answer with the release, it is switched back to the release and rules it served and the deploy fails.

**Deploy and roll back.** A deploy makes the release and checks it on its own pull zone. Only then does it switch the branch's pull zone to it, making that pull zone on the branch's first deploy, and check it there. A rollback switches a branch pull zone to an earlier release that still exists, with the edge rules read from that release's own pull zone, and sets the secrets and variables it is given on that release's script first. No file is uploaded and no hostname moves.

**History and clean-up.** GitHub's Deployments are the history: each records the release, its commit and its branch. A clean-up deletes a branch's releases beyond the newest ones it keeps, and can also keep the newest release of each of the newest commits, so rebuilds for content do not push out the code before them. It deletes a release's own pull zone first, and never a release a branch pull zone points at, which it checks right before deleting. A teardown deletes a branch's pull zone, its releases and their deployments. A scheduled clean-up deletes releases no deployment refers to, and the pull zone and releases of a branch that is gone.

**The actions.** Each step is a GitHub Action in this repository: `deploy`, `create-deployment`, `clean-up`, `teardown`, `rollback` and `clean-up-orphans`. A workflow decides when each runs, its GitHub environments and secrets, and how many releases a branch keeps. The actions own everything that needs bunny.net's API or the build output: zones, scripts, settings, rules, purges and checks. A runner in this repository runs an action's bundle from a checkout, also against GitHub itself, so a rollback works while GitHub Actions is down.

**Configuration.** A site describes how its resources are made in `bunny.config.ts`, typed by `defineConfig` from this package: storage region, tier and replication regions, and the pull zone settings it may choose. The actions read it; the build does not. Every new release's zone gets the current settings.

### Consequences

- Good: every release has its own storage zone and password, and its storage and traffic show on their own in bunny.net.
- Good: cleaning up a release deletes its zone and script, and cannot touch a folder of another release.
- Good: a rollback uploads nothing, and the hostname and its certificate never move.
- Good: a rebuild of the same commit is a release of its own, so content taken offline goes offline and a rollback can go back to the content before it.
- Good: every release has a URL that never changes, and is checked there before the visitors of its branch reach it.
- Good: a name is never used twice, so a deploy never asks for a name bunny.net is still deleting.
- Bad: a release's name does not say which commit it is; its deployment does.
- Bad: a switch is correct only with `OriginType` in the call and a purge after it; without either, the edge kept serving the old storage zone for minutes, with or without the new script.
- Bad: variables and secrets belong to a release's script, so a deploy sets them all again, and a rollback brings back the values its release had unless it is given the current ones.
- Bad: a site needs a pull zone per kept release, plus one per branch, against 500 per account by default, and every one of them needs the pull zone settings and the edge rules for redirects and headers.
- Bad: edge rules belong to a pull zone and take a request each, so they cannot switch in the same call as the storage zone. Sent at the same moment, a page of the new release still got the old release's header for about 4 s in one switch of eight.
- Bad: after a switch, a page that is open answers 404 for late assets of its own release, and its server islands and actions run the new release, until the visitor reloads.

### Confirmation

A deploy of the test app makes a release whose own pull zone and branch pull zone both answer with it, the release's pull zone before the branch pull zone switches; a rebuild of the same commit makes a second release; a rollback by release, by commit and to the previous release serves that release's files and rules; a clean-up keeps the releases it should; and a teardown leaves no pull zone, storage zone or script of the branch.
