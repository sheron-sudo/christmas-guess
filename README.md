# Christmas Guess (pixel-art)

**Play: https://sheron-sudo.github.io/christmas-guess/**

A free draw-and-guess party game for up to 30 players, in a pixel-art Christmas look.
One player draws a secret Christmas word, everyone else guesses it before the timer runs out.

No account, no server, no card: the players connect directly to the host's browser
(WebRTC via PeerJS), so the host tab is the game.

## Play

1. Open the page, type your name, press **Create a room**.
2. Share the 4-letter code or the **Copy invite link** button. Everyone else opens the
   same page, types a name and the code (or just opens the link).
3. The host sets draw time (10–60 s), guess time, rounds (2–50), and either
   **everyone vs everyone** or 2–4 **teams**.
4. Press **Start game** — you can start alone; the room fills up with players later.

## Rules

- One player (or one player per team) is picked at random each round and draws the word.
- Everyone else watches the drawing live, then guesses in the chat during the guess time.
  Wrong guesses turn red, close guesses yellow, correct ones green. Case and small typos
  don't count against you.
- Points by time left: 50 seconds left = 50 points, 10 left = 10 points. The person who
  drew also gets points, the faster the guesses, the more.
- In team mode all teams draw the same word at the same time; the first correct guess of
  each team scores its points for the team.
- The game ends with a podium and the full score list, then back to the lobby.

## The snow playground

The waiting screen is a pixel-art winter night with a hut, moon, stars and falling snow.
Drag on the snow to form snowballs (hold and move to make them bigger), drop them to stack.
Three stacked balls + the top hat from the bottom left + the carrot you pull out of the
green tuft make a snowman. Balls that fly into the edge burst back into snow, and the
snowfall slowly fills the ground again.

## Self-hosting

The whole game is static files. Put the contents of this folder on any static host
(GitHub Pages, Netlify Drop, your own web server) and open `index.html`.

For GitHub Pages: create a repository, upload every file (keep the `fonts/` folder),
then Settings → Pages → Deploy from branch → `main` / root.

To run it locally: `python3 -m http.server 8000` in this folder, then open
http://localhost:8000.

Notes:
- PeerJS uses a free public signalling server; the drawings and guesses themselves go
  peer-to-peer. Some school or office networks block WebRTC — try a phone hotspot if a
  guest cannot connect.
- Keep the host tab open; if the host closes it, the room ends.
- No data is stored anywhere; nothing leaves the players' browsers.

## Files

`index.html`, `style.css`, `app.js` (UI, connection, drawing), `engine.js` (game rules,
runs in the host tab), `snow.js` (pixel scene + snow physics), `words.json`
(349 Christmas words), `peerjs.min.js`, `PressStart2P.ttf`, `VT323.ttf` (SIL OFL fonts).
