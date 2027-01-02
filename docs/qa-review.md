# QA review before Derek sees a pull request

Derek, 2026-12-17: "agents that are responsible for queuing the experience so that surprises are prevented."
Every CardComp pull request that changes what Derek sees (index.html, phone/bridge.js, recog/auto-ui.js, the
extension's pages or anything they draw) gets this review before it is shown to him or merged.

## Who does it

A separate reviewer, not the thread that wrote the change: the thread starts a fresh agent with only the pull request
number, this file and docs/feature-map.md. The reviewer did not write the code, so it looks at the result the way Derek
will, without the writer's assumptions.

## Steps for the reviewer

1. Check out main, run `QA_OUT=/tmp/qa-main node scripts/qa-shots.js`. Check out the pull request's branch, run
   `QA_OUT=/tmp/qa-pr node scripts/qa-shots.js`. If the change is about a specific card, also run both with
   `QA_CARD="<that search>"`.
2. Look at every pair of screenshots. For each feature-map row the change touches, and every row on the same screen:
   does it still show what the "Must show" column says? Anything that moved, shrank, got cut off ("Shado…"), went
   missing or changed color without the pull request saying so is a finding.
3. Try the change the way Derek uses it: at phone size (250 px small card, 205 px narrow, the 48 px smallest panel,
   docked 380 px) and at desktop size (1280 wide window, 660 side panel). Use the real flows (search, open a card, tap
   a bid, shrink the panel), not just the first screen.
4. Run the checks: `node scripts/rules-check.js`, `node scripts/pricing-check.js` and the browser check for the area
   (phone-check, recog-check, confirm-check...). Any FLAG line is a known gap: say whether this change touches it.
5. Report: copy the pull request's screenshots that matter to the project files under `qa/pr-<number>/` (pictures of
   the app with the public catalog only; never a real lot, a username or anything from cardcomp-data) and post one
   pull request comment listing each finding with its feature-map ID and screenshot name, or "no surprises found".
   The writing thread attaches those screenshots when it asks Derek to review.
6. A finding goes back to the writing thread to fix before Derek is asked. A finding the thread thinks is intended is
   named in the pull request text, so Derek decides with the picture in front of him.

## Repeat rounds: only what changed (Derek's yes, 2027-01-02)

Round 1 is always the full review above. One pull request had three full rounds, about 40 minutes (PR 298), so a later
round checks the fixes, not the whole change again.

1. Every round's comment ends with the commit it reviewed and the folder of its pictures, and keeps the findings numbered.
   The writing thread sends the next round to the **same reviewer** (message the agent, do not start a new one), with the
   new commit. If that agent is gone, a fresh one gets the earlier comments too.
2. Read `git diff <last reviewed commit> <new commit>`. That is the scope. If main was merged in, leave out what came from
   main, unless it touches the same screen.
3. Take all the pictures again (15 seconds) in a new folder and let the computer find what moved:
   `for f in /tmp/qa-r1/*.png; do cmp -s $f /tmp/qa-r2/$(basename $f) || echo $f; done`. The same code gives the same
   pictures to the byte. Look at **every** picture that differs, expected or not. One that is the same needs no second
   look. Keep main's pictures from round 1 unless main was merged in.
4. Try again each finding that was fixed, at the size where it was found, and the flows that use the changed lines. The
   pictures do not cover every screen (extension pages, pre-bid, alerts): open those by hand when the diff touches them.
5. Do not run the area's check again when the pull request's Checks run on the new commit is green: that run has them all.
   Read its result. Still running: say so, and the writing thread waits for it before merging. Red: that is a finding.
6. Report the earlier findings as fixed or not fixed, then anything new.

**Go back to a full round** when the fix is more than a fix: a new feature or screen, a change to layout code shared by
several screens, anything in bids, prices, safety rules, the log's format or what is sent to TCGplayer or Whatnot, or when
the reviewer cannot tell what the change reaches. When in doubt, full round. The separate agent that tries to prove a bid
or price change wrong is not shortened by this.

## What the writing thread does

- Before asking Derek to review or merge a UI change: start the reviewer, fix what it finds, and put a phone-size
  screenshot in the message to Derek (he reviews a picture, not code).
- When a feature is added, renamed or moved: update its row in docs/feature-map.md in the same pull request.
- When Derek corrects something a screenshot or a script can catch: add it to a scripts/*-check.js (with a FLAG and a
  `KNOWN_...` switch if the fix needs his Merge first), not a new "never" line in CLAUDE.md.
