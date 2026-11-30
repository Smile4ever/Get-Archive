# Development

Requirements: Node.js 22 or newer (the CI uses the current LTS). There are no dependencies to install; `npm run lint:firefox` downloads web-ext with npx.

## Load without a build

`manifest.json` in the repository is the manifest of the add-on, so you can load the repository itself and reload it after every change:

* Firefox: `about:debugging` → This Firefox → Load Temporary Add-on → `manifest.json` in the repository

## Build

```sh
npm run build    # web-ext-artifacts/get_archive-<version>.firefox.zip
```

The build copies only the files that the add-on needs to `dist/firefox` and makes the zip from it. `npm run lint:firefox` uses `dist/firefox` too.

## Tests

```sh
npm test                 # unit tests (Node test runner)
npm run lint:firefox     # Mozilla's add-on linter (web-ext lint)
```

* `test/services.test.js`: archive URLs, recognizing archive pages and dead pages, search, paste
* `test/background.test.js`: the background in a `vm` context with a fake `browser`: menus, toolbar button, automatic retrieval, copying, messages
* `test/keyutils.test.js`, `test/migrate.test.js`: shortcuts, preferences and their migration
* `test/locales.test.js`: translations (see below)
* `test/changelog.test.js`: `CHANGELOG.md` has a section for the version in `manifest.json`

Add a test for every bug fix.

## Translations

Texts are in `_locales/<language>/messages.json`. English (`en`) is the default. `npm test` fails when a language misses a text that English has, when a page or script uses an id that doesn't exist, or when English has a text that nothing uses. So a new text must be added to every language. A new language also needs a line in `LANGUAGES` in `options.js` (the language picker); `npm test` checks that too.

## Release checklist

1. Update the version in `manifest.json` and `CHANGELOG.md`. The version is the date of the release, without leading zeros: `2026.11.30`, `2026.12.5`. A second release on the same day gets a fourth number: `2026.12.5.1`.
2. `npm test` and `npm run lint:firefox` pass.
3. Manual check in Firefox:
   * fresh install: all shortcuts are off, the context menu has Get Archive.org and Get Archive.is
   * update from the previous release (for 2026.11.30: 4.0.1 from addons.mozilla.org) with changed preferences: nothing lost, shortcuts still on when they were on
   * a dead link (for example a domain that doesn't exist, and a page that returns 404): the archive opens in the same tab and its URL is copied; Back shows the dead page and stays there
   * the toolbar button and its menu on a normal page, a dead page and an archived page
   * archive.is: the list of snapshots opens the first snapshot, and the long link is copied
   * context menu on a link, on a selection with several links, Save into Archive.org
   * with the shortcuts on: Ctrl+3, the keys 3, 4, 5, g, c, x, Ctrl+C, Insert and Pause in a text field
   * options page: save, Undo changes, Restore defaults, the language picker, the icon theme with a light and a dark Firefox theme
4. Push to `main`: the GitHub Actions workflow runs the tests, builds the zip and makes a GitHub release with the notes from `CHANGELOG.md` (when the tag doesn't exist yet).
5. Upload `web-ext-artifacts/get_archive-<version>.firefox.zip` to addons.mozilla.org.