# Get Archive

Get Archive opens an archived copy of a webpage from the [Wayback Machine](https://web.archive.org/) (archive.org), [archive.today](https://archive.is/) (archive.is) or [WebCite](https://www.webcitation.org/) (webcitation.org). Useful for dead links: when a page can't be loaded or returns an error like 404, Get Archive opens the archived copy for you.

[Download for Firefox][] (Firefox 140 or newer).

Chrome, Edge and other Chromium-based browsers (version 121 or newer): download `get_archive-<version>.chrome.zip` from [Releases](https://github.com/Smile4ever/Get-Archive/releases), unzip it, open `chrome://extensions`, turn on Developer mode and click Load unpacked → the unzipped folder. See [Browser support](docs/browser-support.md) for the differences with Firefox.

[Download for Firefox]: https://addons.mozilla.org/en-US/firefox/addon/get-archive/

![The options page of Get Archive](images/options.png)

## How to use it

* **Click the toolbar button** to open the current page in the default archive service (archive.org by default). On a dead page or an archived page, the archive opens in the same tab, otherwise in a new tab.
* **Right-click the toolbar button** to choose another archive service.
* **Right-click a link, a page or selected text** → Get Archive.org, Get Archive.is or Get WebCitation.org. A selection with several links opens one tab per link. The same menu has Save into Archive.org and Save into Archive.is, and a search for the page.
* **Automatic retrieval**: when a page can't be loaded (server not found, connection refused, timeout) or the server returns an error like 404, 410 or 503, the archived copy from the default archive service opens in the same tab. Go back to see the dead page again; Get Archive doesn't open the archive a second time. Turn this off in the options to get a notification instead.
* When an archived page has loaded, its URL is **copied to the clipboard**. On archive.is, Get Archive opens the first snapshot from the list of snapshots, and copies the long link with the date and the original URL.

Get Archive doesn't open the archive automatically for form submissions, local addresses (localhost, 192.168.x.x and so on), wikis, archive pages, and Cloudflare's "checking your browser" pages.

## Keyboard shortcuts

All shortcuts are off after a new install: turn off **Disable all shortcuts** on the Shortcuts tab of the options page.

![The Shortcuts tab of the options page](images/options-shortcuts.png)

| Keys | What it does |
|------|--------------|
| Ctrl+3, Ctrl+4, Ctrl+5 | Open the selected link or the current page in archive.org, archive.is or webcitation.org. You can change these shortcuts on the options page. |
| 3, 4, 5 | Open the current page in archive.org, archive.is or webcitation.org (also on the numeric keypad and on AZERTY keyboards) |
| g | Search for the page with the search engine of the options (not on feedly.com). For a PDF, it searches for the file name. |
| c | On an archived page: copy the URL and close the tab |
| x | Close the tab |
| Ctrl+C | Copy the URL of the page when no text is selected (can be turned off) |
| Insert | In a text field: paste the URL from the clipboard without spaces |
| Pause | In a text field: paste the URL from the clipboard. On nl.wikipedia.org an archived URL becomes `\|archiefurl=… \|archiefdatum=… \|dodeurl=ja`, another URL becomes `<!-- Actuele link: … -->`. |
| Alt+L | Find the pages of nl.wikipedia.org that link to the current page (Special:LinkSearch) |

The keys 3, 4, 5, g, c and x work when no text is selected and no text field has focus. Shortcuts don't work on pages of the browser itself (like error pages, about: and chrome:// pages), on addons.mozilla.org and on the Chrome Web Store.

## Privacy

Get Archive doesn't collect or send any data. It needs access to all websites to see when a page fails to load, and to read the page for the keyboard shortcuts. Get Archive only opens archive.org, archive.is, webcitation.org or a search engine when you ask for it, or when a page fails to load and automatic retrieval is on.

## Options

The options page has the tabs Preferences, Shortcuts and Appearance. Changes are kept until you click Save preferences (or press Ctrl+S); the bar at the bottom shows when there are unsaved changes. The language of the options page can be chosen at the top right (the language of the browser by default).

* **Default archive service**: used by the toolbar button and by automatic retrieval.
* **Automatic retrieval** (on by default): see [How to use it](#how-to-use-it).
* **Open new tabs after the current tab** (on by default): as related tabs, instead of at the end.
* **Open a snapshot on archive.is automatically** (on by default): skip the list of snapshots on archive.is. When there is no snapshot, a notification tells you.
* **Copy the long link on archive.is** (on by default): https://archive.is/20190101120000/https://example.com/ instead of https://archive.is/AbCdE. The long link is added to the history, so the address bar finds it.
* **Search engine**: Google (default), DuckDuckGo, Bing or the default search engine of the browser.
* **Context menu**: the archive services in the context menu (archive.org and archive.is by default).

Shortcuts: see [Keyboard shortcuts](#keyboard-shortcuts). A shortcut needs a modifier key (Ctrl, Alt, Shift or Meta) and one key, for example Ctrl+3 or Alt+Shift+A; leave a field empty to use no shortcut. With **Not in text fields** (on by default), Ctrl+C in a text field always copies as usual.

Appearance: the **icon theme** of the toolbar button and the notifications. By default the icons follow the theme of the browser (in Chrome: always dark icons, see [Browser support](docs/browser-support.md)).

## Documentation

* [Browser support](docs/browser-support.md): Firefox and Chrome
* [Architecture](docs/architecture.md): how Get Archive works
* [Development](docs/development.md): build, test and release

## History

Get Archive started in 2015 as a XUL add-on (its code is in [firefoxaddons](https://github.com/Smile4ever/firefoxaddons/tree/master/GetArchive-xul)). Version 3.0 (2017) was a WebExtension, version 2026.11.30 uses Manifest V3, and 2026.11.30.1 added the Chrome version. See the [changelog](CHANGELOG.md).

Automatic retrieval was based on [Error 404 Wayback Machine](https://addons.mozilla.org/en-US/firefox/addon/error-404-wayback-machine/) (AGPL-3).