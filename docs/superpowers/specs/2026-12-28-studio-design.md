# Studio: design

Date: 2026-12-28
Status: approved on 2026-12-28, together with the screens in `mockups/project/`. Shared knowledge was added and approved on 2026-12-29.
"Studio" is a working name.
Changed on 2026-12-29 by the user: Studio is a standalone app with its own window, not a page in the browser. Tickets 15 and 16 say how. Where this document speaks of a browser tab, a terminal or keys in variables, they decide.

## 1. What it is and why

Studio is an open source app that runs on your own computer. You give it an idea. It asks what it needs to know, fills in the design and branding you don't have, builds the product in small tested steps, and shows proof that each part works.

The AI doing the work is replaceable. Studio owns the process, the rules and the proof. Any coding agent does the individual tasks, on any model: a cloud model such as Claude, ChatGPT or DeepSeek, or one running on your own machine.

**The reason, as I understand it:** people should own the whole process and be able to swap the AI underneath without losing quality or consistency.

**Who it's for:** anyone who wants to go from an idea to a maintainable product on their own machine and can install a command line tool.

## 2. Goals and limits

### Goals

- Go from a one-sentence idea to a tested website, with two approvals along the way.
- Work with any model the user picks, treat cloud and local models alike, and let them mix several in one project.
- Keep every project modular, with one design pattern, one color scheme and one brand, however many features or agents touch it.
- Back every "done" with evidence tied to what the user asked for.
- Let the user add features to a Studio project later, with a different agent if they like.
- Get better with use: what goes wrong and gets fixed in one app helps the next task, in any app and with any model.

### Constraints

- Runs on the user's machine and needs Node, Git and at least one agent. Installed from npm.
- Must be usable on a 16 GB machine.
- Must work without internet once everything is installed, if the model is local.

### Not in the first version

- Mobile apps (step 2) and existing apps that Studio didn't make (step 3).
- Sign-in, payments and outside services inside the generated websites.
- Putting websites online. Studio produces a project that runs and builds locally.
- Accounts, billing, a hosted service, or usage tracking of any kind.
- Importing directly from Figma. Exported images work.
- Using your own documents or past projects as knowledge, and sharing knowledge between people.

### What would make this a failure even if it runs

- It says something is done when it isn't.
- It only works well with one vendor's models.
- The generated project can't be understood or continued without Studio.
- It damages files outside the project.

## 3. Approaches considered

| Approach | Good | Bad |
|---|---|---|
| Instruction pack that any agent loads | Quickest to make | The agent decides whether to follow the rules, so results vary, most of all with small models |
| **Engine that hires agents (picked)** | The rules are ordinary code and apply equally to every agent | More to build; users need an agent installed |
| Studio with its own built-in agent | One install | Means maintaining a whole coding agent; people can't use the ones they have |

You picked the engine.

For the shared knowledge (section 6), these were the choices:

