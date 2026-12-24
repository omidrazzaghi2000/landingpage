/* Hero video: HLS streaming, muted autoplay, controls that sit under the picture. */
(function () {
  const root = document.getElementById('hero-video');
  if (!root) return;

  const HLS_LIB = './assets/js/hls.light-1.5.20.min.js';
  const src = root.dataset.src;
  const video = root.querySelector('video');
  const stage = root.querySelector('.hv-stage');
  const playBtn = root.querySelector('.hv-play');
  const soundBtn = root.querySelector('.hv-sound');
  const fsBtn = root.querySelector('.hv-fs');
  const seek = root.querySelector('.hv-seek');
  const timeEl = root.querySelector('.hv-time');

  let hls = null;
  let attaching = null;       // promise while/after the stream is attached
  let withSound = false;      // the visitor has asked to actually watch
  let autoPaused = false;     // paused by us because the hero left the screen
  let userPaused = false;
  let seeking = false;
  let visible = true;
  let resumeAt = -1;          // where to pick up again after a lost connection

  // effectiveType is not used: it reports "2g" on fast but high-latency links.
  const saveData = !!(navigator.connection && navigator.connection.saveData);
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const canAutoplay = !saveData && !reducedMotion;

  // ---------- Stream ----------
  function loadScript(url) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = url;
      s.onload = resolve;
      s.onerror = reject;
      document.head.appendChild(s);
    });
  }

  function reset() {
    resumeAt = video.currentTime || -1;
    video.pause();
    if (hls) hls.destroy();
    hls = null;
    attaching = null;
    root.classList.remove('is-loading');
  }

  async function attachStream() {
    // Safari / iOS play HLS natively and adapt on their own. Chrome also claims
    // native support, but hls.js picks quality better there.
    const isSafari = typeof video.webkitSetPresentationMode === 'function';
    const nativeHls = video.canPlayType('application/vnd.apple.mpegurl');
    if (isSafari && nativeHls) {
      video.src = src;
      return;
    }
    if (!window.Hls) await loadScript(HLS_LIB);
    if (!window.Hls.isSupported()) {
      video.src = src;
      return;
    }

    let recovered = false;
    hls = new window.Hls({
      capLevelToPlayerSize: true,       // never fetch more pixels than are shown
      abrEwmaDefaultEstimate: 1000000,  // first segment at 360p for a quick start, then adapt
      startPosition: resumeAt,
      maxBufferLength: 20,
      maxMaxBufferLength: 40,
      backBufferLength: 30
    });
    hls.on(window.Hls.Events.ERROR, (_, data) => {
      if (!data.fatal) return;
      if (data.type === window.Hls.ErrorTypes.MEDIA_ERROR && !recovered) {
        recovered = true;
        hls.recoverMediaError();
        return;
      }
      reset(); // the next tap on play attaches again
      render();
    });
    hls.loadSource(src);
    hls.attachMedia(video);
  }

  function attach() {
    if (!attaching) {
      attaching = attachStream().catch((err) => {
        attaching = null;
        throw err;
      });
    }
    return attaching;
  }

  async function play() {
    autoPaused = false;
    userPaused = false;
    // Called before any await so Safari still sees the visitor's tap.
    const ready = attach();
    if (video.currentSrc || video.src) {
      return video.play().catch(render);
    }
    try {
      await ready;
      await video.play();
    } catch (e) {
      render();
    }
  }

  function pause() {
    userPaused = true;
    video.pause();
  }

  // First request for sound starts the talk from its beginning.
  function startWithSound() {
    withSound = true;
    video.muted = false;
    if (video.currentTime > 0) video.currentTime = 0;
    play();
    render();
  }

  function togglePlay() {
    if (!withSound) return startWithSound();
    if (video.paused) play(); else pause();
  }

  // ---------- UI ----------
  const fa = (n, pad) => n.toLocaleString('fa-IR', { minimumIntegerDigits: pad || 1, useGrouping: false });
  const clock = (s) => fa(Math.floor(s / 60)) + ':' + fa(Math.floor(s % 60), 2);

  function render() {
    root.classList.toggle('is-paused', video.paused && !autoPaused);
    root.classList.toggle('is-teaser', !withSound);
    root.classList.toggle('is-muted', video.muted);
    playBtn.setAttribute('aria-label', video.paused ? 'پخش' : 'توقف');
    soundBtn.setAttribute('aria-label', !withSound ? 'پخش با صدا' : video.muted ? 'وصل صدا' : 'قطع صدا');
  }

  function renderTime(at) {
    const total = isFinite(video.duration) && video.duration > 0 ? video.duration : Number(root.dataset.duration);
    const now = typeof at === 'number' ? at : video.currentTime;
    seek.max = total;
    if (!seeking) seek.value = now;
    seek.style.setProperty('--p', (now / total) * 100 + '%');
    timeEl.textContent = clock(now) + ' / ' + clock(total);
    seek.setAttribute('aria-valuetext', clock(now) + ' از ' + clock(total));
  }

  stage.addEventListener('click', togglePlay);

  playBtn.addEventListener('click', () => {
    if (video.paused) {
      if (withSound) play(); else startWithSound();
    } else {
      pause();
    }
  });

  soundBtn.addEventListener('click', () => {
    if (!withSound) return startWithSound();
    video.muted = !video.muted;
  });

  seek.addEventListener('input', () => {
    seeking = true;
    renderTime(Number(seek.value));
  });
  seek.addEventListener('change', () => {
    seeking = false;
    const to = Number(seek.value);
    attach().then(() => {
      if (video.readyState > 0) video.currentTime = to;
      else video.addEventListener('loadedmetadata', () => { video.currentTime = to; }, { once: true });
    }).catch(render);
  });

  fsBtn.addEventListener('click', () => {
    if (document.fullscreenElement || document.webkitFullscreenElement) {
      (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      return;
    }
    if (!withSound) startWithSound();
    const request = root.requestFullscreen || root.webkitRequestFullscreen;
    if (request) {
      Promise.resolve(request.call(root))
        .then(() => screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape'))
        .catch(() => {});
    } else if (video.webkitEnterFullscreen) {
      // iPhone only lets the video element itself go fullscreen.
      if (video.readyState > 0) video.webkitEnterFullscreen();
      else video.addEventListener('loadedmetadata', () => video.webkitEnterFullscreen(), { once: true });
    }
  });

  ['play', 'pause', 'volumechange', 'ended'].forEach((e) => video.addEventListener(e, render));
  ['timeupdate', 'durationchange', 'seeked'].forEach((e) => video.addEventListener(e, () => { if (!seeking) renderTime(); }));
  video.addEventListener('waiting', () => root.classList.add('is-loading'));
  ['playing', 'canplay', 'pause', 'error'].forEach((e) => video.addEventListener(e, () => root.classList.remove('is-loading')));

  // ---------- Pause off-screen, resume on return ----------
  function syncVisibility() {
    const show = visible && !document.hidden;
    if (!show && !video.paused) {
      autoPaused = true;
      video.pause();
    } else if (show && autoPaused) {
      play();
    } else if (show && !attaching && !userPaused && canAutoplay) {
      play();
    }
  }
  new IntersectionObserver((entries) => {
    visible = entries[entries.length - 1].isIntersecting;
    syncVisibility();
  }, { threshold: 0.25 }).observe(stage);
  document.addEventListener('visibilitychange', syncVisibility);

  // ---------- Keep the floating buy button off the player ----------
  const buyBtn = document.getElementsByClassName('floating-purchase-btn'); // parsed later in the page
  let ticking = false;
  function syncBuyButton() {
    ticking = false;
    if (!buyBtn[0]) return;
    const p = root.getBoundingClientRect();
    const left = buyBtn[0].offsetLeft;
    const top = buyBtn[0].offsetTop;
    const overlaps = p.left < left + buyBtn[0].offsetWidth && p.bottom > top && p.top < top + buyBtn[0].offsetHeight;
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
  renderTime(0);
})();
