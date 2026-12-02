# TODO

## Firefox: the menu of the toolbar button opens only every other click

**Setting:** Toolbar button → "Show a menu" (`getarchive_toolbar_action: "menu"`).
**Browser:** Firefox (Manifest V3, event page). Not seen in Chrome so far.
**What happens:** one click opens the menu (popup.html), the next click does nothing, the click after that opens it again, and so on.

### Already tried (in 2026.12.2), did not fix it

1. **The popup no longer waits for the background**: `popup.js` reads the options (storage.local) and the archive check
   (storage.session `archiveChecks`) itself, `readInfo()`, instead of asking the background with `{ type: "popup", action: "info" }`.
   The menu is filled at once, but it still doesn't open every other click.
2. **`popup.html` is the `default_popup` of the manifest**, so the browser opens it without the background having to set it
   first with `action.setPopup()`. Where a click should open, copy or save, `loadState()` removes it (`""`); if the popup opens
   anyway, it sends `{ type: "popup", action: "click" }` and closes (`showsMenu()` in popup.js). Still every other click.

So the event page that has to wake up is probably **not** the cause, or not the only one.

### Ideas to check next

- Reproduce in Firefox with the Browser Console (Ctrl+Shift+J) open: does the failing click reach `action.onClicked`
  (it shouldn't while a popup is set)? Log in `openPopupAtOnce()` / `onActionClicked()`.
- Does `setTabPopup()` / `showIndicator()` set a tab-specific popup that Firefox then toggles or resets? In "menu" it is always
  `popup.html`, but check the order of `setPopup({ tabId })` calls on `tabs.onActivated` / `onUpdated` (`showMenusForActiveTab()`).
- Does the popup close itself right away? A `window.close()` in `popup.js` that runs when it shouldn't (for example
  `showsMenu()` false because `toolbarAction` or the check was read wrong), or an error in `init()` (look at the console of
  the popup: about:debugging → Inspect).
- Firefox closes an open popup when the toolbar button is clicked again: is the popup maybe still "open" (invisible, size 0)
  after the first time, so the second click only closes it? Check the size of the popup (`body` width 260px, height from the content).
- Firefox preloads a popup on mouseover of the button; test with and without hovering first.
- Test in a clean Firefox profile and in Firefox Nightly, to rule out a Firefox bug.
