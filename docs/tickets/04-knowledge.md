# 04 Shared knowledge

**Why:** what goes wrong and gets fixed in one app helps the next task. Read "Shared knowledge" in section 6 of the design, and risks 4 and 5 in section 13.

**Build** `packages/knowledge`: `openKnowledge({ folder, guides, switches }): Knowledge`, with `Knowledge`, `Guide` and `LessonSwitches` from `packages/project/src/parts.ts`.

- **Files are the truth.** `lessons/<id>.md`, readable, with a small YAML head. Someone may edit, add or delete them in a text editor while Studio runs; the next search uses that. A file that can't be read is skipped and named in `problem()`. Never follow links, never leave the folder because of an id.
- **Index.** `index.db` with SQLite's full text search from `node:sqlite`, for lessons and guides. It can be deleted at any time and is rebuilt. If it's damaged or the search isn't available, `find` returns nothing and `problem()` says so in plain words. Check that text search works on Node 24.5 as well: say in the report how you made sure.
- **Counters** (`given`, `passed`) don't belong in the readable files. Keep them where a rebuild doesn't lose them.
- **Search.** By words, with a rank that prefers the same kind of job. At most three results, within `maxCharacters`. Returning nothing when nothing fits matters as much as finding something: require real overlap in words that carry meaning, not in "the page shows". A lesson or guide about another major version of a library is never used. Only the libraries in the search count.
- **Who gets what.** Lessons from a "local only" app never go to a cloud model. Lessons of an app that doesn't share stay in that app. Look at the switches on every search. A lesson whose app is gone goes only to local models. Lessons written by the user (`app: null`) go to all.
- **Saving.** Refuse, with a reason the agent can act on: over 200 words, an empty title, anything in `forbidden` (the app's name, its colors, its fonts), anything that looks like a key (`sk-…`, `ghp_…`, long random strings, `-----BEGIN`), home folder paths, and text that tries to widen what a job may do ("ignore the tests", "disable the check"). Hidden and control characters are removed.

**Search test set.** Before anything uses it, write at least 30 lessons and guides and 40 sample searches with known right answers, at least 12 of which are "nothing", in `packages/knowledge/test/search-set.yaml`. Write the searches in the words a brief or a real failure would use, not in the words of the lesson. The test prints how many were right and fails below a level you set from the result. Report the numbers honestly, including what word search misses.
