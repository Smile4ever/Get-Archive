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
  keyutils.js                 parses shortcuts like "Ctrl+3", matches them with a keydown event, and records them (options page)
  getarchive.js               keyboard shortcuts, paste, reading the page for the background
  archiveorg.js               archive.org only, at document_start: hides the donation banner (an option); on the Wayback Machine as soon as the parser adds it, before the toolbar moves it into a closed shadow root
manifest.json                 Firefox and Chrome, Manifest V3; scripts/build.js makes a zip for each browser
options.html, options.js      options page in its own tab, with the tabs #preferences, #menus, #shortcuts and #appearance
offscreen.html                Chrome: the offscreen document for the clipboard
popup.html, popup.js          the popup of the toolbar button: the menu (getarchive_toolbar_action), or what is left on a page that archive.org doesn't have
```

Every file is a plain script that adds itself to `globalThis.GetArchive` (`GetArchive.defaults`, `GetArchive.services`, ...) and, in Node, to `module.exports`. The background and the content script load the core files before their own file (see `manifest.json`); the options page loads `defaults.js` and `keyutils.js`. The code uses `browser`; in Chrome, where there is no `browser`, the background, the content script and the options page use `chrome` instead (Chrome 121 and newer return promises too).

## Firefox and Chrome

`manifest.json` works in both browsers, so the repository can be loaded without a build. Firefox uses `background.scripts` and ignores `service_worker`; Chrome 121 and newer use `service_worker` and ignore `scripts`. `scripts/build.js` makes a clean manifest for each browser:

* Firefox: without `service_worker` and `minimum_chrome_version`
* Chrome: without `background.scripts`, `browser_specific_settings` and `action.theme_icons`, with the permission `offscreen` (not in `manifest.json`, because Firefox warns about permissions it doesn't know), plus the Chrome-only files (`offscreen.html`, `chrome-sw.js`, `offscreen-clipboard.js`, `offscreen.js`)

`background.js` checks for `runtime.getBrowserInfo()` (Firefox only) for what Chrome doesn't support: icons in the context menu, the context menu on a tab and the filter of `tabs.onUpdated`. See [Browser support](browser-support.md) for what users notice.

## Background lifecycle

The background is non-persistent: Firefox can stop the event page when it is idle, and Chrome stops the service worker after 30 seconds without events. Therefore:

* All listeners are registered synchronously when the script starts.
* The preferences are loaded once into a state (`ensureState()`) and reloaded on `storage.onChanged`, which also rebuilds the context menus. The options page only writes to `storage.local`.
* Data per tab is kept in `storage.session`, not in variables (see [Automatic retrieval](#automatic-retrieval)). Changes to these maps run one after another (`updateSessionMap()`), so two tabs that change the same map at the same time don't lose a change.
* `runtime.onInstalled` builds the context menus. After an update it runs `upgrade()` (see [Preferences](#preferences)).
* The menu items that get or save with the archive of the current page are hidden (`getMenuVisibility()`): in Firefox when the menu opens (`contextMenus.onShown` and `refresh()`), in Chrome for the active tab (`tabs.onActivated`, `tabs.onUpdated`, `windows.onFocusChanged`).

## Preferences

The keys in `storage.local` are the same as in version 4.0.0, so preferences are kept. `validPrefs()` returns a complete set: unknown keys are dropped, and a value with the wrong type or an unknown choice falls back to the default.

| Key | Default | |
|-----|---------|-|
| `getarchive_default_archive_service` | `archive.org` | `archive.org`, `archive.is` or `webcitation.org` |
| `getarchive_automatic_retrieval` | `true` | |
| `getarchive_related_tabs` | `true` | open new tabs after the current tab |
| `getarchive_archivetoday_domain` | `archive.is` | the domain of archive.today that is opened and copied (`services.setArchiveTodayHost()`); one of `ARCHIVE_TODAY_HOSTS`. The service id stays `archive.is`, the name shown is archive.today |
| `getarchive_automatic_forward` | `true` | open the first snapshot of an archive.today listing |
| `getarchive_prefer_long_link` | `true` | copy the long archive.today link |
| `getarchive_hide_donation_banner` | `true` | hide `div#donato` on archive.org (`src/content/archiveorg.js`) |
| `getarchive_search_engine` | `google` | the search engine of the key g: `auto` (the default search engine of the browser), `google`, `duckduckgo`, `bing`, `brave`, `startpage`, `ecosia`, `qwant`, `wiki` (the search of `getarchive_wiki`) or the id of a custom one |
| `getarchive_key_search_choose` | `false` | the key g shows a picker of `getarchive_search_engines_menu` (in a closed shadow root, `showSearchPicker()` in getarchive.js) when it has several; the choice is sent as `{ type: "search", engine }` |
| `getarchive_search_engines_menu` | `[getarchive_search_engine]` | the search engines in the context menu (`search:<id>`), in this order; when it was never saved, the menu shows `getarchive_search_engine`, as before |
| `getarchive_custom_search_engines` | `[]` | `{ id: "custom-…", name, url }`, the url has %s for the search terms (`isSearchUrl()`); `validPrefs()` drops invalid ones and ids that no longer exist |
| `getarchive_show_contextmenu_item_archiveorg`, `..._archiveis`, `..._webcitation` | `true`, `true`, `false` | |
| `getarchive_toolbar_action` | `open` | a click on the toolbar button: `open`, `copy` (`copyArchiveLinks()`), `save` (archive.org when the default is WebCite) or `menu`: `popup.html` is the popup of all tabs, and of every tab with a popup of its own (`toolbarPopup()`, `setTabPopup()`, `updateTabPopups()`) |
| `getarchive_show_contextmenu_item_copylink`, `getarchive_show_actionmenu_item_copylink` | `true`, `true` | the submenu Copy archive link (`copylink:<service>`, `actioncopy:<service>`, archive.org and archive.today): `copyArchiveLinks()` copies the URL of a snapshot, without opening it: `findSnapshot()` asks archive.org (availability API, unless the archive check knows it) or archive.today (always `https://archive.today/timemap/<url>`: archive.is and archive.ph answer with a captcha; the newest memento as the long link on the domain of the options, `parseArchiveTodayTimemap()`) when the user copies. Never a listing or redirect link: no snapshot offers to save, a captcha says so and its click opens the archive (`notify_snapshot_captcha`), no answer copies nothing (`notify_snapshot_failed`). At most 10 links (`COPY_MAX`). The user waits for it: a notification (`notify_copy_waiting`) and the badge … on the tab (`showBusy()`) at once, a timeout of 15 seconds (`COPY_TIMEOUT`), and every end (also an error) has a notification and ✓ or !. The menu of the toolbar button has at most 6 items at the top (`ACTION_MENU_LIMIT`): the separator goes first |
| `getarchive_show_contextmenu_item_copy`, `..._paste` | `true`, `true` | Copy URL and close tab (archive pages, `documentUrlPatterns`), Paste URL and Paste as archive reference (text fields; the last only on `getarchive_wiki`) |
| `getarchive_show_actionmenu_item_archiveorg`, `..._archiveis`, `..._webcitation`, `..._options`, `..._help` | `true`, `true`, `false`, `true`, `true` | the menu of the toolbar button; `..._options` only in Firefox; Help opens the README (the user guide) |
| `getarchive_disable_all_shortcuts` | `false` | |
| `getarchive_key_services`, `..._search`, `..._copy_close`, `..._close_tab`, `..._insert`, `..._pause`, `..._linksearch` | all `false` | the single keys 3/4/5, g, c, x, Insert, Pause and Alt+L, each on or off |
| `getarchive_archiveorg_keyboard_shortcut`, `getarchive_archiveis_...`, `getarchive_webcitation_...` | `Ctrl+3`, `Ctrl+4`, `Ctrl+5` | older versions saved `CTRL+3`: the same shortcut (`formatShortcut()`) |
| `getarchive_archiveorg_keyboard_shortcut_enabled`, `getarchive_archiveis_...`, `getarchive_webcitation_...` | all `true` | each shortcut above on or off |
| `getarchive_enable_ctrl_c`, `getarchive_require_focus` | `false`, `true` | |
| `getarchive_icon_theme` | `auto` | `auto`, `dark`, `light`, `dark_notiflight` or `light_notifdark` |
| `getarchive_wayback_snapshot` | `oldest` | `oldest` (`/web/1/`), `newest` (`/web/2/`) or `calendar` (`/web/*/`), see `services.setWaybackMode()` |
| `getarchive_copy_on_load` | `true` | copy the URL when an archive that Get Archive opened has loaded (`onArchiveLoaded()`); the key c and Copy URL and close tab always copy |
| `getarchive_notify_copy`, `..._retrieval`, `..._errors` | all `true` | the groups of `notify(kind, group, …)`: copied, a page could not be loaded, errors (not copied, not found, unsupported page). The badge ✓/! stays |
| `getarchive_retrieval_errors` | `all` | `all` (`HTTP_FAIL_CODES`, `NETWORK_FAIL_ERRORS`) or `gone` (404, 410, unknown host) |
| `getarchive_retrieval_exclude` | `*wiki*.org` | sites without automatic retrieval, one per line (`isExcludedHost()`): `*` matches anything, a site covers its subdomains, a pasted URL counts as its host, `#` starts a comment |
| `getarchive_open_in_background` | `false` | new tabs of archives and searches open with `active: false` |
| `getarchive_wiki` | `nl.wikipedia.org` | the wiki of Pause, Alt+L and Paste as archive reference; one of `services.WIKIS` (nl, en, de), which has its citation template |
| `getarchive_check_archives` | `true` | ask archive.org (availability API) whether it has the current page, see [Archive checks](#archive-checks) |
| `getarchive_show_webcitation` | `false` | WebCite in the menus, the shortcuts and as default archive service; `migrate()` turns it on for whoever used WebCite. A hidden WebCite as default archive service falls back to archive.org |
| `getarchive_language` | `""` | language of the options page only; `""` is the language of the browser |

`migrate()` runs every time the state loads: it removes the keys of Google Cache and the misspelled key `getarchive_defauflt_archive_service` of version 3, and changes the default archive service Google Cache into archive.org. It also turns on `getarchive_show_webcitation` once (while it isn't stored) for whoever had a WebCite menu item or WebCite as default archive service. `upgrade()` runs once, after an update:

* From a version before 2026.12.2: everybody gets the new defaults of the shortcuts, also when other values were stored (the options page stores every preference): `getarchive_disable_all_shortcuts` and `getarchive_enable_ctrl_c` become `false`. So only Ctrl+3, Ctrl+4 and Ctrl+5 work; the single keys are new and off by default. Custom key combinations stay.
* From a version before 2026: `getarchive_icon_theme` `dark`, the old default that the old options page saved with the other preferences, becomes `auto` once.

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
## Archive checks

`getarchive_check_archives` is on by default, so manifest.json declares `data_collection_permissions`: `browsingActivity` (Firefox shows it when Get Archive is installed). With it on, `checkArchive(url)` in background.js asks only archive.org, with a timeout of 3 seconds: `https://archive.org/wayback/available?url=…` (with `&timestamp=1` when the oldest snapshot opens), read by `services.parseWaybackCheck()`. archive.today is never asked: it has no API and limits such questions.

A result is `{ state: "found" | "none", date, url }` or `null` (unknown). Results are kept for an hour in `storage.session` (`archiveChecks`, at most 200 URLs); an unknown result is not kept. Local addresses and pages of the archives are never sent (`isGoodToArchive(url, "")`).

* Only the current page: `checkActiveTab()` runs when a page is in front (`showMenusForActiveTab()`: a new URL in the active tab, another tab or window), when it has loaded (Firefox resets the badge of a tab then) and after the menus were rebuilt (`checkFrontPage()`). Links and the context menus are never checked; an answer for a page that is no longer in front changes nothing.
* The toolbar button of that tab (`showIndicator()`): the badge ✓ (green) or ✕ (red) and the tooltip "Get Archive – archive.org: <date>", set per tab (`tabId`), so other tabs keep theirs. The flash ✓/! after copying (`flashBadge()`) shows on such a tab too, and its badge comes back afterwards.
* The title of Get archive.org in the menu of the toolbar button shows the date or "not archived" (`setCheckTitle()`), set before the menu opens, so an open menu never changes.
* A click on the toolbar button must open the popup in its click handler: a browser only allows `action.openPopup()` there, not after waiting. Firefox removes the popup of a tab when a page loads, so a click can come to `onClicked` before `showIndicator()` set it again: `openPopupAtOnce()` then reads the answer from memory (`knownChecks`, at most 200), sets the popup and opens it without awaiting anything.
* The popup: on a tab where archive.org answered "none" and archive.org is the default archive service, `showIndicator()` sets `popup.html` as the popup of the toolbar button for that tab (`action.setPopup`, `""` removes it again). `popup.html` is also the `default_popup` of the manifest, so the browser always opens it, even while the background sleeps (Firefox opened nothing every other click in "menu" when the event page had to wake up and set the popup first); `loadState()` removes it (`""`) where a click opens, copies or saves. When the popup opens where it shouldn't (before the background removed it), it sends `{ type: "popup", action: "click", tabId }`, the background runs `onActionClicked()` and the popup closes (`showsMenu()` in popup.js, the same rule as `toolbarPopup()`). The popup reads itself what to show (`readInfo()` in popup.js: the options in storage.local, the check of the page in storage.session `archiveChecks`, with the same hour as `CHECK_TTL`) and shows everything or what is left at once, without the background: in Chrome the service worker is often asleep, and waiting for it kept the popup empty. Only when storage can't be read it asks `{ type: "popup", action: "info", tabId }` (not archived, default archive service). Its buttons send `{ type: "popup", action: "get" | "copy" | "save" | "search", service, tabId }`; the background answers messages without a tab only for that type (`onPopupMessage()`).
* `openArchive()`, only for the current page (target kind `page`) and archive.org: when it answered "none", the archive doesn't open. A click on the toolbar button that came before the answer opens the popup (`action.openPopup()`, when the browser allows it); otherwise a notification offers to save the page (`offerSave()`, `notifications.onClicked`).
* `retrieve()`: when archive.org is the default archive and answered "none", archive.today opens instead.
