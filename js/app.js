window.QuizApp = (() => {
  const views = ['landing', 'host-lobby', 'host-question', 'host-leaderboard', 'player-join', 'player-play'];

  function showView(id) {
    views.forEach(v => document.getElementById('view-' + v).classList.add('hidden'));
    document.getElementById('view-' + id).classList.remove('hidden');
  }

  function refreshLandingProfile() {
    const bar = document.getElementById('landingProfileBar');
    const img = document.getElementById('landingProfileImg');
    const txt = document.getElementById('landingProfileText');
    if (!bar || !img || !txt) return;

    const savedImg = localStorage.getItem('xmas_avatar_url');
    if (savedImg && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(savedImg)) {
      img.src = savedImg;
      img.classList.remove('hidden');
      txt.textContent = 'Mentett profilképed kész a játékhoz';
      bar.classList.remove('hidden');
    } else {
      img.src = '';
      img.classList.add('hidden');
      txt.textContent = '';
      bar.classList.add('hidden');
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('soundToggle').addEventListener('click', e => {
      const enabled = window.QuizAudio.toggle();
      e.target.textContent = enabled ? '🔊 Hang: BE' : '🔇 Hang: KI';
    });

    document.getElementById('btnHostMode').addEventListener('click', window.QuizHost.start);
    document.getElementById('btnPlayerMode').addEventListener('click', () => showView('player-join'));

    window.QuizHost.bindEvents();
    window.QuizPlayer.bindEvents();
    refreshLandingProfile();

    const room = new URLSearchParams(window.location.search).get('room');
    if (room) {
      document.getElementById('joinCode').value = room.toUpperCase().slice(0, 4);
      showView('player-join');
    }
  });

  return { showView, refreshLandingProfile };
})();