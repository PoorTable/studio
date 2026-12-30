# Publishing Studio

The source code is public on GitHub. What follows is left for the package on npm and for the app as a download. These steps are the owner's, because they can't be taken back or need an account.

## Decide

1. **The name.** "Studio" is a working name, and `studio` on npm belongs to another project. A scoped name such as `@your-name/studio` works. Don't put Claude, ChatGPT or OpenAI into it.
2. **DeepSeek's terms.** Their page couldn't be read automatically. Check that using the API from an app like this is fine. Anthropic allows this with an API key, but not a claude.ai sign-in, so Studio doesn't offer one. OpenAI allows API keys. Its terms neither allow nor forbid using a plan through Codex's own sign-in, which Studio offers.

## Then, in this order

1. Put the new name into `README.md`, and remove "working name" there.
2. Build the package with the name, and try it:

   ```bash
   npm run try-package
   ```

   ```bash
   node scripts/build-package.ts --name @your-name/studio --version 0.1.0
   ```

3. Look at what would go out, then publish. Without `--name`, npm refuses.

   ```bash
   npm publish build/package --access public --dry-run
   ```

   ```bash
   npm publish build/package --access public
   ```

4. Change "Install" in `README.md` to `npm install -g @your-name/studio`, and `node packages/cli/src/main.ts` to `studio`.

Try Studio with at least one cloud model first ([docs/try-cloud-agents.md](try-cloud-agents.md)). Until then, the README has to keep saying that no real run has been made.

## The app

Before others can download it:

1. **What macOS knows the app by.** `local.studio.app` is a placeholder. Choose an address turned around, such as `com.your-name.studio`, and never change it afterwards.
2. **A certificate.** Without one, macOS refuses to open a downloaded copy. "Developer ID Application" needs a paid Apple account. Afterwards Apple also has to check the app ("notarize"), which `build-app` doesn't do yet.

   ```bash
   npm run build-app -- --bundle-id com.your-name.studio --identity "Developer ID Application: Your Name (TEAM)"
   ```
