"use strict";
/* Lantern Labyrinth — synthesized WebAudio sound, no audio files.
   Every cue is a short oscillator envelope built on the fly. */

const LanternAudio = (() => {
  let ctx = null;
  let muted = false;

  function ensureContext() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === "suspended") ctx.resume();
    return ctx;
  }

  function tone(freq, dur, type, gain, slideTo, delay) {
    if (muted) return;
    const ac = ensureContext();
    if (!ac) return;
    const t0 = ac.currentTime + (delay || 0);
    const osc = ac.createOscillator();
    const amp = ac.createGain();
    osc.type = type || "sine";
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    amp.gain.setValueAtTime(gain || 0.08, t0);
    amp.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(amp).connect(ac.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  return {
    unlock() { ensureContext(); },
    toggleMute() { muted = !muted; return muted; },
    isMuted() { return muted; },
    step() { tone(180 + Math.random() * 40, 0.05, "triangle", 0.015); },
    gem() { tone(880, 0.12, "sine", 0.07, 1320); tone(1760, 0.18, "sine", 0.04, null, 0.05); },
    key() { tone(523, 0.14, "triangle", 0.09); tone(784, 0.2, "triangle", 0.09, null, 0.1); },
    gateOpen() {
      tone(196, 0.5, "sawtooth", 0.05, 392);
      tone(392, 0.4, "triangle", 0.08, null, 0.18);
      tone(587, 0.5, "triangle", 0.08, null, 0.34);
    },
    hurt() { tone(220, 0.25, "square", 0.06, 110); },
    portal() { tone(440, 0.35, "sine", 0.08, 1760); },
    descend() { tone(659, 0.16, "triangle", 0.09); tone(523, 0.16, "triangle", 0.09, null, 0.14); tone(784, 0.3, "triangle", 0.1, null, 0.28); },
    win() {
      [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, 0.34, "triangle", 0.1, null, i * 0.16));
    },
    denied() { tone(160, 0.18, "square", 0.05, 130); },
  };
})();
