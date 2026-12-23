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
      // QA-P2-125: a play can be lost while a cue settles, so keep it until the player is really playing.
      var intent = null;
      var intentTimer = null;
      var intentTries = 0;
      // QA-P2-128: scrubbing while paused sends no usable event, so the position is polled.
      var pausedPoll = null;
      var lastKnown = null;
      var commandTarget = null;
      var beforeCommand = null;
      var quietUntil = 0;
      var wasPlaying = false;
      // QA-P2-131: a timeline scrub reports a short 'paused', so a pause we did not command is held briefly.
      var heldPause = null;
      var commandedPauseUntil = 0;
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
      function stopIntentTimer() {
        if (intentTimer !== null) window.clearTimeout(intentTimer);
        intentTimer = null;
      }
      function clearIntent() {
        stopIntentTimer();
        intent = null;
      }
      function armIntentTimer() {
        stopIntentTimer();
        intentTimer = window.setTimeout(checkIntent, 1500);
      }
      function setIntent(videoId, target) {
        intent = { videoId: videoId, target: target, at: Date.now() };
        intentTries = 0;
        armIntentTimer();
      }
      function retryIntent() {
        if (intentTries >= 3) { clearIntent(); return; }
        intentTries += 1;
        var target = intent.target + (Date.now() - intent.at) / 1000;
        armIntentTimer();
        expectPosition(target);
        player.loadVideoById({ videoId: intent.videoId, startSeconds: target });
      }
      function checkIntent() {
        intentTimer = null;
        if (!intent) return;
        var state = player.getPlayerState();
        if (state === 5 || state === -1) retryIntent();
        else if (state === 3) armIntentTimer();
        else clearIntent();
      }
      function expectPosition(seconds) {
        beforeCommand = positionMs() / 1000;
        commandTarget = seconds;
        lastKnown = seconds;
        quietUntil = Date.now() + 2500;
      }
      function stopPausedPoll() {
        if (pausedPoll !== null) window.clearInterval(pausedPoll);
        pausedPoll = null;
      }
      function pollPaused() {
        if (player.getPlayerState() !== 2) return;
        var current = positionMs() / 1000;
        var fromCommand = commandTarget !== null && Math.abs(current - commandTarget) <= 1.5;
        if (fromCommand) commandTarget = null;
        // The player can still report the old time before a command seek has applied.
        else if (commandTarget !== null && Math.abs(current - beforeCommand) <= 1.5) return;
        var moved = lastKnown !== null && Math.abs(current - lastKnown) > 1.5;
        // A scrub in the quiet window keeps the old baseline, so the first poll after it still reports it.
        if (moved && !fromCommand && Date.now() < quietUntil) return;
        lastKnown = current;
        if (moved && !fromCommand) {
          commandTarget = null;
          post({ type: 'pausedSeek', positionMs: Math.round(current * 1000), videoId: getVideoId() });
        }
      }
      function stopTicker() {
        if (ticker !== null) window.clearInterval(ticker);
        ticker = null;
      }
      function dropHeldPause() {
        if (heldPause === null) return false;
        window.clearTimeout(heldPause);
        heldPause = null;
        return true;
      }
      function onStateChange(event) {
        var state = states[String(event.data)] || 'unstarted';
        dropHeldPause();
        var commanded = Date.now() < commandedPauseUntil;
        if (state === 'paused' || state === 'playing') commandedPauseUntil = 0;
        if (state === 'paused' && wasPlaying && !commanded) {
          stopTicker();
          heldPause = window.setTimeout(function () {
            heldPause = null;
            if (player.getPlayerState() === 2) postState('paused');
          }, 400);
          return;
        }
        postState(state);
      }
      function postState(state) {
        var videoId = getVideoId();
        post({ type: 'state', state: state, positionMs: positionMs(), durationMs: durationMs(), videoId: videoId });
        if (state === 'playing') {
          clearIntent();
          wasPlaying = true;
          lastKnown = positionMs() / 1000;
          commandTarget = null;
        } else if (state === 'paused') {
          // Only a pause out of playback moves the baseline; a paused scrub passes through buffering.
          if (wasPlaying) lastKnown = positionMs() / 1000;
          wasPlaying = false;
          if (pausedPoll === null) pausedPoll = window.setInterval(pollPaused, 1000);
        }
        if (state !== 'paused' && state !== 'buffering') stopPausedPoll();
        if (state === 'cued' && intent) retryIntent();
        if (state === 'playing' && ticker === null) {
          ticker = window.setInterval(function () {
            lastKnown = positionMs() / 1000;
            post({ type: 'tick', positionMs: positionMs(), videoId: getVideoId() });
          }, 1000);
        } else if (state !== 'playing') {
          stopTicker();
        }
      }
      window.__cmd = function (command) {
        if (!player || !command || typeof command.action !== 'string') return;
        if (dropHeldPause()) wasPlaying = false;
        commandedPauseUntil = 0;
        if (command.action === 'load' && /^[A-Za-z0-9_-]{11}$/.test(command.videoId || '')) {
          currentVideoId = command.videoId;
          var video = { videoId: command.videoId, startSeconds: Math.max(0, command.startMs || 0) / 1000 };
          expectPosition(video.startSeconds);
          wasPlaying = false;
          if (command.play === true) {
            setIntent(command.videoId, video.startSeconds);
            player.loadVideoById(video);
          } else {
            clearIntent();
            player.cueVideoById(video);
          }
        } else if (command.action === 'play') {
          // QA-P2-125: a cue followed by playVideo can be lost, so a cued player loads at the position in one call.
          if (typeof command.positionMs === 'number') {
            var target = Math.max(0, command.positionMs) / 1000;
            if (currentVideoId) setIntent(currentVideoId, target);
            expectPosition(target);
            var current = player.getPlayerState();
            if ((current === 5 || current === -1) && currentVideoId) {
              player.loadVideoById({ videoId: currentVideoId, startSeconds: target });
              return;
            }
            if (Math.abs(player.getCurrentTime() - target) > (command.toleranceMs || 0) / 1000) player.seekTo(target, true);
            else expectPosition(player.getCurrentTime());
          } else if (currentVideoId) {
            setIntent(currentVideoId, player.getCurrentTime());
          }
          player.playVideo();
        } else if (command.action === 'pause') {
          clearIntent();
          var before = player.getPlayerState();
          if (before === 1 || before === 3) commandedPauseUntil = Date.now() + 1500;
          player.pauseVideo();
        } else if (command.action === 'seek') {
          var startSeconds = Math.max(0, command.positionMs || 0) / 1000;
          var state = player.getPlayerState();
          expectPosition(startSeconds);
          if (state === 5 || state === -1) {
            clearIntent();
            if (currentVideoId) player.cueVideoById({ videoId: currentVideoId, startSeconds: startSeconds });
          } else {
            if (intent) { intent.target = startSeconds; intent.at = Date.now(); }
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
