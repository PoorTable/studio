# 12 What the first real model showed

On 29 December 2026, qwen3:8b worked on "A one-page site for my bakery with opening hours and today's bread", through OpenCode and Ollama on macOS. It asked no questions, wrote a brief that Studio accepted (after the fixes in decision 68) and failed six times to write the looks. Studio stopped both times as it should, and kept the brief.

**Build:**

- *Contrast:* Studio works out small misses itself instead of using up tries. In the last round, nothing but contrast was wrong in two of three tries. Move the lightness of the text color (`on-…`, `text`, `text-muted`) as little as needed to reach 4.5 to 1, keep the hue, and show the changed color on the look page. If no lightness is enough, the model gets the problem back as now.
- *What a model suits:* the fit test said that this model suits look and planning. It has to write a small look in the real form for that, read by the same code as in the engine.
- *Brief:* the summary promised contact details that no requirement covered. Ask the model to check this before it finishes, and show the user a note when a page or summary names something without a requirement, if that can be found reliably. Otherwise leave it.
- *Page:* a very long problem pushes "Try again" out of view (`talk.ts`). The buttons stay visible and the text scrolls.
- *Page:* after a stop, the page showed the old state for 8 and 21 seconds. The browser pane wasn't on screen then, and browsers slow such pages down. Check with a visible page. It has to show a stop within 2 seconds.
- *Order of tests for a stopped app:* a restart of Studio in between, as in the trial, keeps the brief and its approval. Add it to the tests if it isn't there.
