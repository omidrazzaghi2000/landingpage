/* Hero video: muted autoplay, quality picked per visitor, a pause and a sound button.
 *
 * Plays ArvanCloud's per-quality MP4s instead of its HLS playlist: that playlist's 6 s segments
 * do not start on keyframes, so every quality change leaves a hole and hls.js re-requests the
 * same segments in a loop. The MP4s have their index up front, so they start after one request.
 */
(function () {
  const root = document.getElementById('hero-video');
  if (!root) return;

  // [height, average kbit/s, file name part], lowest first
  const QUALITIES = [
    [240, 470, '240_400'],
    [360, 900, '360_800'],
    [480, 1610, '480_1500'],
    [720, 2690, '720_2500'],
    [1080, 4870, '1080_4500']
  ];
  const video = root.querySelector('video');
  const stage = root.querySelector('.hv-stage');
  const freeze = root.querySelector('.hv-freeze');
  const pauseBtn = root.querySelector('.hv-pause');
  const soundBtn = root.querySelector('.hv-sound');
  const pauseText = root.querySelector('.hv-pause-text');

  let level = -1;             // index in QUALITIES, -1 until something is loaded
  let openedAt = 0;           // when the current file was opened from its start
  let measured = 0;           // best download rate seen, kbit/s
  let withSound = false;      // the visitor has asked to actually watch
  let autoPaused = false;     // paused by us because the hero left the screen
  let userPaused = false;
  let visible = true;
  let lastTime = 0;
  let resume = null;          // reloads where a lost connection left off

  const conn = navigator.connection || {};
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const canAutoplay = !conn.saveData && !reducedMotion;

  // ---------- Quality ----------
  // Smallest quality that still looks sharp at the size shown.
  function levelForSize() {
    const px = stage.clientHeight * Math.min(window.devicePixelRatio || 1, 2) * 0.9;
    const i = QUALITIES.findIndex((q) => q[0] >= px);
    return i < 0 ? QUALITIES.length - 1 : i;
  }

  function firstLevel() {
    // The browser's own estimate is rough, so it only nudges the starting point.
    const guess = /2g|3g/.test(conn.effectiveType || '') ? 1 : conn.downlink >= 5 ? 3 : 2;
    return Math.min(guess, levelForSize());
  }

  function levelForWatching() {
    if (!measured) return level < 0 ? firstLevel() : level;
    let i = levelForSize();
    while (i > 0 && QUALITIES[i][1] * 1.3 > measured) i--;
    return i;
  }

  function load(i, at) {
    // Hold the current frame on screen while the other file opens.
    if (video.readyState >= 2 && at > 0) {
      freeze.width = video.videoWidth;
      freeze.height = video.videoHeight;
      freeze.getContext('2d').drawImage(video, 0, 0);
      root.classList.add('is-switching');
    }
    level = i;
    openedAt = at > 0 ? 0 : performance.now();
    video.src = root.dataset.src.replace('{q}', QUALITIES[i][2]);
    if (at > 0) video.addEventListener('loadedmetadata', () => { video.currentTime = at; }, { once: true });
  }

  // Download rate, from how fast the buffer grows after opening a file from its start.
  // Browsers stop fetching once enough is buffered, so the best reading is the true one.
  function measure() {
    const b = video.buffered;
    if (!openedAt || b.length !== 1 || b.start(0) > 0.5) return;
    const rate = (b.end(0) * QUALITIES[level][1]) / ((performance.now() - openedAt) / 1000);
    measured = Math.max(measured, rate);
  }
  video.addEventListener('progress', measure);

  // Stuck for a few seconds: carry on from the same moment in a lighter file.
  let stallTimer = 0;
  function watchStall() {
    clearTimeout(stallTimer);
    stallTimer = setTimeout(() => {
      if (video.paused || video.readyState >= 3 || video.readyState < 1 || level < 1) return;
      const at = video.currentTime;
      measured = Math.min(measured || Infinity, QUALITIES[level][1]);
      load(Math.min(level - 1, 1), at); // straight to 360p, then 240p
      play();
    }, 4000);
  }

  // ---------- Playback ----------
  function play() {
    autoPaused = false;
    userPaused = false;
    if (level < 0 && resume) resume();
    else if (level < 0) load(firstLevel(), 0);
    resume = null;
    return video.play().catch(render);
  }

  function pause() {
    userPaused = true;
    video.pause();
  }

  // First request for sound starts the talk from its beginning.
  function startWithSound() {
    withSound = true;
    video.muted = false;
    // Restarting anyway, so this is the moment to move to the right quality.
    const best = levelForWatching();
    if (best !== level) load(best, 0);
    else if (video.currentTime > 0) video.currentTime = 0;
    play();
    render();
  }

  function togglePlay() {
    if (video.paused) play(); else pause();
  }

  // ---------- UI ----------
  function render() {
    const paused = video.paused && !autoPaused;
    const label = paused ? 'پخش ویدیو' : 'توقف ویدیو';
    root.classList.toggle('is-paused', paused);
    pauseBtn.setAttribute('aria-label', label);
    pauseText.textContent = label;
    root.classList.toggle('is-muted', video.muted);
    soundBtn.setAttribute('aria-label', !withSound ? 'پخش با صدا' : video.muted ? 'وصل صدا' : 'قطع صدا');
    stage.setAttribute('aria-label', withSound ? label : 'پخش با صدا');
  }

  pauseBtn.addEventListener('click', togglePlay);
  soundBtn.addEventListener('click', () => {
    if (withSound) video.muted = !video.muted; else startWithSound();
  });

  // The picture itself turns the sound on; after that it pauses and plays.
  function onStage() {
    if (withSound) togglePlay(); else startWithSound();
  }
  stage.addEventListener('click', onStage);
  stage.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    onStage();
  });

  ['play', 'pause', 'ended', 'volumechange'].forEach((e) => video.addEventListener(e, render));
  video.addEventListener('timeupdate', () => { if (video.currentTime > 0) lastTime = video.currentTime; });
  video.addEventListener('waiting', () => { root.classList.add('is-loading'); watchStall(); });
  ['playing', 'canplay', 'pause', 'error'].forEach((e) => video.addEventListener(e, () => {
    clearTimeout(stallTimer);
    root.classList.remove('is-loading');
  }));
  ['playing', 'seeked', 'error'].forEach((e) => video.addEventListener(e, () => {
    if (video.readyState >= 2 || e === 'error') root.classList.remove('is-switching');
  }));
  video.addEventListener('error', () => {
    // Connection lost: the next tap on play reloads from the same moment.
    const at = lastTime;
    const i = level;
    video.pause();
    level = -1;
    resume = () => load(i, at);
    render();
  });

  // ---------- Pause off-screen, resume on return ----------
  function syncVisibility() {
    const show = visible && !document.hidden;
    if (!show && !video.paused) {
      autoPaused = true;
      video.pause();
    } else if (show && autoPaused) {
      play();
    } else if (show && level < 0 && !resume && !userPaused && canAutoplay) {
      play();
    }
  }
  new IntersectionObserver((entries) => {
    visible = entries[entries.length - 1].isIntersecting;
    syncVisibility();
  }, { threshold: 0.25 }).observe(stage);
  document.addEventListener('visibilitychange', syncVisibility);

  // ---------- Keep the floating buy button off the player and the hero button ----------
  const covered = [root, document.querySelector('.vh-cta')].filter(Boolean);
  const buyBtn = document.getElementsByClassName('floating-purchase-btn'); // parsed later in the page
  let ticking = false;
  function syncBuyButton() {
    ticking = false;
    if (!buyBtn[0]) return;
    const left = buyBtn[0].offsetLeft;
    const top = buyBtn[0].offsetTop;
    const overlaps = covered.some((el) => {
      const p = el.getBoundingClientRect();
      return p.left < left + buyBtn[0].offsetWidth && p.bottom > top && p.top < top + buyBtn[0].offsetHeight;
    });
    buyBtn[0].classList.toggle('is-tucked', overlaps);
  }
  function queueSync() {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(syncBuyButton);
  }
  window.addEventListener('scroll', queueSync, { passive: true });
  window.addEventListener('resize', queueSync);
  document.addEventListener('DOMContentLoaded', queueSync);

  render();
})();
