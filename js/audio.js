window.QuizAudio = (() => {
  let soundEnabled = true;
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  let audioCtx = null;

  function playTone(freq, duration = 0.15, type = 'sine', vol = 0.12) {
    if (!soundEnabled) return;
    try {
      if (!audioCtx) audioCtx = new AudioCtx();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
      gain.gain.setValueAtTime(vol, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + duration);
    } catch (e) {}
  }

  return {
    toggle() {
      soundEnabled = !soundEnabled;
      return soundEnabled;
    },
    join() { playTone(523, 0.1); setTimeout(() => playTone(659, 0.15), 90); },
    correct() { playTone(587, 0.12); setTimeout(() => playTone(880, 0.25), 110); },
    wrong() { playTone(220, 0.25, 'sawtooth', 0.08); },
    tick() { playTone(700, 0.05, 'triangle', 0.05); }
  };
})();