// Chrome: the background is a service worker. It loads the same scripts as background.scripts in Firefox,
// and offscreen-clipboard.js because a service worker has no clipboard.
importScripts("../core/defaults.js", "../core/services.js", "../core/migrate.js", "offscreen-clipboard.js", "background.js");
