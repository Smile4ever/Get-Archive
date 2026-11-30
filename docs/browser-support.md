# Browser support

Get Archive is a Manifest V3 extension for Firefox and Chrome. Both versions are built from the same code and use the same preferences. The differences:

| | Firefox | Chrome |
|---|---|---|
| Minimum version | Firefox 140 | Chrome 121 |
| Background | Event page (`background.scripts`) | Service worker: `src/background/chrome-sw.js` loads the same scripts with `importScripts()` |
| Clipboard in the background | `navigator.clipboard` | An offscreen document (`offscreen.html`), opened only while it copies or pastes |
| Tested with | Firefox 148 | Chrome 158 (Chrome for Testing) |

## Features

✅ supported · ⚠️ supported with a limitation (see the notes) · ❌ not supported

| Feature | Firefox | Chrome | Notes |
|---|:-:|:-:|---|
| Toolbar button: open the page in the default archive service | ✅ | ✅ | |
| Menu of the toolbar button: the other archive services | ✅ | ✅ | |
| Context menu on a link, image, video, audio, selection, text field, frame or page | ✅ | ✅ | |
| Context menu on a tab | ✅ | ❌ | Chrome has no tab context menu for extensions. |
| Icons in the context menu | ✅ | ❌ | Chrome doesn't show icons in the menus of an extension. |
| Automatic retrieval: HTTP errors (404, 410, 503, ...) | ✅ | ✅ | Not for Cloudflare's bot checks. |
| Automatic retrieval: server not found, connection refused, timeout | ✅ | ✅ | |
| Copy the URL of the archived page | ✅ | ✅ | |
| archive.today: open the first snapshot, copy the long link | ✅ | ✅ | |
| Search for the page (Google, DuckDuckGo, Bing or the default search engine) | ✅ | ✅ | |
| Keyboard shortcuts, Ctrl+C, Insert and Pause | ✅ | ✅ | [1] |
| Notifications | ✅ | ✅ | |
| Icon theme | ✅ | ⚠️ | [2] |
| Options page | ✅ | ✅ | |

### Notes

1. **Pages without shortcuts.** Browsers don't run the content script of an extension on their own pages, so the shortcuts don't work there: in Firefox on about: pages, error pages and addons.mozilla.org, in Chrome on chrome:// pages, error pages and the Chrome Web Store.

2. **Icon theme in Chrome.** "Follow the browser theme" (the default) uses light icons on a dark theme. Firefox does that with `theme_icons` in the manifest. Chrome doesn't support `theme_icons` and doesn't tell its service worker the color scheme, so there it always uses dark icons. Choose another icon theme on the Appearance tab of the options page to get light icons.

## Other browsers

| Browser | Status |
|---|---|
| Edge, Brave, Opera, Vivaldi and other Chromium-based browsers | The Chrome version. Not tested. |
| Firefox for Android | Not tested. |
