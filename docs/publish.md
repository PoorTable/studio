# Before Studio is published

Everything is prepared up to these steps. They're the owner's, because they can't be taken back or need an account.

## Decide

1. **The name.** "Studio" is a working name, and `studio` on npm belongs to another project. A scoped name such as `@your-name/studio` works. Don't put Claude, ChatGPT or OpenAI into it.
2. **Your email address.** Every commit carries it, and anyone can read it once the repository is public. To avoid that, replace it with GitHub's no-reply address *before* going public. This rewrites the history, so ask for it to be done and checked.
3. **The history.** It holds plans, tickets and mockups from the first days. Nothing private was found in it, apart from the address above. If you'd rather start clean, publish one fresh commit.
4. **DeepSeek's terms.** Their page couldn't be read automatically. Check that using the API from an app like this is fine. Anthropic allows this with an API key, but not a claude.ai sign-in, so Studio doesn't offer one. OpenAI allows API keys. Its terms neither allow nor forbid using a plan through Codex's own sign-in, which Studio offers.

## Then, in this order

1. Merge `studio-first-version` into `main`.
2. Put the new name into `README.md`, and remove "working name" there.
3. On GitHub: Settings → General → Change visibility → Public.
4. On GitHub: Settings → Advanced Security → turn on private vulnerability reporting, which `SECURITY.md` points to.
5. Build the package with the name, and try it:

   ```bash
   npm run try-package
   ```

   ```bash
   node scripts/build-package.ts --name @your-name/studio --version 0.1.0
   ```

6. Look at what would go out, then publish. Without `--name`, npm refuses.

   ```bash
   npm publish build/package --access public --dry-run
   ```

   ```bash
   npm publish build/package --access public
   ```

7. Change "Install" in `README.md` to `npm install -g @your-name/studio`, and `node packages/cli/src/main.ts` to `studio`.

Try Studio with at least one cloud model first ([docs/try-cloud-agents.md](try-cloud-agents.md)). Until then, the README has to keep saying that no real run has been made.

## The app

Before others can download it:

1. **What macOS knows the app by.** `local.studio.app` is a placeholder. Choose an address turned around, such as `com.your-name.studio`, and never change it afterwards.
2. **A certificate.** Without one, macOS refuses to open a downloaded copy. "Developer ID Application" needs a paid Apple account. Afterwards Apple also has to check the app ("notarize"), which `build-app` doesn't do yet.

   ```bash
   npm run build-app -- --bundle-id com.your-name.studio --identity "Developer ID Application: Your Name (TEAM)"
   ```
