2026.12.2
=====
* Wayback Machine: new option for the snapshot that opens: the oldest (the default; before, the one closest to 2005), the newest, or the calendar with all snapshots
* New option "Copy the URL of the archived page": turn off copying after an archive has loaded (the key c and the context menu still copy)
* New option "Notifications": turn off the notifications you don't want (copied, page not loaded, errors). The toolbar button still shows ✓ or !.
* Automatic retrieval: new option "Dead pages" to only retrieve pages and sites that are really gone (404, 410, unknown server), and "Skip these sites" with your own list of sites (by default wikis on .org, as before)
* For Wikipedia editors: choose your wiki (nl.wikipedia.org, en.wikipedia.org or de.wikipedia.org) for the key Pause, Alt+L and "Paste as archive reference", with the citation template of that wiki
* WebCite no longer archives new pages and is hidden until you turn on "Show WebCite". If you used it (its menu item or as default archive service), it stays shown.
* New option "Open new tabs in the background"
* Options page: Export and Import of all options, for another browser or computer
* New option "Check whether archive.org has the current page" (on by default; it sends the address of the pages you visit to archive.org, which Firefox shows at the install): the toolbar button shows ✓ (green) or ✕ (red), its tooltip and menu the date of the newest copy. When archive.org doesn't have the page, the toolbar button shows the remaining options (save into archive.org, get or save into archive.today, search), and automatic retrieval opens archive.today instead. Links and archive.today are never checked.
* The key g can show a choice of the search engines you ticked (then 1, 2, 3…), instead of always using the default one
* New search engines: Brave Search, Startpage, Ecosia, Qwant and the search of your wiki
* archive.org is written archive.org everywhere (it was Archive.org in the menus)
* New option "Toolbar button": what a click does with the default archive service: open it (as before), copy its link, save the page into it, or show a menu with all of these for archive.org and archive.today
* Copy archive link (context menu and menu of the toolbar button): the link of a snapshot of archive.org or archive.today (the long link with the date) on the clipboard, without opening the archive, which can be slow. archive.today is always asked on archive.today itself (archive.is and archive.ph answer with a captcha), the copied link has the domain of the options. When archive.today still asks for its security check (captcha), the notification says so, and a click on it opens archive.today for the page.
* The options say when the key g is off, so the default search engine isn't used
* Firefox: Options in the menu of the toolbar button (right-click), to open the options page quickly. Chrome already has it.
* New option "Menu of the toolbar button": choose which archive services (and in Firefox, Options) that menu shows. WebCite is no longer in that menu by default.
* The options page has a new tab Context menus, with the context menu and the menu of the toolbar button
* Translations in German, Spanish, French, Italian, Polish, Brazilian Portuguese, Russian, Japanese and Korean
* New option "Hide the donation banner on archive.org" (on by default)
* Context menu: "Copy URL and close tab" on an archived page (like the key c), "Paste URL" in a text field (like Insert) and on nl.wikipedia.org "Paste as archive reference" (like Pause). Both can be turned off in the options.
* Each keyboard shortcut (Ctrl+3, Ctrl+4, Ctrl+5) and each single key (3/4/5, g, c, x, Insert, Pause, Alt+L) can be turned on or off on its own
* archive.today is called archive.today everywhere (it was archive.is in the menus and options). New option: the domain of archive.today that Get Archive opens and copies (archive.is by default, or archive.ph, archive.today, archive.li, archive.vn, archive.fo, archive.md), for when one is slow or blocked.
* User guide: the README explains how to use Get Archive, with troubleshooting. Help in the menu of the toolbar button and at the top of the options page opens it; Feedback at the top of the options page opens the issues on GitHub (instead of the GitHub link under the title).
* Search engines: tick the search engines that the context menu shows, so you choose one when you search. Add your own search engine with a name and an address with %s for the search terms. The default one is used by the key g.
* Options page:
  * Shortcuts: the switch "Keyboard shortcuts" (on = use them) replaces "Disable all shortcuts", and really disables everything below it when off
  * Shortcuts: click a field and press the shortcut, instead of typing it. The field warns when the browser keeps a shortcut for itself (like Ctrl+T), or when another shortcut or Ctrl+C uses it too.
  * Shortcuts: the keys are grouped by where they work (every page, archived page, text field); Ctrl+C is one of them, and x warns that it closes the tab without asking
  * Context menus: a preview of each menu, as it will look with the choices
  * Preferences: grouped in General, archive.org and archive.is
  * Every change is saved right away: no more Save preferences. Undo changes puts back the preferences as they were when you opened the page, also after Restore defaults.
  * Restore defaults moved from Appearance to the bar at the bottom, as it restores all tabs
