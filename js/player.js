window.QuizPlayer = (() => {
  const AVATAR_STORAGE_KEY = 'xmas_avatar_url';
  const ALLOWED_REACTIONS = ['🎄', '👏', '😱', '🤣'];
  let peer = null;
  let hostConn = null;
  let myAvatar = '🎅';
  let myAvatarDataUrl = null;
  let myScore = 0;
  let myName = '';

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

  function showSub(which) {
    document.getElementById('pWaitBox').classList.toggle('hidden', which !== 'wait');
    document.getElementById('pPadBox').classList.toggle('hidden', which !== 'pad');
    document.getElementById('pFeedbackBox').classList.toggle('hidden', which !== 'fb');
  }

  function syncLandingProfile() {
    window.QuizApp?.refreshLandingProfile?.();
  }

  function handleMessage(data) {
    if (data.type === 'joined') {
      window.QuizApp.showView('player-play');
      const avatarHtml = renderAvatarHtml(myAvatar, myAvatarDataUrl, 'player-avatar-img');
      document.getElementById('pHeaderName').innerHTML = `${avatarHtml} ${escapeHtml(data.name)}`;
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
      errEl.textContent = 'Csatlakozás...';

      if (peer) peer.destroy();
      peer = new Peer();
      peer.on('open', () => {
        const prefix = window.QuizHost?.roomPrefix || 'xmas-kviz-2026-';
        hostConn = peer.connect(prefix + code);
        hostConn.on('open', () => hostConn.send({
          type: 'join',
          name: myName,
          avatar: myAvatar,
          avatarDataUrl: myAvatarDataUrl
        }));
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