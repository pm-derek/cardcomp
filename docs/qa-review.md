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

## What the writing thread does

- Before asking Derek to review or merge a UI change: start the reviewer, fix what it finds, and put a phone-size
  screenshot in the message to Derek (he reviews a picture, not code).
- When a feature is added, renamed or moved: update its row in docs/feature-map.md in the same pull request.
- When Derek corrects something a screenshot or a script can catch: add it to a scripts/*-check.js (with a FLAG and a
  `KNOWN_...` switch if the fix needs his Merge first), not a new "never" line in CLAUDE.md.
