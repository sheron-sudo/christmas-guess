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

An invite link opens the page with the room code already filled in; with a name saved from a
previous visit it joins on its own.

## Rules

- One player (or one player per team) is picked at random each round and draws the word.
- While they draw, only the drawer sees the drawing. The others see the snow playground with the
  timer and the drawer's name — unless the host switches on **Show the drawing live** in the room
  settings, then everybody watches the strokes appear.
- After the drawing time everyone sees the finished picture and guesses in the chat. Above the
  picture the word is shown Hangman-style: first and last letter and one line per missing letter.
- The drawer can press **DEUTSCH** to see the word in German; the guessers still type English and
  the drawer only gets half the drawing points for that round.
  Wrong guesses turn red, close guesses yellow, correct ones green. Case and small typos
  don't count against you.
- Points by time left: 50 seconds left = 50 points, 10 left = 10 points. The person who
  drew also gets points, the faster the guesses, the more.
- In team mode all teams draw the same word at the same time; the first correct guess of
  each team scores its points for the team.
- The game ends with a podium and the full score list, then back to the lobby.

## The snow playground

The drawing screen sits in a cozy pixel-art living room: a window with a snowstorm outside, a
fireplace with a flickering fire and lights on the wall.

The waiting screen is a pixel-art winter night with a hut, moon, stars and falling snow.
The snow on the ground is playable: moving the cursor through it pushes it aside into little
piles, and the falling flakes fill every hole again within a few seconds.

Press on the snow and drag: a snowball rolls along the ground, digs a track, picks up the snow it
rolls over and grows. Every ball stays visible, and the ground keeps a new layer from the snowfall. Drop three of them on top of each
other, put the top hat on top and pull the carrot out of the green tuft in the snow — the carrot
comes out with a little pull animation and the tuft is gone. Three stacked balls + hat + carrot
make the snowman. Balls fall straight down; a ball dropped from too high, or one that hits the
edge, bursts and leaves a heap of powder snow on the ground.

## Self-hosting

The whole game is static files. Put the contents of this folder on any static host
(GitHub Pages, Netlify Drop, your own web server) and open `index.html`.

For GitHub Pages: create a repository, upload every file (keep the `fonts/` folder),
then Settings → Pages → Deploy from branch → `main` / root.

To run it locally: `python3 -m http.server 8000` in this folder, then open
http://localhost:8000.

Notes:
- No account, no server to run: the page is static, so the site itself never sleeps or pauses.
- Players do **not** have to be on the same network. PeerJS uses a free public signalling server
  and its STUN/TURN servers, so a friend on another network can join with the code or the invite
  link. Only very strict school/office firewalls that block WebRTC can stop it — a phone hotspot
  helps there.
- The room lives in the host's tab: keep it open. If the host closes it, the room ends (guests are
  told).
- No data is stored anywhere; the drawings and guesses travel directly between the players.

## Files

`index.html`, `style.css`, `app.js` (UI, connection, drawing), `engine.js` (game rules,
runs in the host tab), `snow.js` (pixel scene + snow physics), `words.json`
(349 Christmas words), `peerjs.min.js`, `PressStart2P.ttf`, `VT323.ttf` (SIL OFL fonts).