* New defaults for everybody, also after an update: only Ctrl+3, Ctrl+4 and Ctrl+5 work. Ctrl+C and the single keys are off; turn them on one by one on the Shortcuts tab of the options. Your own key combinations stay.
* After copying a URL, the toolbar button shows ✓ for a few seconds (! when copying failed), also when the system doesn't show notifications. Copying again shows a new notification instead of silently updating the previous one, which could stay hidden.
* On a snapshot of an archive, the menus no longer show "Get" and "Save into" for that same archive (on the Wayback Machine for example only Archive.is, the search and Save into Archive.is)
2026.11.30.1
=====
* New: Get Archive for Chrome, Edge and other Chromium-based browsers (version 121 or newer). It has the same features as the Firefox version, except the context menu on a tab and the icons in the context menu; with "Follow the browser theme", Chrome always shows dark icons. See docs/browser-support.md. Until it is in the Chrome Web Store, the zip is on the Releases page of GitHub.
* Fixed: after automatic retrieval or a click on the toolbar button, the URL of the archived page was sometimes not copied, when the archive loaded faster than Get Archive could mark the tab
* Search from the edit page of a wiki (like Wikipedia) opens the results in a new tab, so your unsaved changes stay
* The notification after copying the URL shows the title of the page, and the archive site in its title
* Larger icon (128 pixels) for the add-ons page of the browser
* End-to-end tests in Firefox and Chrome (npm run test:e2e)
2026.11.30
=====
* The version is now the date of the release. This is the successor of 4.0.0 (4.0.1 on addons.mozilla.org). Your preferences are kept.
* Requirements: Firefox 140 or newer. Older versions of Firefox don't get this update.
* Get Archive has its own repository now: https://github.com/Smile4ever/Get-Archive (before it was in firefoxaddons, which keeps the XUL version)
* Manifest V3: the background is an event page that Firefox can stop when it is not needed. Get Archive no longer needs the permissions "tabs" and "webRequestBlocking".
* New options page in its own tab, with the tabs Preferences, Shortcuts and Appearance, a language picker, Undo changes and a bar that shows unsaved changes. The options page lists all keys.
* Icon theme: new option "Follow the browser theme", the new default. Light icons on a dark theme of Firefox, dark icons on a light theme. "Always use dark icons", the old default, becomes "Follow the browser theme" once; you can choose dark icons again on the options page.
* Notifications are translated now (English, Dutch and Chinese)
* Removed Google Cache: Google shut it down in 2024. If it was your default archive service, archive.org is used now. The key 6 and Ctrl+6 are gone.
* Removed "Save into WebCitation.org": WebCite no longer archives new pages. Getting an archived page from webcitation.org still works.
* Shortcuts: new installs have all shortcuts off until you turn them on (Shortcuts → Disable all shortcuts). Version 4.0.0 said so too, but its content script used them anyway. If you used them before, they stay on.
* Shortcuts: on an AZERTY keyboard, the key ' (the key 4) opened archive.org instead of archive.is. The keys 3, 4 and 5 now work on every keyboard layout, also on the numeric keypad.
* Shortcuts: Insert and Pause only paste in a text field (before, they blocked these keys everywhere), and the keys 3, 4, 5, g, c and x no longer react while you type in a text field
* Automatic retrieval:
    * Going back to a page that was dead no longer opens the archive again and again
    * Uses the tab where the page failed, also when it is not the active tab
    * Not for Cloudflare's "checking your browser" pages (they are not dead), form submissions (POST), local addresses (localhost, 192.168.x.x and so on), wikis, archive pages, aborted loads and certificate errors
