# Get Archive

Get Archive opens an archived copy of a webpage from the [Wayback Machine](https://web.archive.org/) (archive.org), [archive.today](https://archive.today/) or [WebCite](https://www.webcitation.org/) (webcitation.org). It's made for dead links: when a page can't be loaded or returns an error like 404, Get Archive opens the archived copy for you, and copies its link so you can paste it right away.

* [Install for Firefox][] (Firefox 140 or newer)
* Chrome, Edge and other Chromium-based browsers (version 121 or newer): download `get_archive-<version>.chrome.zip` from [Releases](https://github.com/Smile4ever/Get-Archive/releases), unzip it, open `chrome://extensions`, turn on Developer mode and click Load unpacked → the unzipped folder. See [Browser support](docs/browser-support.md) for the differences with Firefox.

[Install for Firefox]: https://addons.mozilla.org/en-US/firefox/addon/get-archive/

This page is also the user guide: **Help** in the menu of the toolbar button and at the top of the options page open it. Questions, problems or ideas? See [Feedback](#feedback).

![The options page of Get Archive](images/options.png)

## User guide

* [Open an archived copy](#open-an-archived-copy)
* [Dead links: automatic retrieval](#dead-links-automatic-retrieval)
* [Copy the link of an archived page](#copy-the-link-of-an-archived-page)
* [Save a page into an archive](#save-a-page-into-an-archive)
* [Search for a page](#search-for-a-page)
* [For Wikipedia editors](#for-wikipedia-editors)
* [Keyboard shortcuts](#keyboard-shortcuts)
* [Options](#options)
* [Troubleshooting](#troubleshooting)

### Open an archived copy

There are three ways:

* **Click the toolbar button** (the building with columns). By default it opens the current page in the default archive service (in the options it can also copy the archive link, save the page, or show a menu): the Wayback Machine, unless you chose another one in the options. On a dead page or on a page of an archive, the archive opens in the same tab; otherwise in a new tab next to the current one.
* **Right-click the toolbar button** and choose the archive: Get archive.org or Get archive.today (and Get WebCitation.org when WebCite is shown). This menu also has Help, and in Firefox Options.
* **Right-click a link, a page or selected text** and choose Get Archive → Get archive.org or Get archive.today. On a link, the archive opens for the link. On selected text with a web address, for that address. On a selection with several links, one tab per link.

The Wayback Machine opens its oldest copy of the page: the page as it was before the site changed. In the options you can choose the newest copy instead, or its calendar with all copies. Use its timeline at the top to go to another date. archive.today shows a list when it has several copies of a page; Get Archive opens the first one for you (see [Options](#options)).

On a page of an archive, the menus don't show Get and Save into for that same archive: on the Wayback Machine, for example, you see archive.today, not the Wayback Machine again.

### Dead links: automatic retrieval

When a page can't be loaded (the server doesn't exist, refuses the connection or doesn't answer) or the server returns an error like 404, 410 or 503, Get Archive opens the archived copy from the default archive service in the same tab, and a notification tells you why. In the options, **Dead pages** can limit this to pages and sites that are really gone (404, 410 and a server that doesn't exist), so a server that is busy for a moment isn't sent to the archive.

* **Go back** to see the dead page again: Get Archive doesn't open the archive a second time for that page.
* Not opened automatically: forms you sent, local addresses (localhost, 192.168.x.x and so on), pages of the archives themselves, Cloudflare's "checking your browser" pages, and the sites of **Skip these sites** in the options. That list has `*wiki*.org` by default, because a wiki answers 404 for a page that doesn't exist yet; add your own sites, one per line (`example.com` also covers `www.example.com`, `*` matches anything).
* Don't want this? Turn off **Automatic retrieval** in the options. You then get a notification, and click the toolbar button when you want the archive.

### Copy the link of an archived page

When an archived page has loaded after you opened it with Get Archive, its link is **copied to the clipboard** (turn off **Copy the URL of the archived page** in the options if you don't want that). A notification shows the title, the link and the date of the copy, and the toolbar button shows ✓ for a few seconds (! when copying didn't work). On archive.today, Get Archive copies the long link with the date and the original address, like `https://archive.is/20190101120000/https://example.com/`, instead of the short link `https://archive.is/AbCdE`.

To copy the link of an archived page yourself, right-click the page → **Copy URL and close tab**, or turn on the key **c** (copy and close) or **Ctrl+C** (copy) in the options.

### Copy the archive link without opening it

The archive can be slow. Right-click a page, a link or a selection, or the toolbar button → **Copy archive link** → archive.org or archive.today: the link of a snapshot goes to the clipboard, without opening the archive: for archive.org the oldest or newest snapshot (see Options; the one that the archive check found when it is known), for archive.today its newest snapshot, as the long link with the date (like `https://archive.is/20190101120000/https://example.com/`). Get Archive asks the archive for it when you copy. Never the listing or search page of an archive: when the archive has no snapshot, a notification offers to save the page; when it doesn't answer (archive.today sometimes asks for a captcha), nothing is copied and a notification says so. A selection with several links gives one link per line (at most 10).

### Save a page into an archive

Right-click a page or a link → **Save into archive.org** or **Save into archive.today**. The archive makes a new copy of the page, in a new tab. Do this for pages you may want to cite later: a page that is already gone can't be saved anymore.

### Search for a page

Right-click → **Search with …**: searches for the page or the link, so you find where it moved to. Get Archive searches for:

* the selected text, when you selected text;
* for a PDF: its file name (on the same site, or anywhere when the link is on an archive);
* otherwise the words of the address.

Choose in the options which search engines the menu shows, and add your own (see [Options](#options)). The key **g** searches with the default search engine; or turn on **Choose the search engine** (Shortcuts tab): g then shows the search engines you ticked, and **1**, **2**, **3**… or a click picks one (Escape closes it). On the edit page of a wiki, the results open in a new tab, so your unsaved changes stay.

### For Wikipedia editors

Choose **your wiki** in the options: nl.wikipedia.org (the default), en.wikipedia.org or de.wikipedia.org.

* **Paste URL** (right-click in a text field, or the key **Insert**): pastes the link from the clipboard without spaces.
* **Paste as archive reference** (right-click in a text field on your wiki, or the key **Pause**): an archived link becomes the archive parameters of the citation template, another link a comment:
  * nl.wikipedia.org, {{Citeer web}}: `|archiefurl=… |archiefdatum=… |dodeurl=ja`, `<!-- Actuele link: … -->`
  * en.wikipedia.org, {{Cite web}}: `|archive-url=… |archive-date=2019-01-02 |url-status=dead`, `<!-- Current link: … -->`
  * de.wikipedia.org, {{Internetquelle}}: `|archiv-url=… |archiv-datum=2019-01-02 |offline=ja`, `<!-- Aktueller Link: … -->`
* **Alt+L** finds the pages of your wiki that link to the current page (Special:LinkSearch).
* On a talk page of nl.wikipedia.org with one "Dode link" section, the toolbar button opens the archive of that dead link.

### Keyboard shortcuts

By default only **Ctrl+3**, **Ctrl+4** and **Ctrl+5** work. Turn on Ctrl+C and the other keys one by one on the Shortcuts tab of the options; the switch **Keyboard shortcuts** at the top turns them all off.

![The Shortcuts tab of the options page](images/options-shortcuts.png)

| Keys | Where | What it does |
|------|-------|--------------|
| Ctrl+3, Ctrl+4, Ctrl+5 | every page | Open the selected link or the current page in archive.org, archive.today or webcitation.org (Ctrl+5 and 5 only when WebCite is shown) |
| 3, 4, 5 | every page | Open the current page in archive.org, archive.today or webcitation.org (also on the numeric keypad and on AZERTY keyboards) |
| g | every page | Search for the page with the default search engine, or choose one with 1, 2, 3… (not on feedly.com) |
| Ctrl+C | every page | Copy the address of the page when no text is selected |
| x | every page | Close the tab, without asking |
| Alt+L | every page | Find the pages of your wiki that link to the current page |
| c | archived page | Copy the address and close the tab |
| Insert | text field | Paste the link from the clipboard without spaces |
| Pause | text field | Paste the link as an archive reference (see [For Wikipedia editors](#for-wikipedia-editors)) |

The keys on every page work when no text is selected and no text field has focus. Shortcuts don't work on pages of the browser itself (error pages, about: and chrome:// pages), on addons.mozilla.org and on the Chrome Web Store.

### Options

Open the options with **Options** in the menu of the toolbar button (Firefox), or via the add-ons page of the browser (Firefox: Add-ons and themes → Get Archive → Options; Chrome: Extensions → Get Archive → Details → Extension options). Every change is saved right away. At the bottom, **Undo changes** puts back the options as they were when you opened the page, and **Restore defaults** puts back all options. The language of the options page can be chosen at the top right. **Export** saves all options in a file and **Import** loads them again, for example in another browser; Undo changes puts back the previous options after an import.

**Preferences**

* **Default archive service**: used by the toolbar button and by automatic retrieval.
* **Toolbar button**: what a click does with the default archive service: **open the archive** (the default), **copy the archive link** without opening it, **save the page into the archive**, or **show a menu** with all of these for archive.org and archive.today, and a search.
* **Automatic retrieval** (on by default), **Dead pages** (which errors count) and **Skip these sites**: see [Dead links](#dead-links-automatic-retrieval).
* **Copy the URL of the archived page** (on by default): see [Copy the link](#copy-the-link-of-an-archived-page).
* **Open new tabs after the current tab** (on by default), instead of at the end. **Open new tabs in the background** (off by default): archives and searches in a new tab don't take you away from the current tab.
* **Notifications**: turn off the notifications you don't want: the link was copied, a page could not be loaded, something didn't work.
* **Search engines**: tick the search engines that the context menu shows, so you choose one when you search: Google (by default), DuckDuckGo, Bing, Brave Search, Startpage, Ecosia, Qwant, the search of your wiki, the default search engine of the browser, and your own. To add one, search on the site, copy the address of the results and put `%s` where your search terms are, for example `https://nl.wikipedia.org/w/index.php?search=%s`. The **default** one is used by the key g; when the key g is off, the options say so.
* **Check whether archive.org has the current page** (on by default; it sends the address of every page you visit to archive.org, see [Privacy](#privacy)): as soon as a page is in front, Get Archive asks archive.org whether it has it. The toolbar button then shows **✓** (green) when archive.org has the page and **✕** (red) when it hasn't; its tooltip and its menu show the date of the newest copy. When archive.org doesn't have the page, a click on the toolbar button shows what you can do instead: **Save into archive.org**, **Get archive.today**, **Save into archive.today** or **Search for the page** (the menus offer to save it with a notification), and automatic retrieval opens archive.today instead. Links (in the context menu) and archive.today are never checked.
* Wayback Machine: which **snapshot** opens: the oldest (the default), the newest or the calendar with all snapshots. **Hide the donation banner** (on by default).
* archive.today: the **domain** that Get Archive opens and copies (archive.is by default; also archive.ph, archive.today, archive.li, archive.vn, archive.fo and archive.md). **Open a snapshot automatically** skips the list of copies (on by default). **Copy the long link** (on by default).
* WebCite: **Show WebCite** (off by default). WebCite no longer archives new pages, so it is hidden from the menus, the shortcuts and the default archive service until you turn this on. If you used WebCite before, it stays shown.
* Wiki: **your wiki**, see [For Wikipedia editors](#for-wikipedia-editors).

**Context menus**: what the menu of a page, link, selection or text field shows (the archives, Copy URL and close tab, Paste URL), and what the menu of the toolbar button shows (the archives, Options, Help). A preview shows each menu as it will look.

**Shortcuts**: see [Keyboard shortcuts](#keyboard-shortcuts). To change a shortcut, click its field and press the new shortcut: Escape keeps the old one, Backspace removes it. A shortcut needs Ctrl, Alt or Meta and one key. The field warns when the browser keeps a shortcut for itself (like Ctrl+T or Ctrl+W), or when another shortcut or Ctrl+C uses it too. With **Not in text fields** (on by default), Ctrl+C in a text field always copies as usual.

**Appearance**: the icon theme of the toolbar button and the notifications. By default the icons follow the theme of the browser (in Chrome: always dark icons).

### Troubleshooting

* **The link was copied, but I saw no notification.** Look at the toolbar button: it shows ✓ for a few seconds. Notifications can be hidden by the system, for example by Do not disturb (Windows: Settings → System → Notifications).
* **archive.today doesn't load or asks for a captcha every time.** Choose another domain of archive.today in the options, for example archive.ph.
* **A keyboard shortcut does nothing.** Check that the switch Keyboard shortcuts is on and the shortcut is ticked on the Shortcuts tab. The browser keeps some shortcuts for itself (the field warns about those), and shortcuts don't work on the browser's own pages.
* **A dead page didn't open in the archive.** Is Automatic retrieval on? Some pages are left out on purpose (see [Dead links](#dead-links-automatic-retrieval)). Click the toolbar button to open the archive yourself.
* **The archive has no copy of the page.** Try another archive (right-click the toolbar button), or search for the page: it may have moved.

## Feedback

Found a problem, or have an idea? [Open an issue on GitHub](https://github.com/Smile4ever/Get-Archive/issues) (also via **Feedback** at the top of the options page). Tell which browser and version of Get Archive you use (the version is next to the name on the options page), and which page it was about.

## Privacy

Get Archive doesn't collect any data for itself. It needs access to all websites to see when a page fails to load, and to read the page for the keyboard shortcuts. Get Archive only opens archive.org, archive.today, webcitation.org or a search engine when you ask for it, or when a page fails to load and automatic retrieval is on. **Check whether archive.org has the current page** is on by default: the address of every page you visit is then sent to archive.org (never local addresses, never links, and never to archive.today), which Firefox shows when you install Get Archive. Turn it off in the options if you don't want that.

## Documentation

* [Browser support](docs/browser-support.md): Firefox and Chrome
* [Architecture](docs/architecture.md): how Get Archive works
* [Development](docs/development.md): build, test and release

## History

Get Archive started in 2015 as a XUL add-on (its code is in [firefoxaddons](https://github.com/Smile4ever/firefoxaddons/tree/master/GetArchive-xul)). Version 3.0 (2017) was a WebExtension, version 2026.11.30 uses Manifest V3, and 2026.11.30.1 added the Chrome version. See the [changelog](CHANGELOG.md).

Automatic retrieval was based on [Error 404 Wayback Machine](https://addons.mozilla.org/en-US/firefox/addon/error-404-wayback-machine/) (AGPL-3).
