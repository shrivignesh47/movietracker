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

export default function TheatreYouTubePlayer({ src, title, onEnd, onError }) {
  const host = useRef(null);

  useEffect(() => {
    const container = host.current;
    const frame = document.createElement('iframe');
    const url = new URL(src);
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
    loadIframeApi().then((youtube) => {
      if (disposed) return;
      player = new youtube.Player(frame, {
        events: {
          onStateChange: ({ data }) => {
            if (!disposed && data === youtube.PlayerState.ENDED) onEnd();
          },
          onError: () => { if (!disposed) onError(); },
        },
      });
    }).catch(() => {
      // The embed can still play and be stopped when the optional API is blocked.
    });

    return () => {
      disposed = true;
      player?.destroy();
      frame.remove();
    };
  }, [src, title, onEnd, onError]);

  return <div ref={host} className="theatre-youtube-player" />;
}
