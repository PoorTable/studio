# 03 Engine

**Why:** the process, the rules and the proof belong to Studio, not to the agent. Read sections 4, 5, 6, 8 and 11 of the design closely.

**Build** `packages/engine`: `openStudio(options): Promise<Studio>` with `Studio` from `packages/project/src/studio.ts`. Everything it needs comes in through the options, so tests can replace it:

```ts
interface Options {
  home: string                     // ~/.studio
  projects: string                 // where new apps go, ~/Studio by default
  blueprint: Blueprint
  knowledge: Knowledge
  /** Like runJob and launchFor from @studio/agents, behind one function. */
  agent(choice: ModelChoice, job: { workingCopy: string; prompt: string; timeLimitMs: number; signal: AbortSignal }): Promise<JobResult>
  models(): Promise<ModelInfo[]>
  isCloud(choice: ModelChoice): boolean
  /** How much text the model takes, in tokens. Null when unknown. */
  contextOf(choice: ModelChoice): Promise<number | null>
  now?(): Date
}
```

- **Journal.** `.studio/journal.jsonl` in each app, one event per line, written before anything relies on it. `AppState` is always worked out from it, so there is one truth. A torn last line is dropped. After a stop at any point, `openStudio` goes on from the last finished step and loses no accepted work. A list of apps in `home` points to their folders.
- **Working copies.** Each job gets a fresh one, made from the last accepted commit: Git clone or worktree without a way back into the project's `.git`, plus the installed packages (`fs.cp` with `COPYFILE_FICLONE`, which is instant on macOS). Studio reads the result out by looking at which files changed, refuses links and anything outside, and applies it to another copy, which no agent can reach, for the checks. Only then does it commit to the project. Never use hooks, filters, attributes or settings that an agent could have left: run Git with a clean configuration.
- **Writing jobs** (questions, brief, look, plan, tests, lesson, dispute). The packet says which file to write and its exact form, with a short example. Studio reads it with `parseAs` and returns the problems, up to three times. A questions job writes `question.yaml`; at most 12 questions; a skipped one becomes an assumption.
- **Brief** and **look** wait for the user. The user can edit the brief. A comment on the look starts another look job with the comment. The blueprint judges each direction (`lookProblems`) before the user sees it.
- **Plan job** writes `architecture.yaml` and `plan.yaml`. Studio checks that every browser criterion is covered once, modules exist, and tasks are small.
- **Each task**, as in "One task, start to finish": tests job, `confirmFailing`, build job, checks, up to `limits.attempts` attempts with the exact failures, then the next model of the stage, then ask the user with one specific question and go on with tasks that don't depend on it. Failures repeat word for word in the next packet. The builder can write `studio-dispute.md` if it believes a test is wrong; a fresh job compares the test with the brief, and if that doesn't settle it, the user does.
- **Evidence.** After a pass, write `studio/evidence/<task>/result.json` with `TaskEvidence` and commit it with the work. The commit names the task and its criteria.
- **Lessons** as in "Shared knowledge": only from a task that failed and then passed with a change in between.
- **Packets.** At most a quarter of the model's context, and never above a sensible fixed size. Requirement, public files of related modules, components and token names, files it may change, checks, then hints, clearly marked as hints. Text from the user or an agent is marked as content, not as instructions.
- **Models.** `localOnly` is checked right before every single job, also for fallbacks. A crash, a missing sign-in or a provider that's down moves on or pauses as in section 11. Cost and time limits pause with finished work saved.
- **Change requests** (`do: 'change'`) on a finished app run questions, brief additions, plan and tasks for just that feature. The look is asked about again only if the plan needs something new.
- **Preview** through `blueprint.serve(..., 'dev')`, restarted when work is accepted, with nothing shown rather than something broken.
- One app works at a time; others wait their turn. Everything is cancellable within seconds.

**Tests** use a scripted agent, a fake blueprint and fake checks: the whole way from idea to done; each kind of retry, switch and question; bad files from the agent; a stop after every single event followed by a new start (loop over the journal); local-only with a failing local model never calls a cloud one; limits; pause and continue; a change request; an agent that leaves links, a `.git` folder, hooks or `.gitattributes`.
