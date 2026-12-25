window.QuizHost = (() => {
  const baseQuestions = window.QUIZ_QUESTIONS || [];
  const bonusQuestions = (window.BONUS_QUESTIONS || []).filter(q => q && q.type !== 'image-mcq');
  const allQuestions = [...baseQuestions, ...bonusQuestions];
  const ROOM_PREFIX = 'xmas-kviz-2026-';
  const ALLOWED_REACTIONS = ['🎄', '👏', '😱', '🤣'];
  let activeQuestions = [];
  let usedBaseKeys = new Set();
  let usedBonusKeys = new Set();
  let peer = null;
  let roomCode = '';
  let players = {};
  let currentQIndex = 0;
  let timerInterval = null;
  let revealTimeout = null;
  let leaderboardInterval = null;
  let leaderboardLeft = 10;
  let timeLeft = 20;
  let questionStartTime = 0;
  let roundActive = false;
  let gameStarted = false;

  function questionKey(q) {
    return `${q?.type || 'mcq'}::${String(q?.q || '').trim().toLowerCase()}`;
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

  function normalizeImageDataUrl(url) {
    if (typeof url !== 'string') return null;
    const cleaned = url.replace(/\s+/g, '');
    if (cleaned.length > 450000) return null;
    return /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(cleaned)
      ? cleaned
      : null;
  }

  function renderAvatarBadge(player, className) {
    const safeUrl = normalizeImageDataUrl(player.avatarDataUrl);
    if (safeUrl) {
      return `<img src="${safeUrl}" alt="${escapeHtml(player.name)}" class="${className}" />`;
    }
    return `<span>${escapeHtml(player.avatar || '🎅')}</span>`;
  }

  function randomCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    return Array.from({ length: 4 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
  }

  function shuffleArray(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function getJoinUrl() {
    return `${window.location.origin}${window.location.pathname}?room=${roomCode}`;
  }

  function getQuestionType(q) {
    if (!q) return 'mcq';
    if (q.type === 'estimate') return 'estimate';
    return 'mcq';
  }

  function prepareQuestionForDisplay(q) {
    const type = getQuestionType(q);
    if (type === 'estimate') return { ...q };

    const indices = [0, 1, 2, 3];
    for (let i = indices.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [indices[i], indices[j]] = [indices[j], indices[i]];
    }

    const nextQ = { ...q };
    if (Array.isArray(q.a) && q.a.length === 4) {
      nextQ.a = indices.map(i => q.a[i]);
    }
    if (typeof q.c === 'number') {
      nextQ.c = indices.indexOf(q.c);
    }
    return nextQ;
  }

  function isNegationQuestion(q) {
    if (!q || typeof q.q !== 'string') return false;
    return /\b(nem igaz|hamis|nem tartozik|nem jellemző|kivétel)\b/i.test(q.q);
  }

  function isFinalQuestion() {
    return activeQuestions.length > 0 && currentQIndex >= activeQuestions.length - 1;
  }

  function clearPhaseTimers() {
    clearInterval(timerInterval);
    clearTimeout(revealTimeout);
    clearInterval(leaderboardInterval);
    timerInterval = null;
    revealTimeout = null;
    leaderboardInterval = null;
  }

  function openQrModal() {
    const modal = document.getElementById('qrModal');
    if (!modal || !roomCode) return;
    const joinUrl = getJoinUrl();
    document.getElementById('qrModalCode').textContent = roomCode;
    document.getElementById('qrModalUrl').textContent = joinUrl;
    const canvas = document.getElementById('qrModalCanvas');
    canvas.innerHTML = '';
    new QRCode(canvas, { text: joinUrl, width: 260, height: 260 });
    modal.classList.remove('hidden');
  }

  function closeQrModal() {
    document.getElementById('qrModal')?.classList.add('hidden');
  }

  function syncQuestionCountOptions() {
    const select = document.getElementById('questionCountSelect');
    const totalEl = document.getElementById('qTotalCount');
    if (totalEl) totalEl.textContent = allQuestions.length;
    if (!select) return;

    const allOpt = select.querySelector('option[value="all"]');
    if (allOpt) allOpt.textContent = `Összes (${allQuestions.length})`;
  }

  function drawFromPool(pool, usedSet, count) {
    const fresh = shuffleArray(pool.filter(q => !usedSet.has(questionKey(q))));
    const picked = fresh.slice(0, count);
    picked.forEach(q => usedSet.add(questionKey(q)));

    if (picked.length < count) {
      usedSet.clear();
      const refill = shuffleArray(pool).slice(0, count - picked.length);
      refill.forEach(q => usedSet.add(questionKey(q)));
      picked.push(...refill);
    }
    return picked;
  }

  function buildGameQuestions() {
    const select = document.getElementById('questionCountSelect');
    const rawVal = select ? select.value : '15';

    if (rawVal === 'all') {
      const pickedBase = drawFromPool(baseQuestions, usedBaseKeys, baseQuestions.length);
      const pickedBonus = drawFromPool(bonusQuestions, usedBonusKeys, bonusQuestions.length);
      activeQuestions = shuffleArray([...pickedBase, ...pickedBonus]);
      return;
    }

    const requested = Math.max(1, parseInt(rawVal, 10) || 15);
    const bonusCount = bonusQuestions.length > 0
      ? Math.min(bonusQuestions.length, Math.max(1, Math.floor(requested / 4)))
      : 0;
    const pickedBonus = drawFromPool(bonusQuestions, usedBonusKeys, bonusCount);
    const pickedBase = drawFromPool(baseQuestions, usedBaseKeys, Math.max(0, requested - pickedBonus.length));

    activeQuestions = shuffleArray([...pickedBase, ...pickedBonus]);
  }

  function getRosterPayload() {
    return Object.values(players).map(p => ({
      id: p.rosterId,
      name: p.name,
      avatar: p.avatar || '🎅'
    }));
  }

  function broadcast(msg) {
    Object.values(players).forEach(p => {
      if (p.conn && p.conn.open) p.conn.send(msg);
    });
  }

  function broadcastRoster() {
    broadcast({ type: 'roster', players: getRosterPayload() });
  }

  function findPlayerByRosterId(rosterId) {
    if (!rosterId) return null;
    return Object.values(players).find(p => p.rosterId === rosterId || p.peerId === rosterId) || null;
  }

  function spawnReactionBubble(emoji, name) {
    const layer = document.getElementById('reactionLayer');
    if (!layer) return;
    const el = document.createElement('div');
    el.className = 'reaction-bubble';
    el.style.left = `${10 + Math.random() * 80}%`;
    el.innerHTML = `${escapeHtml(emoji)} <span>${escapeHtml(name)}</span>`;
    layer.appendChild(el);
    setTimeout(() => el.remove(), 2700);
  }

  function computeMiniAwards(list) {
    const awards = [];
    const correctPlayers = list.filter(p => p.lastPoints > 0);

    if (correctPlayers.length > 0) {
      const fastest = [...correctPlayers].sort((a, b) => (a.lastElapsed ?? 99) - (b.lastElapsed ?? 99))[0];
      awards.push(`⚡ Villámkezű: ${fastest.name}`);

      const clutch = [...correctPlayers].sort((a, b) => (b.lastElapsed ?? 0) - (a.lastElapsed ?? 0))[0];
      if (clutch && clutch.peerId !== fastest.peerId && (clutch.lastElapsed ?? 0) >= 15) {
        awards.push(`😅 Utolsó pillanatos: ${clutch.name}`);
      }
    }

    const hotStreak = [...list].sort((a, b) => (b.streak || 0) - (a.streak || 0))[0];
    if (hotStreak && (hotStreak.streak || 0) >= 2) {
      awards.push(`🔥 Sorozatlövő (${hotStreak.streak}×): ${hotStreak.name}`);
    }

    return awards;
  }

  function renderAnsweredChips() {
    const el = document.getElementById('answeredChips');
    if (!el) return;
    el.innerHTML = Object.values(players)
      .map(p => {
        const statusIcon = p.lockedOutForRound ? '🚫' : p.answered ? '✓' : '…';
        return `
          <div class="ans-chip ${p.answered || p.lockedOutForRound ? 'done' : ''}">
            ${renderAvatarBadge(p, 'player-avatar-img')}
            <span>${escapeHtml(p.name)}</span>
            <span>${statusIcon}</span>
          </div>
        `;
      })
      .join('');
  }

  function renderPodium(sorted) {
    const box = document.getElementById('podiumBox');
    if (!box) return;
    const topThree = sorted.slice(0, 3);
    if (topThree.length === 0) {
      box.classList.add('hidden');
      box.innerHTML = '';
      return;
    }

    const order = topThree.length >= 3
      ? [topThree[1], topThree[0], topThree[2]]
      : topThree;
    const medals = { 0: '🥇', 1: '🥈', 2: '🥉' };

    box.innerHTML = order.map(p => {
      const place = sorted.indexOf(p);
      return `
        <div class="podium-card place-${place + 1}">
          <div class="podium-medal">${medals[place] || ''}</div>
          <div>${renderAvatarBadge(p, 'lb-avatar-img')}</div>
          <div class="podium-name">${escapeHtml(p.name)}</div>
          <div class="podium-score">${p.score} pont</div>
        </div>
      `;
    }).join('');
    box.classList.remove('hidden');
  }

  function renderFinalSummary(sorted) {
    const box = document.getElementById('finalSummaryBox');
    if (!box) return;
    const pills = [];

    const bestStreakPlayer = [...sorted].sort((a, b) => (b.bestStreak || 0) - (a.bestStreak || 0))[0];
    if (bestStreakPlayer && (bestStreakPlayer.bestStreak || 0) >= 2) {
      pills.push(`<div class="summary-pill">🔥 Legjobb sorozat: ${escapeHtml(bestStreakPlayer.name)} (${bestStreakPlayer.bestStreak}×)</div>`);
    }

    const biggestJumpPlayer = [...sorted].sort((a, b) => (b.maxRankGain || 0) - (a.maxRankGain || 0))[0];
    if (biggestJumpPlayer && (biggestJumpPlayer.maxRankGain || 0) > 0) {
      pills.push(`<div class="summary-pill">🚀 Legnagyobb ugrás: ${escapeHtml(biggestJumpPlayer.name)} (+${biggestJumpPlayer.maxRankGain} hely)</div>`);
    }

    box.innerHTML = pills.join('');
    box.classList.toggle('hidden', pills.length === 0);
  }

  function renderPlayers() {
    const list = Object.values(players);
    document.getElementById('playerCount').textContent = list.length;
    document.getElementById('btnStartGame').disabled = list.length === 0;
    document.getElementById('playersList').innerHTML = list
      .map(p => `<div class="player-chip">${renderAvatarBadge(p, 'player-avatar-img')} ${escapeHtml(p.name)}</div>`)
      .join('');
  }

  function updateAnsweredCount() {
    const list = Object.values(players);
    const done = list.filter(p => p.answered || p.lockedOutForRound).length;
    document.getElementById('answeredCount').textContent = `Válaszolt: ${done} / ${list.length}`;
    renderAnsweredChips();
  }

  function checkAllFinished() {
    const all = Object.values(players);
    if (all.length > 0 && all.every(x => x.answered || x.lockedOutForRound)) {
      endQuestion();
    }
  }

  function handleMessage(conn, data) {
    if (!data || typeof data !== 'object') return;

    if (data.type === 'join') {
      const cleanName = (data.name || 'Játékos').slice(0, 16).trim() || 'Játékos';
      const normName = cleanName.toLowerCase();
      const existingKey = Object.keys(players).find(k => {
        const ex = players[k];
        return (data.playerId && ex.playerId === data.playerId) ||
          ex.name.trim().toLowerCase() === normName;
      });

      let rejoined = false;
      let record;

      if (existingKey) {
        rejoined = true;
        record = players[existingKey];
        if (existingKey !== conn.peer) delete players[existingKey];
        record.conn = conn;
        record.playerId = data.playerId || record.playerId;
        record.rosterId = record.playerId || conn.peer;
        record.name = cleanName;
        record.avatar = data.avatar || record.avatar || '🎅';
        record.avatarDataUrl = normalizeImageDataUrl(data.avatarDataUrl) || record.avatarDataUrl;
        players[conn.peer] = record;
      } else {
        const rosterId = data.playerId || conn.peer;
        record = {
          peerId: conn.peer,
          playerId: data.playerId || null,
          rosterId,
          name: cleanName,
          avatar: data.avatar || '🎅',
          avatarDataUrl: normalizeImageDataUrl(data.avatarDataUrl),
          score: 0,
          prevScore: 0,
          prevRank: null,
          streak: 0,
          bestStreak: 0,
          maxRankGain: 0,
          lastElapsed: null,
          conn,
          answered: false,
          lastAnswer: null,
          lastGuess: null,
          lastPoints: 0,
          lastDoubled: false,
          powerupsUsed: { double: false, lockout: false, fifty: false },
          doubleArmed: false,
          lockedOutForRound: false,
          lockedOutByName: null
        };
        players[conn.peer] = record;
      }

      record.peerId = conn.peer;
      window.QuizAudio.join();
      renderPlayers();
      if (gameStarted) renderAnsweredChips();
      broadcastRoster();
      conn.send({
        type: 'joined',
        name: record.name,
        score: record.score,
        rejoined,
        resetPowerups: !gameStarted,
        powerupsUsed: record.powerupsUsed,
        players: getRosterPayload()
      });
    } else if (data.type === 'powerup' && roundActive) {
      const p = players[conn.peer];
      const q = activeQuestions[currentQIndex];
      if (!p || !q || p.answered || p.lockedOutForRound) return;
      if (!p.powerupsUsed) p.powerupsUsed = { double: false, lockout: false, fifty: false };

      if (data.powerup === 'double') {
        if (p.powerupsUsed.double || p.doubleArmed) return;
        p.powerupsUsed.double = true;
        p.doubleArmed = true;
        conn.send({ type: 'powerup_ack', powerup: 'double' });
      } else if (data.powerup === 'fifty') {
        if (p.powerupsUsed.fifty || getQuestionType(q) !== 'mcq') return;
        const wrongIndices = [0, 1, 2, 3].filter(i => i !== q.c);
        const removedIndices = shuffleArray(wrongIndices).slice(0, 2);
        p.powerupsUsed.fifty = true;
        conn.send({ type: 'powerup_ack', powerup: 'fifty', removedIndices });
      } else if (data.powerup === 'lockout') {
        if (p.powerupsUsed.lockout) return;
        const target = findPlayerByRosterId(data.targetPlayerId);
        if (!target || target.peerId === p.peerId || target.answered) return;
        p.powerupsUsed.lockout = true;
        target.lockedOutForRound = true;
        target.lockedOutByName = p.name;
        target.doubleArmed = false;
        conn.send({ type: 'powerup_ack', powerup: 'lockout' });
        if (target.conn && target.conn.open) {
          target.conn.send({ type: 'locked_out', byName: p.name });
        }
        updateAnsweredCount();
        checkAllFinished();
      }
    } else if (data.type === 'answer' && roundActive) {
      const q = activeQuestions[currentQIndex];
      if (!q || getQuestionType(q) === 'estimate') return;
      const p = players[conn.peer];
      if (!p || p.answered || p.lockedOutForRound) return;
      p.answered = true;
      p.lastAnswer = data.index;
      const elapsed = (Date.now() - questionStartTime) / 1000;
      p.lastElapsed = elapsed;
      const finaleMultiplier = isFinalQuestion() ? 2 : 1;
      const personalMultiplier = p.doubleArmed ? 2 : 1;
      p.lastDoubled = Boolean(p.doubleArmed);
      p.doubleArmed = false;
      if (data.index === q.c) {
        const speedBonus = Math.max(0, Math.round((20 - elapsed) * 25));
        p.lastPoints = (500 + speedBonus) * finaleMultiplier * personalMultiplier;
        p.score += p.lastPoints;
        p.streak = (p.streak || 0) + 1;
        p.bestStreak = Math.max(p.bestStreak || 0, p.streak);
      } else {
        p.lastPoints = 0;
        p.streak = 0;
      }
      updateAnsweredCount();
      conn.send({ type: 'ack' });
      checkAllFinished();
    } else if (data.type === 'guess' && roundActive) {
      const q = activeQuestions[currentQIndex];
      if (!q || getQuestionType(q) !== 'estimate') return;
      const p = players[conn.peer];
      if (!p || p.answered || p.lockedOutForRound) return;
      const numericGuess = Number(data.value);
      if (!Number.isFinite(numericGuess)) return;
      p.answered = true;
      p.lastGuess = numericGuess;
      p.lastElapsed = (Date.now() - questionStartTime) / 1000;
      updateAnsweredCount();
      conn.send({ type: 'ack' });
      checkAllFinished();
    } else if (data.type === 'reaction') {
      const p = players[conn.peer];
      if (!p) return;
      const emoji = ALLOWED_REACTIONS.includes(data.emoji) ? data.emoji : '🎄';
      spawnReactionBubble(emoji, p.name);
    }
  }

  function showQuestion() {
    clearPhaseTimers();
    closeQrModal();
    gameStarted = true;
    window.QuizApp.showView('host-question');
    roundActive = true;
    timeLeft = 20;
    questionStartTime = Date.now();
    const rawQ = activeQuestions[currentQIndex];
    if (!rawQ) return;

    const q = prepareQuestionForDisplay(rawQ);
    activeQuestions[currentQIndex] = q;

    const qType = getQuestionType(q);
    const negation = qType !== 'estimate' && isNegationQuestion(q);

    Object.values(players).forEach(p => {
      p.answered = false;
      p.lastAnswer = null;
      p.lastGuess = null;
      p.lastPoints = 0;
      p.lastElapsed = null;
      p.lastDoubled = false;
      p.doubleArmed = false;
      p.lockedOutForRound = false;
      p.lockedOutByName = null;
    });

    document.getElementById('finaleBanner')?.classList.toggle('hidden', !isFinalQuestion());
    document.getElementById('qProgress').textContent = `${currentQIndex + 1} / ${activeQuestions.length} kérdés`;

    const qTextEl = document.getElementById('hostQuestionText');
    qTextEl.textContent = negation ? `⚠️ KIVÉTEL – ${q.q}` : q.q;
    qTextEl.classList.toggle('negation-alert', negation);

    document.getElementById('hostTimer').textContent = timeLeft;
    document.getElementById('btnNextPhase').classList.add('hidden');
    updateAnsweredCount();

    const optionsGrid = document.getElementById('hostOptions');

    if (qType === 'estimate') {
      optionsGrid?.classList.add('hidden');
    } else {
      optionsGrid?.classList.remove('hidden');
      document.querySelectorAll('#hostOptions .opt-box').forEach((el, i) => {
        el.classList.remove('opt-dim', 'opt-correct');
        el.querySelector('.opt-label').textContent = q.a[i];
      });
    }

    const roster = getRosterPayload();
    Object.values(players).forEach(p => {
      if (p.conn && p.conn.open) {
        p.conn.send({
          type: 'question',
          num: currentQIndex + 1,
          total: activeQuestions.length,
          qType,
          negation,
          unit: q.unit || '',
          lockedOut: false,
          players: roster
        });
      }
    });

    timerInterval = setInterval(() => {
      timeLeft--;
      document.getElementById('hostTimer').textContent = timeLeft;
      if (timeLeft <= 5 && timeLeft > 0) window.QuizAudio.tick();
      if (timeLeft <= 0) endQuestion();
    }, 1000);
  }

  function scoreEstimateRound(q) {
    const target = Number(q.target) || 0;
    const finaleMultiplier = isFinalQuestion() ? 2 : 1;
    const guesses = Object.values(players).filter(
      p => !p.lockedOutForRound && typeof p.lastGuess === 'number' && Number.isFinite(p.lastGuess)
    );
    if (guesses.length === 0) return target;

    const minDiff = Math.min(...guesses.map(p => Math.abs(p.lastGuess - target)));
    guesses.forEach(p => {
      const diff = Math.abs(p.lastGuess - target);
      const personalMultiplier = p.doubleArmed ? 2 : 1;
      p.lastDoubled = Boolean(p.doubleArmed);
      p.doubleArmed = false;
      if (diff === minDiff) {
        const exactBonus = diff === 0 ? 350 : 0;
        const speedBonus = Math.max(0, Math.round((20 - (p.lastElapsed ?? 20)) * 20));
        p.lastPoints = (600 + exactBonus + speedBonus) * finaleMultiplier * personalMultiplier;
        p.score += p.lastPoints;
        p.streak = (p.streak || 0) + 1;
        p.bestStreak = Math.max(p.bestStreak || 0, p.streak);
      } else {
        p.lastPoints = 0;
        p.streak = 0;
      }
    });
    return target;
  }

  function endQuestion() {
    if (!roundActive) return;
    roundActive = false;
    clearInterval(timerInterval);

    const q = activeQuestions[currentQIndex];
    if (!q) return;

    const qType = getQuestionType(q);
    let estimateTarget = null;

    if (qType === 'estimate') {
      estimateTarget = scoreEstimateRound(q);
      const unitText = q.unit ? ` ${q.unit}` : '';
      const qTextEl = document.getElementById('hostQuestionText');
      qTextEl.classList.remove('negation-alert');
      qTextEl.textContent = `${q.q} — Helyes tipp: ${estimateTarget}${unitText}`;
    } else {
      document.querySelectorAll('#hostOptions .opt-box').forEach((el, i) => {
        if (i === q.c) el.classList.add('opt-correct');
        else el.classList.add('opt-dim');
      });
    }

    const sorted = Object.values(players).sort((a, b) => b.score - a.score);
    sorted.forEach((p, idx) => {
      if (p.conn && p.conn.open) {
        const isCorrect = !p.lockedOutForRound && (
          qType === 'estimate' ? p.lastPoints > 0 : p.lastAnswer === q.c
        );
        p.conn.send({
          type: 'result',
          qType,
          correct: isCorrect,
          lockedOut: Boolean(p.lockedOutForRound),
          doubled: Boolean(p.lastDoubled && isCorrect),
          points: p.lastPoints,
          total: p.score,
          rank: idx + 1,
          target: estimateTarget,
          unit: q.unit || ''
        });
      }
    });

    document.getElementById('btnNextPhase').classList.remove('hidden');
    window.QuizAudio.correct();

    clearTimeout(revealTimeout);
    revealTimeout = setTimeout(() => {
      showLeaderboard();
    }, 1800);
  }

  function showLeaderboard() {
    clearPhaseTimers();
    const listEl = document.getElementById('leaderboardList');
    const previousRects = new Map();

    listEl.querySelectorAll('.lb-row[data-peer-id]').forEach(row => {
      previousRects.set(row.dataset.peerId, row.getBoundingClientRect().top);
    });

    window.QuizApp.showView('host-leaderboard');
    const sorted = Object.values(players).sort((a, b) => b.score - a.score);
    const isFinal = isFinalQuestion();

    document.getElementById('lbTitle').textContent = isFinal
      ? '🎉 Végeredmény – Boldog Karácsonyt!'
      : '🏆 Aktuális állás';

    if (isFinal) {
      renderPodium(sorted);
    } else {
      const pod = document.getElementById('podiumBox');
      if (pod) { pod.classList.add('hidden'); pod.innerHTML = ''; }
    }

    listEl.innerHTML = sorted.map((p, i) => {
      const rank = i + 1;
      const medal = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `${rank}.`;
      const gained = Math.max(0, p.score - (p.prevScore ?? p.score));
      const rankDiff = p.prevRank ? p.prevRank - rank : 0;
      const overtook = rankDiff > 0;

      const moveBadge = rankDiff > 0
        ? `<span class="lb-rank-move up">▲ +${rankDiff}</span>`
        : rankDiff < 0
          ? `<span class="lb-rank-move down">▼ ${rankDiff}</span>`
          : '';

      const gainBadge = gained > 0
        ? `<span class="lb-delta">+${gained} pont</span>`
        : `<span class="lb-delta zero">+0 pont</span>`;

      return `
        <div class="lb-row ${overtook ? 'lb-overtake' : ''}" data-peer-id="${escapeHtml(p.peerId || p.name)}">
          <div class="lb-meta">
            <span>${medal}</span>
            ${renderAvatarBadge(p, 'lb-avatar-img')}
            <span>${escapeHtml(p.name)}</span>
            ${moveBadge}
          </div>
          <div class="lb-meta">
            ${gainBadge}
            <strong style="color:var(--gold);">${p.score} pont</strong>
          </div>
        </div>
      `;
    }).join('');

    requestAnimationFrame(() => {
      listEl.querySelectorAll('.lb-row[data-peer-id]').forEach(row => {
        const id = row.dataset.peerId;
        const prevTop = previousRects.get(id);
        if (prevTop === undefined) return;
        const nextTop = row.getBoundingClientRect().top;
        const deltaY = prevTop - nextTop;
        if (Math.abs(deltaY) < 2) return;

        row.style.transition = 'none';
        row.style.transform = `translateY(${deltaY}px)`;
        row.getBoundingClientRect();
        row.style.transition = '';
        row.style.transform = '';
      });
    });

    const awardsBar = document.getElementById('miniAwardsBar');
    if (awardsBar) {
      const awards = computeMiniAwards(sorted);
      awardsBar.innerHTML = awards.map(a => `<div class="mini-award-chip">${escapeHtml(a)}</div>`).join('');
      awardsBar.classList.toggle('hidden', awards.length === 0);
    }

    sorted.forEach((p, i) => {
      const rank = i + 1;
      const rankDiff = p.prevRank ? p.prevRank - rank : 0;
      if (rankDiff > 0) p.maxRankGain = Math.max(p.maxRankGain || 0, rankDiff);
      p.prevScore = p.score;
      p.prevRank = rank;
    });

    const summaryEl = document.getElementById('finalSummaryBox');
    if (isFinal) {
      renderFinalSummary(sorted);
    } else if (summaryEl) {
      summaryEl.classList.add('hidden');
      summaryEl.innerHTML = '';
    }

    document.getElementById('btnNextQuestion').classList.toggle('hidden', isFinal);
    document.getElementById('btnRestartGame').classList.toggle('hidden', !isFinal);

    const timerBadge = document.getElementById('lbAutoTimer');
    if (isFinal) {
      if (timerBadge) timerBadge.textContent = '🏁 Vége a körnek';
      if (typeof confetti === 'function') {
        confetti({ particleCount: 160, spread: 90, origin: { y: 0.6 } });
      }
    } else {
      leaderboardLeft = 10;
      if (timerBadge) timerBadge.textContent = `⏱️ Következő kérdés: ${leaderboardLeft} mp`;
      leaderboardInterval = setInterval(() => {
        leaderboardLeft--;
        if (timerBadge) timerBadge.textContent = `⏱️ Következő kérdés: ${Math.max(0, leaderboardLeft)} mp`;
        if (leaderboardLeft <= 0) {
          clearInterval(leaderboardInterval);
          currentQIndex++;
          showQuestion();
        }
      }, 1000);
    }
  }

  function startNewRun() {
    clearPhaseTimers();
    buildGameQuestions();
    currentQIndex = 0;
    const roster = getRosterPayload();
    Object.values(players).forEach(p => {
      p.score = 0;
      p.prevScore = 0;
      p.prevRank = null;
      p.streak = 0;
      p.bestStreak = 0;
      p.maxRankGain = 0;
      p.lastElapsed = null;
      p.powerupsUsed = { double: false, lockout: false, fifty: false };
      p.doubleArmed = false;
      p.lockedOutForRound = false;
      p.lockedOutByName = null;
      if (p.conn && p.conn.open) {
        p.conn.send({
          type: 'joined',
          name: p.name,
          score: 0,
          rejoined: false,
          resetPowerups: true,
          powerupsUsed: p.powerupsUsed,
          players: roster
        });
      }
    });
    showQuestion();
  }

  function bindEvents() {
    document.getElementById('btnOpenQrModal')?.addEventListener('click', openQrModal);
    document.getElementById('hostRoomCode')?.addEventListener('click', openQrModal);
    document.getElementById('btnCloseQrModal')?.addEventListener('click', closeQrModal);
    document.getElementById('qrModal')?.addEventListener('click', e => {
      if (e.target.id === 'qrModal') closeQrModal();
    });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') closeQrModal();
    });

    document.getElementById('btnToggleCustomQ').addEventListener('click', () => {
      document.getElementById('customQForm').classList.toggle('hidden');
    });

    document.getElementById('btnAddCustomQ').addEventListener('click', () => {
      const q = document.getElementById('cqText').value.trim();
      const opts = ['cq0', 'cq1', 'cq2', 'cq3'].map(id => document.getElementById(id).value.trim());
      const c = parseInt(document.getElementById('cqCorrect').value, 10);
      if (!q || opts.some(x => !x)) return;
      const newQ = { q, a: opts, c };
      baseQuestions.push(newQ);
      allQuestions.push(newQ);
      syncQuestionCountOptions();
      ['cqText', 'cq0', 'cq1', 'cq2', 'cq3'].forEach(id => { document.getElementById(id).value = ''; });
      window.QuizAudio.join();
    });

    document.getElementById('btnStartGame').addEventListener('click', startNewRun);
    document.getElementById('btnNextPhase').addEventListener('click', showLeaderboard);
    document.getElementById('btnNextQuestion').addEventListener('click', () => {
      currentQIndex++;
      showQuestion();
    });
    document.getElementById('btnRestartGame').addEventListener('click', startNewRun);
  }

  function start() {
    clearPhaseTimers();
    closeQrModal();
    gameStarted = false;
    window.QuizApp.showView('host-lobby');
    roundActive = false;
    roomCode = randomCode();
    players = {};
    usedBaseKeys.clear();
    usedBonusKeys.clear();
    syncQuestionCountOptions();
    document.getElementById('hostRoomCode').textContent = roomCode;

    const joinUrl = getJoinUrl();
    document.getElementById('joinUrlText').textContent = joinUrl;
    document.getElementById('qrcode').innerHTML = '';
    new QRCode(document.getElementById('qrcode'), { text: joinUrl, width: 150, height: 150 });

    if (peer) peer.destroy();
    peer = new Peer(ROOM_PREFIX + roomCode);
    peer.on('open', () => {
      document.getElementById('hostStatus').textContent = '✅ Készen áll! Várjuk a játékosokat...';
    });
    peer.on('error', err => {
      document.getElementById('hostStatus').textContent = '⚠️ Hálózati hiba: ' + err.type;
    });
    peer.on('connection', conn => {
      conn.on('data', data => handleMessage(conn, data));
      conn.on('close', () => {
        if (!players[conn.peer]) return;
        if (!gameStarted) {
          delete players[conn.peer];
          renderPlayers();
          broadcastRoster();
        } else {
          players[conn.peer].conn = null;
        }
      });
    });
  }

  return { start, bindEvents, roomPrefix: ROOM_PREFIX };
})();