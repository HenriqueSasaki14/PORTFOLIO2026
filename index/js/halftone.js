/**
 * Palavras em retícula: o footer de todas as páginas e o "PORTFÓLIO" da foto
 * principal.
 *
 * A palavra é impressa em pontos que se afastam do ponteiro como molas e
 * esquentam de cor quando saem do lugar. Porte em JavaScript puro do
 * componente React "Halftone Wordmark Footer".
 *
 *   footer  <footer class="hwf-root" data-wordmark="..."> com um <canvas>.
 *           Versão forte: fundo próprio, granulado e onda no clique.
 *   foto    o <span> de .hpx-word na home. Versão sutil: pontos translúcidos,
 *           empurrão fraco, sem clique e sem granulado.
 *
 * Sem este script, o texto e os links continuam na página normalmente.
 *
 * router.js troca <main> e <footer> a cada navegação, por isso o
 * MutationObserver no fim: desmonta o que saiu e monta o que entrou.
 */
(function () {
  'use strict';

  var FONT_FAMILY = '"Space Grotesk", "Helvetica Neue", Arial, system-ui, sans-serif';
  var FONT_WEIGHT = 700;

  function font(size) { return FONT_WEIGHT + ' ' + size + 'px ' + FONT_FAMILY; }

  function hexToRgb(hex, fallback) {
    var m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec((hex || '').trim());
    if (!m) return fallback;
    var h = m[1].length === 3 ? m[1].replace(/./g, '$&$&') : m[1];
    return [0, 2, 4].map(function (i) { return parseInt(h.slice(i, i + 2), 16); });
  }

  // ── Motor ────────────────────────────────────────────────────────────────
  // cfg: canvas, target (recebe o ponteiro), observe (elementos cujo tamanho
  // importa), word, size() → {w, h}, paint(ctx, w, h) → altura das maiúsculas,
  // style() → cores, e os números do efeito (gap, ponto, alcance, força...).
  function mount(cfg) {
    var canvas = cfg.canvas;
    var ctx = canvas.getContext('2d');
    if (!ctx) return function () {};

    var reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    var w = 0, h = 0, dpr = 1;
    var px = -1e5, py = -1e5;
    var raf = 0;
    var visible = true;
    var alive = true;
    var ring = { x: 0, y: 0, t: -1 };
    var dots = new Float32Array(0);   // x, y, vx, vy, hx, hy, r por ponto
    var count = 0;
    var grain = null;                 // CanvasPattern
    var look = null;

    function makeGrain() {
      var tile = document.createElement('canvas');
      tile.width = tile.height = 256;
      var g = tile.getContext('2d');
      if (!g) return null;
      var data = g.createImageData(256, 256);
      for (var i = 0; i < data.data.length; i += 4) {
        var v = Math.random() * 255;
        data.data[i] = data.data[i + 1] = data.data[i + 2] = v;
        data.data[i + 3] = Math.random() < 0.5 ? 0 : 255;
      }
      g.putImageData(data, 0, 0);
      return ctx.createPattern(tile, 'repeat');
    }

    function layout() {
      look = cfg.style();
      var box = cfg.size();
      w = Math.max(1, Math.round(box.w));
      h = Math.max(1, Math.round(box.h));
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);

      // A palavra é desenhada uma vez numa máscara 1x e amostrada em células.
      var mask = document.createElement('canvas');
      mask.width = w;
      mask.height = h;
      var m = mask.getContext('2d', { willReadFrequently: true });
      if (!m) return;
      m.fillStyle = '#000';
      m.textBaseline = 'alphabetic';
      var capH = cfg.paint(m, w, h);
      var img = m.getImageData(0, 0, w, h).data;

      // Letras pequenas pedem retícula mais fina para continuar legíveis.
      var gap = Math.max(cfg.minGap, Math.min(cfg.maxGap, capH / cfg.dotsPerCap));
      var cols = Math.ceil(w / gap);
      var rows = Math.ceil(h / gap);
      var list = [];
      for (var gy = 0; gy < rows; gy++) {
        for (var gx = 0; gx < cols; gx++) {
          // Cobertura: média do alfa em 3×3 amostras da célula.
          var sum = 0;
          for (var sy = 0; sy < 3; sy++) {
            for (var sx = 0; sx < 3; sx++) {
              var x = Math.min(w - 1, Math.floor(gx * gap + ((sx + 0.5) * gap) / 3));
              var y = Math.min(h - 1, Math.floor(gy * gap + ((sy + 0.5) * gap) / 3));
              sum += img[(y * w + x) * 4 + 3];
            }
          }
          var cov = sum / (9 * 255);
          if (cov < 0.06) continue;
          var hx = gx * gap + gap / 2;
          var hy = gy * gap + gap / 2;
          // Raio proporcional à área coberta, para o tom ficar uniforme.
          list.push(hx, hy, 0, 0, hx, hy, Math.sqrt(Math.min(1, cov)) * gap * cfg.dotScale);
        }
      }
      dots = new Float32Array(list);
      count = list.length / 7;
      if (cfg.grain && !grain) grain = makeGrain();
    }

    // Desenha um quadro e devolve true se ainda há algo se mexendo.
    function draw(now) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (look.bg) {
        ctx.fillStyle = look.bg;
        ctx.fillRect(0, 0, w, h);
      } else {
        ctx.clearRect(0, 0, w, h);    // deixa a foto aparecer atrás
      }

      var still = reducedMotion.matches;
      var ringAge = ring.t < 0 ? 1e9 : now - ring.t;
      var ringR = ringAge * 0.9;
      var moving = false;
      var ink = look.ink, warm = look.warm;
      var rest = 'rgba(' + ink.join(',') + ',' + look.alpha + ')';

      for (var i = 0; i < count; i++) {
        var j = i * 7;
        var x = dots[j], y = dots[j + 1];
        var vx = dots[j + 2], vy = dots[j + 3];
        var hx = dots[j + 4], hy = dots[j + 5];

        if (!still) {
          // Onda do clique
          if (ringAge < 900) {
            var rx = hx - ring.x, ry = hy - ring.y;
            var rd = Math.sqrt(rx * rx + ry * ry) + 0.001;
            var band = 1 - Math.min(1, Math.abs(rd - ringR) / 26);
            if (band > 0) {
              var wave = band * 3.2 * (1 - ringAge / 900);
              vx += (rx / rd) * wave;
              vy += (ry / rd) * wave;
            }
          }
          // Empurrão do ponteiro
          var dx = x - px, dy = y - py;
          var d2 = dx * dx + dy * dy;
          if (d2 < cfg.reach * cfg.reach) {
            var d = Math.sqrt(d2) + 0.001;
            var f = (1 - d / cfg.reach) * cfg.force;
            vx += (dx / d) * f;
            vy += (dy / d) * f;
          }
          // Mola de volta para casa
          vx = (vx + (hx - x) * 0.05) * 0.84;
          vy = (vy + (hy - y) * 0.05) * 0.84;
          x += vx;
          y += vy;

          if (Math.abs(vx) + Math.abs(vy) > 0.02 ||
              Math.abs(x - hx) + Math.abs(y - hy) > 0.05) {
            moving = true;
          } else {
            x = hx; y = hy; vx = 0; vy = 0;
          }
          dots[j] = x; dots[j + 1] = y;
          dots[j + 2] = vx; dots[j + 3] = vy;
        }

        var heat = Math.min(1, Math.hypot(x - hx, y - hy) / look.heatSpan);
        if (heat > 0.02) {
          var t = heat * look.warmMix;
          ctx.fillStyle = 'rgba(' +
            Math.round(ink[0] + (warm[0] - ink[0]) * t) + ',' +
            Math.round(ink[1] + (warm[1] - ink[1]) * t) + ',' +
            Math.round(ink[2] + (warm[2] - ink[2]) * t) + ',' +
            (look.alpha + (look.hotAlpha - look.alpha) * heat).toFixed(3) + ')';
        } else {
          ctx.fillStyle = rest;
        }
        ctx.beginPath();
        ctx.arc(x, y, dots[j + 6], 0, 6.2832);
        ctx.fill();
      }

      if (grain) {
        ctx.globalAlpha = cfg.grain * 0.09;
        ctx.globalCompositeOperation = 'overlay';
        ctx.fillStyle = grain;
        ctx.fillRect(0, 0, w, h);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
      }
      return moving || ringAge < 900 || px > -1e4;
    }

    // O loop dorme quando tudo voltou ao lugar e ninguém está empurrando.
    function loop(now) {
      raf = 0;
      if (visible && draw(now)) raf = requestAnimationFrame(loop);
    }
    function wake() {
      if (alive && visible && !raf) raf = requestAnimationFrame(loop);
    }
    function refresh() {
      if (!alive) return;
      layout();
      wake();
    }

    // ── Ponteiro ───────────────────────────────────────────────────────────
    function toLocal(e) {
      var b = canvas.getBoundingClientRect();
      return { x: e.clientX - b.left, y: e.clientY - b.top };
    }
    function onMove(e) {
      var p = toLocal(e);
      px = p.x;
      py = p.y;
      wake();
    }
    function onLeave() {
      px = py = -1e5;
      wake();
    }
    function onDown(e) {
      if (reducedMotion.matches || e.target.closest('a, button')) return;
      var p = toLocal(e);
      ring = { x: p.x, y: p.y, t: performance.now() };
      wake();
    }
    var target = cfg.target;
    target.addEventListener('pointermove', onMove);
    target.addEventListener('pointerleave', onLeave);
    target.addEventListener('pointercancel', onLeave);
    if (cfg.click) target.addEventListener('pointerdown', onDown);

    // ── Pausa fora da tela ─────────────────────────────────────────────────
    function setVisible(on) {
      visible = on;
      if (on) {
        wake();
      } else if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
    }
    function onSkip(e) { setVisible(!e.skipped); }

    var io = null;
    if (getComputedStyle(target).contentVisibility === 'auto' &&
        'oncontentvisibilityautostatechange' in target) {
      target.addEventListener('contentvisibilityautostatechange', onSkip);
    } else if (typeof IntersectionObserver !== 'undefined') {
      io = new IntersectionObserver(function (entries) {
        setVisible(entries[entries.length - 1].isIntersecting);
      }, { rootMargin: '200px' });
      io.observe(target);
    }

    var ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(refresh) : null;
    if (ro) cfg.observe.forEach(function (el) { ro.observe(el); });

    refresh();
    // Se a fonte chegar depois, redesenha a palavra com a fonte certa.
    if (document.fonts) {
      document.fonts.load(font(100), cfg.word).then(refresh, function () {});
      document.fonts.ready.then(refresh);
    }

    return function destroy() {
      alive = false;
      cancelAnimationFrame(raf);
      if (ro) ro.disconnect();
      if (io) io.disconnect();
      target.removeEventListener('contentvisibilityautostatechange', onSkip);
      target.removeEventListener('pointermove', onMove);
      target.removeEventListener('pointerleave', onLeave);
      target.removeEventListener('pointercancel', onLeave);
      target.removeEventListener('pointerdown', onDown);
    };
  }

  // ── Footer ───────────────────────────────────────────────────────────────
  var CROP = 0.2;   // fração da altura das maiúsculas abaixo da borda

  function footerEffect(root) {
    var canvas = root.querySelector('canvas');
    if (!canvas) return null;
    var word = root.getAttribute('data-wordmark') || 'SASAKI';

    return mount({
      canvas: canvas,
      target: root,
      observe: [root],
      word: word,
      minGap: 3, maxGap: 6, dotsPerCap: 18, dotScale: 0.56,
      reach: 80, force: 2.6, click: true, grain: 0.5,

      style: function () {
        var css = getComputedStyle(root);
        return {
          bg: css.getPropertyValue('--hwf-bg').trim() || '#0c0c0b',
          ink: hexToRgb(css.getPropertyValue('--hwf-ink'), [233, 228, 218]),
          warm: hexToRgb(css.getPropertyValue('--hwf-warm'), [233, 118, 43]),
          alpha: 1, hotAlpha: 1, warmMix: 1, heatSpan: 28
        };
      },

      size: function () {
        var r = root.getBoundingClientRect();
        return { w: r.width, h: r.height };
      },

      paint: function (m, w, h) {
        // Medidas a 100px: largura total, topo (com acentos), base (cedilha)
        // e altura de uma maiúscula sem acento.
        m.font = font(100);
        var box = m.measureText(word);
        var capH = m.measureText('H').actualBoundingBoxAscent || 70;
        var ascent = box.actualBoundingBoxAscent || capH;
        var descent = box.actualBoundingBoxDescent || 0;
        var hasTail = descent > capH * 0.1;   // Ç: não cortar, senão vira C

        // Preenche a largura, mas nunca sobe por cima dos links. É o que
        // segura palavras curtas como IOT, que ficariam gigantes.
        var rule = root.querySelector('.hwf-rule');
        var top = rule ? rule.offsetTop + rule.offsetHeight + 12 : 0;
        var room = Math.max(40, h - top);
        var widthFit = box.width > 0 ? (w * 0.99 / box.width) * 100 : 100;
        var heightFit = room * 100 / (hasTail ? ascent + descent + 4
                                              : ascent - capH * CROP);
        var size = Math.min(widthFit, heightFit);
        var k = size / 100;

        m.font = font(size);
        var baseline = hasTail ? h - descent * k - 4 : h + capH * k * CROP;
        m.fillText(word, (w - m.measureText(word).width) / 2, baseline);
        return capH * k;
      }
    });
  }

  // ── Foto principal ───────────────────────────────────────────────────────
  // O <span> continua no lugar (define tamanho e posição); fica transparente
  // e o canvas é desenhado por cima dele, com folga para os pontos se mexerem.
  var PAD = 48;

  function heroEffect(hero) {
    var span = hero.querySelector('.hpx-word span');
    if (!span) return null;
    var word = span.textContent.trim().toUpperCase();

    var canvas = document.createElement('canvas');
    canvas.style.cssText = 'position:absolute;pointer-events:none;left:' +
                           -PAD + 'px;top:' + -PAD + 'px';
    span.appendChild(canvas);
    span.classList.add('is-halftone');

    var destroy = mount({
      canvas: canvas,
      target: hero,             // as camadas da foto não recebem o ponteiro
      observe: [span, hero],
      word: word,
      minGap: 3, maxGap: 5, dotsPerCap: 26, dotScale: 0.4,
      reach: 70, force: 0.9, click: false, grain: 0,

      style: function () {
        return {
          bg: null,
          ink: [242, 237, 232],
          warm: [233, 118, 43],
          alpha: 0.3, hotAlpha: 0.5, warmMix: 0.55, heatSpan: 20
        };
      },

      size: function () {
        var box = { w: span.offsetWidth + PAD * 2, h: span.offsetHeight + PAD * 2 };
        canvas.style.width = box.w + 'px';
        canvas.style.height = box.h + 'px';
        return box;
      },

      paint: function (m, w, h) {
        var css = getComputedStyle(span);
        var size = parseFloat(css.fontSize) || 100;
        m.font = font(size);
        // Mesmo espaçamento entre letras do CSS (onde o canvas permitir).
        if ('letterSpacing' in m) m.letterSpacing = (parseFloat(css.letterSpacing) || 0) + 'px';
        var capH = m.measureText('H').actualBoundingBoxAscent || size * 0.7;
        m.textAlign = 'center';
        m.fillText(word, w / 2, (h + capH) / 2);
        return capH;
      }
    });

    return function () {
      destroy();
      canvas.remove();
      span.classList.remove('is-halftone');
    };
  }

  // ── Voltar ao topo ───────────────────────────────────────────────────────
  // Delegado no document: vale para qualquer footer que o router coloque.
  document.addEventListener('click', function (e) {
    if (!e.target.closest('.hwf-up')) return;
    var still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (window.siteLenis) {
      window.siteLenis.scrollTo(0, { immediate: still });
    } else {
      window.scrollTo({ top: 0, behavior: still ? 'auto' : 'smooth' });
    }
  });

  // ── Ciclo de vida ────────────────────────────────────────────────────────
  var EFFECTS = [
    { selector: 'footer.hwf-root', create: footerEffect },
    { selector: '.hero-parallax',  create: heroEffect }
  ];

  function sync() {
    EFFECTS.forEach(function (fx) {
      var el = document.querySelector(fx.selector);
      if (fx.el === el) return;
      if (fx.destroy) fx.destroy();
      fx.el = el;
      fx.destroy = el ? fx.create(el) : null;
    });
  }

  sync();
  new MutationObserver(sync).observe(document.body, { childList: true });
})();
