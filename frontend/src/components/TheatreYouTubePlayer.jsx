import { useEffect, useRef } from 'react';

let iframeApi;

function loadIframeApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (!iframeApi) {
    iframeApi = new Promise((resolve, reject) => {
      const previous = window.onYouTubeIframeAPIReady;
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      window.onYouTubeIframeAPIReady = () => {
        window.onYouTubeIframeAPIReady = previous;
        resolve(window.YT);
        previous?.();
      };
      script.onerror = () => {
        window.onYouTubeIframeAPIReady = previous;
        iframeApi = undefined;
        script.remove();
        reject(new Error('YouTube player API unavailable'));
      };
      document.head.append(script);
    });
  }
  return iframeApi;
}

/**
 * Phones refuse to start a trailer with sound inside another site's frame, so
 * there it starts silent and reports 'muted'. If even that is refused it
 * reports 'tap', and the viewer presses YouTube's own play button.
 */
export default function TheatreYouTubePlayer({ src, title, control, onStatus, onEnd, onError }) {
  const host = useRef(null);

  useEffect(() => {
    const container = host.current;
    const frame = document.createElement('iframe');
    const url = new URL(src);
    let muted = window.matchMedia('(pointer: coarse)').matches;
    if (muted) url.searchParams.set('mute', '1');
    url.searchParams.set('enablejsapi', '1');
    url.searchParams.set('origin', window.location.origin);
    frame.src = url.href;
    frame.title = title;
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    frame.allow = 'autoplay; encrypted-media';
    // Playback is controlled by MovieTracker's Stop button. Prevent pointer
    // hover over the cross-origin player from exposing its overlay controls.
    frame.style.pointerEvents = 'none';
    container.append(frame);

    let player;
    let disposed = false;
    let started = false;
    const timers = [];
    const later = (run, wait) => timers.push(window.setTimeout(() => { if (!disposed) run(); }, wait));
    const askForTap = () => {
      if (started) return;
      frame.style.pointerEvents = 'auto';
      onStatus('tap');
    };
    const playSilently = () => {
      muted = true;
      player.mute();
      player.playVideo();
    };
    control.current = {
      unmute() {
        if (!player?.unMute) return;
        muted = false;
        player.unMute();
        player.setVolume(100);
        player.playVideo();
        onStatus('playing');
        // Some phones pause a trailer that is given sound this way.
        later(() => {
          if (player.getPlayerState() === window.YT.PlayerState.PAUSED) {
            playSilently();
            onStatus('silent-only');
          }
        }, 900);
      },
    };
    later(askForTap, 9000);
    loadIframeApi().then((youtube) => {
      if (disposed) return;
      player = new youtube.Player(frame, {
        events: {
          onReady: () => {
            if (disposed) return;
            player.playVideo();
            later(() => { if (!started) playSilently(); }, 2500);
            later(askForTap, 5500);
          },
          onStateChange: ({ data }) => {
            if (disposed) return;
            if (data === youtube.PlayerState.PLAYING && !started) {
              started = true;
              frame.style.pointerEvents = 'none';
              onStatus(muted ? 'muted' : 'playing');
            }
            if (data === youtube.PlayerState.ENDED) onEnd();
          },
          onError: () => { if (!disposed) onError(); },
        },
      });
    }).catch(() => {
      // The embed can still play and be stopped when the optional API is blocked.
    });

    return () => {
      disposed = true;
      timers.forEach(window.clearTimeout);
      control.current = null;
      player?.destroy();
      frame.remove();
    };
  }, [src, title, control, onStatus, onEnd, onError]);

  return <div ref={host} className="theatre-youtube-player" />;
}
