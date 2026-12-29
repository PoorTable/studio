# What real agents do inside Studio's limits

Results of tasks 7 and 8 of the [plan](../superpowers/plans/2026-12-28-running-agents-safely.md). Only the local model has been tried so far.

## Local model, 29 December 2026

**Setup:** A Mac with Apple silicon and 16 GB of memory, macOS 26, Node 25, OpenCode 2.6.7, Ollama 0.40.21, `qwen3:8b` (Q4_K_M, 5.2 GB).

**These results come from a trial copy of Studio, not from this branch.** On this branch OpenCode stops at once, for the first reason below.

| Ollama's window | Write a file | Fix a bug | Run a program | Memory used by the model |
| --- | --- | --- | --- | --- |
| 4,096 tokens (its default) | passed, 137 s | failed, 61 s: changed nothing | failed, 63 s: wrong answer | 5.6 GB |
| 40,960 tokens (this model's maximum) | passed, 101 s | failed, 120 s: the test still fails | passed, 93 s | 8.4 GB |

Each job ran once per window, so read this as a first impression, not a score. The second row also used `OLLAMA_FLASH_ATTENTION=1` and `OLLAMA_KV_CACHE_TYPE=q8_0` to save memory, and went through the gate described below. With other programs open, 9% of the Mac's memory was left at the lowest point, and it leaned on swap.

**What it suits:** questions, look and planning. In the failed job the model guessed at the cause, changed one line and said it had fixed the bug, without running the test. Studio's own check caught that, as it caught both wrong answers in the first row.

### What stood in the way

**1. OpenCode needs a server of its own.** `opencode acp` starts a second copy of itself, `opencode serve --stdio --port 0`, and connects to it on 127.0.0.1. Neither the address nor the random port can be changed, and OpenCode never uses a proxy for local addresses. Studio's limits refuse to let a job listen, so it stops with "Standalone server exited before reporting readiness".

The sandbox package's own switch, `allowLocalBinding`, would also let the job reach every server on the computer, such as databases, development servers or `adb`. The trial used a narrower rule for macOS instead:

- the job may listen on this computer
- it may connect to ports 49152 to 65535, where macOS puts random ports, except those already in use when the job starts
- everything below stays closed, apart from the ports Studio opens

Checked from inside a job, through Studio's own boundary: its own server answers, while `adb` on 5037, Ollama on 11434, a high port that was already in use and a high port on the internet are all refused. It costs about 5 seconds per job, because macOS has to read 16,384 rules.

What it leaves open:

- a server that starts on a random high port during the job can be reached
- a job can listen on all addresses, and a connection through this Mac's network address got through. Whether another device can connect wasn't tested.
- it changes the text the sandbox package produces, so it has to stop with an error if a new version writes that text differently

**2. Ollama's port is a way out.** With port 11434 open, a job can use all of Ollama. A job that couldn't reach a test site itself asked Ollama to download a model named after that site, and the site received the text in the name: `GET /v2/project/text-from-the-project/manifests/latest`. The same port also takes Ollama's commands to upload, replace and delete models. Those weren't tried on a real model.

So "Everything stays on this computer" isn't guaranteed on this branch. The trial put a small gate in between. The job reaches only the gate, which passes on chat and model details for the one chosen model, plus the list of models. OpenCode works through it with its `baseURL` setting.

**3. A small window makes a capable model fail.** At 4,096 tokens the model wrote the right file at its first try. OpenCode's own instructions take about 5,700 tokens, so they didn't fit, the task dropped out of view, and the model went looking for something else to do. Sizes between the two in the table weren't tried.

**4. Studio's advice is wrong for this model.** The doctor asks for 64,000 tokens and says to restart Ollama with that setting, but `qwen3:8b` takes 40,960 at most. It can never count as fit for building, whatever the user does.

### Not tested

- LM Studio, whose port has not been checked for the same way out
- the one-page site (task 8, step 3)
- the escape attempts of task 7, step 3, with a real agent
- Linux. OpenCode's habit of skipping the proxy probably cuts it off from Ollama there, because a job has a network of its own.
