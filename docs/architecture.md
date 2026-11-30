# Architecture

Get Archive has a shared core without browser APIs, a background (Manifest V3: an event page in Firefox, a service worker in Chrome) and a content script.

```
src/core/                     shared, no browser APIs (also runs in Node for the tests)
  defaults.js                 default preferences, the allowed values, validPrefs()
  services.js                 archive and search URLs, recognizing archive pages and dead pages
  migrate.js                  migration of stored preferences between versions
src/background/
  background.js               state, context menus, toolbar button, notifications, clipboard, automatic retrieval
  chrome-sw.js                Chrome: the service worker, loads the background scripts with importScripts()
  offscreen-clipboard.js      Chrome: copies and pastes through the offscreen document
  offscreen.js                Chrome: the script of offscreen.html
src/content/
  keyutils.js                 parses shortcuts like "CTRL+3" and matches them with a keydown event
  getarchive.js               keyboard shortcuts, paste, reading the page for the background
manifest.json                 Firefox and Chrome, Manifest V3; scripts/build.js makes a zip for each browser
options.html, options.js      options page in its own tab, with the tabs #preferences, #shortcuts and #appearance
offscreen.html                Chrome: the offscreen document for the clipboard
```

Every file is a plain script that adds itself to `globalThis.GetArchive` (`GetArchive.defaults`, `GetArchive.services`, ...) and, in Node, to `module.exports`. The background and the content script load the core files before their own file (see `manifest.json`); the options page loads `defaults.js` and `keyutils.js`. The code uses `browser`; in Chrome, where there is no `browser`, the background, the content script and the options page use `chrome` instead (Chrome 121 and newer return promises too).

## Firefox and Chrome

`manifest.json` works in both browsers, so the repository can be loaded without a build. Firefox uses `background.scripts` and ignores `service_worker`; Chrome 121 and newer use `service_worker` and ignore `scripts`. `scripts/build.js` makes a clean manifest for each browser:

* Firefox: without `service_worker`, `minimum_chrome_version` and the permission `offscreen`
* Chrome: without `background.scripts`, `browser_specific_settings` and `action.theme_icons`, plus the Chrome-only files (`offscreen.html`, `chrome-sw.js`, `offscreen-clipboard.js`, `offscreen.js`)

`background.js` checks for `runtime.getBrowserInfo()` (Firefox only) for what Chrome doesn't support: icons in the context menu, the context menu on a tab and the filter of `tabs.onUpdated`. See [Browser support](browser-support.md) for what users notice.

## Background lifecycle

The background is non-persistent: Firefox can stop the event page when it is idle, and Chrome stops the service worker after 30 seconds without events. Therefore:

