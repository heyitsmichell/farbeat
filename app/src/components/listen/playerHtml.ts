export const PLAYER_HTML = `<!doctype html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
  <style>
    html, body, #player { width: 100%; height: 100%; margin: 0; padding: 0; overflow: hidden; background: #000; }
    #player { min-width: 200px; min-height: 200px; }
  </style>
</head>
<body>
  <div id="player"></div>
  <script>
    (function () {
      var player = null;
      var ticker = null;
      var currentVideoId = null;
      var readyPosted = false;
      var loadFailedPosted = false;
      var states = { '-1': 'unstarted', '0': 'ended', '1': 'playing', '2': 'paused', '3': 'buffering', '5': 'cued' };
      function positionMs() {
        return player && typeof player.getCurrentTime === 'function' ? Math.round(player.getCurrentTime() * 1000) : 0;
      }
      function durationMs() {
        return player && typeof player.getDuration === 'function' ? Math.round(player.getDuration() * 1000) : 0;
      }
      function getVideoId() {
        var video = player && typeof player.getVideoData === 'function' ? player.getVideoData() : null;
        return video && typeof video.video_id === 'string' && video.video_id ? video.video_id : currentVideoId || undefined;
      }
      function getErrorVideoId() {
        var video = player && typeof player.getVideoData === 'function' ? player.getVideoData() : null;
        return video && typeof video.video_id === 'string' && video.video_id ? video.video_id : undefined;
      }
      function post(event) {
        if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(event));
      }
      function postLoadFailed() {
        if (readyPosted || loadFailedPosted) return;
        loadFailedPosted = true;
        post({ type: 'loadFailed' });
      }
      var readyTimeout = window.setTimeout(postLoadFailed, 15000);
      function stopTicker() {
        if (ticker !== null) window.clearInterval(ticker);
        ticker = null;
      }
      function onStateChange(event) {
        var state = states[String(event.data)] || 'unstarted';
        var videoId = getVideoId();
        post({ type: 'state', state: state, positionMs: positionMs(), durationMs: durationMs(), videoId: videoId });
        if (state === 'playing' && ticker === null) {
          ticker = window.setInterval(function () {
            post({ type: 'tick', positionMs: positionMs(), videoId: getVideoId() });
          }, 1000);
        } else if (state !== 'playing') {
          stopTicker();
        }
      }
      window.__cmd = function (command) {
        if (!player || !command || typeof command.action !== 'string') return;
        if (command.action === 'load' && /^[A-Za-z0-9_-]{11}$/.test(command.videoId || '')) {
          currentVideoId = command.videoId;
          var video = { videoId: command.videoId, startSeconds: Math.max(0, command.startMs || 0) / 1000 };
          if (command.play === true) player.loadVideoById(video);
          else player.cueVideoById(video);
        } else if (command.action === 'play') {
          player.playVideo();
        } else if (command.action === 'pause') {
          player.pauseVideo();
        } else if (command.action === 'seek') {
          var startSeconds = Math.max(0, command.positionMs || 0) / 1000;
          var state = player.getPlayerState();
          if (state === 5 || state === -1) {
            if (currentVideoId) player.cueVideoById({ videoId: currentVideoId, startSeconds: startSeconds });
          } else {
            player.seekTo(startSeconds, true);
          }
        }
      };
      window.onYouTubeIframeAPIReady = function () {
        if (loadFailedPosted) return;
        player = new YT.Player('player', {
          width: '100%',
          height: '100%',
          playerVars: { playsinline: 1, controls: 1, rel: 0, enablejsapi: 1 },
          events: {
            onReady: function () {
              if (loadFailedPosted || readyPosted) return;
              readyPosted = true;
              window.clearTimeout(readyTimeout);
              post({ type: 'ready' });
            },
            onStateChange: onStateChange,
            onError: function (event) { post({ type: 'error', code: event.data, videoId: getErrorVideoId() }); }
          }
        });
      };
      var script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.onerror = postLoadFailed;
      document.head.appendChild(script);
    })();
  </script>
</body>
</html>`;
