# Doodle Drama — Christmas Edition

A drawing and guessing party game in the browser. One player draws a secret Christmas word in
10 seconds, everyone else guesses in the chat, the first correct guess wins the round.

## Play

Open the page, type your name, create a room and share the 4-letter code. Everyone else opens the
same page, types a name and the code. The host presses **Start game**.

## Good to know

- No sign-up, no server, no cost: players connect directly to the host's browser (WebRTC).
- The host's tab is the game: keep it open — if the host closes it, the room ends.
- 349 English Christmas words; the deck is shuffled per round and dealt without repeats.
- Works on phones, tablets and desktop.

Files: `index.html`, `style.css`, `app.js` (UI + connection), `engine.js` (game rules, runs in the
host's tab), `words.json`, `peerjs.min.js` (WebRTC helper).
