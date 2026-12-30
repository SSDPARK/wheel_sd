// Shown when the live 3D cannot start: two photos of the wheel, and what the visitor can do about it. Plain old JavaScript on purpose, so that every browser can read it.
(function () {
  var shown = false, ua = navigator.userAgent, ko = /^ko/i.test(navigator.language || ''), firefox = /Firefox/.test(ua), chromium = /Chrome\//.test(ua), edge = /Edg\//.test(ua), hand = /Mobi|Android|iPhone|iPad/i.test(ua);
  function t(en, k) { return ko ? k : en; }
  var TEXT = {
    old: [t('This browser is too old for the live 3D version', '이 브라우저는 3D를 보여 주기에는 오래된 버전입니다'),
      t('Update your browser, or open this page in a current Chrome, Edge, Firefox or Safari.', '브라우저를 업데이트하거나, 최신 Chrome, Edge, Firefox, Safari에서 열어 주세요.')],
    gpu: [t('3D graphics are switched off in this browser', '이 브라우저에서 3D 그래픽이 꺼져 있습니다'),
      hand ? t('Update this browser or open the page in another one.', '브라우저를 업데이트하거나 다른 브라우저에서 열어 주세요.')
      : firefox ? t('Open Settings, General, Performance, turn on “Use recommended performance settings”, then restart Firefox.', '설정 > 일반 > 성능에서 “권장 성능 설정 사용”을 켠 뒤 Firefox를 다시 시작해 주세요.')
      : chromium ? t('Open Settings, ' + (edge ? 'System and performance' : 'System') + ', turn on “Use graphics acceleration when available”, then restart the browser. If it is already on, update the graphics driver.', '설정 > ' + (edge ? '시스템 및 성능' : '시스템') + '에서 “가능한 경우 그래픽 가속 사용”을 켠 뒤 브라우저를 다시 시작해 주세요. 이미 켜져 있다면 그래픽 드라이버를 업데이트해 주세요.')
      : t('Update the browser or open the page in Chrome or Edge.', '브라우저를 업데이트하거나 Chrome 또는 Edge에서 열어 주세요.')],
    driver: [t('The graphics of this computer could not draw the live 3D version', '이 컴퓨터의 그래픽으로는 3D를 그릴 수 없었습니다'),
      t('Updating the graphics driver or the browser usually helps. The page also works on phones.', '그래픽 드라이버나 브라우저를 업데이트하면 대부분 해결됩니다. 휴대폰에서도 볼 수 있습니다.')],
    load: [t('The 3D version could not be loaded', '3D를 불러오지 못했습니다'), t('Check the connection and reload the page.', '인터넷 연결을 확인하고 페이지를 새로고침해 주세요.')]
  };
  function el(tag, props, into) { var e = document.createElement(tag), k; for (k in props) e[k] = props[k]; if (into) into.appendChild(e); return e; }
  window.wheelFallback = function (cause, detail) {
    if (shown) return; shown = true; if (window.console) console.warn('Showing photos instead of 3D: ' + cause + (detail ? ' (' + detail + ')' : ''));
    var gone = ['load', 'bar', 'labels', 'chips', 'part', 'view'], i, n; for (i = 0; i < gone.length; i++) { n = document.getElementById(gone[i]); if (n) n.parentNode.removeChild(n); }
    var box = el('main', { id: 'photos', className: 'stopped' }, document.body), whole = el('img', { src: 'data/photo_whole.jpg', alt: 'BMW E46 M3 front wheel, brake and tire' }, box), apart = el('img', { src: 'data/photo_apart.jpg', alt: 'The same wheel taken apart', className: 'off' }, box);
    var note = el('section', { id: 'note' }, box), words = el('div', {}, note), text = TEXT[cause] || TEXT.driver; el('h2', { textContent: text[0] }, words); el('p', { textContent: text[1], lang: ko ? 'ko' : 'en' }, words);
    var b = el('button', { className: 'main', textContent: 'Take apart' }, note), open = false;
    b.onclick = function () { open = !open; whole.className = open ? 'off' : ''; apart.className = open ? '' : 'off'; b.textContent = open ? 'Put together' : 'Take apart'; };
  };

  // Current browsers run the readable source files. Older ones (checked down to Chrome 84) get the same program in one file they can read.
  var S = window.HTMLScriptElement, now = S && S.supports && S.supports('importmap') && window.structuredClone && window.DecompressionStream, able = window.WebGL2RenderingContext && window.Promise && window.fetch && window.createImageBitmap && window.ReadableStream && window.TextDecoder;
  if (!able) { window.wheelFallback(window.WebGLRenderingContext && !window.WebGL2RenderingContext || !window.fetch ? 'old' : 'gpu'); return; }
  window.addEventListener('error', function (e) { if (!window.wheelStarted && e.message && (e.filename || '').indexOf(location.origin) === 0) window.wheelFallback('old', e.message); });
  var s = document.createElement('script'); if (now) s.type = 'module'; s.src = now ? 'main.js' : 'legacy.js'; s.onerror = function () { window.wheelFallback('load', s.src); }; document.body.appendChild(s);
})();
