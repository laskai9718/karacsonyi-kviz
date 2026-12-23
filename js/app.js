window.QuizApp = (() => {
  const views = ['landing', 'host-lobby', 'host-question', 'host-leaderboard', 'player-join', 'player-play'];

  function showView(id) {
    views.forEach(v => document.getElementById('view-' + v).classList.add('hidden'));
    document.getElementById('view-' + id).classList.remove('hidden');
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

    const room = new URLSearchParams(window.location.search).get('room');
    if (room) {
      document.getElementById('joinCode').value = room.toUpperCase().slice(0, 4);
      showView('player-join');
    }
  });

  return { showView };
})();