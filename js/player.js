window.QuizPlayer = (() => {
  const AVATAR_STORAGE_KEY = 'xmas_avatar_url';
  const PLAYER_ID_KEY = 'xmas_player_id';
  const ROOM_STORAGE_KEY = 'xmas_last_room_code';
  const NAME_STORAGE_KEY = 'xmas_last_player_name';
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
  let myRoomCode = '';
  let roundActiveFromHost = false;
  let answerSent = false;
  let currentQuestionType = 'mcq';

  let usedPowerups = { double: false, lockout: false, fifty: false };
  let doubleArmedThisRound = false;
  let lockedOutThisRound = false;
  let eliminatedIndices = [];
  let rosterPlayers = [];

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

  function getSavedSession() {
    const code = (localStorage.getItem(ROOM_STORAGE_KEY) || '').trim().toUpperCase();
    const name = (localStorage.getItem(NAME_STORAGE_KEY) || '').trim();
    return {
      code: code.length === 4 ? code : '',
      name
    };
  }

  function saveSession(code, name) {
    if (code && code.length === 4) {
      localStorage.setItem(ROOM_STORAGE_KEY, code.toUpperCase());
    }
    if (name) {
      localStorage.setItem(NAME_STORAGE_KEY, name.trim());
    }
  }

  function syncReconnectUi(show = false) {
    const { code, name } = getSavedSession();
    const hasSaved = Boolean(code && name);
    const label = hasSaved ? `🔄 Újracsatlakozás (${code})` : '🔄 Újracsatlakozás a szobához';

    const joinBtn = document.getElementById('btnReconnectRoom');
    if (joinBtn) {
      joinBtn.textContent = label;
      joinBtn.classList.toggle('hidden', !(hasSaved && show));
    }

    const playBtn = document.getElementById('btnReconnectPlay');
    if (playBtn) {
      playBtn.textContent = label;
      playBtn.classList.toggle('hidden', !(hasSaved && show));
    }
  }

  function setInputDisabled(disabled) {
    document.querySelectorAll('.pad-btn').forEach(btn => {
      const idx = parseInt(btn.dataset.ans, 10);
      const isEliminated = eliminatedIndices.includes(idx);
      btn.classList.toggle('eliminated', isEliminated);
      btn.disabled = disabled || isEliminated || lockedOutThisRound;
    });
    const estInput = document.getElementById('estimateInput');
    const estBtn = document.getElementById('btnSendEstimate');
    if (estInput) estInput.disabled = disabled || lockedOutThisRound;
    if (estBtn) estBtn.disabled = disabled || lockedOutThisRound;
  }

  function renderLockoutSelect() {
    const select = document.getElementById('lockoutTargetSelect');
    if (!select) return;
    const prevValue = select.value;
    const candidates = rosterPlayers.filter(p => p && p.id && p.id !== myPlayerId);
    select.innerHTML = '<option value="">Kit zársz ki?</option>' + candidates.map(p =>
      `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name || 'Játékos')}</option>`
    ).join('');
    if (candidates.some(p => p.id === prevValue)) {
      select.value = prevValue;
    }
  }

  function renderPowerupUi() {
    const bar = document.getElementById('pPowerupBar');
    const btnDouble = document.getElementById('btnPuDouble');
    const btnFifty = document.getElementById('btnPuFifty');
    const btnLockout = document.getElementById('btnPuLockout');
    const select = document.getElementById('lockoutTargetSelect');

    if (bar) {
      bar.classList.toggle('hidden', !roundActiveFromHost || answerSent || lockedOutThisRound);
    }

    if (btnDouble) {
      btnDouble.classList.toggle('armed', doubleArmedThisRound);
      btnDouble.classList.toggle('used', usedPowerups.double && !doubleArmedThisRound);
      btnDouble.disabled = !roundActiveFromHost || answerSent || lockedOutThisRound || usedPowerups.double || doubleArmedThisRound;
    }

    if (btnFifty) {
      btnFifty.classList.toggle('used', usedPowerups.fifty);
      btnFifty.disabled = !roundActiveFromHost || answerSent || lockedOutThisRound || usedPowerups.fifty || currentQuestionType !== 'mcq';
    }

    if (select) {
      select.disabled = !roundActiveFromHost || answerSent || lockedOutThisRound || usedPowerups.lockout;
    }

    if (btnLockout) {
      btnLockout.classList.toggle('used', usedPowerups.lockout);
      btnLockout.disabled = !roundActiveFromHost || answerSent || lockedOutThisRound || usedPowerups.lockout;
    }
  }

  function showSub(which) {
    document.getElementById('pWaitBox').classList.toggle('hidden', which !== 'wait');
    document.getElementById('pLockedOutBox')?.classList.toggle('hidden', which !== 'locked');
    document.getElementById('pPadBox').classList.toggle('hidden', which !== 'pad');
    document.getElementById('pEstimateBox')?.classList.toggle('hidden', which !== 'estimate');
    document.getElementById('pFeedbackBox').classList.toggle('hidden', which !== 'fb');
    renderPowerupUi();
  }

  function resetRoundPowerups() {
    doubleArmedThisRound = false;
    lockedOutThisRound = false;
    eliminatedIndices = [];
  }

  function syncLandingProfile() {
    window.QuizApp?.refreshLandingProfile?.();
  }

  function handleMessage(data) {
    if (!data || typeof data !== 'object') return;

    if (data.type === 'roster') {
      rosterPlayers = Array.isArray(data.players) ? data.players : [];
      renderLockoutSelect();
      return;
    }

    if (data.type === 'joined') {
      myScore = Number(data.score) || 0;
      roundActiveFromHost = false;
      answerSent = false;
      currentQuestionType = 'mcq';
      syncReconnectUi(false);
      if (data.resetPowerups || !data.rejoined) {
        usedPowerups = { double: false, lockout: false, fifty: false };
      } else if (data.powerupsUsed && typeof data.powerupsUsed === 'object') {
        usedPowerups = {
          double: Boolean(data.powerupsUsed.double),
          lockout: Boolean(data.powerupsUsed.lockout),
          fifty: Boolean(data.powerupsUsed.fifty)
        };
      }
      resetRoundPowerups();
      if (Array.isArray(data.players)) {
        rosterPlayers = data.players;
        renderLockoutSelect();
      }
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
      resetRoundPowerups();
      lockedOutThisRound = Boolean(data.lockedOut);
      if (Array.isArray(data.players)) {
        rosterPlayers = data.players;
        renderLockoutSelect();
      }
      setInputDisabled(lockedOutThisRound);

      if (lockedOutThisRound) {
        const subEl = document.getElementById('pLockedOutSub');
        if (subEl) {
          subEl.textContent = data.lockedOutBy
            ? `${data.lockedOutBy} kizárt ebből a kérdésből.`
            : 'Ebből a kérdésből most kimaradsz.';
        }
        showSub('locked');
        return;
      }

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
    } else if (data.type === 'powerup_ack') {
      if (data.powerup === 'double') {
        usedPowerups.double = true;
        doubleArmedThisRound = true;
      } else if (data.powerup === 'lockout') {
        usedPowerups.lockout = true;
      } else if (data.powerup === 'fifty') {
        usedPowerups.fifty = true;
        if (Array.isArray(data.removedIndices)) {
          eliminatedIndices = data.removedIndices.map(n => Number(n));
          setInputDisabled(answerSent);
        }
      }
      renderPowerupUi();
    } else if (data.type === 'locked_out') {
      lockedOutThisRound = true;
      roundActiveFromHost = false;
      setInputDisabled(true);
      const subEl = document.getElementById('pLockedOutSub');
      if (subEl) {
        subEl.textContent = data.byName
          ? `${data.byName} kizárt ebből a kérdésből.`
          : 'Ebből a kérdésből most kimaradsz.';
      }
      showSub('locked');
    } else if (data.type === 'ack') {
      roundActiveFromHost = false;
      answerSent = true;
      setInputDisabled(true);
      const dblNote = doubleArmedThisRound ? ' (2× szorzó aktív!)' : '';
      document.getElementById('pFbEmoji').textContent = '✅';
      document.getElementById('pFbTitle').textContent = currentQuestionType === 'estimate'
        ? 'Tipp rögzítve!'
        : 'Válasz rögzítve!';
      document.getElementById('pFbSub').textContent = `Várjuk a többieket...${dblNote}`;
      showSub('fb');
    } else if (data.type === 'result') {
      roundActiveFromHost = false;
      answerSent = true;
      setInputDisabled(true);
      myScore = Number(data.total) || 0;
      document.getElementById('pHeaderScore').textContent = `${myScore} pont`;
      if (data.lockedOut) {
        document.getElementById('pFbEmoji').textContent = '🚫';
        document.getElementById('pFbTitle').textContent = 'Kizárva (0 pont)';
      } else if (data.correct) {
        window.QuizAudio?.correct?.();
        const dblTag = data.doubled ? ' (2×!)' : '';
        document.getElementById('pFbEmoji').textContent = '🎉';
        document.getElementById('pFbTitle').textContent = `Helyes! +${data.points} pont${dblTag}`;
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

  function connectToRoom(code, name) {
    const errEl = document.getElementById('joinError');
    const cleanCode = (code || '').trim().toUpperCase();
    const cleanName = (name || '').trim();

    if (errEl) errEl.textContent = '';
    if (cleanCode.length !== 4) {
      if (errEl) errEl.textContent = 'Add meg a 4 karakteres szobakódot!';
      return;
    }
    if (!cleanName) {
      if (errEl) errEl.textContent = 'Add meg a neved!';
      return;
    }

    myRoomCode = cleanCode;
    myName = cleanName;
    saveSession(myRoomCode, myName);

    answerSent = false;
    roundActiveFromHost = false;
    resetRoundPowerups();
    setInputDisabled(false);
    syncReconnectUi(false);
    if (errEl) errEl.textContent = 'Csatlakozás...';

    if (peer) peer.destroy();
    peer = new Peer();
    peer.on('open', () => {
      const prefix = window.QuizHost?.roomPrefix || 'xmas-kviz-2026-';
      hostConn = peer.connect(prefix + myRoomCode);
      hostConn.on('open', () => {
        if (errEl) errEl.textContent = '';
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
        renderPowerupUi();
        syncReconnectUi(true);
        if (errEl) errEl.textContent = 'Megszakadt a kapcsolat a szobával. Kattints az újracsatlakozásra!';
      });
      hostConn.on('error', () => {
        syncReconnectUi(true);
        if (errEl) errEl.textContent = 'Nem sikerült csatlakozni a szobához.';
      });
    });
    peer.on('error', () => {
      syncReconnectUi(true);
      if (errEl) errEl.textContent = 'Hiba történt. Ellenőrizd a kódot és a netet!';
    });
  }

  function sendPowerup(powerup, extra = {}) {
    if (!hostConn || !hostConn.open || !roundActiveFromHost || answerSent || lockedOutThisRound) return;
    hostConn.send({ type: 'powerup', powerup, ...extra });
    window.QuizAudio?.tick?.();
  }

  function bindEvents() {
    const fileInput = document.getElementById('avatarFileInput');
    const previewEl = document.getElementById('avatarPreview');
    const clearBtn = document.getElementById('btnClearAvatar');
    const errEl = document.getElementById('joinError');
    const codeInput = document.getElementById('joinCode');
    const nameInput = document.getElementById('playerName');

    const saved = getSavedSession();
    if (codeInput && !codeInput.value && saved.code) {
      codeInput.value = saved.code;
    }
    if (nameInput && !nameInput.value && saved.name) {
      nameInput.value = saved.name;
    }
    syncReconnectUi(Boolean(saved.code && saved.name));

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
      connectToRoom(codeInput.value, nameInput.value);
    });

    const handleReconnectClick = () => {
      const currentSaved = getSavedSession();
      const targetCode = (codeInput?.value || currentSaved.code || myRoomCode).trim().toUpperCase();
      const targetName = (nameInput?.value || currentSaved.name || myName).trim();
      if (codeInput && targetCode) codeInput.value = targetCode;
      if (nameInput && targetName) nameInput.value = targetName;
      connectToRoom(targetCode, targetName);
    };

    document.getElementById('btnReconnectRoom')?.addEventListener('click', handleReconnectClick);
    document.getElementById('btnReconnectPlay')?.addEventListener('click', handleReconnectClick);

    document.getElementById('btnPuDouble')?.addEventListener('click', () => {
      if (usedPowerups.double || doubleArmedThisRound) return;
      sendPowerup('double');
    });

    document.getElementById('btnPuFifty')?.addEventListener('click', () => {
      if (usedPowerups.fifty || currentQuestionType !== 'mcq') return;
      sendPowerup('fifty');
    });

    document.getElementById('btnPuLockout')?.addEventListener('click', () => {
      if (usedPowerups.lockout) return;
      const select = document.getElementById('lockoutTargetSelect');
      const targetPlayerId = select ? select.value : '';
      if (!targetPlayerId) return;
      sendPowerup('lockout', { targetPlayerId });
    });

    document.querySelectorAll('.pad-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.dataset.ans, 10);
        if (!hostConn || !hostConn.open || !roundActiveFromHost || answerSent || lockedOutThisRound) return;
        if (eliminatedIndices.includes(idx)) return;
        answerSent = true;
        setInputDisabled(true);
        renderPowerupUi();
        hostConn.send({ type: 'answer', index: idx });
        window.QuizAudio?.tick?.();
      });
    });

    document.getElementById('btnSendEstimate')?.addEventListener('click', () => {
      if (!hostConn || !hostConn.open || !roundActiveFromHost || answerSent || lockedOutThisRound) return;
      const input = document.getElementById('estimateInput');
      const raw = input ? input.value.trim() : '';
      const numericValue = Number(raw);
      if (raw === '' || !Number.isFinite(numericValue)) return;

      answerSent = true;
      setInputDisabled(true);
      renderPowerupUi();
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