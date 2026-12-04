// Connects the shared Agent Activity page (activity-app.js, also used by Eclipse and the HTML report) to VS Code:
// the extension sends the model ("update"), short messages ("toast") and the program start as VS Code reports it
// ("launch"); the page's buttons call window.adAction, which is passed to the extension. Loaded after activity-app.js.
// The page follows VS Code's colour theme: VS Code marks the body vscode-light / vscode-dark / vscode-high-contrast.
(function () {
  const vscode = acquireVsCodeApi();

  window.adAction = function (name, a, b) {
    vscode.postMessage({ type: 'action', name: String(name), a: a === undefined ? '' : String(a), b: b === undefined ? '' : String(b) });
    if (name === 'open') return 'Opening ' + a + (b ? ':' + b : '');
    if (name === 'openReport') return 'Opening the report';
    return '';
  };

  // Only a change of VS Code's theme moves the page; the page's own Light/Dark button keeps working in between.
  let vsTheme = null;
  function followTheme() {
    const light = document.body.classList.contains('vscode-light')
      || document.body.classList.contains('vscode-high-contrast-light');
    const theme = light ? 'light' : 'dark';
    if (theme === vsTheme) return;
    vsTheme = theme;
    // adLook: the shared page's own switch (Eclipse calls it when its theme changes).
    if (typeof adLook === 'function') adLook(!light);
    else document.body.classList.toggle('light', light);
  }
  new MutationObserver(followTheme).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  followTheme();

  // The program start (observe/launchSteps.ts): rows with the page's own clock while a row is running.
  const box = document.createElement('div');
  box.id = 'vslaunch';
  box.hidden = true;
  document.body.insertBefore(box, document.body.firstChild);
  let launch = null;
  const ICON = { running: '●', done: '✓', failed: '✕', info: '·' };
  function seconds(ms) {
    const s = Math.max(0, Math.round(ms / 1000));
    return s < 60 ? s + ' s' : Math.floor(s / 60) + ' min ' + (s % 60) + ' s';
  }
  function esc(t) {
    return String(t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; });
  }
  function drawLaunch() {
    if (!launch || !launch.rows || launch.rows.length === 0) { box.hidden = true; return; }
    const now = Date.now();
    let html = '<div class="hd">Starting in VS Code: ' + esc(launch.name) + '</div>';
    launch.rows.forEach(function (r) {
      const time = r.state === 'running' ? 'for ' + seconds(now - r.at) : r.until && r.until > r.at ? seconds(r.until - r.at) : '';
      html += '<div class="row ' + esc(r.state) + '"><span class="ic">' + (ICON[r.state] || '') + '</span><span>' + esc(r.label)
        + '</span><span class="tm">' + esc(time) + '</span>' + (r.note ? '<span class="nt">' + esc(r.note) + '</span>' : '') + '</div>';
    });
    box.innerHTML = html;
    box.hidden = false;
  }
  setInterval(function () { if (launch && !launch.finished) drawLaunch(); }, 1000);

  window.addEventListener('message', function (event) {
    const message = event.data || {};
    try {
      if (message.type === 'update' && typeof adUpdate === 'function') adUpdate(message.model);
      else if (message.type === 'toast' && typeof adToast === 'function') adToast(message.text);
      else if (message.type === 'launch') { launch = message.launch || null; drawLaunch(); }
    } catch (e) {
      console.error('Agent Activity: ' + e);
    }
  });

  vscode.postMessage({ type: 'ready' });
})();