* After Get Archive opens an archived page, it copies the URL only when that page is a snapshot: not a page that is being saved, a redirect notice or a "not archived" page
* archive.ph, archive.vn, archive.fo and archive.md are recognized as archive.is too
* A page with "error" in the title (like "Error handling in JavaScript") is no longer seen as an error page
* Search for a PDF from an archived page: searches for the file name
* Unit tests and a GitHub Actions workflow, which also builds the zip for addons.mozilla.org (see docs/development.md)
4.0.0
=============
Technical
* Cleanup code to make it more maintainable
* Use Clipboard Web API instead of execCommand workarounds
** This increases the Firefox requirement to (minimum) version 63
** This should be more reliable then in the past
* Remove workaround to open as related tab, this is now supported natively

Features
* For the message "Page could not be loaded", include the URL
* Add date from archive URL to notification when known
* nl.wikipedia.org: BREAK/PAUSE now pastes the partial template for an archived URL
* Re-introduce the "auto" option for search, using the search API (requires the search permission)

Changes
* Set getarchive_disable_all_shortcuts to true by default
* Drop the Preferences contextmenu item on the toolbar icon, this does the same as "Manage extension" added by Firefox

Bugs
* Fix some bugs
** Paste by BREAK/PAUSE or INSERT would put the cursor in the wrong place. This is no longer the case.

3.2.0
=============
* Cannot make out the difference between "Document expired" and "Server not found".
* Use webRequest for reading HTTP status code from the headers (see bug above about "Document expired"), requires new <all_urls> permission
* Make the search function available in tabs where there is no content script, and cleanup the code responsible for this
* Create a context menu item for search
* If there is a selection when doing a search, use that
* Remove the use of "this" which might be a source of errors
* Rename variable i to j (i already declared)
* Fix typo in variable name
* Save URL into archive.org (Wayback Machine), archive.is and webcitation.org
* Fix possible incompatibility with Firefox <= 55

3.1.1
=============
* Fix archive.is LONG link not correct

3.1.0
=============
* Add a way to disable all shortcuts at once, fixes #100
* Add Dutch localisation
* Make the option column flexbox layout more fluid
* Add icons to the context menu items for compatible versions of Firefox
* Code and file cleanup
* Add light/dark icons
* Add settings icon from Tab Center Redux
* Add new localisation messages
* Updated README slightly, including updated screenshots

3.0.0
=============

* Disable the browser button on about: pages
* Support for WebCitation and Google Cache
* Fix right click menu on archive websites not opening a new tab
* Close the previous notification before showing a new notification when the notification text is the same
* Automatic forwarding for archive.is

Changes
* Port to WebExtension, including most features
* Search engines do not integrate with Firefox due to a missing searchengines API for WebExtensions
* Shortcuts can no longer be modified with Customizable Shortcuts, but can instead be configured in the preferences screen.

Features in 3.0.0
* Support for archive.org, archive.is (archive.is/archive.li/archive.today), webcitation.org and Google Cache
* Shortcuts 3 (archive.org), 4 (archive.is), 5 (webcitation.org), 6 (Google Cache)
* Automatic forwarding to an archived page for archive.is, skipping the overview page (optional)
* Detect invalid pages before copying
* Support "Server not found" Firefox error pages, including forwarding to the default archive service (optional)
* Add long URL to history using the WebExtension history api if prefer long URL is enabled
* Navigate between archive.org, archive.is, webcitation.org and Google Cache with ease (includes http and www. url detection)
* Copy current URL to clipboard using CTRL+C (requires at least Firefox version 51 where clipboardWrite support was introduced)
* Read from clipboard on INSERT and PAUSE/BREAK (requires at least version 54 since clipboardRead is supported since FF54)
* Open as related tabs (workaround for https://bugzilla.mozilla.org/show_bug.cgi?id=1238314)
* Disable the browser button on about: pages
* Copy PDF and TXT links late enough
* Protocol support: FTP, HTTP and HTTPS
* CTRL+3, CTRL+4, CTRL+5, CTRL+6 shortcuts
* Shortcuts can be customized
* Toolbar button with all context menu items
* Context menu items for supported archive services (optional)
* Search with Google/DuckDuckGo/Bing function
* LinkSearch