* All listeners are registered synchronously when the script starts.
* The preferences are loaded once into a state (`ensureState()`) and reloaded on `storage.onChanged`, which also rebuilds the context menus. The options page only writes to `storage.local`.
* Data per tab is kept in `storage.session`, not in variables (see [Automatic retrieval](#automatic-retrieval)). Changes to these maps run one after another (`updateSessionMap()`), so two tabs that change the same map at the same time don't lose a change.
* `runtime.onInstalled` builds the context menus. After an update it runs `upgrade()` (see [Preferences](#preferences)).

## Preferences

The keys in `storage.local` are the same as in version 4.0.0, so preferences are kept. `validPrefs()` returns a complete set: unknown keys are dropped, and a value with the wrong type or an unknown choice falls back to the default.

| Key | Default | |
|-----|---------|-|
| `getarchive_default_archive_service` | `archive.org` | `archive.org`, `archive.is` or `webcitation.org` |
| `getarchive_automatic_retrieval` | `true` | |
| `getarchive_related_tabs` | `true` | open new tabs after the current tab |
| `getarchive_automatic_forward` | `true` | open the first snapshot of an archive.today listing |
| `getarchive_prefer_long_link` | `true` | copy the long archive.today link |
| `getarchive_search_engine` | `google` | `auto` (the default search engine of the browser), `google`, `duckduckgo` or `bing` |
| `getarchive_show_contextmenu_item_archiveorg`, `..._archiveis`, `..._webcitation` | `true`, `true`, `false` | |
| `getarchive_disable_all_shortcuts` | `true` | |
| `getarchive_archiveorg_keyboard_shortcut`, `getarchive_archiveis_...`, `getarchive_webcitation_...` | `CTRL+3`, `CTRL+4`, `CTRL+5` | |
| `getarchive_enable_ctrl_c`, `getarchive_require_focus` | `true`, `true` | |
| `getarchive_icon_theme` | `auto` | `auto`, `dark`, `light`, `dark_notiflight` or `light_notifdark` |
| `getarchive_language` | `""` | language of the options page only; `""` is the language of the browser |

`migrate()` runs every time the state loads: it removes the keys of Google Cache and the misspelled key `getarchive_defauflt_archive_service` of version 3, and changes the default archive service Google Cache into archive.org. `upgrade()` runs once, after an update from a version before 2026:

* Version 4.0.0 used the shortcuts when `getarchive_disable_all_shortcuts` was not stored (its content script had the default `false`). For those users it stores `false`, so their shortcuts keep working. New installs get the default `true`.
* `getarchive_icon_theme` `dark`, the old default that the old options page saved with the other preferences, becomes `auto` once.

## Opening an archive

All ways to open an archive end in `openArchive(service, target, tab, save)`:

* context menu: `get:<service>` and `save:<service>` (archive.org and archive.is), with the link, media, selected text, the links in the selection, the frame or the page as target (`getTarget()`)
* toolbar button: the default archive service; its menu (`action:<service>`) has all services
* content script: the message `openArchive`, for the keyboard shortcuts

For the page itself, `resolveTarget()` asks the content script for `getPageInfo`:

* on an archived page, the original URL is taken from the archive URL, or from the page for short links like archive.is/AbCdE, and the other archive opens in the same tab
* on a dead page (`isInvalidPage()`: the title, and the text of short pages), the archive opens in the same tab
* on a talk page of nl.wikipedia.org with one "Dode link" section, the dead link of that section is the target
* otherwise the archive opens in a new tab

When one tab opens, it is marked as pending in `storage.session` (`pendingTabs`), before it starts to load: an archive can load before `tabs.update()` or `tabs.create()` answers. A new tab that has already loaded when it is marked is handled right away. The mark remembers the page that the tab leaves; until the tab reaches the archive, the events of that page (like the end of loading a dead page) don't count. When a pending tab has loaded a snapshot (`isSnapshotUrl()` and not `isInvalidPage()`), its URL is copied to the clipboard and the mark is removed. On an archive.today listing, the first snapshot opens (`getArchiveTodayListing`), or a notification says that there is none. A pending mark expires after 2 minutes, or when the tab leaves the archive.

## Automatic retrieval

`webRequest.onCompleted` (with response headers) and `webRequest.onErrorOccurred` watch the main frame of http and https pages, without blocking:

* `isFailedResponse()`: HTTP status codes like 404, 410, 500 and 503, but not when the response has a `cf-mitigated` header (a Cloudflare bot check, the page is fine)
* `NETWORK_FAIL_ERRORS`: server not found, connection refused, timeout, connection reset, with the error names of Firefox (`NS_ERROR_UNKNOWN_HOST`) and Chrome (`net::ERR_NAME_NOT_RESOLVED`). Aborted loads and certificate errors don't count.

`retrieve()` skips requests without a tab, other methods than GET, and URLs that `isGoodToArchive()` rejects: archive pages, local addresses and wikis (which answer 404 for pages that don't exist yet). It remembers the URL per tab in `storage.session` (`retrievedTabs`): when the same URL fails again in that tab (going back, reloading), nothing happens, so the user can see the dead page. Otherwise it opens the default archive service in that tab, or only shows a notification when automatic retrieval is off. The mark is removed when the tab goes to another URL that is not an archive, or is closed.

## Messages

Content script → background (`runtime.onMessage`, only from the content script of this add-on):

| Type | |
|------|-|
| `openArchive` `{ service, url }` | `url` is the URL in the selected text, or `null` for the page |
| `search` | search for the page (`buildSearchQuery()`) |
| `closeTab` | |
| `copyPageUrl` `{ close }` | copy the URL (the long link on archive.today), and close the tab when `close` is true; returns whether it was copied |
| `readClipboard` | returns the text on the clipboard, or `null` |

Background → content script (`tabs.sendMessage`), all return `null` when there is no answer:

| Type | |
|------|-|
| `getPageInfo` | `{ invalid, talkUrl, originalUrl }` |
| `getSelectionLinks` | the links in the selection, sorted and without duplicates |
| `getArchiveTodayListing` | `{ state: "found" \| "none" \| "unknown", firstSnapshot }` |
| `getLongLink` | the long link of an archive.today page (`#SHARE_LONGLINK`) |
| `copy` `{ text }` | copies the text from the page, when the background can't write to the clipboard |

Content script messages are answered with `sendResponse()`, because Chrome ignores a returned promise.

## Clipboard

Firefox: the background uses `navigator.clipboard` (permissions `clipboardRead` and `clipboardWrite`). A service worker has no clipboard, so in Chrome `offscreen-clipboard.js` opens `offscreen.html` (permission `offscreen`, reason `CLIPBOARD`), sends it `{ target: "offscreen", type: "copy", text }` or `{ target: "offscreen", type: "paste" }`, and closes it again. Requests run one after another, because there can only be one offscreen document. When that fails, the content script of the tab copies the text.

The content script only runs in the top frame, and not on pages where the browser doesn't allow content scripts (about: and chrome:// pages, error pages, addons.mozilla.org, the Chrome Web Store). The background works without it: for example the toolbar button then opens a new tab.

## Icons and notifications

With the icon theme `auto`, the toolbar button in Firefox uses `theme_icons` of the manifest (light icons on a dark theme), and notifications use the light icon when `prefers-color-scheme` is dark. Chrome has no `theme_icons` and its service worker can't see the color scheme, so there `auto` uses the dark icons. The other themes set the icon with `action.setIcon()`, with a path from the root of the extension (`/icons/...`): Chrome resolves a relative path from the folder of the service worker. The toolbar button is disabled on pages that are not http or https. Notifications are replaced per kind (`getarchive-<kind>`) and closed after 5 seconds (8 for automatic retrieval).