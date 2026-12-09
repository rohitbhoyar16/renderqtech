/* =========================================================
   RenderQ Tech — wand & spell engine (ported from renderqmedia.com)
   - The wand tip is the key light: one rAF loop writes CSS variables.
   - Spells (voice, typed, or clicked in the Spellbook) all live in SPELLS.
   - All sound and music is synthesised live with Web Audio.
   ========================================================= */
(() => {
  "use strict";

  const root = document.documentElement;
  const body = document.body;
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const finePointer = matchMedia("(hover: hover) and (pointer: fine)").matches;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const rand = (a, b) => a + Math.random() * (b - a);
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } },
  };
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  $$(".light-card").forEach((c) => c.insertAdjacentHTML("beforeend", '<span class="sheen" aria-hidden="true"></span>'));
  body.classList.add("is-loaded");
  /* =========================================================
     AUDIO — spell sound effects + the "Moonlit Corridors" waltz
     ========================================================= */
  const Sound = (() => {
    const rand = (a, b) => a + Math.random() * (b - a);
    let ctx = null, master, sfx, music, padFilter, celBus, noise, reverb, delayNode;
    let ducked = false;
    let musicOn = false, schedTimer = null;
    const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

    function init() {
      if (ctx) { if (ctx.state === "suspended") ctx.resume(); return true; }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
      master = ctx.createGain(); master.gain.value = 0.9; master.connect(ctx.destination);

      reverb = ctx.createConvolver();
      const len = ctx.sampleRate * 3.5, ir = ctx.createBuffer(2, len, ctx.sampleRate);
      for (let c = 0; c < 2; c++) {
        const d = ir.getChannelData(c);
        for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.8);
      }
      reverb.buffer = ir;
      const wet = ctx.createGain(); wet.gain.value = 0.5; reverb.connect(wet).connect(master);

      sfx = ctx.createGain(); sfx.gain.value = 0.55; sfx.connect(master); sfx.connect(reverb);
      music = ctx.createGain(); music.gain.value = 0; music.connect(master); music.connect(reverb);

      padFilter = ctx.createBiquadFilter(); padFilter.type = "lowpass"; padFilter.frequency.value = 1100;
      padFilter.connect(music);

      // celesta gets a soft echo, like a music box in a stone hall
      celBus = ctx.createGain(); celBus.connect(music);
      const dl = ctx.createDelay(2), fb = ctx.createGain(), dWet = ctx.createGain();
      dl.delayTime.value = 0.84; fb.gain.value = 0.28; dWet.gain.value = 0.22; delayNode = dl;
      celBus.connect(dl); dl.connect(fb).connect(dl); dl.connect(dWet).connect(music);

      noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const nd = noise.getChannelData(0);
      for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
      return true;
    }

    function tone(freq, t, dur, { type = "sine", gain = 0.2, bus = sfx, glideTo, attack = 0.015, detune = 0 } = {}) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type; o.frequency.setValueAtTime(freq, t); o.detune.value = detune;
      if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo, t + dur);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(gain, t + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g).connect(bus); o.start(t); o.stop(t + dur + 0.05);
    }
    function whoosh(t, dur, f0, f1, gain, type = "bandpass") {
      const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
      s.buffer = noise; f.type = type; f.Q.value = 5;
      f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + dur * 0.35); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      s.connect(f).connect(g).connect(sfx); s.start(t); s.stop(t + dur + 0.05);
    }
    const arp = (notes, t, step, opts) => notes.forEach((m, i) => tone(mtof(m), t + i * step, opts.dur || 1.2, opts));

    // ---- Spell sound effects ----
    const FX = {
      lumos(t) {
        whoosh(t, 0.9, 260, 7500, 0.5);
        arp([76, 80, 83, 88, 92], t + 0.15, 0.07, { type: "triangle", gain: 0.11, dur: 1.8 });
        arp([100, 103, 107], t + 0.55, 0.09, { gain: 0.03, dur: 1.6 });
        tone(164.8, t + 0.1, 2.2, { gain: 0.12, attack: 0.3 });
      },
      nox(t) {
        whoosh(t, 0.75, 5200, 180, 0.45);
        arp([88, 83, 80, 76], t, 0.06, { type: "triangle", gain: 0.07, dur: 0.8 });
        tone(330, t + 0.05, 1.3, { gain: 0.14, glideTo: 98 });
      },
      maxima(t) {
        FX.lumos(t);
        whoosh(t, 1.4, 120, 9000, 0.6);
        tone(82.4, t, 2.5, { gain: 0.25, attack: 0.02 });
        arp([88, 92, 95, 100, 104], t + 0.3, 0.05, { gain: 0.05, dur: 2 });
      },
      patronus(t) {
        whoosh(t, 1.8, 200, 6000, 0.35);
        [64, 68, 71, 76, 80].forEach((m) => tone(mtof(m), t + 0.1, 4, { type: "triangle", gain: 0.045, attack: 0.9, detune: rand(-6, 6) }));
        for (let i = 0; i < 9; i++) tone(mtof(88 + [0, 4, 7, 12][i % 4]), t + 0.4 + i * rand(0.18, 0.32), 1.6, { gain: 0.03 });
      },
      leviosa(t) {
        tone(392, t, 1.4, { type: "triangle", gain: 0.1, glideTo: 784, attack: 0.25 });
        tone(587, t + 0.15, 1.4, { gain: 0.06, glideTo: 1175, attack: 0.25 });
        whoosh(t, 1.2, 300, 2400, 0.2);
      },
      revelio(t) {
        whoosh(t, 0.8, 800, 5000, 0.25);
        arp([72, 76, 79, 84, 88, 91, 96], t, 0.05, { gain: 0.05, dur: 1.1 });
      },
      obliviate(t) {
        whoosh(t, 1.6, 7000, 90, 0.5);
        tone(220, t, 2.2, { gain: 0.16, glideTo: 55 });
        arp([83, 79, 76, 72], t + 0.9, 0.12, { type: "triangle", gain: 0.05, dur: 1.4 });
      },
      alohomora(t) {
        whoosh(t, 0.06, 4000, 3000, 0.5, "highpass");
        whoosh(t + 0.12, 0.06, 2500, 2000, 0.4, "highpass");
        arp([81, 88], t + 0.25, 0.12, { type: "triangle", gain: 0.1, dur: 1.4 });
      },
      accio(t) {
        whoosh(t, 0.5, 400, 6000, 0.45);
        tone(523, t, 0.6, { gain: 0.08, glideTo: 1046 });
        arp([84, 88, 91], t + 0.35, 0.06, { gain: 0.05, dur: 1 });
      },
      silencio(t) { whoosh(t, 0.9, 7000, 3000, 0.3, "highpass"); tone(660, t, 0.6, { gain: 0.05, glideTo: 330 }); },
      sonorus(t) { arp([64, 71, 76, 83], t, 0.08, { type: "triangle", gain: 0.08, dur: 1.4 }); },
      finite(t) { arp([83, 79, 76], t, 0.1, { gain: 0.06, dur: 1 }); whoosh(t, 0.6, 3000, 400, 0.2); },
      tick(t) { tone(1567.98, t, 0.5, { gain: 0.05 }); tone(2349.3, t + 0.05, 0.5, { gain: 0.03 }); },
      // Avada Kedavra: crackling electric discharge…
      avadaZap(t) {
        for (let i = 0; i < 46; i++) whoosh(t + i * 0.021 + rand(0, 0.01), rand(0.015, 0.04), rand(1800, 7000), rand(900, 3000), rand(0.15, 0.4), "highpass");
        tone(55, t, 1.0, { type: "sawtooth", gain: 0.12, glideTo: 140, attack: 0.02 });
        tone(110, t, 1.0, { type: "square", gain: 0.04, glideTo: 230, attack: 0.02 });
        tone(220, t, 1.0, { gain: 0.08, glideTo: 1320, attack: 0.1 });
      },
      // …then the blast, and a crackling fire as the page burns
      avadaBoom(t) {
        tone(70, t, 2.4, { gain: 0.6, glideTo: 24, attack: 0.005 });
        tone(140, t, 0.8, { type: "triangle", gain: 0.25, glideTo: 40, attack: 0.005 });
        whoosh(t, 2.2, 1400, 70, 0.9, "lowpass");
        whoosh(t, 0.5, 6000, 1500, 0.5);
        for (let i = 0; i < 70; i++) whoosh(t + 0.25 + Math.random() * 1.6, rand(0.01, 0.05), rand(800, 4000), rand(400, 1500), rand(0.08, 0.3), "bandpass");
      },
      revive(t) {
        whoosh(t, 1.2, 200, 3000, 0.2);
        arp([64, 71, 76, 79, 83], t + 0.1, 0.09, { type: "triangle", gain: 0.07, dur: 1.6 });
      },
    };
    function fx(name) { if (!init() || !FX[name]) return; FX[name](ctx.currentTime + 0.02); }

    // ---- Music: four original pieces (no borrowed melodies), one per 6-hour slot ----
    // Each melody is [midi note, length in eighth notes]; every bar adds up to 6 eighths.
    // Accompaniment styles: "waltz" (bass · chord · chord), "lilt" (6/8 bass + soft dyads),
    // "harp" (rolling arpeggios). Lead voices: celesta, musicbox, flute.
    const CH = {
      Em: [40, 55, 59, 64], C: [36, 55, 60, 64], B7: [35, 54, 57, 63], Am: [45, 57, 60, 64], F: [41, 57, 60, 65],
      Dm: [38, 57, 62, 65], Bb: [34, 58, 62, 65], A7: [33, 57, 61, 67], Gm: [43, 55, 58, 62],
      G: [43, 55, 59, 62], D: [38, 54, 57, 62], Bm: [47, 54, 59, 62], D7: [38, 54, 57, 60], E7: [40, 56, 62, 64],
    };
    const TRACKS = [
      { // 12 am – 6 am
        name: "Owl Post at Midnight", eighth: 0.34, style: "waltz", lead: "musicbox", pad: 0.008,
        bars: ["Dm", "Dm", "Bb", "A7", "Dm", "Gm", "A7", "Dm", "F", "C", "Dm", "A7", "Bb", "Gm", "A7", "Dm"],
        melody: [
          [81, 3], [77, 1], [76, 1], [74, 1],  [73, 2], [74, 1], [76, 1], [77, 2],  [82, 3], [81, 1], [79, 2],  [76, 4], [73, 2],
          [74, 2], [77, 1], [81, 1], [86, 2],  [82, 2], [79, 1], [82, 1], [79, 1], [74, 1],  [76, 2], [79, 1], [76, 1], [73, 1], [76, 1],  [74, 6],
          [77, 2], [81, 1], [84, 1], [81, 2],  [79, 3], [76, 1], [72, 2],  [74, 1], [77, 1], [81, 2], [77, 1], [74, 1],  [73, 4], [76, 2],
          [82, 2], [81, 1], [79, 1], [77, 1], [74, 1],  [79, 3], [70, 1], [74, 2],  [76, 2], [73, 2], [69, 2],  [74, 6],
        ],
      },
      { // 6 am – 12 pm
        name: "Morning in the Great Hall", eighth: 0.21, style: "lilt", lead: "celesta", pad: 0.005,
        bars: ["G", "Em", "C", "D", "G", "Em", "Am", "D", "C", "D", "Bm", "Em", "C", "Am", "D7", "G"],
        melody: [
          [74, 1], [79, 2], [81, 1], [83, 2],  [83, 1], [81, 1], [79, 1], [76, 3],  [76, 1], [79, 2], [84, 1], [83, 1], [81, 1],  [78, 3], [81, 3],
          [74, 1], [79, 2], [81, 1], [83, 2],  [86, 2], [83, 1], [79, 3],  [81, 1], [84, 2], [83, 1], [81, 1], [79, 1],  [78, 6],
          [76, 1], [79, 1], [84, 1], [88, 3],  [86, 2], [84, 1], [83, 1], [81, 2],  [83, 1], [78, 1], [74, 1], [78, 2], [83, 1],  [79, 3], [76, 3],
          [76, 1], [79, 1], [84, 2], [83, 1], [84, 1],  [81, 3], [76, 3],  [78, 1], [81, 1], [84, 1], [83, 1], [81, 1], [78, 1],  [79, 6],
        ],
      },
      { // 12 pm – 6 pm
        name: "Moonlit Corridors", eighth: 0.28, style: "waltz", lead: "celesta", pad: 0.006,
        bars: ["Em", "C", "B7", "Em", "Em", "F", "Am", "B7", "Em", "B7", "Am", "B7", "Em", "C", "B7", "Em"],
        melody: [
          [71, 2], [72, 1], [71, 1], [70, 1], [71, 1],  [79, 3], [83, 1], [81, 2],  [78, 2], [75, 1], [76, 1], [78, 1], [79, 1],  [76, 6],
          [71, 2], [72, 1], [71, 1], [70, 1], [71, 1],  [81, 3], [79, 1], [77, 2],  [76, 2], [75, 1], [76, 1], [72, 1], [69, 1],  [71, 6],
          [76, 1], [79, 1], [83, 2], [81, 1], [79, 1],  [78, 2], [75, 2], [71, 2],  [72, 1], [76, 1], [81, 2], [79, 1], [76, 1],  [75, 4], [78, 2],
          [79, 2], [81, 1], [79, 1], [78, 1], [79, 1],  [84, 3], [83, 1], [81, 2],  [79, 1], [76, 1], [78, 2], [75, 2],  [76, 6],
        ],
      },
      { // 6 pm – 12 am
        name: "Common Room Fireside", eighth: 0.3, style: "harp", lead: "flute", pad: 0.007,
        bars: ["Am", "F", "C", "E7", "Am", "Dm", "E7", "Am", "F", "G", "C", "Am", "Dm", "E7", "Am", "Am"],
        melody: [
          [76, 3], [72, 1], [74, 1], [76, 1],  [77, 4], [76, 1], [74, 1],  [72, 3], [71, 1], [72, 1], [74, 1],  [71, 4], [68, 2],
          [69, 2], [72, 2], [76, 2],  [77, 3], [81, 1], [77, 1], [74, 1],  [76, 2], [74, 1], [71, 1], [68, 2],  [69, 6],
          [72, 2], [77, 2], [81, 2],  [79, 3], [77, 1], [74, 2],  [76, 2], [79, 2], [84, 2],  [81, 4], [76, 2],
          [77, 2], [74, 1], [77, 1], [81, 2],  [80, 3], [76, 1], [74, 1], [71, 1],  [72, 2], [71, 1], [69, 3],  [69, 6],
        ],
      },
    ];
    const slotNow = () => Math.floor(new Date().getHours() / 6);   // 0: 12am, 1: 6am, 2: 12pm, 3: 6pm
    function buildEvents(tr) {
      const ev = []; let at = 0;
      tr.melody.forEach(([m, d]) => { ev.push({ at, kind: "mel", m, d }); at += d; });
      tr.bars.forEach((c, i) => {
        const a = i * 6;
        ev.push({ at: a, kind: "pad", c });
        if (tr.style === "waltz") ev.push({ at: a, kind: "bass", c }, { at: a + 2, kind: "chord", c }, { at: a + 4, kind: "chord", c });
        else if (tr.style === "lilt") ev.push({ at: a, kind: "bass", c }, { at: a + 3, kind: "bass2", c }, { at: a + 1, kind: "dyad", c }, { at: a + 2, kind: "dyad", c }, { at: a + 4, kind: "dyad", c }, { at: a + 5, kind: "dyad", c });
        else for (let k = 0; k < 6; k++) ev.push({ at: a + k, kind: "arp", c, k });
      });
      return ev.sort((x, y) => x.at - y.at);
    }
    let track = TRACKS[2], EVENTS = [], loopStart = 0, evIx = 0, loopN = 0, slotTimer = null, onTrack = () => {};

    function celesta(f, t, gain) {
      tone(f, t, 1.9, { gain, bus: celBus, attack: 0.004 });
      tone(f * 4, t, 0.25, { gain: gain * 0.16, bus: celBus, attack: 0.002 });
      tone(f * 2, t, 0.7, { type: "triangle", gain: gain * 0.14, bus: celBus, attack: 0.003 });
    }
    function musicbox(f, t, gain) {                 // brighter, shorter, tinkly
      tone(f, t, 1.2, { gain: gain * 0.9, bus: celBus, attack: 0.002 });
      tone(f * 3, t, 0.4, { gain: gain * 0.22, bus: celBus, attack: 0.001 });
      tone(f * 5.4, t, 0.15, { gain: gain * 0.08, bus: celBus, attack: 0.001 });
    }
    function flute(f, t, dur, gain) {               // breathy sine with a gentle vibrato
      const o = ctx.createOscillator(), g = ctx.createGain(), vib = ctx.createOscillator(), va = ctx.createGain();
      o.type = "sine"; o.frequency.value = f;
      vib.frequency.value = 5.2; va.gain.value = f * 0.006; vib.connect(va).connect(o.frequency);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.08);
      g.gain.setValueAtTime(gain * 0.85, t + Math.max(0.1, dur - 0.08)); g.gain.linearRampToValueAtTime(0, t + dur + 0.25);
      o.connect(g).connect(celBus); o.start(t); vib.start(t); o.stop(t + dur + 0.3); vib.stop(t + dur + 0.3);
      tone(f * 2, t, Math.min(dur, 0.6), { gain: gain * 0.06, bus: celBus, attack: 0.05 });
    }
    function play(e, t) {
      const c = CH[e.c], E = track.eighth;
      if (e.kind === "mel") {
        const f = mtof(e.m);
        if (track.lead === "flute") flute(f, t, e.d * E * 0.95, 0.06);
        else if (track.lead === "musicbox") musicbox(f, t, 0.08);
        else celesta(f, t, 0.075);
        if (loopN % 2 && track.lead !== "flute") celesta(mtof(e.m + 12), t, 0.016);   // glockenspiel doubling every other pass
      } else if (e.kind === "bass" || e.kind === "bass2") {
        const b = c[0] + (e.kind === "bass2" ? 7 : 0);
        tone(mtof(b), t, 1.5, { type: "triangle", gain: 0.11, bus: music, attack: 0.006 });
        tone(mtof(b + 12), t, 1.1, { gain: 0.045, bus: music, attack: 0.006 });
      } else if (e.kind === "chord") {
        c.slice(1).forEach((m) => tone(mtof(m), t, 0.55, { gain: 0.022, bus: music, attack: 0.005 }));
      } else if (e.kind === "dyad") {
        c.slice(2).forEach((m) => tone(mtof(m + 12), t, 0.35, { gain: 0.012, bus: music, attack: 0.004 }));
      } else if (e.kind === "arp") {                // harp: bass, then up and back down the chord
        const seq = [c[0] + 12, c[1], c[2], c[3], c[2], c[1]];
        tone(mtof(seq[e.k]), t, 1.4, { type: "triangle", gain: e.k ? 0.04 : 0.08, bus: music, attack: 0.004 });
      } else if (e.kind === "pad") {                // soft strings underneath
        const len = 6 * E;
        c.slice(1).forEach((m) => [-7, 7].forEach((det) => {
          const o = ctx.createOscillator(), g = ctx.createGain();
          o.type = "sawtooth"; o.frequency.value = mtof(m); o.detune.value = det;
          g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(track.pad, t + 0.5);
          g.gain.setValueAtTime(track.pad, t + len - 0.1); g.gain.linearRampToValueAtTime(0, t + len + 0.6);
          o.connect(g).connect(padFilter); o.start(t); o.stop(t + len + 0.7);
        }));
      }
    }
    function schedule() {
      const ahead = ctx.currentTime + 0.35, E = track.eighth, LOOP = track.bars.length * 6;
      for (;;) {
        const e = EVENTS[evIx], t = loopStart + e.at * E;
        if (t > ahead) break;
        if (t > ctx.currentTime - 0.05) play(e, t);
        if (++evIx >= EVENTS.length) { evIx = 0; loopStart += LOOP * E; loopN++; }
      }
    }
    function begin(ix) {
      track = TRACKS[ix]; EVENTS = buildEvents(track); evIx = 0; loopN = 0;
      delayNode.delayTime.setValueAtTime(track.eighth * 3, ctx.currentTime);
      loopStart = ctx.currentTime + 0.15;
      clearInterval(schedTimer); schedTimer = setInterval(schedule, 60); schedule();
      onTrack(track.name);
    }
    function startMusic() {
      if (!init() || musicOn) return;
      musicOn = true;
      const t = ctx.currentTime;
      music.gain.cancelScheduledValues(t);
      music.gain.setValueAtTime(music.gain.value, t);
      music.gain.linearRampToValueAtTime(ducked ? 0.18 : 0.9, t + 2.5);
      begin(slotNow());
      // the piece changes at 12 am, 6 am, 12 pm and 6 pm
      clearInterval(slotTimer);
      slotTimer = setInterval(() => {
        if (!musicOn || TRACKS[slotNow()] === track) return;
        const t2 = ctx.currentTime;
        music.gain.cancelScheduledValues(t2); music.gain.setValueAtTime(music.gain.value, t2);
        music.gain.linearRampToValueAtTime(0, t2 + 2);
        setTimeout(() => { if (!musicOn) return; begin(slotNow()); music.gain.linearRampToValueAtTime(ducked ? 0.18 : 0.9, ctx.currentTime + 2.5); }, 2100);
      }, 30000);
    }
    function stopMusic() {
      if (!ctx || !musicOn) return;
      musicOn = false;
      const t = ctx.currentTime;
      music.gain.cancelScheduledValues(t);
      music.gain.setValueAtTime(music.gain.value, t);
      music.gain.linearRampToValueAtTime(0, t + 1.2);
      clearInterval(schedTimer); clearInterval(slotTimer);
    }
    return {
      fx, startMusic, stopMusic, tracks: TRACKS.map((t) => t.name),
      get musicOn() { return musicOn; }, get trackName() { return TRACKS[slotNow()].name; },
      set onTrack(fn) { onTrack = fn; },
      playTrack(ix) { if (musicOn && ctx) begin(ix); },        // for testing: Sound.playTrack(0–3)
      duck(on) {                                               // quieter music while the mic is listening
        ducked = on; if (!ctx || !musicOn) return;
        const t = ctx.currentTime; music.gain.cancelScheduledValues(t); music.gain.setValueAtTime(music.gain.value, t);
        music.gain.linearRampToValueAtTime(on ? 0.18 : 0.9, t + 0.4);
      },
      get supported() { return !!(window.AudioContext || window.webkitAudioContext); },
    };
  })();

  /* ---------- Toast ---------- */
  const toastEl = $("#toast");
  let toastTimer;
  function toast(msg, ms = 3200) {
    toastEl.textContent = msg; toastEl.classList.add("is-on");
    clearTimeout(toastTimer); toastTimer = setTimeout(() => toastEl.classList.remove("is-on"), ms);
  }
  /* ---------- Pointer state ---------- */
  const ptr = { x: innerWidth / 2, y: innerHeight * 0.4, active: false, last: 0, vx: 0 };
  const light = { x: ptr.x, y: ptr.y };
  addEventListener("pointermove", (e) => {
    ptr.vx = e.clientX - ptr.x;
    ptr.x = e.clientX; ptr.y = e.clientY; ptr.active = true; ptr.last = performance.now();
    body.classList.remove("wand-away");
  }, { passive: true });
  document.documentElement.addEventListener("mouseleave", () => { ptr.active = false; body.classList.add("wand-away"); });
  const castPoint = () => (ptr.active ? [ptr.x, ptr.y] : [innerWidth / 2, innerHeight / 2]);

  function spellPop(text, x, y) {
    if (reduceMotion) return;
    const el = document.createElement("span");
    el.className = "spell-pop"; el.textContent = text;
    el.style.left = clamp(x, 80, innerWidth - 80) + "px"; el.style.top = clamp(y - 10, 60, innerHeight) + "px";
    body.appendChild(el); el.addEventListener("animationend", () => el.remove());
  }
  function bigRipple(x, y) {
    if (reduceMotion) return;
    const r = document.createElement("span");
    r.className = "ripple ripple--big"; r.style.left = x + "px"; r.style.top = y + "px";
    body.appendChild(r); r.addEventListener("animationend", () => r.remove());
  }

  /* ---------- Light (Lumos / Nox) ---------- */
  let lumos = false, power = 0, maxima = 0;
  const spellBtn = $("#spellBtn"), spellText = $("#spellText");
  function renderSpellUI() {
    spellBtn.setAttribute("aria-pressed", String(lumos));
    if (typeof suggestNext === "function" && spellBtn.dataset.spell && !useful(spellBtn.dataset.spell)) suggestNext();
  }
  function setLight(on) {
    if (on === lumos) return false;
    lumos = on; renderSpellUI();
    const [x, y] = castPoint();
    if (on) { burst(x, y, 70); bigRipple(x, y); }
    return true;
  }

  /* ---------- Music controls ---------- */
  const musicBtn = $("#musicBtn"), musicText = $("#musicText");
  let musicPref = store.get("rqt-music") !== "off";
  function renderMusic() {
    musicBtn.setAttribute("aria-pressed", String(Sound.musicOn));
    musicText.textContent = Sound.musicOn ? "Music on" : "Music off";
    musicBtn.title = Sound.musicOn ? "Turn the music off" : "Turn the music on";
  }
  function setMusic(on, remember = true) {
    on ? Sound.startMusic() : Sound.stopMusic();
    if (remember) { musicPref = on; store.set("rqt-music", on ? "on" : "off"); }
    renderMusic();
  }
  musicBtn.addEventListener("click", () => setMusic(!Sound.musicOn));
  // Browsers only allow audio after a user gesture, so music begins on the first click / key press
  const firstGesture = (e) => {
    removeEventListener("pointerdown", firstGesture, true); removeEventListener("keydown", firstGesture, true);
    if (e.target.closest && e.target.closest("#musicBtn")) return;
    if (musicPref) setMusic(true, false);
  };
  addEventListener("pointerdown", firstGesture, true); addEventListener("keydown", firstGesture, true);

  /* =========================================================
     SPELLS — the single list behind voice, typing and the Spellbook.
     To add a spell, add an object:
       id       unique key
       name     shown in the Spellbook
       icon     emoji shown in the Spellbook
       desc     what it does
       keys     how the spell sounds — any spellings. The voice matcher
                compares these by *sound*, so close pronunciations
                (Indian English included: v/w/b, short/long vowels,
                aspirated consonants, words run together) still match
       say      optional regex for extra known mis-hearings
       aliases  optional plain-English phrases that also work ("music on")
       type     words to type anywhere (letters only, no spaces);
                an object maps typed word → argument for run()
       run      (arg, heardText) => what happens
       final    true = only act on the finished sentence (for spells with
                an argument, like "Accio <place>")
     ========================================================= */
  const SECTIONS = { contact: "Contact", work: "Work", services: "Services", process: "Process", pricing: "Pricing", top: "Home" };
  const accioTarget = (w = "") =>
    /portfolio|port ?folio|work|project|site|website|client/.test(w) ? "work"
      : /service|sarvis|servis/.test(w) ? "services"
      : /process|step|how/.test(w) ? "process"
      : /pric|price|cost|plan|rate/.test(w) ? "pricing"
      : /home|top|start|ghar/.test(w) ? "top" : "contact";   // "RenderQ", "render queue/cue/kyu", "contact"…

  const SPELLS = [
    { id: "lumos", name: "Lumos", icon: "✨", desc: "Lights the tip of your wand. (Or say “light on”.)",
      tip: "Say “Lumos” — you're the key light.",
      keys: ["lumos", "loomos", "lumous", "lumoss"], say: /\b(lumos|lumus|lumous|loomis|loomos|lou?mos|limos|newmos|lummox|lamas|lumas|looms)\b(?!\s*maxima)/,
      aliases: ["light on", "lights on", "turn on the light", "roshni"], type: ["lumos"],
      run: () => setLight(true) && Sound.fx("lumos") },
    { id: "nox", name: "Nox", icon: "🌑", desc: "Puts the wand out — or, in light mode, brings back the dark.",
      tip: "Say “Nox” to bring back the dark.",
      keys: ["nox", "knox", "knocks"], say: /\b(nox|knox|knocks|nocks|noks|nux|naks|nax)\b/,
      aliases: ["light off", "lights off", "turn off the light"], type: ["nox"],
      run: () => {
        if (theme() === "light") { Sound.fx("nox"); const [x, y] = castPoint(); setTheme("dark", x, y); return; }
        if (setLight(false)) Sound.fx("nox");
      } },
    { id: "maxima", name: "Lumos Maxima", icon: "☀️", desc: "A blinding burst of light — the whole site switches to light mode.",
      tip: "Say “Lumos Maxima” to flood the studio with daylight.",
      keys: ["lumos maxima"], say: /\bmaxima\b|\bmaximum\b/, type: ["lumosmaxima", "maxima"], cooldown: 2500,
      run: lumosMaxima },
    { id: "accio", name: "Accio RenderQ", icon: "🧲", desc: "Summons you to Contact. Also: Accio Work, Services, Process, Pricing, Home.",
      tip: "Say “Accio RenderQ” to summon the contact desk.",
      say: /\b(?:accio|axio|akio|acio|asio|actio|axeo|accia|axia|access|akshio|aksio|ekshio|exio|ak?kio|ex ?io|ask ?io|ass ?io|achio|aashio)\s+([a-z]+(?:\s?[a-z]+)?)/,
      final: true, cooldown: 1500,
      type: { acciorenderq: "contact", acciocontact: "contact", accioportfolio: "work", acciowork: "work", accioservices: "services", accioprocess: "process", acciopricing: "pricing", acciohome: "top" },
      run: (arg, heard) => accio(arg || accioTarget(heard)) },
    { id: "patronus", name: "Expecto Patronum", icon: "🦌", desc: "A living 3D spirit animal runs or flies through the page.",
      tip: "Say “Expecto Patronum” — something silvery answers.",
      keys: ["expecto patronum", "expecto patronus", "expecto petronum", "expect o patronum", "patronum", "patronus", "petronas"],
      say: /\b(expect\w*\s*pa?e?tron\w*|patronus|patronum|petronum|petronas|patron\s?um)\b/, type: ["expectopatronum", "expectopatronus", "expectopetronum"], cooldown: 7000,
      run: expectoPatronum },
    { id: "avada", name: "Avada Kedavra", icon: "💚", desc: "Green lightning, the whole site goes up in flames… then rises again.",
      tip: "Dare to say “Avada Kedavra”?",
      keys: ["avada kedavra", "avada kedavara", "abada kedabra"],
      say: /\b(a[vbw]a?d+a\s*k\w*|abra\s*ka?\s*dabra|kedavra|kedabra|kadavra|kedavara|ke davra|cadaver)\b/,
      type: ["avadakedavra", "avadakedavara"], cooldown: 9000,
      run: avadaKedavra },
    { id: "leviosa", name: "Wingardium Leviosa", icon: "🪶", desc: "Everything on screen floats up… and settles back down.",
      tip: "It's Levi-O-sa — say it and watch the page float.",
      keys: ["wingardium leviosa", "leviosa", "levi o sa", "wingardium"], say: /\b(wingardium|leviosa|levi\s?osa|levio\s?sa|win\s?gardium|leviathan|lavi\s?osa)\b/,
      type: ["wingardiumleviosa", "leviosa"], cooldown: 5000, run: leviosa },
    { id: "revelio", name: "Revelio", icon: "👁️", desc: "Reveals the hidden wireframe behind the page.",
      tip: "Say “Revelio” to see the wireframe behind the frame.",
      keys: ["revelio", "reveal io", "ravelio"], say: /\b(revelio|revealio|revel\s?io|revelia|reveal\s?yo|revelo|revel yo)\b/,
      type: ["revelio"], cooldown: 4000, run: revelio },
    { id: "alohomora", name: "Alohomora", icon: "🗝️", desc: "Unlocks a random live website from our work.",
      tip: "Say “Alohomora” to unlock a random live site.",
      keys: ["alohomora", "aloha mora", "alo homora"], say: /\b(aloha?\s*mora|alohomora|aloha\s*more\w*|aloe\s*mora|hello\s*mora)\b/,
      type: ["alohomora"], cooldown: 3000, run: alohomora },
    { id: "obliviate", name: "Obliviate", icon: "🌀", desc: "The page forgets everything and returns to the start.",
      tip: "Say “Obliviate” to forget it all and start over.",
      keys: ["obliviate", "obli viate", "oblivi ate"], say: /\b(obliviate|obliviat\w*|oblivia\s?te|oblivion\s?ate|obvious\s?ate)\b/,
      type: ["obliviate"], cooldown: 4000, run: obliviate },
    { id: "silencio", name: "Silencio", icon: "🤫", desc: "Turns the music off. (Or say “music off”.)",
      tip: "“Silencio” hushes the music.",
      keys: ["silencio", "silensio", "silenso", "silencia"], say: /\b(silencio|silenzio|silentio|silence\s?io|silencia|silence\s?yo|silenso)\b/,
      aliases: ["music off", "stop music", "stop the music", "mute", "music band", "gaana band", "band karo"], type: ["silencio"], cooldown: 1500,
      run: () => { setMusic(false); Sound.fx("silencio"); } },
    { id: "sonorus", name: "Sonorus", icon: "🎶", desc: "Turns the music back on. (Or say “music on”.)",
      tip: "“Sonorus” brings the music back.",
      keys: ["sonorus", "sonorous", "sonoras", "sonorus", "so no rus", "sona rus", "sonar us", "sunorus"],
      say: /\b(sonorus|sonorous|sonoros|sonora\w*|sonar\s?us|sona\s?rus|so\s?no\s?rus|son\s?or\s?us|sanoras|sonoro\w*|sunorus|so\s?nora\w*)\b/,
      aliases: ["music on", "play music", "start music", "start the music", "unmute", "gaana chalao", "music chalao"], type: ["sonorus"], cooldown: 1500,
      run: () => { Sound.fx("sonorus"); setMusic(true); } },
    { id: "finite", name: "Finite Incantatem", icon: "✋", desc: "Ends every spell: back to the top, music off, dark mode, wand out.",
      tip: "“Finite Incantatem” resets everything.",
      keys: ["finite incantatem", "finite", "incantatem"], say: /\b(finite\s*incantatem|finite|incantatem|fin[ae]\s?ite)\b/,
      type: ["finiteincantatem", "finite"], cooldown: 1500, run: finite },
  ];
  const SPELL = Object.fromEntries(SPELLS.map((s) => [s.id, s]));
  const lastCast = {};

  function castSpell(id, arg, heard) {
    const s = SPELL[id]; if (!s) return false;
    const now = performance.now();
    if (s.cooldown && now - (lastCast[id] ?? -Infinity) < s.cooldown) return false;
    lastCast[id] = now;
    const [x, y] = castPoint();
    if (id !== "lumos" && id !== "nox") spellPop(id === "accio" ? `Accio ${SECTIONS[arg || accioTarget(heard)]}!` : s.name + "!", x, y);
    else if ((id === "lumos") !== lumos || (id === "nox" && theme() === "light")) spellPop(id === "lumos" ? "Lumos!" : "Nox", x, y);
    s.run(arg, heard);
    const li = $(`.spell[data-spell="${id}"]`);
    if (li) { li.classList.remove("is-cast"); void li.offsetWidth; li.classList.add("is-cast"); }
  }

  /* ---------- Spellbook panel ---------- */
  const book = $("#spellbook"), bookBtn = $("#bookBtn");
  $("#spellList").innerHTML = SPELLS.map((s) => `
    <li><button class="spell" data-spell="${s.id}" data-cursor="Cast">
      <span class="spell__icon" aria-hidden="true">${s.icon}</span>
      <span class="spell__name">${esc(s.name)}</span>
      <span class="spell__desc">${esc(s.desc)}</span>
    </button></li>`).join("");
  function openBook(open) {
    book.hidden = !open; bookBtn.setAttribute("aria-expanded", String(open));
    if (open) { Sound.fx("tick"); loadP3D(); }
  }
  bookBtn.addEventListener("click", () => openBook(book.hidden));
  $("#bookClose").addEventListener("click", () => openBook(false));
  $("#spellList").addEventListener("click", (e) => {
    const b = e.target.closest(".spell"); if (!b) return;
    const id = b.dataset.spell;
    if (!["lumos", "nox", "silencio", "sonorus"].includes(id)) openBook(false);
    castSpell(id, id === "accio" ? "contact" : undefined);
  });
  document.addEventListener("pointerdown", (e) => {
    if (!book.hidden && !e.target.closest("#spellbook, #bookBtn")) openBook(false);
  });
  /* ---------- Dock button: suggests a random spell to try; click casts it ---------- */
  // skip spells that would do nothing right now (e.g. Lumos while already lit)
  function useful(id) {
    if (id === "lumos") return !lumos;
    if (id === "nox") return lumos || theme() === "light";
    if (id === "maxima") return theme() !== "light";
    if (id === "silencio") return Sound.musicOn;
    if (id === "sonorus") return !Sound.musicOn;
    return true;
  }
  let bag = [], suggestTimer = null, hoverDock = false;
  function suggestNext() {
    if (!bag.length) bag = SPELLS.map((s) => s.id).sort(() => Math.random() - 0.5);
    let id = bag.pop(), guard = 0;
    while (!useful(id) && guard++ < 20) { if (!bag.length) bag = SPELLS.map((s) => s.id).sort(() => Math.random() - 0.5); id = bag.pop(); }
    spellBtn.dataset.spell = id;
    spellText.classList.remove("swap"); void spellText.offsetWidth; spellText.classList.add("swap");
    spellText.textContent = `Try “${SPELL[id].name}”`;
    spellBtn.title = `${SPELL[id].desc} — click to cast`;
  }
  function startSuggesting() { clearInterval(suggestTimer); suggestTimer = setInterval(() => { if (!hoverDock) suggestNext(); }, 5000); }
  spellBtn.addEventListener("pointerenter", () => (hoverDock = true));
  spellBtn.addEventListener("pointerleave", () => (hoverDock = false));
  spellBtn.addEventListener("click", () => { castSpell(spellBtn.dataset.spell || "lumos"); setTimeout(suggestNext, 900); startSuggesting(); });

  /* ---------- Typed spells: type a spell anywhere outside a form field ---------- */
  let typed = "";
  addEventListener("keydown", (e) => {
    if (e.target.closest && e.target.closest("input, textarea, select, [contenteditable]")) return;
    if (!/^[a-z]$/i.test(e.key)) return;
    typed = (typed + e.key.toLowerCase()).slice(-24);
    let best = null;
    for (const s of SPELLS) {
      const words = Array.isArray(s.type) ? s.type : Object.keys(s.type || {});
      for (const w of words) if (typed.endsWith(w) && (!best || w.length > best.w.length)) best = { s, w };
    }
    if (best) castSpell(best.s.id, Array.isArray(best.s.type) ? undefined : best.s.type[best.w]);
  });

  /* ---------- Voice spells (Web Speech API: Chrome & Edge; Safari partly) ----------
     How it stays reliable:
     - a fresh recogniser for every listening session, restarted after each pause
       (browsers stop listening after a few seconds of silence)
     - Indian English model (en-IN) and the top 5 guesses for every phrase
     - matching by *sound*, not spelling (v/w/b, z/s, ph/f, c/k/q, aspirated
       consonants, all vowel shades), plus a list of common mis-hearings
       ("avocado cadaver" → Avada Kedavra, "ask you" → Accio…)
     - music is turned down while the mic is on so it doesn't hear the speakers
     - a live caption shows what was heard, so visitors can adjust */
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const micBtn = $("#micBtn"), micText = $("#micText"), voiceCap = $("#voiceCap");
  let rec = null, listening = false, session = 0, capTimer, netFails = 0, lastError = "";
  const heard = new Set();
  function renderMic() {
    micBtn.setAttribute("aria-pressed", String(listening));
    micText.textContent = listening ? "Listening…" : "Voice spells";
  }
  function caption(html, ms = 2600) {
    voiceCap.innerHTML = html; voiceCap.classList.add("is-on");
    clearTimeout(capTimer);
    capTimer = setTimeout(() => {
      if (listening) { voiceCap.innerHTML = '<span class="voice-cap__dot"></span> Listening — say a spell'; }
      else voiceCap.classList.remove("is-on");
    }, ms);
  }

  // common ways speech engines mis-hear the spells → the real word
  const MISHEAR = [
    [/\bavocado\b/g, "avada"], [/\b(cadaver|ke davra|kedavara|cadabra|kedabra)\b/g, "kedavra"], [/\babracadabra\b/g, "avada kedavra"],
    [/\b(ask you|ask io|axio|aksio|akshio|exio|acio|asio|actio|achio)\b/g, "accio"],
    [/\b(llamas|loom us|lumo s|lumous|lumus|loomis|lemos|lumbers?)\b/g, "lumos"],
    [/\b(knock|knocks|nocks|knox|noks|naks)\b/g, "nox"],
    [/\b(silence you|silence io|silenzio|silentio|silencia|silenso)\b/g, "silencio"],
    [/\b(sonar us|sonarus|sonorous|sonoros|sonar|so nor us|sona rus|sunorus)\b/g, "sonorus"],
    [/\b(reveal you|revel you|revealio|revel io|revelo)\b/g, "revelio"],
    [/\b(aloha mora|aloha more|aloe mora|hello mora|alo homora)\b/g, "alohomora"],
    [/\b(oblivia|obliviated|oblivion ate|oblivia te)\b/g, "obliviate"],
    [/\b(levi o sa|levio sa|lavi osa|levioza|leviosaa)\b/g, "leviosa"],
    [/\b(expect a|expect o|expecto|ekspekto)\s+(patron\w*|petron\w*)\b/g, "expecto patronum"],
    [/\b(render queue|render cue|render kyu|render q|renderq|render)\b/g, "renderq"],
    [/\bmaximum\b/g, "maxima"],
  ];
  const normalize = (t) => MISHEAR.reduce((s, [re, to]) => s.replace(re, to), t.toLowerCase().replace(/[^a-z\s']/g, " ").replace(/\s+/g, " ").trim());

  const phon = (s) => s.toLowerCase().replace(/[^a-z]/g, "")
    .replace(/ph/g, "f").replace(/ck/g, "k").replace(/q/g, "k")
    .replace(/c(?=[eiy])/g, "s").replace(/c/g, "k").replace(/x/g, "ks").replace(/z/g, "s")
    .replace(/[wb]/g, "v").replace(/([kgtdpsj])h/g, "$1").replace(/h/g, "")
    .replace(/[aeiouy]+/g, "a").replace(/(.)\1+/g, "$1");
  function lev(a, b) {
    const m = a.length, n = b.length; if (!m || !n) return m || n;
    let prev = Array.from({ length: n + 1 }, (_, j) => j);
    for (let i = 1; i <= m; i++) {
      const cur = [i];
      for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
    return prev[n];
  }
  const allowed = (len) => (len <= 4 ? 0 : len <= 7 ? 1 : len <= 11 ? 2 : Math.floor(len * 0.2));
  const SPELL_KEYS = SPELLS.flatMap((s) => (s.keys || []).map((k) => ({ s, p: phon(k) })));

  // All spells heard in a phrase, in the order they were said: [{ s, idx, rest }]
  function findSpells(text, isFinal) {
    const joined = normalize(text);
    const words = joined.split(" ").filter(Boolean);
    const hits = new Map();
    const add = (s, idx, rest) => { const h = hits.get(s.id); if (!h || idx < h.idx) hits.set(s.id, { s, idx, rest }); };
    for (const s of SPELLS) {
      if (s.final && !isFinal) continue;
      for (const a of s.aliases || []) { const i = (" " + joined + " ").indexOf(" " + a + " "); if (i >= 0) add(s, joined.slice(0, i).split(" ").filter(Boolean).length, ""); }
      if (s.say) {
        const m = new RegExp(s.say.source).exec(joined);
        if (m) add(s, joined.slice(0, m.index).split(" ").filter(Boolean).length, m[1] || joined.slice(m.index + m[0].length));
      }
    }
    for (let i = 0; i < words.length; i++) {
      for (let n = 1; n <= 4 && i + n <= words.length; n++) {
        const w = phon(words.slice(i, i + n).join(""));
        for (const k of SPELL_KEYS) {
          if ((k.s.final && !isFinal) || Math.abs(w.length - k.p.length) > 2 || w[0] !== k.p[0]) continue;
          if (lev(w, k.p) <= allowed(k.p.length)) add(k.s, i, words.slice(i + n).join(" "));
        }
      }
    }
    // "Accio <place>" — the word after accio says where to go ("accio" alone → contact)
    const ai = words.indexOf("accio");
    if (ai >= 0 && isFinal) add(SPELL.accio, ai, words.slice(ai + 1).join(" "));
    if (hits.has("maxima")) hits.delete("lumos");
    return [...hits.values()].sort((a, b) => a.idx - b.idx);
  }

  function hearResult(result, key) {
    const alts = Array.from({ length: result.length }, (_, i) => result[i].transcript.trim()).filter(Boolean);
    if (!alts.length) return;
    for (const alt of alts) {                         // the first guess that contains a spell wins
      const hits = findSpells(alt, result.isFinal);
      if (!hits.length) continue;
      hits.forEach((h) => {
        const k = `${key}:${h.s.id}`;
        if (heard.has(k)) return;
        heard.add(k);
        caption(`✨ <b>${esc(h.s.id === "accio" ? "Accio " + SECTIONS[accioTarget(h.rest)] : h.s.name)}</b>`);
        castSpell(h.s.id, undefined, h.rest);
      });
      return;
    }
    caption(`🎙 “${esc(alts[0].length > 40 ? "…" + alts[0].slice(-39) : alts[0])}”${result.isFinal ? ' <span class="voice-cap__miss">— no spell heard</span>' : ""}`, result.isFinal ? 2600 : 1600);
  }

  function listen() {                                 // one recognition session; restarts itself
    if (!listening) return;
    rec = new SR();
    rec.lang = "en-IN"; rec.continuous = true; rec.interimResults = true; rec.maxAlternatives = 5;
    const mySession = ++session;
    lastError = "";
    rec.onresult = (e) => { netFails = 0; for (let i = e.resultIndex; i < e.results.length; i++) hearResult(e.results[i], `${mySession}:${i}`); };
    rec.onerror = (e) => {
      lastError = e.error;
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        stopVoice();
        toast(location.protocol === "file:"
          ? "The microphone can't be used when the page is opened as a file — open it through http://localhost or your website."
          : "Microphone access is blocked. Click the 🔒 icon in the address bar → allow Microphone, then try again.", 6000);
      } else if (e.error === "audio-capture") {
        stopVoice(); toast("No microphone found — plug one in or check your sound settings.", 5000);
      } else if (e.error === "network") {
        if (++netFails >= 3) { stopVoice(); toast("Voice spells need an internet connection, and this browser may block them (Brave does). Try Chrome or Edge — or just type the spell.", 7000); }
      }
    };
    rec.onend = () => { if (listening && rec && session === mySession) setTimeout(listen, lastError === "network" ? 1500 : 200); };
    try { rec.start(); } catch (err) { setTimeout(listen, 600); }
  }
  function startVoice() {
    if (!SR) { toast("Voice spells work in Chrome and Edge (and partly in Safari). In this browser, just type the spell anywhere on the page.", 6000); return; }
    if (!window.isSecureContext) { toast("Voice spells need the site opened over https:// or http://localhost.", 6000); return; }
    listening = true; netFails = 0; heard.clear();
    renderMic(); listen();
    Sound.duck(true);
    caption('<span class="voice-cap__dot"></span> Listening — say a spell', 4000);
    toast("Listening… try “Lumos”, “Accio RenderQ” or “Expecto Patronum”.");
    loadP3D();
  }
  function stopVoice() {
    listening = false; session++;
    try { rec && rec.abort(); } catch (e) { /* already stopped */ }
    rec = null; renderMic(); Sound.duck(false);
    voiceCap.classList.remove("is-on");
  }
  micBtn.addEventListener("click", () => (listening ? stopVoice() : startVoice()));

  /* =========================================================
     SPELL EFFECTS
     ========================================================= */
  const veil = $("#veil"), flashEl = $("#flash");

  function lumosMaxima() {
    Sound.fx("maxima");
    setLight(true);
    { const [x, y] = castPoint(); if (theme() !== "light") setTimeout(() => setTheme("light", x, y), 250); }
    maxima = 1;
    const [x, y] = castPoint();
    burst(x, y, 180);
    flashEl.classList.remove("is-on"); void flashEl.offsetWidth; flashEl.classList.add("is-on");
  }

  function accio(target) {
    Sound.fx("accio");
    openBook(false);
    const sec = document.getElementById(target); if (!sec) return;
    sec.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth" });
    const head = $("h1, h2", sec);
    if (head) setTimeout(() => { head.classList.remove("summoned"); void head.offsetWidth; head.classList.add("summoned"); }, 700);
  }

  let leviosaTimer;
  function leviosa() {
    if (reduceMotion) return;
    Sound.fx("leviosa");
    clearTimeout(leviosaTimer);
    const els = $$("h1, h2, .light-card, .btn, .facts > div, .chip, .pills span, .lead, .ticker span, .logo, .links a")
      .filter((el) => { const r = el.getBoundingClientRect(); return r.bottom > -50 && r.top < innerHeight + 50; });
    els.forEach((el) => {
      el.classList.add("lv");
      el.style.setProperty("--lv-d", rand(0, 0.5).toFixed(2) + "s");
      el.style.setProperty("--lv-h", -rand(18, 60).toFixed(0) + "px");
      el.style.setProperty("--lv-r", rand(-3, 3).toFixed(1) + "deg");
      el.style.setProperty("--lv-dur", rand(3.6, 4.6).toFixed(2) + "s");
    });
    body.classList.remove("leviosa"); void body.offsetWidth; body.classList.add("leviosa");
    leviosaTimer = setTimeout(endLeviosa, 5300);
  }
  function endLeviosa() { body.classList.remove("leviosa"); $$(".lv").forEach((el) => el.classList.remove("lv")); }

  let revelioTimer;
  function revelio() {
    Sound.fx("revelio");
    clearTimeout(revelioTimer);
    body.classList.add("revelio");
    if (!reduceMotion) {
      const s = document.createElement("div"); s.className = "scanline"; body.appendChild(s);
      setTimeout(() => s.remove(), 3300);
    }
    toast("Revelio — the wireframe behind every site we build.");
    revelioTimer = setTimeout(() => body.classList.remove("revelio"), 3600);
  }

  function alohomora() {
    Sound.fx("alohomora");
    openBook(false);
    if (window.RQT_showAll) window.RQT_showAll();
    const cards = $$("#grid .card"); if (!cards.length) return;
    const c = cards[(Math.random() * cards.length) | 0];
    c.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "center" });
    setTimeout(() => {
      c.classList.remove("unlocked"); void c.offsetWidth; c.classList.add("unlocked");
      const r = c.getBoundingClientRect(); burst(r.left + r.width / 2, r.top + r.height / 2, 60);
      toast(`Alohomora — ${$("h3", c).textContent} is unlocked. Tap “Visit live site”.`, 4200);
    }, 650);
  }

  let obliviateTimer;
  function obliviate() {
    Sound.fx("obliviate");
    clearTimeout(obliviateTimer);
    body.classList.remove("obliviate"); void body.offsetWidth; body.classList.add("obliviate");
    setTimeout(() => {
      setLight(false); endLeviosa(); body.classList.remove("revelio");
      if (window.RQT_showAll) window.RQT_showAll();
      scrollTo({ top: 0, behavior: "instant" });
    }, reduceMotion ? 0 : 950);
    obliviateTimer = setTimeout(() => body.classList.remove("obliviate"), 2300);
  }

  // Finite Incantatem: a full reset — home, silence, every spell off, dark mode, timecode from 00
  function finite() {
    Sound.fx("finite");
    clearTimeout(leviosaTimer); clearTimeout(revelioTimer); clearTimeout(obliviateTimer);
    endLeviosa(); body.classList.remove("revelio", "obliviate", "quake", "avada-tint");
    $$(".scanline").forEach((el) => el.remove());
    patronus = null; veil.classList.remove("is-on"); maxima = 0; sparks.length = 0;
    if (p3d) p3d.then((m) => m.cancel && m.cancel()).catch(() => {});
    if (avada) avadaEnd(true);
    setLight(false);
    setMusic(false);
    openBook(false);
    if (window.RQT_showAll) window.RQT_showAll();
    if (theme() === "light") setTheme("dark", innerWidth / 2, 0);
    scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" });
    toast("Finite Incantatem — every spell ended. Back to the start.");
  }

  /* ---------- Expecto Patronum (3D) ---------- */
  // three.js + the animal models are fetched the first time they're needed
  // (opening the Spellbook or turning on Voice spells starts the download early).
  let p3d = null, p3dBusy = false;
  function loadP3D() {
    if (!p3d) {
      p3d = import("./patronus3d.js").then((m) => { m.preload(); return m; });
      p3d.catch(() => { p3d = null; });
    }
    return p3d;
  }
  async function expectoPatronum(animal) {
    if (p3dBusy || patronus) return;
    if (reduceMotion) { toast("Expecto Patronum! (animation is off because reduced motion is on)"); return; }
    p3dBusy = true;
    const slow = setTimeout(() => toast("Summoning your Patronus…", 2000), 350);
    Sound.fx("patronus");
    veil.classList.add("is-on");
    try {
      const mod = await loadP3D();
      const { name, done } = await mod.summon({
        canvas: $("#patronusCanvas"), animal,
        emit: (x, y, vx, vy, behind) => {
          if (behind && Math.random() < 0.6) return;
          sparks.push({ x, y, vx, vy, life: 1, decay: rand(0.014, 0.03), r: rand(0.6, 2.2), c: "205,228,255", g: -0.005 });
        },
      });
      clearTimeout(slow);
      toast(`Your Patronus is a ${name}.`, 3200);
      await done;
    } catch (err) {
      clearTimeout(slow);
      console.warn("3D Patronus unavailable, using 2D:", err);
      veil.classList.remove("is-on");
      p3dBusy = false;
      patronus2D();
      return;
    }
    veil.classList.remove("is-on");
    p3dBusy = false;
  }

  /* ---------- Avada Kedavra ---------- */
  // 0–0.9s green lightning streams from the wand tip · 0.9s blast + quake ·
  // the page burns away from the impact point · 2s of black · back to normal.
  const burnCv = $("#burn"), bctx = burnCv.getContext("2d");
  const GREEN = "70,255,130";
  let avada = null;
  function avadaKedavra() {
    if (avada) return;
    const [x, y] = castPoint();
    let ix = clamp(innerWidth / 2 + rand(-0.15, 0.15) * innerWidth, 80, innerWidth - 80);
    let iy = clamp(innerHeight / 2 + rand(-0.1, 0.1) * innerHeight, 80, innerHeight - 80);
    if (Math.hypot(ix - x, iy - y) < Math.min(innerWidth, innerHeight) * 0.4) {   // wand near the middle → fire across the screen
      ix = clamp(innerWidth - x + rand(-60, 60), 60, innerWidth - 60);
      iy = clamp(innerHeight - y + rand(-60, 60), 60, innerHeight - 60);
      if (Math.hypot(ix - x, iy - y) < innerWidth * 0.3) { ix = x < innerWidth / 2 ? innerWidth * 0.85 : innerWidth * 0.15; iy = innerHeight * 0.75; }
    }
    avada = { t0: performance.now(), x, y, ix, iy, bolts: [], lastBolt: 0, burnStart: 0, black: false, musicWasOn: Sound.musicOn };
    if (Sound.musicOn) setMusic(false, false);
    openBook(false);
    Sound.fx("avadaZap");
    body.classList.add("avada-tint");
    if (reduceMotion) { setTimeout(avadaBlast, 600); return; }
    setTimeout(avadaBlast, 900);
  }
  function avadaBlast() {
    if (!avada) return;
    Sound.fx("avadaBoom");
    body.classList.add("quake"); setTimeout(() => body.classList.remove("quake"), 650);
    flashEl.style.setProperty("--light", GREEN);
    flashEl.classList.remove("is-on"); void flashEl.offsetWidth; flashEl.classList.add("is-on");
    setTimeout(() => flashEl.style.removeProperty("--light"), 1400);
    for (let i = 0; i < 160; i++) {
      const a = Math.random() * Math.PI * 2, v = rand(2, 11);
      sparks.push({ x: avada.ix, y: avada.iy, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, decay: rand(0.008, 0.02), r: rand(1, 3), c: Math.random() < 0.6 ? GREEN : "255,170,60", g: 0.05 });
    }
    avada.burnStart = performance.now();
    // burn takes ~1.4s, then 2s of darkness, then the page returns
    const me = avada;
    setTimeout(() => { if (avada === me) avada.black = true; }, reduceMotion ? 0 : 1450);
    setTimeout(() => { if (avada === me) avadaEnd(); }, (reduceMotion ? 0 : 1450) + 2000);
  }
  function avadaEnd(cancel = false) {
    if (!avada) return;
    if (cancel === true) {                       // Finite Incantatem: stop instantly, keep music off
      avada = null; body.classList.remove("avada-tint", "quake");
      bctx.clearRect(0, 0, burnCv.width, burnCv.height); burnCv.style.opacity = "";
      return;
    }
    burnCv.style.opacity = "0";
    body.classList.remove("avada-tint");
    Sound.fx("revive");
    const wasOn = avada.musicWasOn;
    setTimeout(() => {
      avada = null;
      bctx.clearRect(0, 0, burnCv.width, burnCv.height);
      burnCv.style.opacity = "";
      if (wasOn) setMusic(true, false);
    }, 950);
  }
  // jagged lightning by midpoint displacement, with a couple of forks
  function boltPath(x1, y1, x2, y2, disp, depth = 6) {
    let pts = [[x1, y1], [x2, y2]];
    for (let d = 0; d < depth; d++) {
      const np = [pts[0]];
      for (let i = 0; i < pts.length - 1; i++) {
        const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
        const len = Math.hypot(bx - ax, by - ay) || 1;
        const off = rand(-disp, disp);
        np.push([(ax + bx) / 2 + (-(by - ay) / len) * off, (ay + by) / 2 + ((bx - ax) / len) * off], pts[i + 1]);
      }
      pts = np; disp /= 2;
    }
    return pts;
  }
  function makeBolt(x, y, tx, ty) {
    const main = boltPath(x, y, tx, ty, Math.hypot(tx - x, ty - y) * 0.22);
    const forks = [];
    for (let f = 0; f < 3; f++) {
      const p = main[(main.length * rand(0.2, 0.8)) | 0];
      const a = Math.atan2(ty - y, tx - x) + rand(-0.9, 0.9), l = rand(60, 220);
      forks.push(boltPath(p[0], p[1], p[0] + Math.cos(a) * l, p[1] + Math.sin(a) * l, l * 0.3, 4));
    }
    return { paths: [main, ...forks], born: performance.now() };
  }
  // burn mask: a coarse noise field, revealed outward from the impact point
  let burnField = null;
  function getBurnField(w, h) {
    if (burnField && burnField.w === w && burnField.h === h) return burnField;
    const g = 8, gw = Math.ceil(w / g) + 2, gh = Math.ceil(h / g) + 2, grid = Array.from({ length: gw * gh }, Math.random);
    const n = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const fx = x / g, fy = y / g, x0 = fx | 0, y0 = fy | 0, tx = fx - x0, ty = fy - y0;
      const a = grid[y0 * gw + x0], b = grid[y0 * gw + x0 + 1], c = grid[(y0 + 1) * gw + x0], d = grid[(y0 + 1) * gw + x0 + 1];
      n[y * w + x] = (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty + Math.random() * 0.025;
    }
    const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
    return (burnField = { w, h, n, cv, cx: cv.getContext("2d"), img: cv.getContext("2d").createImageData(w, h) });
  }
  function drawAvada(now) {
    if (!avada) return;
    const A = avada, el = now - A.t0;
    // lightning stream (first ~1.1s)
    if (el < 1150 && !reduceMotion) {
      if (now - A.lastBolt > 45) {
        A.lastBolt = now;
        const n = el < 900 ? 2 : 1;
        for (let i = 0; i < n; i++) A.bolts.push(makeBolt(ptr.active ? ptr.x : A.x, ptr.active ? ptr.y : A.y, A.ix + rand(-60, 60), A.iy + rand(-60, 60)));
      }
      sctx.save();
      sctx.globalCompositeOperation = "lighter";
      sctx.lineCap = "round"; sctx.lineJoin = "round";
      A.bolts = A.bolts.filter((b) => now - b.born < 140);
      for (const b of A.bolts) {
        const life = 1 - (now - b.born) / 140;
        b.paths.forEach((p, pi) => {
          for (const [w, col, blur] of [[14, `rgba(${GREEN},${0.18 * life})`, 30], [5, `rgba(${GREEN},${0.7 * life})`, 14], [1.8, `rgba(235,255,240,${life})`, 0]]) {
            sctx.lineWidth = (pi ? w * 0.5 : w) * SDPR; sctx.strokeStyle = col; sctx.shadowColor = `rgb(${GREEN})`; sctx.shadowBlur = blur * SDPR;
            sctx.beginPath(); p.forEach(([px, py], i) => (i ? sctx.lineTo(px * SDPR, py * SDPR) : sctx.moveTo(px * SDPR, py * SDPR))); sctx.stroke();
          }
        });
      }
      sctx.restore();
    }
    // burn + blackout
    if (!A.burnStart) return;
    if (burnCv.width !== innerWidth || burnCv.height !== innerHeight) { burnCv.width = innerWidth; burnCv.height = innerHeight; }
    if (A.black || reduceMotion) { bctx.fillStyle = "#000"; bctx.fillRect(0, 0, burnCv.width, burnCv.height); return; }
    const w = Math.ceil(innerWidth / 6), h = Math.ceil(innerHeight / 6), F = getBurnField(w, h);
    const p = Math.min(1.25, Math.pow((now - A.burnStart) / 1350, 1.35) * 1.25);
    const cx = A.ix / 6, cy = A.iy / 6, maxD = Math.hypot(Math.max(cx, w - cx), Math.max(cy, h - cy));
    const d8 = F.img.data;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x, v = (Math.hypot(x - cx, y - cy) / maxD) * 0.78 + F.n[i] * 0.3, o = i * 4;
      if (v < p - 0.07) { d8[o] = d8[o + 1] = d8[o + 2] = 0; d8[o + 3] = 255; }                       // burnt
      else if (v < p) {                                                                                     // glowing edge
        const t = (p - v) / 0.07;
        d8[o] = 255 * (1 - t) * 0.9 + 40; d8[o + 1] = 255 - t * 120; d8[o + 2] = 110 * (1 - t); d8[o + 3] = 200 + t * 55;
        if (Math.random() < 0.004) sparks.push({ x: x * 6, y: y * 6, vx: rand(-0.6, 0.6), vy: rand(-2.6, -0.8), life: 1, decay: rand(0.01, 0.025), r: rand(0.8, 2), c: Math.random() < 0.5 ? GREEN : "255,160,60", g: -0.01 });
      } else if (v < p + 0.05) { d8[o] = 30; d8[o + 1] = 60; d8[o + 2] = 20; d8[o + 3] = 90 * (1 - (v - p) / 0.05); }   // scorch
      else d8[o + 3] = 0;
    }
    F.cx.putImageData(F.img, 0, 0);
    bctx.clearRect(0, 0, burnCv.width, burnCv.height);
    bctx.imageSmoothingEnabled = true; bctx.imageSmoothingQuality = "high";
    bctx.drawImage(F.cv, 0, 0, burnCv.width, burnCv.height);
  }

  /* ---------- Expecto Patronum (2D fallback) ---------- */
  // A random animal is drawn from an emoji onto a hidden canvas, turned into a
  // pure white silhouette, and sampled into points for the glowing trail.
  const ANIMALS = [
    ["🦌", "Stag"], ["🐎", "Horse"], ["🐇", "Hare"], ["🦢", "Swan", true], ["🐈", "Cat"], ["🐆", "Leopard"],
    ["🐬", "Dolphin", true], ["🦅", "Eagle", true], ["🐕", "Wolfhound"], ["🐅", "Tiger"], ["🦩", "Flamingo", true],
  ];
  const silCache = {};
  function silhouette(emoji) {
    if (silCache[emoji]) return silCache[emoji];
    const S = 220, c = document.createElement("canvas");
    c.width = c.height = S;
    const x = c.getContext("2d", { willReadFrequently: true });
    x.font = `${S * 0.72}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
    x.textAlign = "center"; x.textBaseline = "middle";
    x.fillText(emoji, S / 2, S / 2 + S * 0.04);
    x.globalCompositeOperation = "source-in";
    x.fillStyle = "#fff"; x.fillRect(0, 0, S, S);
    const d = x.getImageData(0, 0, S, S).data, pts = [];
    for (let yy = 0; yy < S; yy += 3) for (let xx = 0; xx < S; xx += 3) if (d[(yy * S + xx) * 4 + 3] > 120) pts.push([xx - S / 2, yy - S / 2]);
    return (silCache[emoji] = { c, pts, S });
  }
  let patronus = null, lastAnimal = -1;
  function patronus2D() {              // fallback when 3D can't load (offline, no WebGL)
    if (patronus) return;
    let i; do { i = (Math.random() * ANIMALS.length) | 0; } while (i === lastAnimal && ANIMALS.length > 1);
    lastAnimal = i;
    const [emoji, name, fly] = ANIMALS[i];
    const sil = silhouette(emoji);
    if (sil.pts.length < 40) { toast("Your browser has no emoji font for the Patronus to take shape."); return; }
    Sound.fx("patronus");
    toast(`Your Patronus is a ${name}.`, 3600);
    if (reduceMotion) return;

    const W = innerWidth, H = innerHeight;
    const size = clamp(Math.min(W, H) * 0.34, 150, 330), m = size * 0.8;
    const sides = ["l", "r", "t", "b"];
    const entry = fly || Math.random() < 0.3 ? sides[(Math.random() * 4) | 0] : (Math.random() < 0.5 ? "l" : "r");
    const opposite = { l: "r", r: "l", t: "b", b: "t" };
    const exit = Math.random() < 0.6 ? opposite[entry] : sides.filter((s) => s !== entry)[(Math.random() * 3) | 0];
    const edge = (s) => s === "l" ? [-m, rand(0.25, 0.75) * H] : s === "r" ? [W + m, rand(0.25, 0.75) * H]
      : s === "t" ? [rand(0.2, 0.8) * W, -m] : [rand(0.2, 0.8) * W, H + m];
    patronus = {
      sil, fly, size, t0: performance.now(), dur: rand(4200, 5000), flip: null,
      p: [edge(entry), [rand(0.15, 0.85) * W, rand(0.2, 0.8) * H], [rand(0.15, 0.85) * W, rand(0.2, 0.8) * H], edge(exit)],
    };
    veil.classList.add("is-on");
    setTimeout(() => veil.classList.remove("is-on"), patronus.dur - 900);
  }
  const bez = (p, t) => {
    const u = 1 - t;
    return [0, 1].map((k) => u * u * u * p[0][k] + 3 * u * u * t * p[1][k] + 3 * u * t * t * p[2][k] + t * t * t * p[3][k]);
  };
  function drawPatronus(now) {
    const P = patronus; if (!P) return;
    const t = (now - P.t0) / P.dur;
    if (t >= 1) { patronus = null; return; }
    const e = t * 0.8 + 0.2 * (t * t * (3 - 2 * t));
    let [x, y] = bez(P.p, e);
    const [x2, y2] = bez(P.p, Math.min(1, e + 0.01));
    const dx = x2 - x, dy = y2 - y;
    const facing = dx > 0 ? -1 : 1;                 // emoji animals face left
    P.flip = P.flip === null ? facing : lerp(P.flip, facing, 0.07);
    let rot;
    if (P.fly) { rot = clamp(Math.atan2(dy, Math.abs(dx) + 1e-3), -0.45, 0.45) * Math.sign(dx || 1); y += Math.sin(now / 380) * P.size * 0.06; }
    else { rot = Math.sin(now / 110) * 0.05; y -= Math.abs(Math.sin(now / 160)) * P.size * 0.09; }  // gallop
    const a = Math.min(1, t / 0.1) * (t > 0.72 ? Math.max(0, 1 - (t - 0.72) / 0.28) : 1) * (0.88 + 0.12 * Math.sin(now / 55));
    const k = P.size / P.sil.S, D = SDPR;

    sctx.save();
    sctx.globalCompositeOperation = "lighter";
    sctx.translate(x * D, y * D); sctx.rotate(rot); sctx.scale(P.flip, 1);
    const w = P.sil.S * k * D;
    sctx.shadowColor = "rgba(150,195,255,1)";
    sctx.globalAlpha = a * 0.5; sctx.shadowBlur = 50 * D; sctx.drawImage(P.sil.c, -w / 2 * 1.04, -w / 2 * 1.04, w * 1.04, w * 1.04);
    sctx.globalAlpha = a * 0.8; sctx.shadowBlur = 14 * D; sctx.drawImage(P.sil.c, -w / 2, -w / 2, w, w);
    sctx.restore();

    // glowing trail shed from the body
    const cos = Math.cos(rot), sin = Math.sin(rot);
    for (let n = 0; n < 9 * a; n++) {
      const pt = P.sil.pts[(Math.random() * P.sil.pts.length) | 0];
      const lx = pt[0] * k * P.flip, ly = pt[1] * k;
      sparks.push({
        x: x + lx * cos - ly * sin, y: y + lx * sin + ly * cos,
        vx: -dx * 0.12 + rand(-0.4, 0.4), vy: -dy * 0.12 + rand(-0.5, 0.2),
        life: 1, decay: rand(0.012, 0.03), r: rand(0.6, 2.2), c: "205,228,255", g: 0,
      });
    }
  }

  /* =========================================================
     WAND CURSOR + SPARKS
     ========================================================= */
  const wand = $("#wand"), wandLabel = $("#wandLabel");
  let wandRot = 0;
  if (finePointer) {
    body.classList.add("has-wand");
    document.addEventListener("pointerover", (e) => {
      const labelled = e.target.closest("[data-cursor]");
      const hov = e.target.closest("a, button, input, textarea, select, label");
      wand.classList.toggle("is-label", !!labelled);
      wand.classList.toggle("is-hover", !!(labelled || hov));
      wandLabel.textContent = labelled ? labelled.dataset.cursor : "";
    });
  }
  if (!reduceMotion) {
    addEventListener("pointerdown", (e) => {
      const r = document.createElement("span");
      r.className = "ripple"; r.style.left = e.clientX + "px"; r.style.top = e.clientY + "px";
      body.appendChild(r); r.addEventListener("animationend", () => r.remove());
      if (lumos) burst(e.clientX, e.clientY, 14);
    });
  }

  const sc = $("#sparks"), sctx = sc.getContext("2d");
  let sparks = [], SW = 0, SH = 0, SDPR = 1;
  function sizeSparks() { SDPR = Math.min(2, devicePixelRatio || 1); SW = sc.width = innerWidth * SDPR; SH = sc.height = innerHeight * SDPR; }
  sizeSparks(); addEventListener("resize", sizeSparks);
  function spawn(x, y, speed = 1) {
    const a = Math.random() * Math.PI * 2, v = (Math.random() * 1.6 + 0.3) * speed;
    sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 0.3, life: 1, decay: 0.012 + Math.random() * 0.025, r: Math.random() * 1.8 + 0.6, g: 0.03 });
  }
  function burst(x, y, n) { if (!reduceMotion) for (let i = 0; i < n; i++) spawn(x, y, 3.2); }
  function drawSparks(rgb, additive) {
    sctx.clearRect(0, 0, SW, SH);
    if (!sparks.length) return;
    sctx.globalCompositeOperation = additive ? "lighter" : "source-over";
    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i];
      s.x += s.vx; s.y += s.vy; s.vy += s.g; s.vx *= 0.97; s.life -= s.decay;
      if (s.life <= 0) { sparks.splice(i, 1); continue; }
      const r = s.r * SDPR * (0.6 + s.life), px = s.x * SDPR, py = s.y * SDPR;
      sctx.beginPath();
      sctx.fillStyle = `rgba(${s.c || rgb},${s.life})`;
      sctx.arc(px, py, r, 0, Math.PI * 2); sctx.fill();
      if (s.life > 0.6) {
        sctx.fillStyle = `rgba(255,255,255,${(s.life - 0.6) * 1.5})`;
        sctx.fillRect(px - r * 2, py - 0.5, r * 4, 1); sctx.fillRect(px - 0.5, py - r * 2, 1, r * 4);
      }
    }
  }

  /* ---------- Track lit elements on screen ---------- */
  const visible = new Set();
  const io = new IntersectionObserver((entries) => {
    entries.forEach((en) => en.isIntersecting ? visible.add(en.target) : visible.delete(en.target));
  }, { rootMargin: "200px" });
  $$(".light-card, .lit-text, .btn").forEach((el) => io.observe(el));

  /* =========================================================
     THEME + SECTION TINTS
     ========================================================= */
  const TINTS = {
    dark: { top: "184,255,44", work: "184,255,44", services: "255,90,31", process: "184,255,44", pricing: "255,90,31", contact: "184,255,44" },
    light: { top: "255,90,31", work: "255,90,31", services: "90,160,0", process: "255,90,31", pricing: "255,90,31", contact: "255,90,31" },
  };
  let currentSection = "top", lightRGB = TINTS.dark.top, localRGB = lightRGB;
  const theme = () => (root.dataset.theme === "light" ? "light" : "dark");
  function applyTint() {
    lightRGB = TINTS[theme()][currentSection] || TINTS[theme()].top;
    root.style.setProperty("--light", lightRGB);
  }
  const tintIO = new IntersectionObserver((entries) => {
    entries.forEach((en) => { if (en.isIntersecting && TINTS.dark[en.target.id]) { currentSection = en.target.id; applyTint(); } });
  }, { rootMargin: "-45% 0px -45% 0px" });
  Object.keys(TINTS.dark).forEach((id) => { const s = document.getElementById(id); if (s) tintIO.observe(s); });

  const themeBtn = $("#themeToggle");
  function renderThemeBtn() { themeBtn.setAttribute("aria-label", theme() === "dark" ? "Switch to light mode" : "Switch to dark mode"); }
  function setTheme(next, x, y) {
    const apply = () => { root.dataset.theme = next; store.set("rqt-theme", next); applyTint(); renderThemeBtn(); };
    if (!document.startViewTransition || reduceMotion) { apply(); return; }
    const r = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    const vt = document.startViewTransition(apply);
    vt.ready.then(() => root.animate(
      { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] },
      { duration: 750, easing: "cubic-bezier(.2,.8,.2,1)", pseudoElement: "::view-transition-new(root)" }
    )).catch(() => {});
  }
  themeBtn.addEventListener("click", () => {
    const b = themeBtn.getBoundingClientRect();
    Sound.fx("tick");
    setTheme(theme() === "dark" ? "light" : "dark", b.left + b.width / 2, b.top + b.height / 2);
  });
  renderThemeBtn(); applyTint();

  /* =========================================================
     MAIN LOOP
     ========================================================= */
  const PROX = 260;
  let t0 = performance.now(), frameN = 0;
  function frame(now) {
    const dt = Math.min(64, now - t0); t0 = now; frameN++;

    power = lerp(power, lumos ? 1 : 0, 1 - Math.pow(0.02, dt / 1000 * (lumos ? 2.2 : 3)));
    maxima = Math.max(0, maxima - dt / 3500);
    root.style.setProperty("--power", power.toFixed(3));
    root.style.setProperty("--maxima", (maxima * maxima).toFixed(3));

    let tx = ptr.x, ty = ptr.y;
    const idle = !ptr.active || now - ptr.last > 4000;
    if (idle && !reduceMotion && !finePointer) {
      const s = now / 1000;
      tx = innerWidth * (0.5 + 0.32 * Math.sin(s * 0.35));
      ty = innerHeight * (0.45 + 0.25 * Math.sin(s * 0.53 + 1));
    }
    const k = 1 - Math.pow(0.001, dt / 1000 * (idle && !finePointer ? 0.6 : 9));
    light.x = lerp(light.x, tx, k); light.y = lerp(light.y, ty, k);
    root.style.setProperty("--mx", light.x + "px");
    root.style.setProperty("--my", light.y + "px");

    // The colour of light right under the wand (white over blue bands in light mode)
    if (frameN % 8 === 0) {
      const el = document.elementFromPoint(clamp(ptr.x, 0, innerWidth - 1), clamp(ptr.y, 0, innerHeight - 1));
      localRGB = avada ? GREEN : (el && getComputedStyle(el).getPropertyValue("--light").trim()) || lightRGB;
      wand.style.setProperty("--light", localRGB);
    }

    if (finePointer) {
      ptr.vx *= 0.85;
      const target = clamp(ptr.vx * 1.4, -28, 28) + (wand.classList.contains("is-hover") ? -10 : 0);
      wandRot = lerp(wandRot, target, 0.18);
      wand.style.transform = `translate3d(${ptr.x}px, ${ptr.y}px, 0) rotate(${wandRot.toFixed(2)}deg)`;
      if (lumos && !reduceMotion && ptr.active && now - ptr.last < 120 && Math.random() < 0.7) spawn(ptr.x, ptr.y, 0.6);
    }
    drawSparks(localRGB, theme() === "dark" || !!patronus || p3dBusy || !!avada);
    drawPatronus(now);
    drawAvada(now);

    const lx = light.x, ly = light.y;
    const nx = lx / innerWidth - 0.5, ny = ly / innerHeight - 0.5;
    for (const el of visible) {
      const r = el.getBoundingClientRect();
      const x = lx - r.left, y = ly - r.top;
      if (el.classList.contains("light-card")) {
        const dx = Math.max(r.left - lx, 0, lx - r.right);
        const dy = Math.max(r.top - ly, 0, ly - r.bottom);
        const inside = dx === 0 && dy === 0;
        const glow = clamp(1 - Math.hypot(dx, dy) / PROX, 0, 1) * power + (inside ? 0.25 * (1 - power) : 0);
        el.style.setProperty("--x", x + "px");
        el.style.setProperty("--y", y + "px");
        el.style.setProperty("--glow", glow.toFixed(3));
        el.style.setProperty("--px", ((x / r.width) - 0.5).toFixed(3));
        el.style.setProperty("--py", ((y / r.height) - 0.5).toFixed(3));
      }
      if (el.classList.contains("lit-text")) { el.style.setProperty("--tx", x + "px"); el.style.setProperty("--ty", y + "px"); }
      if (el.classList.contains("lit-words")) {
        $$(".word", el).forEach((w) => {
          const wr = w.getBoundingClientRect();
          const wx = (lx - wr.left) + "px", wy = (ly - wr.top) + "px";
          w.style.setProperty("--tx", wx); w.style.setProperty("--ty", wy);
          w.style.setProperty("--wx", wx); w.style.setProperty("--wy", wy);
        });
      }
      if (el.classList.contains("btn")) { el.style.setProperty("--bx", (ptr.x - r.left) + "px"); el.style.setProperty("--by", (ptr.y - r.top) + "px"); }
      if (el.classList.contains("job")) el.style.setProperty("--x", x + "px");
      if (el.classList.contains("hero__rings")) {
        el.style.setProperty("--px", nx.toFixed(3));
        el.style.setProperty("--py", ny.toFixed(3));
        const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
        el.style.setProperty("--ang", (Math.atan2(ly - cy, lx - cx) * 180 / Math.PI + 90 - 280) + "deg");
      }
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  /* ---------- 3D tilt + magnetic elements ---------- */
  if (finePointer && !reduceMotion) {
    $$("[data-tilt]").forEach((el) => {
      const max = el.hasAttribute("data-tilt-soft") ? 3 : 8;
      el.addEventListener("pointermove", (e) => {
        const r = el.getBoundingClientRect();
        const px = (e.clientX - r.left) / r.width - 0.5, py = (e.clientY - r.top) / r.height - 0.5;
        el.classList.add("is-tilting");
        el.style.setProperty("--ry", (px * max * 2).toFixed(2) + "deg");
        el.style.setProperty("--rx", (-py * max * 2).toFixed(2) + "deg");
      });
      el.addEventListener("pointerleave", () => {
        el.classList.remove("is-tilting");
        el.style.setProperty("--rx", "0deg"); el.style.setProperty("--ry", "0deg");
      });
    });
    $$("[data-magnetic]").forEach((el) => {
      const strength = 0.25;
      el.addEventListener("pointermove", (e) => {
        const r = el.getBoundingClientRect();
        el.style.transform = `translate(${(e.clientX - (r.left + r.width / 2)) * strength}px, ${(e.clientY - (r.top + r.height / 2)) * strength}px)`;
      });
      el.addEventListener("pointerleave", () => { el.style.transform = ""; });
    });
  }

  /* ---------- Dust motes, visible only in the wand's light ---------- */
  const cv = $("#dust"), ctx = cv.getContext("2d");
  let W = 0, H = 0, DPR = 1, motes = [];
  function sizeCanvas() {
    DPR = Math.min(2, devicePixelRatio || 1);
    W = cv.width = innerWidth * DPR; H = cv.height = innerHeight * DPR;
    const n = Math.round(clamp(innerWidth * innerHeight / 9000, 60, 220));
    motes = Array.from({ length: n }, () => ({
      x: Math.random() * W, y: Math.random() * H,
      vx: (Math.random() - 0.5) * 0.15, vy: (Math.random() - 0.5) * 0.15 - 0.05,
      r: (Math.random() * 1.4 + 0.3) * DPR, tw: Math.random() * Math.PI * 2,
    }));
  }
  sizeCanvas(); addEventListener("resize", sizeCanvas);
  function dust() {
    ctx.clearRect(0, 0, W, H);
    const lx = light.x * DPR, ly = light.y * DPR, R = 320 * DPR * (1 + maxima), base = theme() === "dark" ? "255,255,255" : "0,0,0";
    for (const m of motes) {
      const dx = m.x - lx, dy = m.y - ly, d = Math.hypot(dx, dy);
      if (power > 0.05 && d < 120 * DPR && d > 0) {
        const f = (1 - d / (120 * DPR)) * 0.35 * power;
        m.vx += (dx / d) * f * 0.1 - (dy / d) * f * 0.06;
        m.vy += (dy / d) * f * 0.1 + (dx / d) * f * 0.06;
      }
      m.vx *= 0.985; m.vy *= 0.985;
      m.x += m.vx + (Math.random() - 0.5) * 0.08; m.y += m.vy;
      if (m.x < 0) m.x = W; if (m.x > W) m.x = 0; if (m.y < 0) m.y = H; if (m.y > H) m.y = 0;
      m.tw += 0.03;
      const lit = clamp(1 - d / R, 0, 1) * power;
      const a = 0.04 + lit * lit * 0.85 * (0.7 + 0.3 * Math.sin(m.tw));
      ctx.beginPath();
      ctx.fillStyle = `rgba(${lit > 0.05 ? lightRGB : base},${a})`;
      ctx.arc(m.x, m.y, m.r * (1 + lit), 0, Math.PI * 2);
      ctx.fill();
    }
    if (!reduceMotion) requestAnimationFrame(dust);
  }
  dust();
  /* ---------- Music: say what's playing when a piece starts ---------- */
  Sound.onTrack = (name) => { musicBtn.title = `Now playing: “${name}” — click to turn the music off`; toast(`♪ Now playing: ${name}`, 2600); };

  renderSpellUI(); renderMic(); renderMusic();
  suggestNext(); startSuggesting();
  if (!Sound.supported) musicBtn.hidden = true;
  addEventListener("keydown", (e) => { if (e.key === "Escape") openBook(false); });
  window.RenderQ = { cast: castSpell, spells: SPELLS, sound: Sound,
    hear: (t) => findSpells(t, true).map((h) => h.s.id + (h.s.id === "accio" ? "→" + accioTarget(h.rest) : "")) };
})();