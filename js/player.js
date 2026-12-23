window.QuizPlayer = (() => {
  const AVATAR_STORAGE_KEY = 'xmas_avatar_url';
  const PLAYER_ID_KEY = 'xmas_player_id';
  const ALLOWED_REACTIONS = ['🎄', '👏', '😱', '🤣'];

  let myPlayerId = localStorage.getItem(PLAYER_ID_KEY);
  if (!myPlayerId) {
    myPlayerId = 'p_' + Math.random().toString(36).slice(2, 10);
    localStorage.setItem(PLAYER_ID_KEY, myPlayerId);
  }

  let peer = null;
  let hostConn = null;
  let myAvatar = '🎅';
  let myAvatarDataUrl = null;
  let myScore = 0;
  let myName = '';
  let roundActiveFromHost = false;
  let answerSent = false;
  let currentQuestionType = 'mcq';

  function isSafeImageDataUrl(url) {
    return typeof url === 'string' &&
      url.length <= 260000 &&
      /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(url);
  }

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, m => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    }[m]));
  }

  function renderAvatarHtml(avatar, avatarDataUrl, sizeClass = 'player-avatar-img') {
    if (isSafeImageDataUrl(avatarDataUrl)) {
      return `<img src="${avatarDataUrl}" alt="Profilkép" class="${sizeClass}" />`;
    }
    return `<span>${escapeHtml(avatar || '🎅')}</span>`;
  }

  function compressImageFile(file, maxSize = 160, quality = 0.72) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/jpeg', quality));
        };
        img.onerror = reject;
        img.src = reader.result;
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  function setInputDisabled(disabled) {
    document.querySelectorAll('.pad-btn').forEach(btn => {
      btn.disabled = disabled;
    });
    const estInput = document.getElementById('estimateInput');
    const estBtn = document.getElementById('btnSendEstimate');
    if (estInput) estInput.disabled = disabled;
    if (estBtn) estBtn.disabled = disabled;
  }

  function showSub(which) {
    document.getElementById('pWaitBox').classList.toggle('hidden', which !== 'wait');
    document.getElementById('pPadBox').classList.toggle('hidden', which !== 'pad');
    document.getElementById('pEstimateBox')?.classList.toggle('hidden', which !== 'estimate');
    document.getElementById('pFeedbackBox').classList.toggle('hidden', which !== 'fb');
  }

  function syncLandingProfile() {
    window.QuizApp?.refreshLandingProfile?.();
  }

  function handleMessage(data) {
    if (data.type === 'joined') {
      myScore = Number(data.score) || 0;
      roundActiveFromHost = false;
      answerSent = false;
      currentQuestionType = 'mcq';
      setInputDisabled(false);
      window.QuizApp.showView('player-play');
      const avatarHtml = renderAvatarHtml(myAvatar, myAvatarDataUrl, 'player-avatar-img');
      document.getElementById('pHeaderName').innerHTML = `${avatarHtml} ${escapeHtml(data.name)}`;
      document.getElementById('pHeaderScore').textContent = `${myScore} pont`;
      document.getElementById('pWaitTitle').textContent = data.rejoined
        ? 'Újracsatlakoztál! 🔄'
        : 'Sikeresen csatlakoztál!';
      document.getElementById('pWaitSub').textContent = data.rejoined
        ? `Pontjaid megmaradtak (${myScore} pont). Folytatjuk!`
        : 'Nézd a TV-t, hamarosan indul a játék...';
      showSub('wait');
    } else if (data.type === 'question') {
      roundActiveFromHost = true;
      answerSent = false;
      currentQuestionType = data.qType || 'mcq';
      setInputDisabled(false);

      if (currentQuestionType === 'estimate') {
        const unitText = data.unit ? ` (${data.unit})` : '';
        const estLabel = document.getElementById('pEstLabel');
        const estInput = document.getElementById('estimateInput');
        if (estLabel) {
          estLabel.textContent = `${data.num}. / ${data.total} – Tippelj egy számot${unitText}!`;
        }
        if (estInput) {
          estInput.value = '';
          estInput.focus();
        }
        showSub('estimate');
      } else {
        const prefix = data.negation ? '⚠️ KIVÉTEL – ' : '';
        document.getElementById('pQLabel').textContent =
          `${prefix}${data.num}. / ${data.total} kérdés – Válassz!`;
        showSub('pad');
      }
    } else if (data.type === 'ack') {
      roundActiveFromHost = false;
      answerSent = true;
      setInputDisabled(true);
      document.getElementById('pFbEmoji').textContent = '✅';
      document.getElementById('pFbTitle').textContent = currentQuestionType === 'estimate'
        ? 'Tipp rögzítve!'
        : 'Válasz rögzítve!';
      document.getElementById('pFbSub').textContent = 'Várjuk a többieket...';
      showSub('fb');
    } else if (data.type === 'result') {
      roundActiveFromHost = false;
      answerSent = true;
      setInputDisabled(true);
      myScore = Number(data.total) || 0;
      document.getElementById('pHeaderScore').textContent = `${myScore} pont`;
      if (data.correct) {
        window.QuizAudio?.correct?.();
        document.getElementById('pFbEmoji').textContent = '🎉';
        document.getElementById('pFbTitle').textContent = `Helyes! +${data.points} pont`;
      } else {
        window.QuizAudio?.wrong?.();
        document.getElementById('pFbEmoji').textContent = '😅';
        document.getElementById('pFbTitle').textContent = 'Most nem talált';
      }
      const targetInfo = data.qType === 'estimate' && data.target !== null && data.target !== undefined
        ? ` Helyes tipp: ${data.target}${data.unit ? ` ${data.unit}` : ''}.`
        : '';
      document.getElementById('pFbSub').textContent = `Jelenlegi helyezésed: ${data.rank}.${targetInfo}`;
      showSub('fb');
    }
  }

  function bindEvents() {
    const fileInput = document.getElementById('avatarFileInput');
    const previewEl = document.getElementById('avatarPreview');
    const clearBtn = document.getElementById('btnClearAvatar');
    const errEl = document.getElementById('joinError');

    const savedImg = localStorage.getItem(AVATAR_STORAGE_KEY);
    if (isSafeImageDataUrl(savedImg)) {
      myAvatarDataUrl = savedImg;
      document.querySelectorAll('.avatar-btn').forEach(b => b.classList.remove('selected'));
      previewEl.src = savedImg;
      previewEl.classList.remove('hidden');
      clearBtn.classList.remove('hidden');
    }

    document.querySelectorAll('.avatar-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.avatar-btn').forEach(b => b.classList.remove('selected'));
        btn.classList.add('selected');
        myAvatar = btn.textContent;
        myAvatarDataUrl = null;
        localStorage.removeItem(AVATAR_STORAGE_KEY);
        previewEl.src = '';
        previewEl.classList.add('hidden');
        clearBtn.classList.add('hidden');
        syncLandingProfile();
      });
    });

    document.getElementById('btnUploadAvatar').addEventListener('click', () => {
      fileInput.click();
    });

    clearBtn.addEventListener('click', () => {
      myAvatarDataUrl = null;
      localStorage.removeItem(AVATAR_STORAGE_KEY);
      fileInput.value = '';
      previewEl.src = '';
      previewEl.classList.add('hidden');
      clearBtn.classList.add('hidden');
      document.querySelector('.avatar-btn')?.classList.add('selected');
      syncLandingProfile();
    });

    fileInput.addEventListener('change', async () => {
      const file = fileInput.files && fileInput.files[0];
      if (!file) return;
      errEl.textContent = '';
      try {
        const dataUrl = await compressImageFile(file);
        if (dataUrl.length > 180000) {
          errEl.textContent = 'A kép túl nagy maradt, válassz kisebb fotót!';
          return;
        }
        myAvatarDataUrl = dataUrl;
        localStorage.setItem(AVATAR_STORAGE_KEY, dataUrl);
        document.querySelectorAll('.avatar-btn').forEach(b => b.classList.remove('selected'));
        previewEl.src = dataUrl;
        previewEl.classList.remove('hidden');
        clearBtn.classList.remove('hidden');
        syncLandingProfile();
      } catch {
        errEl.textContent = 'Nem sikerült beolvasni a képet.';
      }
    });

    document.getElementById('btnJoinRoom').addEventListener('click', () => {
      const code = document.getElementById('joinCode').value.trim().toUpperCase();
      const name = document.getElementById('playerName').value.trim();
      errEl.textContent = '';

      if (code.length !== 4) { errEl.textContent = 'Add meg a 4 karakteres szobakódot!'; return; }
      if (!name) { errEl.textContent = 'Add meg a neved!'; return; }

      myName = name;
      answerSent = false;
      roundActiveFromHost = false;
      setInputDisabled(false);
      errEl.textContent = 'Csatlakozás...';

      if (peer) peer.destroy();
      peer = new Peer();
      peer.on('open', () => {
        const prefix = window.QuizHost?.roomPrefix || 'xmas-kviz-2026-';
        hostConn = peer.connect(prefix + code);
        hostConn.on('open', () => {
          errEl.textContent = '';
          hostConn.send({
            type: 'join',
            playerId: myPlayerId,
            name: myName,
            avatar: myAvatar,
            avatarDataUrl: myAvatarDataUrl
          });
        });
        hostConn.on('data', handleMessage);
        hostConn.on('close', () => {
          answerSent = false;
          setInputDisabled(false);
          roundActiveFromHost = false;
          errEl.textContent = 'Megszakadt a kapcsolat a szobával. Lépj be újra!';
        });
        hostConn.on('error', () => { errEl.textContent = 'Nem sikerült csatlakozni a szobához.'; });
      });
      peer.on('error', () => { errEl.textContent = 'Hiba történt. Ellenőrizd a kódot és a netet!'; });
    });

    document.querySelectorAll('.pad-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        if (!hostConn || !hostConn.open || !roundActiveFromHost || answerSent) return;
        answerSent = true;
        setInputDisabled(true);
        hostConn.send({ type: 'answer', index: parseInt(btn.dataset.ans, 10) });
        window.QuizAudio?.tick?.();
      });
    });

    document.getElementById('btnSendEstimate')?.addEventListener('click', () => {
      if (!hostConn || !hostConn.open || !roundActiveFromHost || answerSent) return;
      const input = document.getElementById('estimateInput');
      const raw = input ? input.value.trim() : '';
      const numericValue = Number(raw);
      if (raw === '' || !Number.isFinite(numericValue)) return;

      answerSent = true;
      setInputDisabled(true);
      hostConn.send({ type: 'guess', value: numericValue });
      window.QuizAudio?.tick?.();
    });

    document.getElementById('estimateInput')?.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        document.getElementById('btnSendEstimate')?.click();
      }
    });

    let lastReactionAt = 0;
    document.querySelectorAll('.reaction-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        if (!hostConn || !hostConn.open) return;
        const now = Date.now();
        if (now - lastReactionAt < 1200) return;
        const emoji = btn.dataset.reaction;
        if (!ALLOWED_REACTIONS.includes(emoji)) return;
        lastReactionAt = now;
        hostConn.send({ type: 'reaction', emoji });
        window.QuizAudio?.tick?.();
      });
    });
  }

  return { bindEvents };
})();