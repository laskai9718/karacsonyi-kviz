window.QuizPlayer = (() => {
  let peer = null;
  let hostConn = null;
  let myAvatar = '🎅';
  let myScore = 0;
  let myName = '';

  function showSub(which) {
    document.getElementById('pWaitBox').classList.toggle('hidden', which !== 'wait');
    document.getElementById('pPadBox').classList.toggle('hidden', which !== 'pad');
    document.getElementById('pFeedbackBox').classList.toggle('hidden', which !== 'fb');
  }

  function handleMessage(data) {
    if (data.type === 'joined') {
      window.QuizApp.showView('player-play');
      document.getElementById('pHeaderName').textContent = `${myAvatar} ${data.name}`;
      document.getElementById('pHeaderScore').textContent = '0 pont';
      showSub('wait');
    } else if (data.type === 'question') {
      document.getElementById('pQLabel').textContent = `${data.num}. / ${data.total} kérdés – Válassz!`;
      showSub('pad');
    } else if (data.type === 'ack') {
      document.getElementById('pFbEmoji').textContent = '✅';
      document.getElementById('pFbTitle').textContent = 'Válasz rögzítve!';
      document.getElementById('pFbSub').textContent = 'Várjuk a többieket...';
      showSub('fb');
    } else if (data.type === 'result') {
      myScore = data.total;
      document.getElementById('pHeaderScore').textContent = `${myScore} pont`;
      if (data.correct) {
        window.QuizAudio.correct();
        document.getElementById('pFbEmoji').textContent = '🎉';
        document.getElementById('pFbTitle').textContent = `Helyes! +${data.points} pont`;
      } else {
        window.QuizAudio.wrong();
        document.getElementById('pFbEmoji').textContent = '😅';
        document.getElementById('pFbTitle').textContent = 'Most nem talált';
      }
      document.getElementById('pFbSub').textContent = `Jelenlegi helyezésed: ${data.rank}.`;
      showSub('fb');
    }
  }

  function bindEvents() {
    document.querySelectorAll('.avatar-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.avatar-btn').forEach(b => b.classList.remove('selected'));
        btn.classList.add('selected');
        myAvatar = btn.textContent;
      });
    });

    document.getElementById('btnJoinRoom').addEventListener('click', () => {
      const code = document.getElementById('joinCode').value.trim().toUpperCase();
      const name = document.getElementById('playerName').value.trim();
      const errEl = document.getElementById('joinError');
      errEl.textContent = '';

      if (code.length !== 4) { errEl.textContent = 'Add meg a 4 karakteres szobakódot!'; return; }
      if (!name) { errEl.textContent = 'Add meg a neved!'; return; }

      myName = name;
      errEl.textContent = 'Csatlakozás...';

      peer = new Peer();
      peer.on('open', () => {
        hostConn = peer.connect(window.QuizHost.roomPrefix + code);
        hostConn.on('open', () => hostConn.send({ type: 'join', name: myName, avatar: myAvatar }));
        hostConn.on('data', handleMessage);
        hostConn.on('error', () => { errEl.textContent = 'Nem sikerült csatlakozni a szobához.'; });
      });
      peer.on('error', () => { errEl.textContent = 'Hiba történt. Ellenőrizd a kódot és a netet!'; });
    });

    document.querySelectorAll('.pad-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        if (!hostConn || !hostConn.open) return;
        hostConn.send({ type: 'answer', index: parseInt(btn.dataset.ans, 10) });
        window.QuizAudio.tick();
      });
    });
  }

  return { bindEvents };
})();