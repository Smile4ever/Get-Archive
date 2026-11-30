// Chrome only: an offscreen document that copies and reads the clipboard for the service worker, which has no clipboard.
// The background opens it for one request and closes it again (see offscreen-clipboard.js).
// navigator.clipboard doesn't work here because the document never has focus, execCommand() does.
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
	if(message == null || message.target != "offscreen" || sender.id != chrome.runtime.id){
		return undefined;
	}

	let field = document.querySelector("textarea");
	let answer = null;
	if(message.type == "copy"){
		field.value = message.text;
		field.select();
		answer = document.execCommand("copy");
	} else if(message.type == "paste"){
		field.value = "";
		field.focus();
		answer = document.execCommand("paste") ? field.value : null;
	}
	field.value = "";
	sendResponse(answer);
	return undefined;
});