| Approach | Good | Bad |
|---|---|---|
| **Studio searches by words and adds the best matches to each job (picked)** | Works with every agent and offline, and needs no second model in memory | Misses a match that uses different words |
| Studio searches by meaning | Finds matches in different words | Needs another model, on a machine where the coding model already takes much of the memory |
| Agents search for themselves | They can ask again as they work | Every agent needs its own setup, and small models often won't think to search |
| One long file of advice for every job | Nothing to search | A study of [such general overviews](https://arxiv.org/abs/2602.11988) found no better results, at over 20% more cost |

## 4. What the user sees

They run `studio`. It opens a page in their browser, served only to their own machine.

Studio is organised by app. A strip on the left holds every app the user has made, and Home has the box for starting a new one. Opening an app shows the conversation on the left and the work on the right, in four tabs:

```
┌──┬────────────────────────────────────────────────────────────┐
│ S│ Twosome   Brief  Look [Preview] Tests   $1.84  [Open site]  │
│──├───────────────────────┬────────────────────────────────────┤
│▣ │ 3 of 6 parts done     │ ┌ localhost:3000 ────────────────┐ │
│▢ │ ✓ Add a habit         │ │                                │ │
│▢ │ ● Shared week         │ │   the website, as built so far │ │
│+ │ ○ Month by month      │ │                                │ │
│  │                       │ └────────────────────────────────┘ │
│≡ │ [Ask for a change  ↑] │ Checks on the part being built     │
└──┴───────────────────────┴────────────────────────────────────┘
```

Each app has its own look, models, limits and "local only" switch. New apps start from the user's defaults. The mockups in `mockups/project/` show every screen.

The steps for one app:

1. **Questions.** One at a time. Studio keeps a list of what a brief must cover: audience, main tasks, pages, content and data, must-haves, what's out of scope, and any existing brand or design. It asks only about gaps, and stops at 12 questions. Every question has a "You decide" button, and whatever Studio decides is recorded as an assumption.
2. **Brief (first approval).** One page: what will be built, numbered requirements, how each will be tested, assumptions, and what's left out. The user can edit it.
3. **Look (second approval).** Two or three directions, each shown as the same key screen. They're built from the real shared components, so what's approved is what gets built. Studio creates a name if one is needed, a tone of voice, a simple text-based logo, colors, freely licensed fonts and spacing. The user picks one, comments in plain words, and approves. If they supplied a logo, colors, fonts or screens, Studio keeps those and fills only the gaps.
4. **Preview.** Building runs unattended, with the website visible as it grows. If a task is truly stuck, Studio asks one specific question and carries on with any task that doesn't depend on it.
5. **Tests.** Each feature has a page with its requirements, test results, screenshots and recordings.

Typing a new idea into a finished app's conversation starts the same flow for just that feature. The approved look carries over, so the second approval appears only if the feature needs something new.

## 5. What a project looks like

Everything important is a readable file in the project's own Git history. There is no hidden database.

```
my-site/
├ studio/
│  ├ brief.yaml          requirements with IDs: R1, R1.1 ...
│  ├ design/
│  │  ├ brand.md         name, voice, logo rules
│  │  ├ tokens.json      colors, type, spacing
│  │  └ screens/         approved key screens
│  ├ architecture.yaml   modules, and which may use which
│  ├ plan.yaml           tasks, each tied to requirement IDs
│  └ evidence/           results and screenshots
├ src/
│  ├ ui/                 the shared components
│  └ features/<name>/    one folder per feature, one public entry file
├ tests/acceptance/      one test file per requirement
├ AGENTS.md              the rules, for agents used outside Studio
└ .studio/               local logs and recordings, not in Git
```

`tokens.json` uses the [Design Tokens format, version 2025.10](https://www.designtokens.org/tr/2025.10/), so other design tools can read it.

What Studio learns belongs to no single app, so it's kept outside them, in Studio's own folder:

```
~/.studio/
└ knowledge/
   ├ lessons/            one readable file per lesson, yours to edit or delete
   └ index.db            for searching; Studio can rebuild it from the files at any time
```

No app needs this folder to run, build or be tested.

## 6. How it works inside

Each part is a separate package with one job. The engine never contains anything specific to one agent, one model or one website framework.

| Part | Job | Depends on |
|---|---|---|
| Engine | Moves a project through the steps, keeps the journal, decides retry, switch or ask | The interfaces of the parts below |
| Agents | Starts an agent, gives it a job, returns what happened | Agent Client Protocol |
| Boundary | Limits what an agent or generated code can touch | Operating system |
| Blueprint | Knows one kind of product: starter project, components, library guides, how to run and test it | Nothing |
| Knowledge | Keeps lessons and guides, and finds the few that fit a job | Nothing |
| Checks | Runs each rule and returns pass or fail with a reason | Blueprint |
| Evidence | Turns results into reports | Check results |
| Page and command line | Show the state and collect answers | Engine |

Step 2 adds a mobile blueprint. Step 3 adds a way to read an existing app and write its `studio/` files. Neither should need engine changes.

### Jobs

Agents get two kinds of job:

- **Writing jobs** produce one file, such as the next question, the brief, a set of tokens or the plan. Studio validates the file against a fixed format and returns any errors for correction. This works with any agent because it needs only the ability to write a file.
- **Building jobs** change code for one task.

Each job starts a fresh session with a small packet: the requirement, the public entry files of related modules, the token and component names, the files it may change, and the checks it must pass. Small packets are what make small models usable. The packet starts at no more than a quarter of the model's context size.

### Shared knowledge

One store on the user's computer serves all their apps. It holds two things:

- **Lessons** from Studio's own tasks: what went wrong, what fixed it, and when that applies.
- **Guides**: short pieces about the exact library versions the blueprint uses. They come with the blueprint, so they work offline. Each names its source and version. Packages that a plan adds have no guide in the first version.

**Saving a lesson.** Only a task that failed a check and later passed all of them can leave a lesson. A task that passes at once has nothing to teach, and one that never passes has proven nothing. If nothing changed between the failure and the pass, the test was unreliable and there's no lesson either. Otherwise the model that passed the task gets one more writing job, whose cost counts towards the app's limits. It gets the failure, the change that fixed it and the closest lessons already saved, and writes one new lesson or says which existing one covers it. Studio adds the facts itself: the app, the kind of job, the check, the model, the library versions and the date.

Studio refuses a lesson that is longer than 200 words, contains a key, or names the app or its colors and fonts. It can't recognise every private detail, which is why the switches below exist. If the job fails or its lesson is refused twice, nothing is saved and the task still counts as done.

**Using it.** Studio searches before planning, test-writing and building jobs, using the requirement and the names of the libraries involved, and prefers lessons from the same kind of job. Before another attempt it searches again with the exact failure. It adds at most three matches, taking up at most a fifth of the packet. If nothing fits, it adds nothing. Agents never search or open the store themselves, which is why this works the same with all of them.

**Keeping apps separate.**

- An app's brief, tokens, components and module rules always come first. The packet presents lessons as hints, and the checks don't change because of them.
- Questions, brief and look get no lessons, so apps don't start to resemble each other.
- A lesson about another major version of a library isn't used.
- Lessons from a "local only" app go only to local models. Studio looks at that switch each time it searches, so turning it on also covers older lessons. It can't take back what a cloud model has already received.
- Each app also has a "share lessons" switch, on by default. When it's off, that app's lessons stay with that app.

**Seeing and changing it.** A Lessons page lists every lesson, the app it came from, how often it was given to an agent, and how often that attempt passed. Lessons can be edited, deleted or written by hand, there or in their files, and the next search uses the changes. The page gets its own mockup for approval before it's built.

### One task, start to finish

1. Studio makes a separate working copy of the project.
2. A first job writes the acceptance tests from the brief. Studio confirms that they fail, since nothing is built yet.
3. A second job, in a new session, builds the feature, with any lessons and guides that fit. It can't change those tests.
4. Studio runs the checks itself. It never relies on the agent's word.
5. If they pass, Studio commits the work to the project and saves the evidence. If an earlier attempt had failed, it also saves a lesson.
6. If they fail, the agent gets the exact failures, plus lessons about similar ones, and tries again, up to three attempts. Then the next model on the user's list tries. Then Studio asks the user.

If the builder believes a test is wrong, it can say so. A fresh job compares the test with the brief, and if that doesn't settle it, the user decides.

Tasks run one at a time in the first version. That avoids conflicting changes and fits a 16 GB machine.

## 7. Checks that keep projects consistent

These run cheapest first, and any failure blocks the task.

| Check | What it rejects |
|---|---|
| Scope | Changes outside the task's files, or to approved files and earlier tests |
| Code health | Type errors, lint errors, circular dependencies |
| Modularity | One feature reaching into another except through its public entry file |
| Design | Colors, fonts or sizes not from `tokens.json`; one-off versions of shared components |
| Unit tests | Any failure, including in earlier features |
| Acceptance tests | Any requirement that doesn't work in a real browser at phone and desktop width |
| Accessibility | Automatically detectable WCAG 2.1 AA problems, including poor contrast |
| Appearance | Unplanned visual changes to features already accepted |

All of these except Scope are ordinary settings and tests inside the project, so they keep working if Studio is uninstalled. `studio check` runs them without any AI, so contributors and build servers can use them too.

New shared components or packages are allowed only when the plan lists them. This stops slow drift.

## 8. Models and agents

Studio talks to agents through the [Agent Client Protocol](https://agentclientprotocol.com/get-started/agents.md), an open standard. [Its registry](https://agentclientprotocol.com/get-started/registry.md) lists 46 agents today, including Claude Code, Codex, Gemini, Copilot, Cursor, Goose and OpenCode.

The user picks a model by name. Studio knows which agent runs it, and says what to install if that agent is missing.

| Model | Runs through | Access |
|---|---|---|
| Claude | Claude Code | API key |
| ChatGPT | Codex | [ChatGPT plan or OpenAI API key](https://developers.openai.com/codex/auth) |
| DeepSeek | OpenCode | [DeepSeek API key](https://api-docs.deepseek.com/) |
| Local models | OpenCode, with Ollama or LM Studio | None needed |
| Others, such as Gemini | OpenCode or the vendor's own agent | Depends on the vendor |

[OpenCode](https://opencode.ai/docs/providers) can also run Claude and OpenAI models with API keys, so one agent is enough for someone who wants a single install.

- **Versions.** Studio supports version 1 fully. Version 2 is still a preview and stays optional. Studio doesn't use the file and terminal features of version 1, because version 2 removes them.
- **Mixing models.** One model can do everything, or the user can set an ordered list for each step: questions, design, planning, tests, building. For example, building could use DeepSeek first and Claude if that fails.
- **Privacy.** Cloud models receive the brief and the parts of the project they work on. The page always shows which company that is. A "local only" switch on each project stops Studio from ever using a cloud model there, even as a fallback. Lessons can carry details from one app into another app's jobs, and so to that app's provider. The two switches in section 6 control this, and the page explains it where they're shown.
- **Fit test.** `studio doctor` gives each model a few tiny jobs (write a valid file, edit code, run a command) and reports which steps it suits. The user can override this.
- **Context size.** Ollama defaults to [4,000 tokens on machines with less than 24 GB of video memory](https://docs.ollama.com/context-length.md) and recommends at least 64,000 for coding tools. `studio doctor` warns below 64,000 and shows how to raise it. Some models can't take in that much whatever the setting. For those it says so, and that building needs another model.
- **Images.** Some models, such as DeepSeek V4 Pro, can't read images. In that case Studio asks the user to describe supplied designs in words.
- **Spending.** Cloud models cost money, and Studio shows the cost where the agent reports it. Plans with a flat fee may show none. Users can set a limit on cost, time or attempts per run.

**What to expect from small local models:** on a 16 GB machine they can help with questions, wording and small tasks. The checks stop bad work from being accepted, but they don't make a small model able to finish a large project.

**Sign-in:** users sign in to their agent themselves. Studio never asks for passwords. In the app, a user can paste a key, which is kept encrypted by the system's own key store (tickets 15 and 16). If an agent reads its key from an environment variable, the user names that variable and Studio passes it to that agent only. Vendors have their own rules here: Anthropic, for example, [doesn't let other products offer claude.ai login](https://code.claude.com/docs/en/agent-sdk/overview) without approval, so Studio's setup guide for Claude will point to an API key. Each vendor's terms need checking before a public release.

## 9. Safety

The protocol [doesn't confine agents](https://agentclientprotocol.com/protocol/v1/security.md): its permission requests are advisory. Studio runs unattended, so it needs its own boundary.

- Every job runs in a separate working copy, never in the user's project folder.
- The operating system limits writes to that copy, temporary files and the agent's own settings. Generated code runs under the same limits during tests.
- Network access is limited to the provider of the chosen model and the package registry. Anything else is refused and logged.
- A local model server isn't confined, and can also download, upload and delete models. So jobs reach it only through a gate in Studio, which passes on chats with the chosen model and nothing else.
- An agent that needs a server of its own, as OpenCode does, may run one and connect to it. Servers that were already running on the computer stay closed to it.
- Agents don't receive the user's environment variables, apart from those the user names.
- Agents can't open the knowledge store. An agent writes a lesson as an ordinary file in its working copy, and Studio checks it before keeping it. A misleading lesson could still reach later jobs, so lessons never widen what a job may do, and every result goes through the same checks.
- Requests inside the boundary are approved automatically. Requests outside are refused and logged.
- Studio never publishes, deploys or pushes code.
- The page accepts connections only from the same machine, with a one-time key, and treats everything an agent writes as untrusted text.

If the operating system can't enforce the boundary, Studio says so and asks before each command instead of running unattended.

The first version supports macOS and Linux. Windows works through WSL2.

## 10. Evidence

Each feature's report is a plain web page that opens without Studio or a connection. For every requirement it shows:

- the requirement in the user's words, and its ID
- the tests that cover it and their results
- screenshots at phone and desktop width, and a recording
- which agent and model built it, how many attempts it took, and the commit
- which lessons and guides it was given

Anything a machine couldn't verify is listed as "not tested". Results and screenshots go into Git. Recordings stay local because of their size.

## 11. When things go wrong

| Problem | What happens |
|---|---|
| Studio or the computer stops | The journal lets it resume from the last finished step |
| An agent crashes or hangs | The working copy is thrown away and the attempt counts as failed |
| An agent isn't signed in | The run pauses and says how to sign in |
| A model's provider is down or out of credit | Studio moves to the next model on the list, or pauses if there isn't one |
| A spending or time limit is reached | The run pauses with finished work saved |
| A lesson turns out to be wrong | The user edits or deletes it on the Lessons page; the next job no longer gets it |
| The search index is missing or damaged | Studio rebuilds it from the lesson and guide files. If that fails, jobs run without lessons and the page says so |
| The user edits code by hand | The next run starts from their version; checks run first and report any problems |
| The user changes the brief or look | Studio lists the affected features and plans tasks to update them |

## 12. First version: what it builds and when it's finished

The website blueprint uses Next.js, React and TypeScript, with a local SQLite file for saved data and Playwright for browser tests. It ships with a set of accessible, unstyled components that take their look from `tokens.json`, so agents assemble screens instead of inventing parts.

Three reference ideas are used throughout: a one-page site with a contact form that saves messages, a five-page content site, and a habit tracker with saved data.

It's finished when:

1. Claude, ChatGPT and DeepSeek each complete all three from one sentence, with only the questions and two approvals, in at least two of three tries.
2. A local model runs all three without ever reporting unfinished work as done. The one-page site completes on a 16 GB Mac. If it can't, the documentation says so and names the smallest setup that worked.
3. A feature added by a different model than the original builder passes every check, including a cloud model continuing a local model's project.
4. A deliberately badly behaved test agent is caught every time: a stray color, a cross-feature shortcut, an edited test, a change out of scope, a write outside the project, a false "done". The same goes for a planted lesson that recommends any of these.
5. Stopping Studio mid-run and restarting it loses no accepted work.
6. With a local model and everything installed, a run needs no internet unless the plan adds a new package.
7. A finished project runs, tests and builds with Studio uninstalled.
8. A "local only" project never contacts a cloud model, even when the local model fails, and its lessons never reach one.
9. Shared knowledge has been compared with working without it, and is included only as far as it helps.

For the comparison, Studio runs a fixed set of about 20 tasks taken from the three reference ideas. Each starts from the same saved state and runs three times in each of three ways: with nothing extra, with guides, and with guides and lessons. The lessons come from building other ideas, so the answers aren't among them. That's about 180 task runs for each model, plus building the other ideas. It's done with the local model and one cloud model, whose cost the user approves first.

Guides stay if more tasks pass all checks at the first attempt than with nothing extra, and no fewer pass in the end. Lessons stay if they improve on guides in the same way. If the two models disagree, the part is on only for the kind of model it helped. Whatever doesn't help is left out of the first version.

Studio's own tests use a scripted fake agent, so contributors need no AI account.

## 13. Biggest risks, to prove first

1. **Agents inside the boundary.** Some may break when confined, for example when reading saved sign-ins. Try Claude Code, Codex and OpenCode confined before building anything else.
2. **Local model ability.** Try the one-page site by hand with a small local model early. The result decides how small tasks must be.
3. **Tests written before the screens.** They need agreed names for buttons and fields, so the plan must list them. Confirm that this works on one feature.
4. **Knowledge that doesn't help.** Published results are modest and mixed. On standard sets of bug fixes, a [shared store of lessons](https://arxiv.org/abs/2507.06229) raised success from 24.3% to 28.3%, and [lessons matched to each step](https://arxiv.org/abs/2602.21611) added 4.7 points on average. [General overviews](https://arxiv.org/abs/2602.11988) didn't help. None of them built new websites. The comparison in section 12 decides.
5. **Matches that don't fit.** Word search always finds something. Before any agent uses it, test the search on sample tasks with known right answers, including some where the right answer is nothing. The first study above found that combining word search with search by meaning mattered, so if word search misses too many, that's the next step. Node's built-in text search has been tried on version 25.9 and still needs a check on 24.5, the oldest version Studio supports.

## 14. Order of work

1. Idea to tested website (this document)
2. Mobile apps, with a new blueprint. iPhone apps need a Mac; Android works everywhere.
3. Features for existing apps, learning their current style first.

Steps 2 and 3 each get their own short design.

## 15. Who decided what

**You decided:** open source, runs locally, works with any agent or model, both cloud (Claude, ChatGPT, DeepSeek) and local, modular and maintainable, consistent design and branding, test evidence, the engine approach, website first, a modern interface organised by app, in the spirit of Dyad, and one knowledge store shared by all apps, starting with Studio's own lessons and the library guides.

**My calls, open to change:**

- Two approvals, and unattended work after that
- Users pick a model by name, and Studio picks the agent
- The "local only" switch
- A page in the browser started from the command line
- Settings kept per app, with defaults for new ones
- TypeScript on Node for Studio itself, which the protocol and Playwright both support well
- Next.js for generated websites, because models of all sizes have seen a lot of it
- No sign-in, payments or outside services in the first version's websites
- macOS and Linux first
- One task at a time in the first version
- MIT licence for Studio, and no conditions on the code it generates
- Searching by words first, and by meaning only if that misses too much
- Lessons only from tasks that failed and then passed
- No lessons for questions, brief or look
- The "share lessons" switch, and lessons from "local only" apps going only to local models
- How shared knowledge has to prove itself (section 12)
- All the starting numbers: 12 questions, three attempts, a quarter of the context, 200 words for a lesson, three matches, a fifth of the packet

**Left to the builder:** internal file formats beyond those shown, the libraries for each check, how the boundary is enforced on each system, how the knowledge search ranks matches, the page's framework, and how working copies share installed packages. The page's look gets its own mockups for approval before it's built.
