# Development

Requirements: Node.js 22 or newer (the CI uses the current LTS). `npm run build`, `npm test` and `npm run lint:firefox` need no dependencies (`npm run lint:firefox` downloads web-ext with npx). The end-to-end tests need Puppeteer: `npm install` installs it and downloads Chrome for Testing.

## Load without a build

`manifest.json` in the repository works in Firefox and Chrome, so you can load the repository itself and reload it after every change:

* Firefox: `about:debugging` → This Firefox → Load Temporary Add-on → `manifest.json` in the repository
* Chrome: `chrome://extensions` → Developer mode → Load unpacked → the repository folder. Chrome warns about the keys that only Firefox uses (`browser_specific_settings`, `background.scripts`); the build leaves those out. Without a build Chrome has no permission `offscreen`, so copying goes through the page instead of the offscreen document; load `dist/chrome` (`node scripts/build.js chrome`) to test that.

## Build

```sh
npm run build            # both browsers
node scripts/build.js chrome
```

The build copies only the files that each browser needs to `dist/firefox` and `dist/chrome`, with its own manifest (see [Architecture](architecture.md#firefox-and-chrome)), and makes `web-ext-artifacts/get_archive-<version>.firefox.zip` and `get_archive-<version>.chrome.zip`. `npm run lint:firefox` uses `dist/firefox`.

## Tests

```sh
npm test                 # unit tests (Node test runner)
npm run lint:firefox     # Mozilla's add-on linter (web-ext lint)
npm run test:e2e         # end-to-end tests in Chrome and Firefox (Puppeteer)
```

* `test/services.test.js`: archive URLs, recognizing archive pages and dead pages, search, paste
* `test/background.test.js`: the background in a `vm` context with a fake `browser`, as Firefox and as Chrome: menus, toolbar button, automatic retrieval, copying (also through the offscreen document), messages
* `test/build.test.js`: the manifest and the files of each browser
* `test/keyutils.test.js`, `test/migrate.test.js`: shortcuts, preferences and their migration
* `test/locales.test.js`: translations (see below)
* `test/changelog.test.js`: `CHANGELOG.md` has a section for the version in `manifest.json`

Add a test for every bug fix.

`test/e2e/run.mjs` loads the build in a real browser. Every website, also web.archive.org, is a local HTTPS server with a self-signed certificate behind a local proxy. It checks automatic retrieval (404, connection refused, unknown host, a Cloudflare bot check), copying the snapshot URL, going back, and the keys 3, x, Ctrl+C and Insert. Run one browser with `node test/e2e/run.mjs chrome` or `firefox`. It uses Puppeteer's Chrome for Testing, and for Firefox the browser in `FIREFOX_EXECUTABLE`, or Puppeteer's Firefox (`npx puppeteer browsers install firefox`). It needs `openssl` for the certificate (Git for Windows has it). The CI doesn't run it.

## Translations

Texts are in `_locales/<language>/messages.json`. English (`en`) is the default. `npm test` fails when a language misses a text that English has, when a page or script uses an id that doesn't exist, or when English has a text that nothing uses. So a new text must be added to every language. A new language also needs a line in `LANGUAGES` in `options.js` (the language picker); `npm test` checks that too.

## Release checklist

1. Update the version in `manifest.json` and `CHANGELOG.md`. The version is the date of the release, without leading zeros: `2026.11.30`, `2026.12.5`. A second release on the same day gets a fourth number: `2026.12.5.1`.
2. `npm test`, `npm run lint:firefox` and `npm run test:e2e` pass.
3. Manual check in Firefox, and the main points in Chrome:
   * fresh install: only Ctrl+3, Ctrl+4 and Ctrl+5 work (not Ctrl+C or the single keys), the context menu has Get archive.org and Get archive.today
   * update from the previous release (for 2026.11.30: 4.0.1 from addons.mozilla.org) with changed preferences: nothing lost (for 2026.12.2: the shortcuts are reset to Ctrl+3/4/5 on, Ctrl+C and the single keys off; custom key combinations stay)
   * a dead link (for example a domain that doesn't exist, and a page that returns 404): the archive opens in the same tab and its URL is copied; Back shows the dead page and stays there
   * the toolbar button and its menu on a normal page, a dead page and an archived page
   * archive.today: the list of snapshots opens the first snapshot, and the long link is copied; with another domain in the options (archive.ph), that domain is opened and copied
   * Help in the menu of the toolbar button and Help and Feedback on the options page open the README and the issues on GitHub
   * context menu on a link, on a selection with several links, Save into archive.org
   * with Ctrl+C and the single keys turned on: Ctrl+3, the keys 3, 4, 5, g, c, x, Ctrl+C, Insert and Pause in a text field
   * options page: every change is saved right away (Saved appears), Undo changes goes back to how the page opened, Restore defaults, the language picker, the icon theme with a light and a dark Firefox theme
   * Shortcuts tab: record a shortcut (Escape, Backspace), the warnings for Ctrl+T and for the same shortcut twice, the switch Keyboard shortcuts disables everything below it
   * Context menus tab: the previews follow the checkboxes and the search engines
   * Preferences tab: tick several search engines, add one (an address without %s is refused) and remove it; the context menu has an item per search engine, the key g uses the default
4. Push to `main`: the GitHub Actions workflow runs the tests, builds the zips and makes a GitHub release with both zips and the notes from `CHANGELOG.md` (when the tag doesn't exist yet).
5. Upload `web-ext-artifacts/get_archive-<version>.firefox.zip` to addons.mozilla.org, and `get_archive-<version>.chrome.zip` to the Chrome Web Store (and the Microsoft Edge Add-ons store) when Get Archive is published there.