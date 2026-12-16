/* Hub · módulo de aceite eletrônico das propostas.
   Acrescentado pelo servidor no fim da página da proposta. Usa a área de assinatura que já existe
   no documento (#signForm); se não houver, cria uma área padrão no fim da página.
   Escrito sem recursos muito novos de JavaScript, para funcionar em navegadores internos de aplicativos.
   CPF e assinatura não são guardados no aparelho (nada de localStorage/sessionStorage). */
(function () {
  'use strict';

  var API = '/florencio-hub/api/assinatura';
  var token = (function () { try { return new URLSearchParams(location.search).get('t') || ''; } catch (e) { return ''; } })();
  var ua = navigator.userAgent || '';
  var isIOS = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var isAndroid = /Android/i.test(ua);
  var inApp = /Instagram/.test(ua) ? 'Instagram' : /FBAN|FBAV|FB_IAB|FBIOS/.test(ua) ? 'Facebook' : /WhatsApp/i.test(ua) ? 'WhatsApp'
    : /musical_ly|BytedanceWebview|TikTok/i.test(ua) ? 'TikTok' : /LinkedInApp/.test(ua) ? 'LinkedIn' : /\bLine\//.test(ua) ? 'LINE' : '';

  var info = null;            // resposta de /status
  var strokes = [];           // traços: listas de pontos [x, y]
  var current = null, drawing = false, activePointer = null, pointerKind = null, busy = false;
  var idem = randomId();      // identifica este envio: repetir não duplica a assinatura

  function randomId() {
    var a = new Uint8Array(16);
    (window.crypto || window.msCrypto).getRandomValues(a);
    return Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
  }
  function $(id) { return document.getElementById(id); }
  function el(tag, attrs, children) {
    var e = document.createElement(tag);
    if (attrs) for (var k in attrs) {
      if (k === 'text') e.textContent = attrs[k];
      else if (k === 'className') e.className = attrs[k];
      else if (k.indexOf('on') === 0) e.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] !== null && attrs[k] !== undefined && attrs[k] !== false) e.setAttribute(k, attrs[k] === true ? '' : attrs[k]);
    }
    (children || []).forEach(function (c) { if (c) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return e;
  }

  function supported() {
    try {
      var c = document.createElement('canvas');
      return !!(c.getContext && c.getContext('2d') && c.toDataURL && window.fetch && window.Promise && window.JSON &&
        (window.crypto || window.msCrypto) && (window.PointerEvent || 'ontouchstart' in window || 'onmousedown' in window));
    } catch (e) { return false; }
  }

  // ---------- Localiza (ou cria) a área de assinatura ----------
  var form = $('signForm');
  var standard = false;
  if (form) {
    // Troca o formulário por uma cópia: remove os comportamentos do modo de prévia que vieram no arquivo.
    var copy = form.cloneNode(true);
    form.parentNode.replaceChild(copy, form);
    form = copy;
  } else {
    standard = true;
    form = buildStandardSection();
  }
  form.setAttribute('autocomplete', 'off');
  form.setAttribute('novalidate', '');

  var cpf = $('cpfSign'), canvas = $('signaturePad'), agree = $('agreeSign'), btn = $('submitSign');
  var result = $('signResult'), notice = $('signNotice'), shell = $('padShell');
  var expand = $('expandSign'), finish = $('finishSign'), clearBtn = $('clearSign');
  var ctx = canvas.getContext('2d');
  var padLabel = form.querySelector('label[for="signaturePad"]');
  var agreeLabel = agree && agree.closest ? agree.closest('label') : agree.parentNode;
  var codeBox = null, codeInput = null, codeBtn = null;

  var approvalNote = document.querySelector('.approval-note');
  if (approvalNote) approvalNote.textContent = 'Depois de assinar, você pode falar com a agência pelo WhatsApp.';

  function setNotice(text) { if (notice) notice.textContent = text; }
  function setResult(text, kind) {
    result.textContent = text || '';
    result.className = kind ? 'fh-msg fh-msg-' + kind : '';
  }
  function setEnabled(on) {
    [cpf, agree, btn, clearBtn, expand].forEach(function (x) { if (x) x.disabled = !on; });
    if (codeInput) codeInput.disabled = !on;
    if (codeBtn) codeBtn.disabled = !on;
    canvas.setAttribute('aria-disabled', on ? 'false' : 'true');
    form.classList.toggle('fh-locked', !on);
  }

  // ---------- Desenho da assinatura ----------
  // Os traços ficam num espaço livre ("mundo", em pixels da área no primeiro traço). Quando a área muda de
  // tamanho (ampliar, girar a tela), o desenho é reenquadrado sem distorcer, e dá para continuar em qualquer ponto.
  var view = { s: 1, tx: 0, ty: 0 }, refWidth = null, lastSize = '';

  function bounds(list) {
    var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    list.forEach(function (st) { st.forEach(function (p) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }); });
    return { x0: x0, y0: y0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0) };
  }

  function fitView() {
    var r = canvas.getBoundingClientRect();
    if (r.width < 2 || r.height < 2 || drawing) return;
    var size = Math.round(r.width) + 'x' + Math.round(r.height);
    if (size === lastSize) return;
    lastSize = size;
    if (!strokes.length) { view = { s: 1, tx: 0, ty: 0 }; refWidth = r.width; return; }
    var b = bounds(strokes);
    var s = Math.min(r.width / (refWidth || r.width), (r.width * 0.9) / b.w, (r.height * 0.85) / b.h);
    view = { s: s, tx: (r.width - b.w * s) / 2 - b.x0 * s, ty: (r.height - b.h * s) / 2 - b.y0 * s };
  }

  function redraw() {
    var r = canvas.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return;
    fitView();
    var d = Math.min(window.devicePixelRatio || 1, 3);
    var W = Math.round(r.width * d), H = Math.round(r.height * d);
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);
    paint(ctx, strokes, view.s * d, view.tx * d, view.ty * d, 2.6 * d);
  }

  // Desenha os traços com escala `k` e deslocamento (ox, oy).
  function paint(c, list, k, ox, oy, lw) {
    c.strokeStyle = '#123D36'; c.fillStyle = '#123D36'; c.lineWidth = lw; c.lineCap = 'round'; c.lineJoin = 'round';
    list.forEach(function (st) {
      if (!st.length) return;
      c.beginPath();
      if (st.length === 1) { c.arc(ox + st[0][0] * k, oy + st[0][1] * k, lw / 2, 0, Math.PI * 2); c.fill(); return; }
      c.moveTo(ox + st[0][0] * k, oy + st[0][1] * k);
      for (var i = 1; i < st.length; i++) c.lineTo(ox + st[i][0] * k, oy + st[i][1] * k);
      c.stroke();
    });
  }

  function point(e) {
    var r = canvas.getBoundingClientRect();
    var x = Math.max(0, Math.min(r.width, e.clientX - r.left)), y = Math.max(0, Math.min(r.height, e.clientY - r.top));
    return [Math.round(((x - view.tx) / view.s) * 10) / 10, Math.round(((y - view.ty) / view.s) * 10) / 10];
  }
  function canDraw() { return !busy && !btn.disabled && form.getAttribute('data-signed') !== 'true'; }
  function begin(e, kind) {
    if (!canDraw() || drawing) return false;
    if (!strokes.length) { lastSize = ''; fitView(); }
    drawing = true; pointerKind = pointerKind || kind;
    current = [point(e)]; strokes.push(current);
    setResult('');
    redraw();
    return true;
  }
  function move(e) { if (drawing && current) { current.push(point(e)); redraw(); } }
  function stop() { drawing = false; activePointer = null; current = null; }

  // Recorte final da assinatura: traços normalizados (0–1) numa caixa justa, com a proporção real do desenho.
  function exportSignature() {
    var b = bounds(strokes);
    var pad = Math.max(b.w, b.h) * 0.06 + 4;
    var w = b.w + pad * 2, h = b.h + pad * 2, x0 = b.x0 - pad, y0 = b.y0 - pad;
    if (w / h > 8) { var nh = w / 8; y0 -= (nh - h) / 2; h = nh; }
    if (w / h < 0.5) { var nw = h * 0.5; x0 -= (nw - w) / 2; w = nw; }
    var norm = strokes.map(function (st) { return st.map(function (p) { return [Math.round(((p[0] - x0) / w) * 10000) / 10000, Math.round(((p[1] - y0) / h) * 10000) / 10000]; }); });
    var PW = 1200, PH = Math.round(PW * h / w);
    if (PH > 1200) { PH = 1200; PW = Math.round(PH * w / h); }
    var c = document.createElement('canvas');
    c.width = PW; c.height = PH;
    var k = PW / w;
    paint(c.getContext('2d'), strokes, k, -x0 * k, -y0 * k, Math.max(3, 2.6 * k));
    return { png: c.toDataURL('image/png'), aspect: Math.round((w / h) * 1000) / 1000, strokes: norm };
  }
  function inkPoints() { return strokes.reduce(function (a, s) { return a + s.length; }, 0); }

  if (window.PointerEvent) {
    canvas.addEventListener('pointerdown', function (e) {
      if (e.button > 0) return;
      e.preventDefault();
      if (!begin(e, e.pointerType)) return;
      activePointer = e.pointerId;
      try { canvas.setPointerCapture(e.pointerId); } catch (x) { /* */ }
    }, { passive: false });
    canvas.addEventListener('pointermove', function (e) {
      if (e.pointerId !== activePointer) return;
      e.preventDefault();
      var list = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
      if (list && list.length) list.forEach(move); else move(e);
    }, { passive: false });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (n) {
      canvas.addEventListener(n, function (e) { if (e.pointerId === activePointer) stop(); });
    });
  } else {
    canvas.addEventListener('touchstart', function (e) {
      e.preventDefault();
      if (!drawing && e.touches.length === 1 && begin(e.touches[0], 'touch')) activePointer = e.touches[0].identifier;
    }, { passive: false });
    canvas.addEventListener('touchmove', function (e) {
      e.preventDefault();
      for (var i = 0; i < e.touches.length; i++) if (e.touches[i].identifier === activePointer) move(e.touches[i]);
    }, { passive: false });
    canvas.addEventListener('touchend', stop);
    canvas.addEventListener('touchcancel', stop);
    canvas.addEventListener('mousedown', function (e) { e.preventDefault(); begin(e, 'mouse'); });
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', stop);
  }
  // Impede que o toque na área role a página (iOS antigo).
  canvas.addEventListener('touchmove', function (e) { if (drawing) e.preventDefault(); }, { passive: false });

  function clearPad() {
    if (form.getAttribute('data-signed') === 'true' || busy) return;
    stop(); strokes = []; pointerKind = null; lastSize = ''; redraw(); setResult('');
  }
  if (clearBtn) clearBtn.addEventListener('click', clearPad);

  // Tela cheia para assinar (útil no celular).
  var prevOverflow = '', prevHtmlOverflow = '';
  function setExpanded(on) {
    if (!shell) return;
    stop();
    if (on) { prevOverflow = document.body.style.overflow; prevHtmlOverflow = document.documentElement.style.overflow; }
    shell.classList.toggle('expanded', on);
    document.body.style.overflow = on ? 'hidden' : prevOverflow;
    document.documentElement.style.overflow = on ? 'hidden' : prevHtmlOverflow;
    if (expand) { expand.hidden = on; expand.setAttribute('aria-expanded', String(on)); }
    if (finish) finish.hidden = !on;
    var clearInShell = shell.querySelector('.fh-clear-expanded');
    if (on && !clearInShell && finish) {
      clearInShell = el('button', { type: 'button', className: 'fh-clear-expanded', onclick: clearPad, text: 'Limpar' });
      finish.parentNode.insertBefore(clearInShell, finish);
    }
    if (clearInShell) clearInShell.hidden = !on;
    requestAnimationFrame(redraw);
    setTimeout(redraw, 300);
    if (on && finish) finish.focus(); else if (expand) expand.focus();
  }
  if (expand) expand.addEventListener('click', function () { setExpanded(true); });
  if (finish) finish.addEventListener('click', function () { setExpanded(false); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && shell && shell.classList.contains('expanded')) setExpanded(false); });
  window.addEventListener('resize', function () { requestAnimationFrame(redraw); });
  window.addEventListener('orientationchange', function () { stop(); setTimeout(redraw, 300); });
  if (window.ResizeObserver) new ResizeObserver(function () { redraw(); }).observe(canvas);
  requestAnimationFrame(redraw);

  // ---------- CPF ----------
  cpf.setAttribute('autocomplete', 'off');
  cpf.setAttribute('inputmode', 'numeric');
  cpf.addEventListener('input', function () {
    var v = cpf.value.replace(/\D/g, '').slice(0, 11);
    cpf.value = v.replace(/^(\d{3})(\d)/, '$1.$2').replace(/^(\d{3}\.\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2');
  });
  function validCPF(v) {
    if (v.length !== 11 || /^(\d)\1+$/.test(v)) return false;
    for (var k = 9; k < 11; k++) {
      var sum = 0;
      for (var j = 0; j < k; j++) sum += Number(v[j]) * (k + 1 - j);
      if (((sum * 10) % 11) % 10 !== Number(v[k])) return false;
    }
    return true;
  }

  // ---------- Avisos: navegador interno e privacidade ----------
  function openInBrowserButton() {
    var url = location.href;
    if (isAndroid) {
      var intent = 'intent://' + location.host + location.pathname + location.search + '#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=' + encodeURIComponent(url) + ';end';
      return el('a', { className: 'fh-btn-light', href: intent, text: 'Abrir no Chrome' });
    }
    if (isIOS) return el('a', { className: 'fh-btn-light', href: 'x-safari-' + url, text: 'Abrir no Safari' });
    return null;
  }
  function copyLinkButton() {
    return el('button', {
      type: 'button', className: 'fh-btn-light', text: 'Copiar link',
      onclick: function (e) {
        var b = e.currentTarget;
        var done = function () { b.textContent = 'Link copiado'; };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(location.href).then(done, fallback); else fallback();
        function fallback() {
          var ta = el('textarea', { style: 'position:fixed;opacity:0' }); ta.value = location.href; document.body.appendChild(ta);
          ta.select(); try { document.execCommand('copy'); done(); } catch (x) { /* */ } ta.remove();
        }
      },
    });
  }
  function inAppBanner(blocking) {
    var how = isIOS ? 'toque em “•••” ou no ícone de compartilhar e escolha “Abrir no navegador” (Safari).'
      : 'toque em “⋮” no canto da tela e escolha “Abrir no navegador” (Chrome).';
    var text = blocking
      ? 'Este aplicativo não permite assinar aqui. Para assinar, abra o link no navegador do aparelho: ' + how
      : 'Você está no navegador do ' + inApp + '. Se tiver dificuldade para assinar, abra no navegador do aparelho: ' + how;
    return el('div', { className: 'fh-inapp' + (blocking ? ' fh-inapp-block' : ''), role: 'note' }, [
      el('p', { text: text }),
      el('div', { className: 'fh-row' }, [openInBrowserButton(), copyLinkButton()]),
    ]);
  }

  function modal(title, bodyNodes) {
    var prev = document.activeElement;
    var close = function () { wrap.remove(); document.removeEventListener('keydown', onKey); if (prev && prev.focus) prev.focus(); };
    var onKey = function (e) { if (e.key === 'Escape') close(); };
    var closeBtn = el('button', { type: 'button', className: 'fh-btn', onclick: function () { close(); }, text: 'Fechar' });
    var wrap = el('div', { className: 'fh-overlay', role: 'dialog', 'aria-modal': 'true', 'aria-label': title, onclick: function (e) { if (e.target === wrap) close(); } }, [
      el('div', { className: 'fh-modal' }, [el('h3', { text: title })].concat(bodyNodes).concat([el('div', { className: 'fh-row fh-end' }, [closeBtn])])),
    ]);
    document.body.appendChild(wrap);
    document.addEventListener('keydown', onKey);
    closeBtn.focus();
    return close;
  }

  function addPrivacyLink() {
    var anchor = form.querySelector('.signPrivacy') || agreeLabel;
    var link = el('button', {
      type: 'button', className: 'fh-link', text: 'Aviso de privacidade',
      onclick: function () { modal('Aviso de privacidade', (info.privacy || []).map(function (t) { return el('p', { text: t }); })); },
    });
    var wrapP = el('p', { className: 'fh-privacy' }, [link]);
    anchor.parentNode.insertBefore(wrapP, anchor.nextSibling);
  }

  // ---------- Código de verificação (quando exigido) ----------
  function addCodeBox() {
    codeBtn = el('button', { type: 'button', className: 'fh-btn-light', text: 'Enviar código para ' + (info.code_sent_to || 'o e-mail cadastrado') });
    codeInput = el('input', { id: 'fhCode', type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: '6', placeholder: '000000', 'aria-describedby': 'fhCodeHelp' });
    var help = el('p', { id: 'fhCodeHelp', className: 'signHint', text: 'Por segurança, enviamos um código de 6 dígitos para o e-mail cadastrado do responsável.' });
    codeBox = el('div', { className: 'fh-code' }, [
      el('label', { for: 'fhCode', text: 'Código de verificação' }), help,
      el('div', { className: 'fh-row' }, [codeInput, codeBtn]),
    ]);
    btn.parentNode.insertBefore(codeBox, btn);
    codeInput.addEventListener('input', function () { codeInput.value = codeInput.value.replace(/\D/g, '').slice(0, 6); });
    codeBtn.addEventListener('click', function () {
      codeBtn.disabled = true;
      setResult('Enviando código…');
      post('/codigo', { t: token }).then(function (r) {
        setResult('Código enviado para ' + r.data.sent_to + '. Confira também o spam.', 'ok');
        codeInput.focus();
        setTimeout(function () { codeBtn.disabled = false; codeBtn.textContent = 'Reenviar código'; }, 60000);
      }, function (err) {
        setResult(err.message, 'erro');
        codeBtn.disabled = false;
      });
    });
  }

  // ---------- Comunicação com o servidor ----------
  function request(method, path, payload) {
    return fetch(API + path, {
      method: method, credentials: 'same-origin', cache: 'no-store',
      headers: payload ? { 'content-type': 'application/json', 'x-fh': '1' } : { 'x-fh': '1' },
      body: payload ? JSON.stringify(payload) : undefined,
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok) { var e = new Error(data.error || 'Não foi possível concluir agora.'); e.status = res.status; e.data = data; throw e; }
        return { status: res.status, data: data };
      });
    });
  }
  function post(path, payload) { return request('POST', path, payload); }
  function loadStatus() { return request('GET', '/status?t=' + encodeURIComponent(token)).then(function (r) { return r.data; }); }

  function deviceInfo() {
    var o = (screen.orientation && screen.orientation.type) || (typeof window.orientation === 'number' ? 'angulo ' + window.orientation : '');
    var uad = navigator.userAgentData;
    var tz = '';
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { /* */ }
    return {
      platform: (uad && uad.platform) || navigator.platform || '',
      brands: uad && uad.brands ? uad.brands.map(function (b) { return b.brand + ' ' + b.version; }).join(', ') : '',
      mobile: uad ? String(!!uad.mobile) : String(/Mobi|Android|iPhone|iPad/.test(ua)),
      language: navigator.language || '', languages: (navigator.languages || []).join(', '),
      timezone: tz, tzOffset: -new Date().getTimezoneOffset(),
      screen: screen.width + 'x' + screen.height, viewport: window.innerWidth + 'x' + window.innerHeight,
      dpr: window.devicePixelRatio || 1, orientation: o, touchPoints: navigator.maxTouchPoints || 0,
      inApp: inApp || 'nenhum', clientTime: new Date().toISOString(),
    };
  }

  // ---------- Estados da tela ----------
  // Nome da agência vem do servidor (info.agencia); "a agência" enquanto não chega.
  function ag(prep, short) {
    var a = (info && info.agencia) || { nome: 'agência', curto: 'agência', genero: 'a' };
    var o = a.genero === 'o';
    var p = { da: o ? 'do' : 'da', a: o ? 'ao' : 'à', com: o ? 'com o' : 'com a', pela: o ? 'pelo' : 'pela' }[prep];
    return p + ' ' + (short ? a.curto : a.nome);
  }
  function stateText(k) {
    return {
      sem_link: 'Para assinar, use o link individual enviado ' + ag('pela') + '.',
      invalido: 'Este link não é válido. Confira se ele foi copiado por inteiro ou peça um novo link ' + ag('a') + '.',
      expirado: 'Este link expirou. Peça um novo link ' + ag('a') + '.',
      revogado: 'Este link foi cancelado. Peça um novo link ' + ag('a') + '.',
      substituido: 'A proposta foi atualizada. Peça o novo link ' + ag('a') + '.',
      recusada: 'Esta proposta foi encerrada. Fale ' + ag('com') + '.',
      vencida: 'O prazo de validade desta proposta terminou. Fale ' + ag('com') + '.',
      proposta_assinada: 'Esta proposta já foi aprovada.',
      acesso_expirado: 'Esta proposta já foi assinada. O prazo para baixar a cópia por este link terminou; peça uma cópia ' + ag('a') + '.',
    }[k];
  }

  function applyStatus(s) {
    info = s;
    if (approvalNote) approvalNote.textContent = s.whatsapp ? 'Depois de assinar, você pode falar ' + ag('com', true) + ' pelo WhatsApp.' : '';
    if (s.state === 'pendente') {
      if (padLabel && s.signer_name) padLabel.textContent = 'Assinatura — ' + s.signer_name;
      if (agreeLabel) {
        Array.prototype.slice.call(agreeLabel.childNodes).forEach(function (n) { if (n !== agree) agreeLabel.removeChild(n); });
        agreeLabel.appendChild(el('span', { text: ' ' + s.agreement_text }));
      }
      if (!form.querySelector('.fh-privacy')) addPrivacyLink();
      if (s.require_code && !codeBox) addCodeBox();
      setNotice('Assine abaixo para formalizar seu aceite de ' + s.amount_label + '. Link válido até ' + s.expires_at_label + '.');
      btn.textContent = 'Assinar e aprovar proposta';
      setEnabled(true);
      if (inApp && !form.querySelector('.fh-inapp')) form.insertBefore(inAppBanner(false), form.firstChild);
      return;
    }
    setEnabled(false);
    if (s.state === 'assinado' && s.signed) { showDone(s.signed, false); return; }
    setNotice(stateText(s.state) || 'Esta proposta não está disponível para assinatura.');
    btn.textContent = 'Assinatura indisponível';
  }

  function docLink(kind, label) {
    return el('a', { className: 'fh-btn-light', href: API + '/documento?t=' + encodeURIComponent(token) + '&tipo=' + kind, text: label, rel: 'noopener' });
  }
  function whatsappButton() {
    if (!info || !info.whatsapp) return null;
    return el('a', { className: 'fh-btn fh-wa', href: info.whatsapp, target: '_blank', rel: 'noopener noreferrer', text: 'Falar ' + ag('com', true) + ' no WhatsApp' });
  }

  // Resumo permanente no lugar do formulário + tela de sucesso (logo depois de assinar).
  function showDone(signed, celebrate) {
    form.setAttribute('data-signed', 'true');
    setExpanded(false);
    var title = (info && info.success_title) || 'Proposta aprovada com sucesso!';
    var message = (info && info.success_message) || 'Obrigado pela confiança.';
    var summary = el('div', { className: 'fh-done', role: 'status' }, [
      el('div', { className: 'fh-check', 'aria-hidden': 'true', text: '✓' }),
      el('h3', { text: title }),
      el('p', { text: message }),
      el('p', { className: 'fh-meta', text: 'Protocolo ' + signed.protocol + ' · ' + signed.signed_at_label + ' (horário de Brasília)' }),
      el('div', { className: 'fh-row' }, [whatsappButton()]),
      el('div', { className: 'fh-row' }, [docLink('termo', 'Baixar cópia assinada (PDF)'), docLink('proposta', 'Proposta aprovada (PDF)'), docLink('certificado', 'Certificado de evidências')]),
    ]);
    while (form.firstChild) form.removeChild(form.firstChild);
    form.appendChild(summary);
    setNotice('Aceite registrado. Protocolo ' + signed.protocol + '.');
    if (!celebrate) return;
    var overlay = el('div', { className: 'fh-overlay fh-success', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'fhSuccessTitle' }, [
      el('div', { className: 'fh-modal' }, [
        el('div', { className: 'fh-check', 'aria-hidden': 'true', text: '✓' }),
        el('h2', { id: 'fhSuccessTitle', text: title }),
        el('p', { text: message }),
        el('p', { className: 'fh-meta', text: 'Protocolo ' + signed.protocol + ' · ' + signed.signed_at_label + ' (horário de Brasília)' }),
        whatsappButton(),
        docLink('termo', 'Baixar cópia assinada (PDF)'),
        el('button', { type: 'button', className: 'fh-link', text: 'Voltar à proposta', onclick: function () { overlay.remove(); } }),
      ]),
    ]);
    document.body.appendChild(overlay);
    var t = overlay.querySelector('h2'); if (t) { t.setAttribute('tabindex', '-1'); t.focus(); }
  }

  // ---------- Envio ----------
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (busy || !info || info.state !== 'pendente') return;
    var digits = cpf.value.replace(/\D/g, '');
    if (!validCPF(digits)) { setResult('CPF inválido. Confira os números.', 'erro'); cpf.focus(); return; }
    if (inkPoints() < 8) { setResult('Desenhe sua assinatura na área indicada.', 'erro'); return; }
    if (!agree.checked) { setResult('Marque a caixa de concordância para continuar.', 'erro'); agree.focus(); return; }
    if (info.require_code && (!codeInput || codeInput.value.length !== 6)) { setResult('Informe o código de 6 dígitos enviado por e-mail.', 'erro'); if (codeInput) codeInput.focus(); return; }

    var sig = exportSignature();
    var payload = {
      t: token, cpf: digits, signature: sig.png, accepted: true, idem: idem,
      strokes: { aspect: sig.aspect, strokes: sig.strokes, pointer: pointerKind },
      version_id: info.version && info.version.id, document_sha256: info.version && info.version.sha256,
      code: codeInput ? codeInput.value : undefined, device: deviceInfo(),
    };
    busy = true;
    setEnabled(false);
    btn.textContent = 'Registrando aceite…';
    setResult('Registrando seu aceite com segurança. Não feche esta página.');
    post('/assinar', payload).then(function (r) {
      busy = false;
      if (!r.data || r.data.accepted !== true || !r.data.protocol) throw new Error('Resposta inesperada do servidor.');
      cpf.value = ''; strokes = [];
      showDone(r.data, true);
    }).catch(function (err) {
      if (err.status) { // o servidor respondeu: nada foi gravado (ou já estava assinado)
        busy = false;
        if (err.data && err.data.state && err.data.state !== 'pendente') {
          return loadStatus().then(function (s) {
            applyStatus(s);
            if (s.state === 'pendente') { setResult(err.message, 'erro'); }
            else if (s.state !== 'assinado') setResult(err.message, 'erro');
          });
        }
        setEnabled(true);
        btn.textContent = 'Assinar e aprovar proposta';
        setResult(err.message, 'erro');
        return;
      }
      // Sem resposta (conexão caiu): confere no servidor se o aceite foi gravado antes de dizer qualquer coisa.
      setResult('Conferindo o registro no servidor…');
      confirmAfterNetworkError(0);
    });
  });

  function confirmAfterNetworkError(attempt) {
    loadStatus().then(function (s) {
      busy = false;
      if (s.state === 'assinado' && s.signed) { info = s; cpf.value = ''; strokes = []; showDone(s.signed, true); return; }
      applyStatus(s);
      setResult('Não foi possível confirmar o registro: o aceite NÃO foi gravado. Verifique a internet e toque em “Assinar” novamente.', 'erro');
    }, function () {
      if (attempt < 4) { setTimeout(function () { confirmAfterNetworkError(attempt + 1); }, 1500 * (attempt + 1)); return; }
      busy = false;
      setEnabled(true);
      btn.textContent = 'Assinar e aprovar proposta';
      setResult('Sem conexão com o servidor. Verifique a internet e toque em “Assinar” novamente. Se o aceite já tiver sido gravado, a página vai mostrar o protocolo.', 'erro');
    });
  }

  // ---------- Área padrão (para propostas sem área de assinatura no arquivo) ----------
  function buildStandardSection() {
    var sec = el('section', { id: 'aceite', className: 'fh-std' }, [
      el('div', {}, [
        el('div', { className: 'fh-eyebrow', text: 'Aceite eletrônico' }),
        el('h2', { text: 'Assinatura da proposta' }),
        el('p', { id: 'signNotice', role: 'status', text: 'Carregando…' }),
      ]),
      el('form', { id: 'signForm' }, [
        el('label', { for: 'cpfSign', text: 'CPF do responsável' }),
        el('input', { id: 'cpfSign', type: 'text', inputmode: 'numeric', maxlength: '14', placeholder: '000.000.000-00' }),
        el('label', { for: 'signaturePad', text: 'Assinatura' }),
        el('p', { className: 'signHint', text: 'Assine com o dedo, caneta digital ou mouse. Você também pode ampliar a área de assinatura.' }),
        el('div', { id: 'padShell' }, [
          el('canvas', { id: 'signaturePad', 'aria-label': 'Área para desenhar a assinatura' }),
          el('div', { className: 'padActions' }, [
            el('button', { id: 'expandSign', type: 'button', 'aria-expanded': 'false', text: 'Ampliar assinatura ↗' }),
            el('button', { id: 'finishSign', type: 'button', hidden: true, text: 'Concluir desenho' }),
          ]),
        ]),
        el('button', { id: 'clearSign', type: 'button', text: 'Limpar assinatura' }),
        el('label', { className: 'signCheck' }, [el('input', { id: 'agreeSign', type: 'checkbox' }), ' Li e concordo com esta proposta.']),
        el('p', { className: 'signPrivacy', text: 'O CPF, a assinatura, o IP público da conexão, a data e a hora e a versão da proposta serão registrados para comprovar o aceite.' }),
        el('button', { id: 'submitSign', type: 'submit', className: 'fh-btn', text: 'Assinar e aprovar proposta' }),
        el('p', { id: 'signResult', role: 'status', 'aria-live': 'polite' }),
      ]),
    ]);
    var footer = document.querySelector('body > footer');
    if (footer) footer.parentNode.insertBefore(sec, footer); else document.body.appendChild(sec);
    return sec.querySelector('form');
  }

  // ---------- Início ----------
  setEnabled(false);
  btn.textContent = 'Carregando…';
  if (!supported()) {
    setNotice('Este navegador não permite assinar.');
    form.insertBefore(inAppBanner(true), form.firstChild);
    btn.textContent = 'Abra no navegador para assinar';
    return;
  }
  if (!token) { applyStatus({ state: 'sem_link' }); return; }
  loadStatus().then(applyStatus, function () {
    setNotice('Não foi possível carregar a área de assinatura. Verifique a internet e recarregue a página.');
    btn.textContent = 'Recarregue a página';
  });
})();
