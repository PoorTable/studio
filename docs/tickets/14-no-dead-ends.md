# 14 No dead ends, and "done" stays true

From the review of the engine on 29 December 2026. Line numbers are from commit bbf646f.

1. **A stuck part always has a way out** (`next.ts:128`, `actions.ts:17,36`). Every stuck part offers "Leave this out", which takes its criteria out of the brief and goes on with the rest. Parts that need it are named before the user agrees. While a part is stuck, the brief can be changed.
2. **A criterion that already works can't fail first.** If that is the only problem after the tries, offer "It works already". Studio then runs all checks and records that the test was never seen failing. The page, the report and `studio check` show this as a state of its own: not a failure, but not plain green either. One rule for it, next to `proofOf`.
3. **Removing one criterion also removes its test.** In `saveBrief`, Studio itself cuts out the tests titled with the removed ID, as it does for whole requirements. If they can't be cut out cleanly, the requirement gets new tests.
4. **"Done" is only shown for the code that was checked** (`next.ts:64`). When Studio opens and when an app is viewed, compare the last checked commit with HEAD and the files. If they differ, show "Changed since it was checked", with a button that checks it.
5. **A cost limit works or says that it doesn't** (`next.ts:116`). When a limit is set and a finished job reported no cost, pause once and say that the limit can't work with this model. The user can go on without it. A local model costs nothing, so there's no pause.
6. **The user knows what gets tested.** Above the button that approves the brief: only the numbered points get built and tested.
7. Small ones: a part that only a person can judge "is built", not "works" (`conversation.ts:23`). The page and the engine allow the same number of tries (`page/browser/models.ts:228`, `actions.ts:66`). In a "local only" app, say on the page that building still gets packages from npm.
