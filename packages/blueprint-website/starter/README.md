# My site

## Run it

You need [Node.js](https://nodejs.org) 24.5 or newer.

```
npm ci --ignore-scripts
npm run dev
```

Then open http://localhost:3000. Changes show up while you edit.

## Test it

```
npx playwright install chromium-headless-shell
npm run check
```

The first line downloads a browser for the tests and is needed only once. The second runs every check and stops at the first that fails. To run one alone, use its name:

| | |
|---|---|
| `npm run check:code` | types, common mistakes, files that import each other in a circle |
| `npm run check:modules` | features use only what they may |
| `npm run check:design` | colors, sizes and components come from the design |
| `npm run check:unit` | tests of single functions, next to the code as `*.test.ts` |
| `npm run check:acceptance` | what the site has to do, in a real browser, on a phone and on a wide screen |
| `npm run check:accessibility` | what a program can find about WCAG 2.1 AA |
| `npm run check:appearance` | pages look as they did in the pictures in `tests/appearance/` |

If a page is meant to look different, delete its pictures and run `npm run check:appearance` again.

## Put it online

```
npm run build
npm start
```

It needs a computer or a service that runs Node.js and keeps the `data` folder, because everything people save is in `data/site.db`. Services that start from scratch at every visit lose it. Put HTTPS in front.

For a backup, run `node -e "require('node:sqlite').backup(new (require('node:sqlite').DatabaseSync)('data/site.db'), 'backup.db')"`. It works while the site is running.

## Change it

`AGENTS.md` says where things go. The design is in `studio/design/`: change a color in `tokens.json`, run `npm run tokens`, and the whole site follows.

The site sends nothing to anyone. Next.js would send usage data and look for new versions, and `next.config.ts` turns both off.
