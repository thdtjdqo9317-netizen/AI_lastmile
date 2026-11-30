/* 홈·전자책 공용 배경음악 — 음악 파일 없이 Web Audio API로 직접 연주
   Cmaj7 → Am7 → Fmaj7 → G6 (72 BPM) · 패드 화음 + 가끔 울리는 아르페지오 + 약한 저음 */
(function () {
  'use strict';
  var KEY = 'bgmOn';
  var VOL = 0.12;            // 마스터 음량
  var BPM = 72, BEAT = 60 / BPM, BAR = BEAT * 4;
  var LOOKAHEAD = 0.6;       // 몇 초 앞까지 미리 예약할지
  /* 화음 (MIDI 번호): [저음, 패드 음들, 아르페지오 음들] */
  var CHORDS = [
    {bass: 36, pad: [60, 64, 67, 71], arp: [72, 76, 79, 83]}, // Cmaj7
    {bass: 45, pad: [57, 60, 64, 67], arp: [69, 72, 76, 79]}, // Am7
    {bass: 41, pad: [57, 60, 64, 65], arp: [69, 72, 76, 77]}, // Fmaj7
    {bass: 43, pad: [55, 59, 62, 64], arp: [67, 71, 74, 76]}  // G6
  ];

  function readPref() {
    try { var v = localStorage.getItem(KEY); return v === null ? true : v === '1'; }
    catch (e) { return true; }
  }
  function savePref(on) { try { localStorage.setItem(KEY, on ? '1' : '0'); } catch (e) {} }

  var wanted = readPref();   // 사용자가 원하는 상태(켬/끔)
  var ctx = null, out = null, bus = null, timer = null, gen = 0;
  var nextBar = 0, barNo = 0, nextArp = 0, arpNo = 0, running = false;

  var hz = function (m) { return 440 * Math.pow(2, (m - 69) / 12); };

  function ensureCtx() {
    if (ctx) return true;
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    try {
      ctx = new AC();
      var comp = ctx.createDynamicsCompressor();
      comp.connect(ctx.destination);
      out = ctx.createGain(); out.gain.value = 0; out.connect(comp);
      return true;
    } catch (e) { ctx = null; return false; }
  }

  /* 한 번의 재생 묶음마다 새 버스를 만들어, 멈출 때 남은 예약 음까지 깨끗이 끊는다 */
  function makeBus() {
    var b = {in: ctx.createGain()};
    b.in.connect(out);
    // 아르페지오용 잔향(딜레이)
    b.delay = ctx.createDelay(2);
    b.delay.delayTime.value = BEAT * 0.75;
    var fb = ctx.createGain(); fb.gain.value = 0.32;
    var wet = ctx.createGain(); wet.gain.value = 0.45;
    var tone = ctx.createBiquadFilter(); tone.type = 'lowpass'; tone.frequency.value = 2400;
    b.delay.connect(tone); tone.connect(fb); fb.connect(b.delay); tone.connect(wet); wet.connect(b.in);
    // 패드용 로우패스 필터
    b.padLP = ctx.createBiquadFilter(); b.padLP.type = 'lowpass'; b.padLP.frequency.value = 950; b.padLP.Q.value = 0.4;
    b.padLP.connect(b.in);
    return b;
  }

  function padBar(b, ch, t) {
    var end = t + BAR;
    ch.pad.forEach(function (m, i) {
      [['sine', 0], ['triangle', 6]].forEach(function (o) {
        var osc = ctx.createOscillator(), g = ctx.createGain();
        osc.type = o[0]; osc.frequency.value = hz(m); osc.detune.value = o[1] * (i % 2 ? 1 : -1);
        var peak = o[0] === 'sine' ? 0.07 : 0.035;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(peak, t + 1.1);
        g.gain.setValueAtTime(peak, end - 0.3);
        g.gain.exponentialRampToValueAtTime(0.0001, end + 1.2);
        osc.connect(g); g.connect(b.padLP);
        osc.start(t); osc.stop(end + 1.3);
      });
    });
    // 아주 약한 저음
    var bo = ctx.createOscillator(), bg = ctx.createGain();
    bo.type = 'sine'; bo.frequency.value = hz(ch.bass);
    bg.gain.setValueAtTime(0.0001, t);
    bg.gain.exponentialRampToValueAtTime(0.16, t + 0.25);
    bg.gain.exponentialRampToValueAtTime(0.05, t + BAR * 0.8);
    bg.gain.exponentialRampToValueAtTime(0.0001, end + 0.4);
    bo.connect(bg); bg.connect(b.in);
    bo.start(t); bo.stop(end + 0.5);
  }

  function arpNote(b, m, t, vel) {
    var osc = ctx.createOscillator(), g = ctx.createGain();
    osc.type = 'sine'; osc.frequency.value = hz(m);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vel, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.6);
    osc.connect(g); g.connect(b.in); g.connect(b.delay);
    osc.start(t); osc.stop(t + 1.7);
  }

  function schedule() {
    if (!running || !ctx) return;
    var until = ctx.currentTime + LOOKAHEAD;
    while (nextBar < until) {
      padBar(bus, CHORDS[barNo % 4], nextBar);
      nextBar += BAR; barNo++;
    }
    var EIGHTH = BEAT / 2;
    while (nextArp < until) {
      var bar = Math.floor(arpNo / 8), pos = arpNo % 8;
      var ch = CHORDS[bar % 4];
      // 마디 첫 박은 자주, 나머지는 가끔만 울림
      var p = pos === 0 ? 0.7 : (pos % 2 ? 0.18 : 0.3);
      if (Math.random() < p) {
        var m = ch.arp[Math.floor(Math.random() * ch.arp.length)];
        arpNote(bus, m, nextArp, 0.05 + Math.random() * 0.035);
      }
      nextArp += EIGHTH; arpNo++;
    }
  }

  function play(fadeIn) {
    if (!ensureCtx()) return;
    var my = ++gen;
    try { if (ctx.state === 'suspended') ctx.resume(); } catch (e) {}
    if (!running) {
      running = true;
      bus = makeBus();
      var t0 = ctx.currentTime + 0.08;
      nextBar = t0; barNo = 0; nextArp = t0; arpNo = 0;
      schedule();
      clearInterval(timer); timer = setInterval(schedule, 120);
    }
    var now = ctx.currentTime;
    out.gain.cancelScheduledValues(now);
    out.gain.setValueAtTime(out.gain.value, now);
    out.gain.linearRampToValueAtTime(VOL, now + fadeIn);
    return my;
  }

  function halt(fadeOut) {
    if (!ctx || !running) return;
    var my = ++gen, now = ctx.currentTime, oldBus = bus;
    out.gain.cancelScheduledValues(now);
    out.gain.setValueAtTime(out.gain.value, now);
    out.gain.linearRampToValueAtTime(0, now + fadeOut);
    setTimeout(function () {
      if (my !== gen) return;             // 그 사이 다시 켰으면 그대로 둠
      running = false; clearInterval(timer); timer = null;
      try { oldBus.in.disconnect(); } catch (e) {}
      try { ctx.suspend(); } catch (e) {}
    }, fadeOut * 1000 + 60);
  }

  var BGM = {
    start: function () { wanted = true; savePref(true); play(1.5); },
    stop: function () { wanted = false; savePref(false); halt(0.5); },
    toggle: function () {
      if (wanted) { BGM.stop(); } else { wanted = true; savePref(true); play(0.5); }
      return wanted;
    },
    isOn: function () { return wanted; }
  };

  /* 탭이 백그라운드로 가면 잠시 멈추고, 돌아오면 다시 재생 (켬 상태일 때만) */
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) halt(0.3);
    else if (wanted && ctx) play(1.0);
  });
  /* 다른 페이지로 이동할 때 정지 */
  window.addEventListener('pagehide', function () { halt(0.05); });
  /* 뒤로 가기로 돌아온 경우(bfcache) 다시 재생 */
  window.addEventListener('pageshow', function (e) { if (e.persisted && wanted && ctx) play(1.0); });

  window.BGM = BGM;
})();
