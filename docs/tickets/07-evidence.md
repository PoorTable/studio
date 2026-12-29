# 07 Evidence reports

**Why:** every "done" has proof the user can open years later without Studio. Section 10 of the design.

**Build** `packages/evidence`: `writeReports(project: string): Promise<string[]>` reads `studio/brief.yaml`, `studio/plan.yaml` and `studio/evidence/*/result.json` with the formats from `packages/project`, and writes `studio/evidence/index.html` and one page for each task.

- Each page opens from the disk, offline, without a script. Images are next to it and referred to by relative paths. One small stylesheet, in the file. It prints well.
- For each requirement: its words and ID, the tests and their results, screenshots at both widths, the recording if it's there, which model built it, how many attempts, the commit that holds the work, and the lessons and guides that were given.
- Whatever no machine could check is listed as "not tested", as visibly as the rest. Never a green overall sign when something is missing, failed or not tested.
- Everything in these files is untrusted. Escape all of it, refuse paths that leave the evidence folder, and add a Content Security Policy that allows no script.
- The commit comes from Git's log for the task's result file, not from the file itself.

**Tests:** a full example; missing and damaged files; markup in every text field; paths that leave the folder; same input gives the same bytes.

Look at the result in a browser, at 390 and 1280 px, and on paper size.
