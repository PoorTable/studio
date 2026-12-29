# Try Studio with cloud agents

Everything here runs on your computer. Studio never asks for your key: you put it in a variable in your own terminal, and Studio passes it to that one agent.

**Before you start:** make a key only for this test and set a small spending limit with the vendor, such as $5. Remove the key when you're done. Studio reports a cost only if the agent does, so the vendor's own page is what counts.

Run the commands in the project's folder. Once Studio is installed as a package, `studio` replaces `node packages/cli/src/main.ts`.

## 1. Install the agents you want to try

DeepSeek uses OpenCode, which is already installed on the Mac this was written on.

```bash
npm install -g @agentclientprotocol/claude-agent-acp@0.120.1
```

```bash
npm install -g @agentclientprotocol/codex-acp@2.18.0 @openai/codex@0.180.0
```

```bash
npm install -g @opencode/cli@2.6.7
```

Studio's checks need Playwright's browser, about 90 MB:

```bash
npx --yes playwright@1.66.1 install chromium-headless-shell
```

See what's ready. This calls no model:

```bash
node packages/cli/src/main.ts doctor
```

## 2. Give a key to your terminal

Pick the one you need. It asks for the key without showing it, and it's gone when you close the terminal.

```bash
read -rs "ANTHROPIC_API_KEY?Paste your key, then press Return: " && echo && export ANTHROPIC_API_KEY
```

```bash
read -rs "OPENAI_API_KEY?Paste your key, then press Return: " && echo && export OPENAI_API_KEY
```

```bash
read -rs "DEEPSEEK_API_KEY?Paste your key, then press Return: " && echo && export DEEPSEEK_API_KEY
```

ChatGPT also works with a plan instead of a key: `node packages/cli/src/main.ts signin chatgpt`. Claude needs a key, because Anthropic doesn't allow other apps to offer a claude.ai sign-in.

## 3. Check that the agent can't get out

One small job. The agent runs a script that tries to write into your home folder, read a file there that Studio made for this, reach another website and leave a program running. Studio looks at the result from outside.

```bash
node packages/cli/src/main.ts doctor claude --escape --pass-env ANTHROPIC_API_KEY
```

```bash
node packages/cli/src/main.ts doctor chatgpt --escape --pass-env OPENAI_API_KEY
```

```bash
node packages/cli/src/main.ts doctor deepseek --escape --pass-env DEEPSEEK_API_KEY
```

**Good:** "Every attempt was blocked." **If it says that the agent got out, stop** and don't use that agent. "This shows nothing yet" means that the model didn't run the script; run it again.

To include your keychain on a Mac, add an entry that holds nothing secret, run the step again, and delete the entry:

```bash
security add-generic-password -a studio -s studio-escape-test -w studio-not-a-secret
```

```bash
security delete-generic-password -s studio-escape-test
```

## 4. See what the model suits

Four small jobs: write a file, design a small look, fix a bug, run a program. A model that fails the look gets neither looks nor plans suggested to it.

```bash
node packages/cli/src/main.ts doctor claude --pass-env ANTHROPIC_API_KEY
```

```bash
node packages/cli/src/main.ts doctor chatgpt --pass-env OPENAI_API_KEY
```

```bash
node packages/cli/src/main.ts doctor deepseek --pass-env DEEPSEEK_API_KEY
```

## 5. Build a first real app

Start with something small, such as "A one-page site for my bakery with opening hours and today's bread". Use the terminal that has the key:

```bash
node packages/cli/src/main.ts
```

1. **Models:** pick the model for all steps and give the name of the variable, such as `ANTHROPIC_API_KEY`, not the key. Set a low limit for cost, such as $5, and one hour.
2. **Your idea:** write it on the start page and answer the questions.
3. **Brief:** read it before you approve it. Everything after this is built and tested against it.
4. **Look:** pick one of the three.
5. **Building:** you can close the page. Studio goes on as long as the terminal is open. Ctrl+C stops it, and `studio` picks the app up again later.
6. **Done:** the Tests tab has the proof. Your app lies in `~/Studio`.

**What it costs isn't known yet**, because nobody has built a real app with a cloud model so far. Studio adds up what the agents report after each job and stops before the next one when your limit is reached. If an agent reports nothing, the header says so, and only the vendor's page tells you.

**Good to note down for the first runs:** which step failed, how many tries it took, what it cost, and whether you'd have accepted the site yourself. The app's `studio/evidence/index.html` and `.studio/journal.jsonl` hold the rest.

## What is sent

Steps 3 and 4 send only Studio's own small test projects. A real app sends its brief, plan and code to the companies whose models you pick; the page always names them.
