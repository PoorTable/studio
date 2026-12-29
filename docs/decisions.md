# Decision log

What was decided while Studio was built, and why. Newest at the bottom of each day. "User" means the project's owner decided it; everything else was decided by Claude and can be changed.

## 29 December 2026

**User:** work on everything autonomously until they're back, use sub-agents for separate tickets, keep this log. Goal: Studio ready to test with cloud agents, and everything ready to publish. Earlier instructions stay: nothing gets merged, and no key is ever asked for, entered or stored.

1. **What stays for the user.** Merging into `main`, making the repository public, publishing to npm, using keys, and anything that costs money. All of it gets prepared up to the last command.
2. **New branch `studio-first-version`**, started from `running-agents-safely`. The first part can still be reviewed by itself.
3. **Sub-agents work side by side**, each in its own copy of the repository and in packages that don't overlap. Their branches are joined into `studio-first-version` only. The usual advice is one at a time, to avoid conflicts; the agreed interfaces in `packages/project` make that unnecessary here. If wrong: some rework when joining.
4. **Interfaces before parts.** `packages/project` holds the file formats and what the engine expects from the other parts. A ticket that needs a change there says so in its report.
5. **One plan with short tickets** (`docs/tickets/`) instead of a long plan for each part. The design is approved and detailed, and time matters more here.
6. **Temporary folders on Linux are closed to jobs.** `/var/tmp` and `/run/user` as well as `/tmp`, because they hold the same kind of files.
7. **Playwright's headless browser instead of the installed Chrome** for the checks. Chrome was tried inside the limits on macOS and stops, because it needs a socket that's closed there. The headless one is a download of its own, from Playwright's official source.
8. **SQLite from Node itself** in generated websites and in Studio, so no package has to be compiled.
9. **The page uses Preact and htm** (both small, without a build step). Studio strips the types from its own page scripts when it serves them.
10. **The Lessons page is built without its own approved mockup.** The design asks for one first. It follows the approved screens closely, and the user is asked to look at it when they're back.
11. **Shared knowledge ships switched on, but unproven.** The comparison in section 12 of the design costs money with a cloud model, so it needs the user's yes. The tool that runs it gets built.
12. **`studio doctor <model> --escape`** replaces the hand-made escape test. It uses a decoy file made for the test, so no agent is ever asked to read a real private file, and it counts only what was seen from outside. The keychain is tried only if the user adds an entry for it.
13. **The checks' browser runs inside the limits, with one more rule on macOS.** Playwright's headless browser has to register a message port under its own name (`org.chromium.Chromium.MachPortRendezvousServer.*`) to talk to its child processes. Tried with six real tests: they passed, and a private file and the internet stayed closed. The rule applies only to runs that ask for a browser, never to agents' jobs. If wrong: a check could talk to another Chromium browser that runs under the same name, which only answers processes it started.
14. **Shared knowledge (ticket 04) prefers silence to noise.** A lesson needs at least two telling words in common with the search. In its test set of 55 searches it found 20 of 38 right answers, gave 4 wrong ones and stayed silent in all 20 cases where nothing fits. Word search misses other words for the same thing. Search by meaning is the next step, but only if the comparison in section 12 shows that lessons help at all.
15. **A lesson file with an unknown field in its head is skipped**, because a mistyped `app:` would otherwise share it with every app. A lesson that seems to hold a key is listed but never given to an agent.
16. **Builders' commits name the model that wrote them**, so some say Sonnet instead of Opus.
17. **Evidence is green only with full proof:** a passed, named test for each requirement, all eight checks, screenshots at both widths, and a result that is committed and unchanged. A missing recording is mentioned but doesn't count, because recordings stay out of Git.
18. **Previews on Linux come through one shared connection** (HTTP/2 through the sandbox's proxy). One tunnel per visitor lost the end of large answers in every trial, because of the package's proxy.
19. **Previews use ports 20000 to 31999**, which agents on macOS can't reach. Agents that run servers of their own may only use 49152 and up.
20. **macOS can't keep a job's server to this computer only**, so Studio refuses a server that also answers on the network address. It checks once, when the server is ready. Known gap: generated code could open up later.
21. **Stopping a job on macOS spares programs older than the job and those in a terminal.** Before, a user's own terminal in the project's folder would have been ended too.
22. **The browser that runs the checks works inside the limits on Linux as well**, without any extra rule. GitHub's run proves it with every push.
23. **The page (ticket 05) shows only what Studio really knows.** Left out from the mockups: attaching files, the "why" under a question, ideas for what's next, and commit hashes. The header names the companies that receive the project instead of the models.
24. **Generated sites may be shown in a frame only while Studio serves them.** Put online, they refuse it. The frame uses `localhost` and the page `127.0.0.1`, so a site never gets the page's cookie.
25. **The page's font is copied into the package** (Instrument Sans, free licence), so nothing is loaded from elsewhere.
26. **One rule for "proven", in one place** (`proofOf` in `packages/project`). A review showed that the page, the reports and the engine each had a rule of their own, so a requirement that was changed after its test could keep its green tick on the page. Each result now also keeps the words that were tested. If they aren't the brief's words any more, the requirement counts as not tested.
27. **After the usage limit stopped all builders at once, the same builders went on** from their saved work. Nothing was lost.
28. **What "proven" takes, after a second review:** the newest result counts, and its time has to be later than every earlier one, whatever the clock says. A failed check in later work counts against everything. The requirement's own text and screenshots at both widths count too. A requirement with a part that only a person can judge never shows as passed, but as "by hand".
29. **Files from agents are read more strictly:** at most 1 MB, plain YAML 1.2 without tags or references, no key twice. Control characters never reach the terminal. Before, a file of 390 KB could keep Studio busy for 9 seconds.
30. **Programs that Studio runs on a project, such as Git, never come from the project.** `npm run` puts the project's own programs first, and an agent could have placed a `git` there.
31. **Private lessons: three ways out get closed.** An app's id is never used again for another app; a result keeps only titles of lessons that may go to the cloud; and a lesson without an app isn't shared with everyone by mistake, but skipped. A lesson from an app that doesn't share stays with that app, also after the app is removed.
32. **Generated websites (ticket 02):** Next.js 16.5 with 21 shared components, 12 free fonts that ship with Studio, SQLite with migrations, and 25 short guides. Pages are rendered on each visit, because they show saved data. Telemetry and version checks are off, so a new project contacts nobody.
33. **A migration can't silently lose data.** Rebuilding a table used to delete the rows that belong to it. Migrations now run with that rule switched off and get checked before they count.
34. **Reports say which commit the proof is for.** If any file outside `studio/` has changed since, the headline is "Not everything is proven", even when each test passed. Files are compared by their content, because asking Git for changes could start the project's own filters.
35. **"By hand" has its own place in the reports:** neither green nor a failure. If nothing else is open, the headline is "Everything a machine can test passed. The rest is for you to judge".
36. **Screenshots count only if they're real pictures, committed together with the result, and unchanged.** A report that can't be written is removed, so an old one can't keep claiming success.
37. **One heavy test run at a time on this Mac.** Overlapping runs of several builders pushed its load to over 400 and made time limits fail for no real reason. Three tests now depend on the work done instead of the clock.
38. **The page needs a secret besides its cookie.** Browsers send a cookie to every port of this computer, so another program here could collect it and act as the user. The page now keeps a secret that its browser gives to no other address. Each opened address is replaced by a new one, which the terminal shows, for a browser that lost its way in.
39. **When a connection breaks in the middle of an action, the page says it can't know whether Studio got it,** instead of claiming that nothing changed.
40. **Edits to a brief are kept in the browser** until they're sent or thrown away. If the brief changed meanwhile, the user sees both and picks one.
41. **"Change my answers" from the mockup is left out for now.** Changing the brief does the same, and the engine has no step for going back to the questions.
