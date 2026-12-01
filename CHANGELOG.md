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
