# Try Studio with a cloud model

This goes through a first try in the Studio app. **Nobody has built a real site with a cloud model so far**, so you may be the first to see something go wrong.

## Before you start

- Get the app, as the [README](../README.md#get-the-app) says, and open it.
- Make a key only for this test, at [Anthropic](https://platform.claude.com/settings/keys), [OpenAI](https://platform.openai.com/api-keys) or [DeepSeek](https://platform.deepseek.com/api_keys). Set a small spending limit there, such as $5. The page that shows your spending there is the one that counts.
- ChatGPT also works with your plan instead of a key. Claude needs a key, because Anthropic doesn't let other apps offer a claude.ai sign-in.

## 1. Set up the model

Open **Models**, the button with the two sliders on the left, and click **Set up** next to the model.

1. **Get its program.** You see what it is, who makes it and how large it is. Click **Install**. If you have the program already, Studio uses yours.
2. **Paste your key** and click **Save key**. The field is empty again at once. Studio says whether your computer keeps the key safely, or only until you quit. macOS may ask whether Studio may use your keychain. For ChatGPT, you can click **Sign in with ChatGPT** instead. OpenAI's page then opens in your browser.

Further down, under **What building needs**, get the browser for the checks, and Git if it's missing.

## 2. Try the model

Both tests send only small made-up tasks. They may cost a little money.

- **Check that it can't get out.** The agent tries to write into your home folder, read a file there that Studio made for this, reach another website and leave a program running. "Every attempt was blocked" is good. **If it says that the agent got out, stop** and don't use that model. "This shows nothing yet" means that the model didn't really try. Run it again.
- **See what it's good for.** Four small jobs: write a file, design a small look, fix a bug, run a program. The table then says which steps the model suits.

## 3. Build a first small app

Start with something small, such as "A one-page site for my bakery with opening hours and today's bread".

1. **Limits:** under Models, set a low limit for cost, such as $5, and one hour.
2. **Your idea:** choose the model on the start page, write your idea and answer the questions.
3. **Brief:** read it before you approve it. Everything after this is built and tested against it.
4. **Look:** pick one of the three.
5. **Building:** you can close the window on a Mac, and Studio goes on. Quitting stops it, and it goes on from there the next time.
6. **Done:** the Tests tab has the proof. Your app lies in `~/Studio`.

**What it costs isn't known yet.** Studio adds up what the agents report after each job, and stops before the next one when your limit is reached. If an agent reports nothing, the header says so, and only the vendor's page tells you.

**Good to note down:** which step failed, how many tries it took, what it cost, and whether you'd have accepted the site yourself. In the app's folder, `studio/evidence/index.html` and `.studio/journal.jsonl` hold the rest.

When you're done, click **Remove key** under Models, and delete the key at the vendor too.

## What is sent

The two tests send only Studio's own made-up tasks. A real app sends its idea, brief, plan and code to the companies whose models you pick. The page always names them.

## The same from a terminal

For developers. Here Studio keeps no key and reads it from a variable. Run the commands in Studio's folder. `doctor` says how to install each agent, and calls no model:

```bash
node packages/cli/src/main.ts doctor
```

This asks for the key without showing it. It's gone when you close the terminal:

```bash
read -rs "ANTHROPIC_API_KEY?Paste your key, then press Return: " && echo && export ANTHROPIC_API_KEY
```

The two tests. For the others, use `chatgpt` with `OPENAI_API_KEY`, or `deepseek` with `DEEPSEEK_API_KEY`:

```bash
node packages/cli/src/main.ts doctor claude --escape --pass-env ANTHROPIC_API_KEY
```

```bash
node packages/cli/src/main.ts doctor claude --pass-env ANTHROPIC_API_KEY
```

ChatGPT with a plan:

```bash
node packages/cli/src/main.ts signin chatgpt
```

To include your keychain in the escape test on a Mac, add an entry that holds nothing secret, run the test again, and delete the entry:

```bash
security add-generic-password -a studio -s studio-escape-test -w studio-not-a-secret
```

```bash
security delete-generic-password -s studio-escape-test
```
