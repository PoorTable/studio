# 08 Everything together

**Build** in `packages/cli`: `studio` opens the page with the real engine, blueprint, knowledge and agents; `studio check` runs the checks of the project in this folder without any AI; `doctor` and `signin` stay.

- Ctrl+C stops every job and site and leaves nothing behind.
- `doctor` results decide which models are suggested for which stage. The user can override that.
- A test, only with `STUDIO_SLOW=1`, goes from one sentence to a finished one-page site with the real blueprint, the real checks and a scripted agent that writes real code.
