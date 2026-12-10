const logEl = document.getElementById('log');
function log(...a) { logEl.textContent += a.join(' ') + '\n'; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const A = document.getElementById('a');
const B = document.getElementById('b');
const q = (f, sel) => f.contentDocument.querySelector(sel);
const txt = (f, sel) => (q(f, sel) ? q(f, sel).textContent : '?');

async function waitFor(label, fn, timeout = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try { if (fn()) return true; } catch (e) {}
    await sleep(200);
  }
  log('TIMEOUT', label);
  return false;
}

(async () => {
  await waitFor('frames ready', () => q(A, '#nameInput') && q(B, '#nameInput') && A.contentWindow.Peer && B.contentWindow.Peer);
  log('1 frames ready');

  q(A, '#nameInput').value = 'Anna';
  q(A, '#createBtn').click();
  await waitFor('room code', () => /^[A-Z0-9]{4}$/.test(txt(A, '#lobbyCode')));
  const code = txt(A, '#lobbyCode');
  log('2 room created', code);

  q(B, '#nameInput').value = 'Ben';
  q(B, '#codeInput').value = code;
  q(B, '#joinBtn').click();
  log('3 guest joined:', await waitFor('two players', () => txt(A, '#playerCount') === '2'));
  log('   host player count', txt(A, '#playerCount'), '| guest lobby code', txt(B, '#lobbyCode'));

  q(A, '#startBtn').click();
  await waitFor('game screen', () => !q(A, '#screen-game').classList.contains('hidden'));
  await sleep(1500);
  log('4 round started: host drawer', txt(A, '#drawerName'), '| guest drawer', txt(B, '#drawerName'));
  log('   guest screen game:', !q(B, '#screen-game').classList.contains('hidden'), '| round', txt(B, '#roundNow') + '/' + txt(B, '#roundTotal'));

  const form = q(B, '#guessForm');
  const input = q(B, '#guessInput');
  input.value = 'zzz test guess';
  form.dispatchEvent(new B.contentWindow.Event('submit', { cancelable: true, bubbles: true }));
  log('5 guess reached host:', await waitFor('host chat', () => txt(A, '#chatList').includes('zzz test guess')));
  await sleep(500);
  log('   guest chat:', txt(B, '#chatList').slice(0, 60));

  const cv = q(B, '#board');
  log('6 guest canvas', cv.width + 'x' + cv.height, '| host canvas', q(A, '#board').width + 'x' + q(A, '#board').height);
  log('DONE');
  document.title = 'DD-TEST-DONE';
})();
