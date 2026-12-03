/*!
 * WF Anim v1.17.0
 * Attribut-basierte GSAP-Animationen für Webflow
 *
 * Benötigt: gsap + ScrollTrigger
 * Optional: SplitText (split-*, text-fill), ScrambleTextPlugin (scramble), DrawSVGPlugin (draw-svg)
 *
 * Nutzung: data-anim="fade-up" an ein Element hängen, Hover: data-hover="img-zoom" an die Card.
 * API: WFAnim.init(scope) · WFAnim.destroy() · WFAnim.refresh() · WFAnim.register(name, fn)
 */
(() => {
  'use strict';
  if (window.WFAnim) return;

  /* ------------------------------------------------------------------ */
  /*  Konfiguration (überschreibbar über window.WFAnimConfig vor dem     */
  /*  Laden des Skripts)                                                  */
  /* ------------------------------------------------------------------ */
  const cfg = Object.assign(
    {
      duration: 0.9,
      ease: 'power3.out',
      start: 'top 85%',
      end: 'bottom 40%',
      distance: '2.5rem',
      stagger: 0.08,
      scale: 0.92,
      blur: 12,
      locale: 'de-DE',
      mobileBreakpoint: 768,
      autoInit: true,
      staticOnLoad: true, // Elemente im Startbildschirm ohne data-anim-intro nicht animieren
    },
    window.WFAnimConfig || {}
  );

  const html = document.documentElement;
  const warn = (...a) => console.warn('[WFAnim]', ...a);

  /* ------------------------------------------------------------------ */
  /*  Helfer                                                             */
  /* ------------------------------------------------------------------ */
  const num = (v, fb) => {
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : fb;
  };
  // data-anim-x="" oder ="true" → true, ="false" oder fehlend → false
  const bool = (v) => v !== undefined && v !== 'false';

  const toPx = (v) => {
    if (typeof v === 'number') return v;
    const n = parseFloat(v);
    if (!Number.isFinite(n)) return 0;
    const unit = String(v).trim().replace(/^-?[\d.]+/, '');
    switch (unit) {
      case 'rem':
      case 'em':
        return n * parseFloat(getComputedStyle(html).fontSize);
      case 'vh':
        return (n * window.innerHeight) / 100;
      case 'vw':
        return (n * window.innerWidth) / 100;
      default:
        return n;
    }
  };

  const opts = (el) => {
    const d = el.dataset;
    // data-anim-intro="load": sofort beim Laden abspielen, unabhängig von Position und Scrollen
    const load = d.animIntro === 'load';
    let scrub = false;
    if (!load && bool(d.animScrub)) scrub = d.animScrub === '' || d.animScrub === 'true' ? true : num(d.animScrub, true);
    return {
      delay: num(d.animDelay, 0),
      duration: num(d.animDuration, cfg.duration),
      ease: d.animEase || cfg.ease,
      start: d.animStart || cfg.start,
      end: d.animEnd || cfg.end,
      distance: toPx(d.animDistance || cfg.distance),
      stagger: num(d.animStagger, cfg.stagger),
      hasStagger: d.animStagger !== undefined,
      repeat: bool(d.animRepeat),
      scrub,
      load,
    };
  };

  // ScrollTrigger-Konfiguration für Reveal-Animationen
  // Ohne ScrollTrigger (undefined) startet die Animation sofort – so funktioniert data-anim-intro="load"
  const st = (el, o, extra) =>
    o.load ? undefined : Object.assign(
      o.scrub
        ? { trigger: el, start: o.start, end: o.end, scrub: o.scrub }
        : {
            trigger: el,
            start: o.start,
            toggleActions: o.repeat ? 'play none none reverse' : 'play none none none',
            once: !o.repeat,
          },
      extra || {}
    );

  const items = (el) => {
    const marked = el.querySelectorAll('[data-anim-item]');
    return marked.length ? Array.from(marked) : Array.from(el.children);
  };

  // Sichtbar machen, falls der Head Code das Element versteckt hat (data-anim-intro)
  const unhide = (el) => {
    if (el && getComputedStyle(el).opacity === '0') gsap.set(el, { opacity: 1 });
  };
  // Element und markierte Items sichtbar machen – für reduced motion, mobile aus, Fehler
  const show = (el) => {
    unhide(el);
    el.querySelectorAll('[data-anim-item]').forEach(unhide);
  };

  // CSS-Variablen (z. B. Webflow Variables) in Farben auflösen – GSAP kann var() nicht animieren
  const resolveColor = (c, el) => {
    const m = c && /^var\((--[^),\s]+)/.exec(String(c).trim());
    return m ? getComputedStyle(el || html).getPropertyValue(m[1]).trim() || c : c;
  };

  // Echter Text für Screenreader, animierter Text nur fürs Auge (counter, scramble)
  const SR_STYLE = 'position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0';
  const srSplit = (el) => {
    const raw = el.textContent;
    const sr = document.createElement('span');
    sr.setAttribute('style', SR_STYLE);
    sr.textContent = raw.trim();
    const vis = document.createElement('span');
    vis.setAttribute('aria-hidden', 'true');
    vis.textContent = raw;
    el.textContent = '';
    el.append(sr, vis);
    return { raw, vis, restore: () => (el.textContent = raw) };
  };

  const need = (name, el) => {
    if (window[name]) return true;
    warn(`${name} fehlt – "${el.dataset.anim}" wird ohne Animation angezeigt.`, el);
    show(el);
    return false;
  };

  /* ------------------------------------------------------------------ */
  /*  Reveal-Presets                                                     */
  /* ------------------------------------------------------------------ */
  const REVEALS = [
    'fade-in', 'fade-up', 'fade-down', 'fade-left', 'fade-right',
    'scale-in', 'blur-in',
    'clip-up', 'clip-down', 'clip-left', 'clip-right',
  ];

  const fromState = (type, el, o) => {
    const d = o.distance;
    const ds = el.dataset;
    switch (type) {
      case 'fade-in':    return { opacity: 0 };
      case 'fade-up':    return { opacity: 0, y: d };
      case 'fade-down':  return { opacity: 0, y: -d };
      case 'fade-left':  return { opacity: 0, x: d };
      case 'fade-right': return { opacity: 0, x: -d };
      case 'scale-in':   return { opacity: 0, scale: num(ds.animScale, cfg.scale) };
      case 'blur-in':    return { opacity: 0, filter: `blur(${num(ds.animBlur, cfg.blur)}px)` };
      case 'clip-up':    return { opacity: 1, clipPath: 'inset(100% 0% 0% 0%)' };
      case 'clip-down':  return { opacity: 1, clipPath: 'inset(0% 0% 100% 0%)' };
      case 'clip-left':  return { opacity: 1, clipPath: 'inset(0% 0% 0% 100%)' };
      case 'clip-right': return { opacity: 1, clipPath: 'inset(0% 100% 0% 0%)' };
      default:           return { opacity: 0, y: d };
    }
  };

  const TO = { opacity: 1, x: 0, y: 0, scale: 1, filter: 'blur(0px)', clipPath: 'inset(0% 0% 0% 0%)' };
  const toState = (from) => {
    const t = { opacity: 1 };
    Object.keys(from).forEach((k) => (t[k] = TO[k]));
    return t;
  };

  const tweenVars = (from, o, extra) =>
    Object.assign(toState(from), {
      duration: o.duration,
      delay: o.scrub ? 0 : o.delay,
      ease: o.ease,
    }, extra);

  /* ------------------------------------------------------------------ */
  /*  Animationen                                                        */
  /*  Signatur: (el, opts, ctx) → optional Cleanup-Funktion              */
  /* ------------------------------------------------------------------ */
  const A = {};

  // 1 · Basis-Reveals
  /*@block fade-in,fade-up,fade-down,fade-left,fade-right,scale-in,blur-in,clip-up,clip-down,clip-left,clip-right*/
  REVEALS.forEach((type) => {
    A[type] = (el, o) => {
      const from = fromState(type, el, o);
      const clearFilter = type === 'blur-in' && !o.repeat && !o.scrub;
      gsap.fromTo(el, from, tweenVars(from, o, {
        scrollTrigger: st(el, o),
        onComplete: clearFilter ? () => gsap.set(el, { clearProps: 'filter' }) : undefined,
      }));
    };
  });

  /*@end*/

  // 2 · Gruppen
  /*@block stagger,grid-stagger*/
  const staggerAnim = (el, o, staggerVal) => {
    const type = el.dataset.animStaggerType || 'fade-up';
    const list = items(el);
    if (!list.length) return show(el);
    const from = fromState(REVEALS.includes(type) ? type : 'fade-up', el, o);
    unhide(el);
    gsap.fromTo(list, from, tweenVars(from, o, { stagger: staggerVal, scrollTrigger: st(el, o) }));
  };

  A['stagger'] = (el, o) => staggerAnim(el, o, o.stagger);

  A['grid-stagger'] = (el, o) => {
    const f = el.dataset.animFrom || 'center';
    staggerAnim(el, o, { each: o.stagger, grid: 'auto', from: Number.isFinite(+f) ? +f : f });
  };

  /*@end*/

  // 3 · Text
  /*@block split-lines,split-words,split-chars*/
  const splitAnim = (el, o, type, mask, from, to, defStagger) => {
    if (!need('SplitText', el)) return;
    SplitText.create(el, {
      type,
      mask,
      autoSplit: true,
      onSplit: (self) => {
        const targets = type.includes('chars') ? self.chars : type.includes('words') ? self.words : self.lines;
        return gsap.fromTo(targets, from, Object.assign({}, to, {
          duration: o.duration,
          delay: o.scrub ? 0 : o.delay,
          ease: o.ease,
          stagger: o.hasStagger ? o.stagger : defStagger,
          scrollTrigger: st(el, o),
        }));
      },
    });
    unhide(el);
  };

  A['split-lines'] = (el, o) =>
    splitAnim(el, o, 'lines', 'lines', { yPercent: 110 }, { yPercent: 0 }, 0.1);

  A['split-words'] = (el, o) =>
    splitAnim(el, o, 'words', 'words', { yPercent: 110 }, { yPercent: 0 }, 0.05);

  A['split-chars'] = (el, o) =>
    splitAnim(el, o, 'words,chars', null, { opacity: 0, yPercent: 60 }, { opacity: 1, yPercent: 0 }, 0.025);

  /*@end*/

  /*@block scramble*/
  A['scramble'] = (el, o) => {
    if (!need('ScrambleTextPlugin', el)) return;
    const { raw, vis, restore } = srSplit(el);
    const placeholder = raw.replace(/\S/g, '·');
    const tl = gsap.timeline({ delay: o.scrub ? 0 : o.delay, scrollTrigger: st(el, o) });
    tl.call(() => (vis.textContent = placeholder), null, 0)
      .fromTo(el, { opacity: 0 }, { opacity: 1, duration: 0.2 }, 0)
      .to(vis, {
        duration: Math.max(o.duration * 1.6, 1),
        ease: 'none',
        scrambleText: {
          text: raw,
          chars: el.dataset.animChars || 'upperCase',
          revealDelay: 0.2,
          speed: 0.6,
        },
      }, 0);
    return restore;
  };
  /*@end*/

  /*@block highlight*/
  A['highlight'] = (el, o) => {
    const ds = el.dataset;
    const color = ds.animColor || 'var(--anim-highlight, rgba(255, 214, 0, 0.55))';
    const h = ds.animStyle === 'underline' ? ds.animThickness || '0.12em' : '100%';
    gsap.set(el, {
      backgroundImage: `linear-gradient(${color}, ${color})`,
      backgroundRepeat: 'no-repeat',
      backgroundPosition: '0% 100%',
      backgroundSize: `0% ${h}`,
      boxDecorationBreak: 'clone',
      WebkitBoxDecorationBreak: 'clone',
    });
    gsap.to(el, {
      backgroundSize: `100% ${h}`,
      duration: o.duration * 1.2,
      delay: o.scrub ? 0 : o.delay + 0.15,
      ease: o.ease,
      scrollTrigger: st(el, o),
    });
  };

  /*@end*/

  // 4 · Scroll-gebunden
  /*@block parallax*/
  A['parallax'] = (el) => {
    const ds = el.dataset;
    const img = el.querySelector('img') || el.firstElementChild;
    if (!img) return;
    gsap.set(el, { overflow: 'hidden' });
    if (ds.animAmount !== undefined) {
      gsap.set(img, { height: `${100 + num(ds.animAmount, 10)}%`, objectFit: 'cover' });
    }
    const over = () => Math.max(0, img.offsetHeight - el.offsetHeight);
    const up = ds.animDirection === 'up';
    gsap.fromTo(
      img,
      { y: () => (up ? 0 : -over()) },
      {
        y: () => (up ? -over() : 0),
        ease: 'none',
        scrollTrigger: {
          trigger: el,
          start: 'top bottom',
          end: 'bottom top',
          scrub: true,
          invalidateOnRefresh: true,
        },
      }
    );
  };

  /*@end*/

  /*@block parallax-element*/
  A['parallax-element'] = (el) => {
    const speed = num(el.dataset.animSpeed, 0.2);
    const range = () => speed * window.innerHeight * 0.5;
    gsap.fromTo(
      el,
      { y: () => -range() },
      {
        y: () => range(),
        ease: 'none',
        scrollTrigger: { trigger: el, start: 'top bottom', end: 'bottom top', scrub: true, invalidateOnRefresh: true },
      }
    );
  };

  /*@end*/

  /*@block image-zoom*/
  A['image-zoom'] = (el) => {
    const ds = el.dataset;
    const img = el.querySelector('img') || el.firstElementChild;
    if (!img) return;
    gsap.set(el, { overflow: 'hidden' });
    gsap.fromTo(
      img,
      { scale: num(ds.animScale, 1.2) },
      {
        scale: 1,
        ease: 'none',
        scrollTrigger: { trigger: el, start: ds.animStart || 'top bottom', end: ds.animEnd || 'bottom top', scrub: true },
      }
    );
  };

  /*@end*/

  /*@block text-fill*/
  A['text-fill'] = (el) => {
    if (!need('SplitText', el)) return;
    const ds = el.dataset;
    const op = num(ds.animOpacity, 0.15);
    SplitText.create(el, {
      type: 'words',
      autoSplit: true,
      onSplit: (self) =>
        gsap.fromTo(self.words, { opacity: op }, {
          opacity: 1,
          ease: 'none',
          stagger: 0.1,
          scrollTrigger: { trigger: el, start: ds.animStart || 'top 80%', end: ds.animEnd || 'bottom 50%', scrub: true },
        }),
    });
    unhide(el);
  };

  /*@end*/

  /*@block progress-bar*/
  A['progress-bar'] = (el) => {
    unhide(el);
    const sel = el.dataset.animTrigger;
    const target = sel ? document.querySelector(sel) : null;
    gsap.fromTo(
      el,
      { scaleX: 0, transformOrigin: 'left center' },
      {
        scaleX: 1,
        ease: 'none',
        scrollTrigger: target
          ? { trigger: target, start: 'top top', end: 'bottom bottom', scrub: 0.3 }
          : { start: 0, end: 'max', scrub: 0.3 },
      }
    );
  };

  /*@end*/

  /*@block pin*/
  A['pin'] = (el, o) => {
    const ds = el.dataset;
    const list = Array.from(el.querySelectorAll('[data-anim-item]'));
    const length = num(ds.animLength, list.length ? list.length * 60 : 100); // in % der Viewport-Höhe
    const tl = gsap.timeline({
      scrollTrigger: {
        trigger: el,
        start: ds.animStart || 'top top',
        end: () => '+=' + (window.innerHeight * length) / 100,
        pin: true,
        scrub: true,
        invalidateOnRefresh: true,
      },
    });
    if (list.length) {
      const type = ds.animItemType || 'fade-up';
      const from = fromState(REVEALS.includes(type) ? type : 'fade-up', el, o);
      list.forEach((item, i) => tl.fromTo(item, from, Object.assign(toState(from), { duration: 1, ease: 'power2.out' }), i));
      tl.to({}, { duration: 0.5 }); // kurze Ruhephase am Ende
    }
  };

  /*@end*/

  /*@block horizontal*/
  A['horizontal'] = (el) => {
    const track = el.querySelector('[data-anim-track]') || el.firstElementChild;
    if (!track) return;
    gsap.set(el, { overflow: 'hidden' });
    const dist = () => Math.max(0, track.scrollWidth - el.clientWidth);
    gsap.to(track, {
      x: () => -dist(),
      ease: 'none',
      scrollTrigger: {
        trigger: el,
        start: el.dataset.animStart || 'top top',
        end: () => '+=' + dist(),
        pin: true,
        scrub: true,
        invalidateOnRefresh: true,
      },
    });
  };

  /*@end*/

  // 5 · Funktional
  /*@block counter*/
  A['counter'] = (el, o) => {
    const ds = el.dataset;
    const raw = el.textContent;
    const m = raw.match(/\d[\d.,\s]*\d|\d/);
    if (!m && ds.animTo === undefined) return show(el);

    const dec = num(ds.animDecimals, 0);
    const prefix = m ? raw.slice(0, m.index) : '';
    const suffix = m ? raw.slice(m.index + m[0].length) : '';

    let target;
    if (ds.animTo !== undefined) {
      target = num(ds.animTo, 0);
    } else {
      const s = m[0].replace(/\s/g, '');
      if (dec > 0) {
        const i = Math.max(s.lastIndexOf(','), s.lastIndexOf('.'));
        target = i < 0 ? parseFloat(s) : parseFloat(s.slice(0, i).replace(/[.,]/g, '') + '.' + s.slice(i + 1));
      } else {
        target = parseInt(s.replace(/[.,]/g, ''), 10);
      }
    }

    const fmt = new Intl.NumberFormat(ds.animLocale || cfg.locale, {
      minimumFractionDigits: dec,
      maximumFractionDigits: dec,
      useGrouping: ds.animGrouping !== 'false',
    });
    const { vis, restore } = srSplit(el);
    const state = { v: num(ds.animFrom, 0) };
    const render = () => (vis.textContent = prefix + fmt.format(state.v) + suffix);
    render();
    unhide(el);
    gsap.set(el, { fontVariantNumeric: 'tabular-nums' });
    gsap.to(state, {
      v: target,
      duration: num(ds.animDuration, 2),
      delay: o.delay,
      ease: ds.animEase || 'power2.out',
      onUpdate: render,
      scrollTrigger: st(el, Object.assign({}, o, { scrub: false })),
    });
    return restore;
  };

  /*@end*/

  /*@block ring*/
  // 3D-Ring: Karten stehen im Kreis und drehen sich im Raum. Ziehen dreht den Ring,
  // die Mausposition neigt ihn, über einer Karte wird er langsamer.
  // An den Wrapper (z. B. Collection List Wrapper). Karten: [data-anim-item] oder die Collection Items.
  A['ring'] = (el, o, ctx) => {
    const ds = el.dataset;
    let list = Array.from(el.querySelectorAll('[data-anim-item]'));
    if (!list.length) {
      let box = el;
      while (box.children.length === 1 && box.firstElementChild.children.length) box = box.firstElementChild;
      list = Array.from(box.children).filter((c) => !c.classList.contains('w-dyn-empty'));
    }
    if (list.length < 3) return show(el);
    const track = list[0].parentElement;
    const n = list.length;
    const step = 360 / n;
    const speed = num(ds.animSpeed, 40); // Sekunden pro Umdrehung
    const dir = ds.animDirection === 'right' ? -1 : 1;
    const tilt = num(ds.animTilt, -10); // Grundneigung in Grad
    const tiltRange = num(ds.animTiltRange, 14); // zusätzliche Neigung durch die Maus
    const slow = num(ds.animSlow, 0.12); // Tempo über einer Karte
    const roll = num(ds.animRoll, 0); // Schräglage in Grad: der Ring läuft diagonal durchs Bild
    // Wie weit der Ring hinter der Bildebene steht: 1 = vorderste Karte auf der Bildebene,
    // kleiner = Ring kommt nach vorne, vordere Karten werden groß und ragen über den Rand
    const depth = Math.max(0, Math.min(1, num(ds.animDepth, 1)));
    const saved = [el, track, ...list].map((x) => [x, x.getAttribute('style')]);

    el.style.perspective = ds.animPerspective || '1400px';
    el.style.position = getComputedStyle(el).position === 'static' ? 'relative' : el.style.position;
    el.style.touchAction = 'pan-y';
    el.style.userSelect = 'none';
    Object.assign(track.style, { position: 'relative', transformStyle: 'preserve-3d', margin: '0 auto', display: 'block' });
    list.forEach((it) => {
      it.style.position = 'absolute';
      it.style.left = '0';
      it.style.top = '0';
      it.style.margin = '0';
      it.style.backfaceVisibility = 'visible';
    });

    let r = 0;
    const layout = () => {
      const w = list[0].offsetWidth || 200;
      const h = list[0].offsetHeight || w;
      const gap = toPx(ds.animGap || '1.5rem');
      r = ds.animRadius ? toPx(ds.animRadius) : Math.max(w, ((w + gap) * n) / (2 * Math.PI));
      track.style.width = w + 'px';
      track.style.height = h + 'px';
      // Platz nach oben und unten, damit gekippte Karten nicht über den Rand ragen
      el.style.height = ds.animHeight || Math.round(h * 1.7) + 'px';
      track.style.top = (el.clientHeight - h) / 2 + 'px';
      list.forEach((it, i) => (it.style.transform = `rotateY(${i * step}deg) translateZ(${r}px)`));
    };
    layout();

    const state = { ry: 0, rx: tilt, tx: tilt, factor: 1, vel: 0 };
    let targetFactor = 1;
    let hovered = null;
    let focused = false;
    let active = true;
    let drag = null;
    let moved = false;
    const render = () =>
      (track.style.transform = `translateZ(${-r * depth}px) rotateZ(${roll}deg) rotateX(${state.rx}deg) rotateY(${state.ry}deg)`);

    const tick = (t, dt) => {
      if (!active) return;
      const s = Math.min(dt || 16.7, 50) / 1000;
      state.factor += (targetFactor - state.factor) * Math.min(1, s * 6);
      if (!drag && !focused) state.ry += dir * (360 / speed) * state.factor * s + state.vel * s;
      state.vel *= Math.pow(0.04, s); // Schwung nach dem Loslassen klingt aus
      state.rx += (state.tx - state.rx) * Math.min(1, s * 5);
      render();
    };
    gsap.ticker.add(tick);
    render();

    // Maus neigt den Ring um die zweite Achse
    const onMove = (e) => {
      if (e.pointerType === 'touch') return;
      const b = el.getBoundingClientRect();
      const ny = (e.clientY - b.top) / b.height - 0.5;
      state.tx = tilt - ny * tiltRange * 2;
      if (drag) {
        const dx = e.clientX - drag.x;
        if (Math.abs(dx) > 4) moved = true;
        state.ry = drag.ry + dx * 0.25;
        drag.vx = (e.clientX - drag.lx) / Math.max(1, e.timeStamp - drag.lt) * 1000 * 0.25;
        drag.lx = e.clientX;
        drag.lt = e.timeStamp;
      }
    };
    const onLeave = () => (state.tx = tilt);
    const onDown = (e) => {
      if (e.button) return;
      drag = { x: e.clientX, ry: state.ry, lx: e.clientX, lt: e.timeStamp, vx: 0 };
      moved = false;
      state.vel = 0;
    };
    const onUp = () => {
      if (!drag) return;
      state.vel = Math.max(-400, Math.min(400, drag.vx));
      drag = null;
    };
    // Touch: waagerechtes Wischen dreht den Ring (senkrecht scrollt die Seite)
    const onTouchMove = (e) => {
      if (e.pointerType !== 'touch' || !drag) return;
      const dx = e.clientX - drag.x;
      if (Math.abs(dx) > 4) moved = true;
      state.ry = drag.ry + dx * 0.35;
      drag.vx = (e.clientX - drag.lx) / Math.max(1, e.timeStamp - drag.lt) * 1000 * 0.35;
      drag.lx = e.clientX;
      drag.lt = e.timeStamp;
    };
    // Nach dem Ziehen kein versehentlicher Klick auf eine Karte
    const onClick = (e) => {
      if (moved) {
        e.preventDefault();
        e.stopPropagation();
        moved = false;
      }
    };
    const onOver = (e) => {
      const it = list.find((x) => x.contains(e.target));
      if (it === hovered) return;
      hovered = it || null;
      targetFactor = hovered ? slow : 1;
    };
    const onOut = (e) => {
      if (!el.contains(e.relatedTarget)) {
        hovered = null;
        targetFactor = 1;
      }
    };
    // Tastatur: fokussierte Karte nach vorne drehen und anhalten
    const onFocus = (e) => {
      const i = list.findIndex((x) => x.contains(e.target));
      if (i < 0) return;
      focused = true;
      const goal = -i * step;
      const cur = state.ry;
      const diff = ((((goal - cur) % 360) + 540) % 360) - 180; // kürzester Weg
      gsap.to(state, { ry: cur + diff, duration: 0.6, ease: 'power3.out', onUpdate: render, overwrite: true });
    };
    const onBlur = (e) => {
      if (!el.contains(e.relatedTarget)) focused = false;
    };
    const L = [
      [el, 'pointermove', onMove],
      [el, 'pointermove', onTouchMove],
      [el, 'pointerleave', onLeave],
      [el, 'pointerdown', onDown],
      [window, 'pointerup', onUp],
      [window, 'pointercancel', onUp],
      [el, 'click', onClick, true],
      [el, 'pointerover', onOver],
      [el, 'pointerout', onOut],
      [el, 'focusin', onFocus],
      [el, 'focusout', onBlur],
      [el, 'dragstart', (e) => e.preventDefault()],
    ];
    L.forEach(([t, ev, f, c]) => t.addEventListener(ev, f, c || false));

    // Außerhalb des Bildschirms anhalten
    ScrollTrigger.create({ trigger: el, start: 'top bottom', end: 'bottom top', onToggle: (self) => (active = self.isActive) });
    let ro = null;
    if (window.ResizeObserver) {
      ro = new ResizeObserver(() => layout());
      ro.observe(el);
    }
    unhide(el);

    return () => {
      gsap.ticker.remove(tick);
      gsap.killTweensOf(state);
      if (ro) ro.disconnect();
      L.forEach(([t, ev, f, c]) => t.removeEventListener(ev, f, c || false));
      saved.forEach(([x, s]) => (s === null ? x.removeAttribute('style') : x.setAttribute('style', s)));
    };
  };
  /*@end*/

  /*@block marquee*/
  A['marquee'] = (el, o, ctx) => {
    const ds = el.dataset;
    const track = el.querySelector('[data-anim-track]') || el.firstElementChild;
    if (!track) return;

    const saved = { el: el.getAttribute('style'), track: track.getAttribute('style') };
    const clones = [];
    const listeners = [];
    let tw = null;
    let onLoad = null;

    const build = () => {
      el.style.display = 'flex';
      el.style.overflow = 'hidden';
      track.style.flexShrink = '0';
      // Gap des Tracks als Abstand am Ende anhängen, damit die Naht nahtlos ist
      const cs = getComputedStyle(track);
      const gap = parseFloat(cs.columnGap) || 0;
      if (gap) track.style.paddingRight = (parseFloat(cs.paddingRight) || 0) + gap + 'px';

      const w = track.offsetWidth;
      if (!w) return;
      const count = Math.ceil(Math.max(el.offsetWidth, window.innerWidth) / w) + 1;
      for (let i = 0; i < count; i++) {
        const c = track.cloneNode(true);
        c.setAttribute('aria-hidden', 'true');
        c.removeAttribute('data-anim-track');
        el.appendChild(c);
        clones.push(c);
      }
      const tracks = [track, ...clones];
      const right = ds.animDirection === 'right';
      tw = gsap.fromTo(
        tracks,
        { xPercent: right ? -100 : 0 },
        { xPercent: right ? 0 : -100, duration: w / num(ds.animSpeed, 60), ease: 'none', repeat: -1 }
      );

      let dir = 1;
      if (bool(ds.animScroll)) {
        tw.totalTime(tw.duration() * 500); // Puffer, damit Rückwärtslaufen nicht bei 0 stoppt
        ScrollTrigger.create({
          trigger: el,
          start: 'top bottom',
          end: 'bottom top',
          onUpdate: (self) => {
            if (self.direction === dir) return;
            dir = self.direction;
            gsap.to(tw, { timeScale: dir, duration: 0.4, overwrite: true });
          },
        });
      }
      if (bool(ds.animPause)) {
        const enter = () => gsap.to(tw, { timeScale: 0, duration: 0.4, overwrite: true });
        const leave = () => gsap.to(tw, { timeScale: dir, duration: 0.4, overwrite: true });
        el.addEventListener('mouseenter', enter);
        el.addEventListener('mouseleave', leave);
        listeners.push(['mouseenter', enter], ['mouseleave', leave]);
      }
    };

    // Erst bauen, wenn Bilder geladen sind – sonst stimmt die Breite nicht
    if (document.readyState === 'complete') build();
    else {
      onLoad = () => ctx.add(build);
      window.addEventListener('load', onLoad, { once: true });
    }

    return () => {
      if (onLoad) window.removeEventListener('load', onLoad);
      listeners.forEach(([t, f]) => el.removeEventListener(t, f));
      clones.forEach((c) => c.remove());
      saved.el === null ? el.removeAttribute('style') : el.setAttribute('style', saved.el);
      saved.track === null ? track.removeAttribute('style') : track.setAttribute('style', saved.track);
    };
  };

  /*@end*/

  /*@block draw-svg*/
  A['draw-svg'] = (el, o) => {
    if (!need('DrawSVGPlugin', el)) return;
    const sel = 'path,line,polyline,polygon,circle,ellipse,rect';
    const shapes = el.matches(sel) ? [el] : Array.from(el.querySelectorAll(sel));
    if (!shapes.length) return show(el);
    unhide(el);
    gsap.fromTo(shapes, { drawSVG: '0%' }, {
      drawSVG: '100%',
      duration: num(el.dataset.animDuration, 1.6),
      delay: o.scrub ? 0 : o.delay,
      ease: el.dataset.animEase || 'power2.inOut',
      stagger: o.hasStagger ? o.stagger : 0.15,
      scrollTrigger: st(el, o),
    });
  };

  /*@end*/

  const finePointer = () => window.matchMedia('(hover: hover) and (pointer: fine)').matches;

  /* ------------------------------------------------------------------ */
  /*  Bilder                                                             */
  /* ------------------------------------------------------------------ */
  /*@block image-expand,image-shrink,box-expand,box-shrink*/
  // Wrapper ist im Layout voll breit; eine clip-path-Maske schneidet ihn zu
  // image-*: zoomt zusätzlich das erste Bild. box-*: nur die Maske – der Inhalt bleibt frei,
  // z. B. für einen Image-Wrapper mit data-anim="parallax" darin.
  const expandFx = (shrink, box) => (el) => {
    const ds = el.dataset;
    const media = el.querySelector('img, video');
    const len = (v, base) => (String(v).trim().endsWith('%') ? (parseFloat(v) / 100) * base : toPx(v));
    const insetOf = () => {
      const r = el.getBoundingClientRect();
      const v = ds.animInset || '6vw';
      let l;
      let rr;
      if (v === 'container') {
        const c = document.querySelector('[data-anim-container]') || document.querySelector('.w-container, .container');
        if (c) {
          const cr = c.getBoundingClientRect();
          const cs = getComputedStyle(c);
          l = cr.left + parseFloat(cs.paddingLeft) - r.left;
          rr = r.right - (cr.right - parseFloat(cs.paddingRight));
        } else warn('image-expand: kein Element mit data-anim-container gefunden', el);
      }
      if (l === undefined) l = rr = len(v === 'container' ? '6vw' : v, r.width);
      l = Math.max(0, l);
      rr = Math.max(0, rr);
      const y = ds.animInsetY ? len(ds.animInsetY, r.height) : Math.min((l + rr) / 2, r.height * 0.25);
      return { l, r: rr, y };
    };
    const rad = toPx(ds.animRadius || '1rem');
    const small = () => {
      const i = insetOf();
      return `inset(${i.y}px ${i.r}px ${i.y}px ${i.l}px round ${rad}px)`;
    };
    const full = 'inset(0px 0px 0px 0px round 0px)';
    const zoom = ds.animZoom === 'false' ? 1 : num(ds.animZoom, box ? 1 : 1.15);
    const pin = bool(ds.animPin);
    // clip-path schneidet nur optisch – overflow verhindert seitliches Scrollen durch das gezoomte Bild
    gsap.set(el, { overflow: 'hidden' });
    const tl = gsap.timeline({
      defaults: { ease: 'none' },
      scrollTrigger: pin
        ? { trigger: el, start: ds.animStart || 'top top', end: ds.animEnd || '+=100%', pin: true, scrub: true, invalidateOnRefresh: true }
        : { trigger: el, start: ds.animStart || 'top bottom', end: ds.animEnd || 'center center', scrub: true, invalidateOnRefresh: true },
    });
    tl.fromTo(el, { clipPath: () => (shrink ? full : small()) }, { clipPath: () => (shrink ? small() : full) }, 0);
    if (media && zoom !== 1) tl.fromTo(media, { scale: shrink ? 1 : zoom }, { scale: shrink ? zoom : 1 }, 0);
  };
  A['image-expand'] = expandFx(false, false);
  A['image-shrink'] = expandFx(true, false);
  A['box-expand'] = expandFx(false, true);
  A['box-shrink'] = expandFx(true, true);
  /*@end*/

  /*@block image-curtain*/
  // Farbfläche wischt über das Bild und gibt es frei
  A['image-curtain'] = (el, o) => {
    const ds = el.dataset;
    const media = el.querySelector('img, video') || el.firstElementChild;
    if (!media) return show(el);
    const dir = ds.animDirection || 'right';
    const axis = dir === 'up' || dir === 'down' ? 'scaleY' : 'scaleX';
    const o1 = { right: 'left center', left: 'right center', down: 'center top', up: 'center bottom' }[dir] || 'left center';
    const o2 = { right: 'right center', left: 'left center', down: 'center bottom', up: 'center top' }[dir] || 'right center';
    const prev = { position: el.style.position, overflow: el.style.overflow };
    if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
    el.style.overflow = 'hidden';
    const cover = document.createElement('span');
    cover.setAttribute('aria-hidden', 'true');
    cover.setAttribute('style', `position:absolute;inset:0;z-index:2;pointer-events:none;background:${ds.animColor || 'var(--anim-curtain, #141824)'}`);
    el.appendChild(cover);
    unhide(el);
    gsap.set(media, { opacity: 0 });
    const half = o.duration * 0.6;
    const tl = gsap.timeline({ delay: o.scrub ? 0 : o.delay, scrollTrigger: st(el, o), defaults: { ease: 'power3.inOut' } });
    tl.fromTo(cover, { [axis]: 0, transformOrigin: o1 }, { [axis]: 1, duration: half })
      .set(media, { opacity: 1 })
      .set(cover, { transformOrigin: o2 })
      .to(cover, { [axis]: 0, duration: half })
      .fromTo(media, { scale: 1.15 }, { scale: 1, duration: o.duration * 1.4, ease: 'power3.out', immediateRender: false }, '<');
    return () => {
      cover.remove();
      Object.assign(el.style, prev);
    };
  };
  /*@end*/

  /* ------------------------------------------------------------------ */
  /*  Sections                                                           */
  /* ------------------------------------------------------------------ */
  /*@block stack*/
  // Kinder kleben nacheinander (sticky) und stapeln sich; frühere werden kleiner
  A['stack'] = (el) => {
    const ds = el.dataset;
    const list = items(el);
    if (list.length < 2) return;
    const top = ds.animTop || '10vh';
    const gap = ds.animOffset || '1.5rem';
    const min = num(ds.animScale, 0.9);
    const dim = num(ds.animDim, 0);
    const n = list.length;
    const last = list[n - 1];
    list.forEach((it, i) => gsap.set(it, { position: 'sticky', top: `calc(${top} + ${i} * ${gap})`, transformOrigin: 'center top' }));
    list.slice(0, -1).forEach((it, i) => {
      const f = (n - 1 - i) / (n - 1);
      const from = { scale: 1 };
      const to = { scale: 1 - (1 - min) * f, ease: 'none' };
      if (dim) {
        from.filter = 'brightness(1)';
        to.filter = `brightness(${1 - dim * f})`;
      }
      to.scrollTrigger = {
        trigger: list[i + 1],
        start: 'top bottom',
        endTrigger: last,
        end: () => 'top ' + (parseFloat(getComputedStyle(last).top) || 0) + 'px',
        scrub: true,
        invalidateOnRefresh: true,
      };
      gsap.fromTo(it, from, to);
    });
  };
  /*@end*/

  /*@block cover*/
  // Section bleibt stehen, die nächste schiebt sich darüber
  A['cover'] = (el) => {
    const ds = el.dataset;
    const next = el.nextElementSibling;
    if (next) {
      if (getComputedStyle(next).position === 'static') gsap.set(next, { position: 'relative' });
      gsap.set(next, { zIndex: 1 });
    }
    const dim = num(ds.animDim, 0.5);
    const from = { scale: 1 };
    const to = { scale: num(ds.animScale, 0.92), ease: 'none' };
    if (dim) {
      from.filter = 'brightness(1)';
      to.filter = `brightness(${1 - dim})`;
    }
    if (ds.animRadius) {
      from.borderRadius = '0px';
      to.borderRadius = toPx(ds.animRadius) + 'px';
    }
    const tall = () => el.offsetHeight > window.innerHeight;
    to.scrollTrigger = {
      trigger: el,
      start: () => (tall() ? 'bottom bottom' : 'top top'),
      end: () => '+=' + window.innerHeight,
      pin: true,
      pinSpacing: false,
      scrub: true,
      invalidateOnRefresh: true,
    };
    gsap.fromTo(el, from, to);
  };
  /*@end*/

  /*@block deck-grid*/
  // Projekte kommen nacheinander im Vollbild von unten und legen sich in ein Raster.
  // An die Section (wird gepinnt). Raster: [data-anim-track] oder die Collection List,
  // Karten: [data-anim-item] oder die Collection Items. Das Raster gestaltest du in Webflow.
  // In der Karte: [data-anim-full] nur im Vollbild sichtbar, [data-anim-grid] erst im Raster.
  // Standard-Landung: langsam anlaufen, weich gleiten, sanft über das Ziel hinaus und zurück
  const DECK_GLIDE = gsap.parseEase('sine.inOut');
  const DECK_SETTLE = gsap.parseEase('back.out(1.1)');
  // Ohne Effekt: Raster wie gestaltet, Vollbild-Texte aus
  const deckOff = (el) => {
    show(el);
    const f = el.querySelectorAll('[data-anim-full]');
    if (f.length) gsap.set(f, { display: 'none' });
  };
  A['deck-grid'] = (el, o, ctx) => {
    const ds = el.dataset;
    const cond = (ctx && ctx.conditions) || {};
    // Auf dem Handy wirkt Vollbild → Raster kaum: dort aus, außer data-anim-mobile="true"
    if (cond.mobile && ds.animMobile !== 'true') return deckOff(el);

    let list = Array.from(el.querySelectorAll('[data-anim-item]'));
    if (!list.length) {
      const box = el.querySelector('[data-anim-track]') || el.querySelector('.w-dyn-items');
      list = box ? Array.from(box.children) : items(el);
    }
    list = list.filter((c) => !c.classList.contains('w-dyn-empty'));
    const max = Math.max(2, num(ds.animMax, 9));
    const extra = list.slice(max);
    list = list.slice(0, max);
    if (list.length < 2) return show(el);
    const n = list.length;
    const grid = list[0].parentElement;
    const shift = el.querySelector('[data-anim-shift]') || grid;
    const len = Math.max(0.2, num(ds.animLength, 100) / 100); // Bildschirmhöhen pro Karte
    const RISE = 0.3;
    const hold = Math.max(0, Math.min(0.5, num(ds.animHold, 0.1)));
    const landAt = RISE + hold;
    const tail = 0.4; // etwas Scrollweg, nachdem die letzte Karte liegt
    const lag = ds.animLag === undefined ? 1.5 : num(ds.animLag, 1.5);
    // data-anim-once: nur einmal nach unten abspielen, danach ein normales Raster
    const once = bool(ds.animOnce);
    let finished = false;
    // Die erste Karte fährt nicht extra hoch: sie liegt im Vollbild oben in der Section
    // und scrollt mit der Seite herein. Der Ablauf beginnt deshalb nach ihrer Hochfahr-Phase.
    const P0 = RISE;
    const span = n + tail - P0;
    const state = { p: P0 };
    let goal = P0;
    const easeName = ds.animEase || 'sine.inOut';
    const land = easeName === 'elastic' ? (u) => DECK_SETTLE(DECK_GLIDE(u)) : gsap.parseEase(easeName);
    const rise = gsap.parseEase(ds.animEaseIn || 'power2.out');
    const glide = gsap.parseEase('sine.inOut');

    // Karte = das, was sich bewegt: [data-anim-card], sonst das einzige Kind, sonst ein Wrapper
    const wrapped = [];
    const cards = list.map((it) => {
      const own = it.querySelector('[data-anim-card]');
      if (own) return own;
      if (it.children.length === 1) return it.firstElementChild;
      const w = document.createElement('div');
      while (it.firstChild) w.appendChild(it.firstChild);
      it.appendChild(w);
      wrapped.push([it, w]);
      return w;
    });
    const fulls = cards.map((c) => Array.from(c.querySelectorAll('[data-anim-full]')));
    const grids = cards.map((c) => Array.from(c.querySelectorAll('[data-anim-grid]')));
    const imgs = cards.flatMap((c) => Array.from(c.querySelectorAll('img[srcset]')));
    const texts = fulls.flat().concat(grids.flat());
    const saved = [el, shift, ...list, ...cards, ...extra, ...texts].map((x) => [x, x.getAttribute('style')]);
    const savedSizes = imgs.map((i) => [i, i.getAttribute('sizes')]);
    // Im Vollbild braucht es die große Bildversion
    imgs.forEach((i) => i.setAttribute('sizes', '100vw'));
    extra.forEach((x) => (x.style.display = 'none'));

    el.style.height = '100vh';
    el.style.overflow = 'hidden';
    if (getComputedStyle(el).position === 'static') el.style.position = 'relative';

    let slots = [];
    let G = [];
    let radius = [];
    let p = P0;
    let vw = 0;
    let vh = 0;
    let fx = 0;
    let fy = 0;
    let fr = 0;

    // Zielplätze aus dem echten Layout messen (Karten dafür kurz zurück ins Raster)
    const layout = () => {
      shift.style.transform = '';
      list.forEach((it) => (it.style.height = ''));
      cards.forEach((c) => {
        c.style.position = c.style.left = c.style.top = c.style.width = c.style.height = c.style.borderRadius = '';
      });
      const e = el.getBoundingClientRect();
      slots = list.map((it) => {
        const r = it.getBoundingClientRect();
        return { x: r.left - e.left, y: r.top - e.top, w: r.width, h: r.height };
      });
      radius = cards.map((c) => parseFloat(getComputedStyle(c).borderTopLeftRadius) || 0);
      vw = document.documentElement.clientWidth;
      vh = window.innerHeight;
      const inset = ds.animInset ? toPx(ds.animInset) : 0;
      fx = inset - e.left; // Vollbild in Koordinaten der Section (sie ist beim Pinnen oben)
      fy = inset;
      fr = inset ? toPx(ds.animRadius || '12px') : 0;
      vw -= inset * 2;
      vh -= inset * 2;
      // Raster so weit hochschieben, dass die Zeile der aktuellen Karte ganz sichtbar ist
      const pad = toPx(ds.animPad || '2rem');
      let g = 0;
      G = slots.map((s) => (g = Math.min(g, window.innerHeight - pad - (s.y + s.h))));
      list.forEach((it, i) => {
        if (getComputedStyle(it).position === 'static') it.style.position = 'relative';
        it.style.height = slots[i].h + 'px';
      });
      cards.forEach((c) => {
        c.style.position = 'absolute';
        c.style.margin = '0';
        c.style.boxSizing = 'border-box';
      });
    };

    const clamp01 = (v) => Math.max(0, Math.min(1, v));
    const render = () => {
      const i = Math.max(0, Math.min(n - 1, Math.floor(p)));
      const gy = (i > 0 ? G[i - 1] : 0) + (G[i] - (i > 0 ? G[i - 1] : 0)) * glide(clamp01((p - i) / RISE));
      shift.style.transform = gy ? `translate3d(0, ${gy}px, 0)` : '';
      cards.forEach((c, j) => {
        const t = p - j;
        const s = slots[j];
        const it = list[j];
        if (t <= 0) {
          c.style.opacity = '0';
          c.style.pointerEvents = 'none';
          return;
        }
        c.style.opacity = '';
        c.style.pointerEvents = t < 1 ? 'none' : '';
        it.style.zIndex = t < 1 ? '5' : '';
        // Vollbild, umgerechnet in Koordinaten des Rasterplatzes
        let x = fx;
        let y = fy - gy;
        let w = vw;
        let h = vh;
        let r = fr;
        let u = 0;
        if (t < RISE) {
          y += window.innerHeight * (1 - rise(t / RISE));
        } else if (t >= landAt) {
          u = clamp01((t - landAt) / (1 - landAt));
          const k = land(u);
          x += (s.x - x) * k;
          y += (s.y - y) * k;
          w = Math.max(10, w + (s.w - w) * k);
          h = Math.max(10, h + (s.h - h) * k);
          r += (radius[j] - r) * clamp01(k);
        }
        c.style.left = x - s.x + 'px';
        c.style.top = y - s.y + 'px';
        c.style.width = w + 'px';
        c.style.height = h + 'px';
        c.style.borderRadius = r + 'px';
        const fo = 1 - clamp01(u * 2.2);
        const go = clamp01((u - 0.6) / 0.4);
        fulls[j].forEach((f) => (f.style.opacity = fo));
        grids[j].forEach((f) => (f.style.opacity = go));
      });
    };

    const step = () => {
      p = state.p;
      render();
      if (once && !finished && p >= n + tail - 0.001) {
        finished = true;
        gsap.delayedCall(0, () => finish());
      }
    };

    layout();
    const trig = ScrollTrigger.create({
      trigger: el,
      start: 'top top',
      end: () => '+=' + ((n - P0) * len + tail) * window.innerHeight,
      pin: true,
      invalidateOnRefresh: true,
      onRefresh: () => {
        layout();
        render();
      },
      onUpdate: (self) => {
        const g = P0 + self.progress * span;
        goal = once ? Math.max(goal, g) : g; // once: beim Hochscrollen bleibt der erreichte Stand
        // Nachlauf: die Karten folgen dem Scroll weich hinterher
        if (lag > 0) gsap.to(state, { p: goal, duration: lag, ease: 'power3.out', overwrite: true, onUpdate: step });
        else {
          state.p = goal;
          step();
        }
      },
    });
    render();

    const restore = () => {
      saved.forEach(([x, s]) => (s === null ? x.removeAttribute('style') : x.setAttribute('style', s)));
      savedSizes.forEach(([i, s]) => (s === null ? i.removeAttribute('sizes') : i.setAttribute('sizes', s)));
    };
    // once: Pin und Scrollweg entfernen, Raster bleibt wie gestaltet stehen – ohne Sprung
    const finish = () => {
      const top0 = el.getBoundingClientRect().top;
      const y0 = window.scrollY;
      trig.kill(true);
      restore();
      extra.forEach((x) => (x.style.display = 'none'));
      fulls.flat().forEach((f) => (f.style.opacity = '0'));
      window.scrollTo({ top: y0 + (el.getBoundingClientRect().top - top0), behavior: 'instant' });
      if (typeof smooth === 'object' && smooth.sync) smooth.sync();
      ScrollTrigger.refresh();
    };

    // Tastatur: eine fokussierte Karte direkt ablegen lassen
    const onFocus = (e) => {
      const j = cards.findIndex((c) => c.contains(e.target));
      if (finished || j < 0 || p >= j + 1) return;
      const y = trig.start + ((j + 1 - P0) / span) * (trig.end - trig.start);
      window.scrollTo({ top: y + 2, behavior: 'instant' });
    };
    el.addEventListener('focusin', onFocus);
    unhide(el);

    return () => {
      el.removeEventListener('focusin', onFocus);
      gsap.killTweensOf(state);
      if (!finished) trig.kill(true);
      restore();
      wrapped.forEach(([it, w]) => {
        while (w.firstChild) it.insertBefore(w.firstChild, w);
        w.remove();
      });
    };
  };
  /*@end*/

  /* ------------------------------------------------------------------ */
  /*  Text                                                               */
  /* ------------------------------------------------------------------ */
  /*@block rotate-words*/
  // Ein Wort wechselt in Schleife: Text "Websites", data-anim-words="Marken, Shops"
  A['rotate-words'] = (el) => {
    const ds = el.dataset;
    const base = el.textContent.trim();
    const list = (ds.animWords || '').split(',').map((w) => w.trim()).filter(Boolean);
    if (base && !list.includes(base)) list.unshift(base);
    if (list.length < 2) return;
    const raw = el.innerHTML;
    el.textContent = '';
    const sr = document.createElement('span');
    sr.setAttribute('style', SR_STYLE);
    sr.textContent = list.join(', ');
    const wrap = document.createElement('span');
    wrap.setAttribute('aria-hidden', 'true');
    wrap.setAttribute('style', 'display:inline-block;position:relative;white-space:nowrap;clip-path:inset(0 -0.6em)');
    const words = list.map((w, i) => {
      const s = document.createElement('span');
      s.textContent = w;
      s.setAttribute('style', i ? 'display:inline-block;position:absolute;left:0;top:0' : 'display:inline-block');
      return s;
    });
    wrap.append(...words);
    el.append(sr, wrap);
    words.forEach((w, i) => i && gsap.set(w, { yPercent: 100 }));
    const interval = num(ds.animInterval, 2.2);
    const dur = num(ds.animDuration, 0.6);
    const ease = ds.animEase || 'power3.inOut';
    let i = 0;
    let dc;
    const step = () => {
      const n = (i + 1) % words.length;
      gsap.to(words[i], { yPercent: -100, duration: dur, ease });
      gsap.fromTo(words[n], { yPercent: 100 }, { yPercent: 0, duration: dur, ease });
      gsap.to(wrap, { width: words[n].offsetWidth, duration: dur, ease });
      i = n;
      dc = gsap.delayedCall(interval, step);
    };
    dc = gsap.delayedCall(interval, step);
    return () => {
      if (dc) dc.kill();
      gsap.killTweensOf([wrap, ...words]);
      el.innerHTML = raw;
    };
  };
  /*@end*/

  /*@block typewriter*/
  // Text tippt sich; der Platz bleibt reserviert, damit nichts springt
  A['typewriter'] = (el, o) => {
    const { raw, vis, restore } = srSplit(el);
    const text = raw.replace(/\s+/g, ' ').trim();
    vis.textContent = '';
    const typed = document.createElement('span');
    const rest = document.createElement('span');
    rest.style.visibility = 'hidden';
    rest.textContent = text;
    const withCaret = el.dataset.animCursor !== 'false';
    const caret = document.createElement('span');
    caret.setAttribute('style', 'display:inline-block;width:0.06em;height:1em;margin-right:-0.06em;vertical-align:-0.12em;background:currentColor');
    vis.append(typed);
    if (withCaret) vis.append(caret);
    vis.append(rest);
    unhide(el);
    const speed = num(el.dataset.animSpeed, 30);
    const state = { n: 0 };
    const render = () => {
      const n = Math.round(state.n);
      typed.textContent = text.slice(0, n);
      rest.textContent = text.slice(n);
    };
    gsap.to(state, {
      n: text.length,
      duration: text.length / speed,
      delay: o.scrub ? 0 : o.delay,
      ease: 'none',
      onUpdate: render,
      scrollTrigger: st(el, o),
    });
    if (withCaret) gsap.to(caret, { opacity: 0, duration: 0.5, repeat: -1, yoyo: true, ease: 'steps(1)' });
    return restore;
  };
  /*@end*/

  /* ------------------------------------------------------------------ */
  /*  Seite & Navigation                                                 */
  /* ------------------------------------------------------------------ */
  /*@block nav-hide*/
  // Header verschwindet beim Runterscrollen, kommt beim Hochscrollen zurück.
  // Setzt außerdem die Klasse is-scrolled (zum Gestalten in Webflow).
  A['nav-hide'] = (el, o, ctx) => {
    const offset = toPx(el.dataset.animOffset || '100px');
    const reduce = ctx && ctx.conditions && ctx.conditions.reduce;
    const dur = reduce ? 0 : num(el.dataset.animDuration, 0.4);
    let hidden = false;
    let focusIn = false;
    const set = (h) => {
      if (h === hidden) return;
      hidden = h;
      gsap.to(el, {
        yPercent: h ? -100 : 0,
        duration: dur,
        ease: 'power3.out',
        overwrite: 'auto', // nur die eigene Bewegung ersetzen, z. B. Farbwechsel der Nav weiterlaufen lassen
        // Sichtbar: Transformation entfernen – sonst sitzt ein fixes Mobile-Menü im Header falsch
        onComplete: () => !hidden && gsap.set(el, { clearProps: 'transform' }),
      });
    };
    const fin = () => {
      focusIn = true;
      set(false);
    };
    const fout = (e) => {
      if (!el.contains(e.relatedTarget)) focusIn = false;
    };
    el.addEventListener('focusin', fin);
    el.addEventListener('focusout', fout);
    el.classList.toggle('is-scrolled', window.scrollY > offset);
    ScrollTrigger.create({
      start: 0,
      end: 'max',
      onUpdate: (self) => {
        const y = self.scroll();
        el.classList.toggle('is-scrolled', y > offset);
        // Nicht verstecken: oben auf der Seite, bei Tastatur-Fokus oder offenem Webflow-Menü
        if (y <= offset || focusIn || el.querySelector('.w--open') || html.classList.contains('wfa-nav-open')) return set(false);
        set(self.direction === 1);
      },
    });
    return () => {
      el.removeEventListener('focusin', fin);
      el.removeEventListener('focusout', fout);
      el.classList.remove('is-scrolled');
    };
  };
  /*@end*/

  /*@block bg-color*/
  // Section färbt den Seitenhintergrund, solange sie die Bildschirmmitte abdeckt
  const bgGroups = new Map();
  A['bg-color'] = (el, o, ctx) => {
    const ds = el.dataset;
    const target = (ds.animTarget && document.querySelector(ds.animTarget)) || document.body;
    let g = bgGroups.get(target);
    if (!g) {
      const cs = getComputedStyle(target);
      g = {
        items: [],
        inline: { bg: target.style.backgroundColor, color: target.style.color },
        orig: { bg: cs.backgroundColor, color: cs.color },
      };
      bgGroups.set(target, g);
      gsap.set(html, { '--anim-bg': g.orig.bg, '--anim-text': g.orig.color });
    }
    const item = { bg: ds.animColor, color: ds.animTextColor, active: false };
    g.items.push(item);
    const reduce = ctx && ctx.conditions && ctx.conditions.reduce;
    const dur = reduce ? 0.2 : num(ds.animDuration, 0.6);
    const apply = () => {
      const act = g.items.filter((it) => it.active).pop();
      const bg = act && act.bg ? resolveColor(act.bg, target) : g.orig.bg;
      const color = act && act.color ? resolveColor(act.color, target) : g.orig.color;
      gsap.to(target, {
        backgroundColor: bg,
        color,
        duration: dur,
        ease: 'power2.out',
        overwrite: 'auto',
        // Ohne aktive Section: Inline-Farben wieder entfernen, damit Webflow-Styles gelten
        onComplete: act ? undefined : () => {
          target.style.backgroundColor = g.inline.bg;
          target.style.color = g.inline.color;
        },
      });
      gsap.to(html, { '--anim-bg': bg, '--anim-text': color, duration: dur, ease: 'power2.out', overwrite: 'auto' });
    };
    ScrollTrigger.create({
      trigger: el,
      start: ds.animStart || 'top 50%',
      end: ds.animEnd || 'bottom 50%',
      onToggle: (self) => {
        item.active = self.isActive;
        apply();
      },
    });
    return () => {
      g.items.splice(g.items.indexOf(item), 1);
      if (g.items.length) return;
      gsap.killTweensOf([target, html]);
      target.style.backgroundColor = g.inline.bg;
      target.style.color = g.inline.color;
      bgGroups.delete(target);
    };
  };
  /*@end*/

  /*@block cursor*/
  // Eigener Cursor: Element mit data-anim="cursor" (in Webflow gestaltet).
  // Klassen is-hover (über Links/Buttons) und is-text (über [data-cursor]).
  let cursorStyle = null;
  A['cursor'] = (el, o, ctx) => {
    if (!ctx || !ctx.conditions || !ctx.conditions.canHover) {
      gsap.set(el, { display: 'none' });
      return;
    }
    const ds = el.dataset;
    const lag = num(ds.animLag, 0.15);
    const scale = num(ds.animScale, 3);
    const textScale = num(ds.animTextScale, 1);
    const label = el.querySelector('[data-cursor-label]');
    gsap.set(el, { position: 'fixed', left: 0, top: 0, xPercent: -50, yPercent: -50, pointerEvents: 'none', zIndex: 9999, opacity: 0 });
    const xTo = gsap.quickTo(el, 'x', { duration: lag, ease: 'power3' });
    const yTo = gsap.quickTo(el, 'y', { duration: lag, ease: 'power3' });
    const hide = bool(ds.animHideNative);
    if (hide) {
      if (!cursorStyle) {
        cursorStyle = document.createElement('style');
        cursorStyle.textContent = 'html.wfa-cursor-hide, html.wfa-cursor-hide * { cursor: none !important; }';
        document.head.appendChild(cursorStyle);
      }
      html.classList.add('wfa-cursor-hide');
    }
    let shown = false;
    let state = '';
    let text = '';
    let lx = 0;
    let ly = 0;
    const update = (t) => {
      const tEl = t && t.closest ? t.closest('[data-cursor]') : null;
      const link = !tEl && t && t.closest ? t.closest('a, button, [role="button"], label, select, [data-cursor-hover]') : null;
      const next = tEl ? 'text' : link ? 'hover' : '';
      const nt = tEl ? tEl.getAttribute('data-cursor') : '';
      if (next === state && nt === text) return;
      state = next;
      text = nt;
      el.classList.toggle('is-hover', next === 'hover');
      el.classList.toggle('is-text', next === 'text');
      if (label) label.textContent = nt;
      gsap.to(el, { scale: next === 'hover' ? scale : next === 'text' ? textScale : 1, duration: 0.35, ease: 'power3.out', overwrite: 'auto' });
    };
    const move = (e) => {
      if (e.pointerType === 'touch') return;
      lx = e.clientX;
      ly = e.clientY;
      if (!shown) {
        shown = true;
        gsap.set(el, { x: lx, y: ly });
        gsap.to(el, { opacity: 1, duration: 0.3 });
      }
      xTo(lx);
      yTo(ly);
      update(e.target);
    };
    const out = () => {
      shown = false;
      gsap.to(el, { opacity: 0, duration: 0.3 });
    };
    // Beim Scrollen ohne Mausbewegung ändert sich, was unter dem Cursor liegt
    const onScroll = () => shown && update(document.elementFromPoint(lx, ly));
    document.addEventListener('pointermove', move, { passive: true });
    html.addEventListener('mouseleave', out);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      document.removeEventListener('pointermove', move);
      html.removeEventListener('mouseleave', out);
      window.removeEventListener('scroll', onScroll);
      el.classList.remove('is-hover', 'is-text');
      html.classList.remove('wfa-cursor-hide');
    };
  };
  /*@end*/

  /*@block smooth-scroll*/
  // Weiches Scrollen mit Mausrad. Tastatur, Scrollbar und Touch bleiben nativ.
  // Aktivieren: WFAnimConfig.smoothScroll = true (oder Zahl 0.05–0.3) bzw. data-anim-smooth am <body>
  const smooth = (() => {
    let on = false;
    let lerp = 0.1;
    let cur = 0;
    let target = 0;
    let moving = false;
    const max = () => document.documentElement.scrollHeight - window.innerHeight;
    const nested = (node, dy) => {
      for (let n = node; n && n.nodeType === 1 && n !== document.body && n !== html; n = n.parentElement) {
        if (n.hasAttribute('data-anim-native-scroll')) return true;
        const oy = getComputedStyle(n).overflowY;
        if ((oy === 'auto' || oy === 'scroll') && n.scrollHeight > n.clientHeight) {
          if ((dy > 0 && n.scrollTop + n.clientHeight < n.scrollHeight - 1) || (dy < 0 && n.scrollTop > 0)) return true;
        }
      }
      return false;
    };
    const locked = () => getComputedStyle(document.body).overflow === 'hidden' || getComputedStyle(html).overflow === 'hidden';
    const onWheel = (e) => {
      if (e.ctrlKey || e.defaultPrevented || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      if (locked() || nested(e.target, e.deltaY)) return;
      e.preventDefault();
      let dy = e.deltaY;
      if (e.deltaMode === 1) dy *= 40;
      else if (e.deltaMode === 2) dy *= window.innerHeight;
      if (!moving) cur = target = window.scrollY;
      target = Math.max(0, Math.min(max(), target + dy));
      moving = true;
    };
    const onScroll = () => {
      if (!moving) cur = target = window.scrollY;
    };
    const onKey = () => {
      moving = false;
    };
    const loop = (time, dt) => {
      if (!moving) return;
      const k = 1 - Math.pow(1 - lerp, (dt || 16.7) / 16.7);
      cur += (target - cur) * k;
      if (Math.abs(target - cur) < 0.5) {
        cur = target;
        moving = false;
      }
      window.scrollTo({ top: cur, behavior: 'instant' });
    };
    return {
      start(l) {
        lerp = Math.min(0.5, Math.max(0.02, num(l, 0.1)));
        if (on) return;
        on = true;
        cur = target = window.scrollY;
        window.addEventListener('wheel', onWheel, { passive: false });
        window.addEventListener('scroll', onScroll, { passive: true });
        window.addEventListener('keydown', onKey);
        gsap.ticker.add(loop);
      },
      stop() {
        if (!on) return;
        on = false;
        moving = false;
        window.removeEventListener('wheel', onWheel);
        window.removeEventListener('scroll', onScroll);
        window.removeEventListener('keydown', onKey);
        gsap.ticker.remove(loop);
      },
      // Nach einem Sprung der Seite (z. B. deck-grid mit once): Ziel an die neue Position setzen
      sync() {
        moving = false;
        cur = target = window.scrollY;
      },
      get active() {
        return on;
      },
    };
  })();
  /*@end*/

  /* ------------------------------------------------------------------ */
  /*  Preloader, Video, Scrollytelling, Menü, Akkordeon                  */
  /* ------------------------------------------------------------------ */
  /*@block preloader*/
  // Overlay beim ersten Laden. In Webflow: Element auf Display none stellen –
  // der Head Code zeigt es, solange die Seite lädt.
  // Kinder: [data-preloader-counter] (0–100) und [data-preloader-bar] (Balken)
  A['preloader'] = (el, o, ctx) => {
    if (html.classList.contains('wfa-preloaded')) return resolvePre();
    const ds = el.dataset;
    const reduce = ctx && ctx.conditions && ctx.conditions.reduce;
    const counter = el.querySelector('[data-preloader-counter]');
    const bar = el.querySelector('[data-preloader-bar]');
    const prevOverflow = html.style.overflow;
    html.style.overflow = 'hidden';
    const state = { p: 0 };
    const render = () => {
      if (counter) counter.textContent = Math.round(state.p);
      if (bar) gsap.set(bar, { scaleX: state.p / 100, transformOrigin: 'left center' });
    };
    render();
    const finish = () => {
      html.classList.add('wfa-preloaded');
      html.style.overflow = prevOverflow;
      gsap.set(el, { clearProps: 'opacity,transform' });
      if (ds.animOnce === 'session') {
        try { sessionStorage.setItem('wfa-preloaded', '1'); } catch (_) {}
      }
      refresh();
    };
    const exit = () => {
      resolvePre(); // Intro-Animationen starten, während der Preloader verschwindet
      const t = ds.animExit || 'slide-up';
      const vars = reduce || t === 'fade' ? { opacity: 0 } : t === 'slide-down' ? { yPercent: 100 } : { yPercent: -100 };
      gsap.to(el, Object.assign({ duration: reduce ? 0.3 : num(ds.animExitDuration, 0.9), ease: 'power3.inOut', onComplete: finish }, vars));
    };
    const loaded = new Promise((r) => (document.readyState === 'complete' ? r() : window.addEventListener('load', r, { once: true })));
    const timeout = new Promise((r) => setTimeout(r, num(ds.animMax, 6) * 1000));
    const counted = new Promise((r) => gsap.to(state, { p: 90, duration: reduce ? 0 : num(ds.animDuration, 1.5), ease: 'power1.out', onUpdate: render, onComplete: r }));
    Promise.all([Promise.race([loaded, timeout]), counted]).then(() => {
      gsap.to(state, { p: 100, duration: reduce ? 0 : 0.35, ease: 'power1.out', onUpdate: render, onComplete: () => gsap.delayedCall(reduce ? 0 : 0.2, exit) });
    });
    return () => {
      html.style.overflow = prevOverflow;
    };
  };
  /*@end*/

  /*@block video*/
  // Video spielt nur, solange es im Bild ist. An <video> oder an einen Wrapper
  // (z. B. Webflow Background Video).
  A['video'] = (el, o, ctx) => {
    const ds = el.dataset;
    const vids = el.tagName === 'VIDEO' ? [el] : Array.from(el.querySelectorAll('video'));
    if (!vids.length) return warn('video: kein <video> gefunden', el);
    const reduce = ctx && ctx.conditions && ctx.conditions.reduce;
    const restart = bool(ds.animRestart);
    vids.forEach((v) => {
      v.muted = true;
      v.playsInline = true;
      v.setAttribute('playsinline', '');
    });
    const play = () => vids.forEach((v) => {
      if (restart) v.currentTime = 0;
      const p = v.play();
      if (p && p.catch) p.catch(() => {});
    });
    const pause = () => vids.forEach((v) => v.pause());
    pause();
    // Bei "Bewegung reduzieren" kein Autoplay (außer data-anim-reduced="play")
    if (reduce && ds.animReduced !== 'play') return;
    ScrollTrigger.create({
      trigger: el,
      start: ds.animStart || 'top bottom',
      end: ds.animEnd || 'bottom top',
      onToggle: (self) => (self.isActive ? play() : pause()),
    });
    return pause;
  };
  /*@end*/

  /*@block scrolly*/
  // Scrollytelling: Textabschnitte [data-scrolly-step], daneben stehende Medien
  // [data-scrolly-media]. Der aktive Abschnitt zeigt sein Bild.
  A['scrolly'] = (el, o, ctx) => {
    const ds = el.dataset;
    const steps = Array.from(el.querySelectorAll('[data-scrolly-step]'));
    const media = Array.from(el.querySelectorAll('[data-scrolly-media]'));
    if (!steps.length) return warn('scrolly: keine Elemente mit data-scrolly-step', el);
    const reduce = ctx && ctx.conditions && ctx.conditions.reduce;
    const dur = reduce ? 0 : num(ds.animDuration, 0.6);
    const dim = num(ds.animDim, 0.35);
    const box = media.length ? media[0].parentElement : null;
    if (box) {
      // Medien-Spalte festkleben, falls in Webflow nicht schon sticky
      let stuck = false;
      for (let n = box; n && n !== el; n = n.parentElement) if (getComputedStyle(n).position === 'sticky') stuck = true;
      if (!stuck && ds.animSticky !== 'false') gsap.set(box, { position: 'sticky', top: ds.animTop || '15vh', alignSelf: 'start' });
      else if (getComputedStyle(box).position === 'static') gsap.set(box, { position: 'relative' });
      media.forEach((m, i) => i && gsap.set(m, { position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', opacity: 0 }));
    }
    let cur = -1;
    const setActive = (i, instant) => {
      if (i === cur) return;
      const d = instant ? 0 : dur;
      const prevMedia = Math.min(Math.max(cur, 0), media.length - 1);
      cur = i;
      steps.forEach((s, j) => {
        s.classList.toggle('is-active', j === i);
        if (dim < 1) gsap.to(s, { opacity: j === i ? 1 : dim, duration: d, overwrite: 'auto' });
      });
      const mi = Math.min(i, media.length - 1);
      media.forEach((m, j) => {
        if (j === mi) {
          if (mi !== prevMedia && !instant) gsap.fromTo(m, { scale: 1.04 }, { scale: 1, duration: d * 1.4, ease: 'power3.out', overwrite: 'auto' });
          gsap.to(m, { opacity: 1, duration: d, overwrite: false });
        } else gsap.to(m, { opacity: 0, duration: d, overwrite: false });
      });
    };
    setActive(0, true);
    steps.forEach((s, i) => ScrollTrigger.create({
      trigger: s,
      start: ds.animStart || 'top center',
      end: ds.animEnd || 'bottom center',
      onToggle: (self) => self.isActive && setActive(i),
    }));
    return () => steps.forEach((s) => s.classList.remove('is-active'));
  };
  /*@end*/

  /*@block menu*/
  // Menü-Links erscheinen nacheinander, sobald das Menü aufgeht.
  // Webflow Navbar: an das Nav Menu. Eigene Menüs: an das Panel, das ein- und ausgeblendet wird.
  A['menu'] = (el, o) => {
    const marked = el.querySelectorAll('[data-anim-item]');
    const list = marked.length ? Array.from(marked) : Array.from(el.querySelectorAll('a'));
    if (!list.length) return;
    const type = el.dataset.animStaggerType || 'fade-up';
    const from = fromState(REVEALS.includes(type) ? type : 'fade-up', el, o);
    const hasStagger = el.dataset.animStagger !== undefined;
    const visible = () => {
      if (el.hasAttribute('data-nav-menu-open')) return true;
      const cs = getComputedStyle(el);
      return cs.display !== 'none' && cs.visibility !== 'hidden' && el.getClientRects().length > 0;
    };
    let open = visible();
    // Direkt im Mutation-Callback prüfen (vor dem nächsten Zeichnen) – so blitzen die Links nie kurz auf
    const check = () => {
      const now = visible();
      if (now === open) return;
      open = now;
      if (open) {
        gsap.fromTo(list, from, Object.assign(toState(from), {
          duration: o.duration,
          ease: o.ease,
          delay: el.dataset.animDelay !== undefined ? o.delay : 0.15,
          stagger: hasStagger ? o.stagger : 0.06,
          overwrite: true,
        }));
      }
    };
    const mo = new MutationObserver(check);
    // Menü selbst und drei Ebenen darüber beobachten (Webflow, Interactions, eigene Skripte)
    for (let n = el, i = 0; n && n !== document.body && i < 4; n = n.parentElement, i++) {
      mo.observe(n, { attributes: true, attributeFilter: ['style', 'class', 'hidden', 'data-nav-menu-open'] });
    }
    return () => mo.disconnect();
  };
  /*@end*/

  /*@block accordion*/
  // Akkordeon: [data-accordion-item] mit [data-accordion-trigger], [data-accordion-content]
  // und optional [data-accordion-icon]. Offene Einträge bekommen die Klasse is-open.
  let accId = 0;
  A['accordion'] = (el, o, ctx) => {
    const ds = el.dataset;
    const reduce = ctx && ctx.conditions && ctx.conditions.reduce;
    const dur = reduce ? 0 : num(ds.animDuration, 0.45);
    const ease = ds.animEase || 'power3.inOut';
    const single = ds.animSingle !== 'false';
    const rot = num(ds.animRotate, 45);
    const openIdx = ds.animOpen === 'all' ? 'all' : num(ds.animOpen, 0) - 1;
    const added = [];
    const parts = Array.from(el.querySelectorAll('[data-accordion-item]')).map((item) => {
      const trig = item.querySelector('[data-accordion-trigger]');
      const content = item.querySelector('[data-accordion-content]');
      if (!trig || !content) {
        warn('accordion: Eintrag ohne data-accordion-trigger oder data-accordion-content', item);
        return null;
      }
      if (!content.id) {
        content.id = 'wfa-acc-' + ++accId;
        added.push([content, 'id']);
      }
      trig.setAttribute('aria-controls', content.id);
      added.push([trig, 'aria-controls'], [trig, 'aria-expanded']);
      if (trig.tagName !== 'BUTTON') {
        if (!trig.hasAttribute('role')) {
          trig.setAttribute('role', 'button');
          added.push([trig, 'role']);
        }
        if (!trig.hasAttribute('tabindex')) {
          trig.setAttribute('tabindex', '0');
          added.push([trig, 'tabindex']);
        }
      }
      return { item, trig, content, icon: item.querySelector('[data-accordion-icon]'), open: false };
    }).filter(Boolean);
    if (!parts.length) return;
    let refreshCall;
    const setOpen = (p, open, instant) => {
      p.open = open;
      p.item.classList.toggle('is-open', open);
      p.trig.setAttribute('aria-expanded', String(open));
      const d = instant ? 0 : dur;
      gsap.to(p.content, {
        height: open ? 'auto' : 0,
        duration: d,
        ease,
        overwrite: true,
        onComplete: () => {
          // Höhe hat sich geändert – Positionen der übrigen Scroll-Animationen neu berechnen
          if (refreshCall) refreshCall.kill();
          refreshCall = gsap.delayedCall(0.05, refresh);
        },
      });
      if (p.icon) gsap.to(p.icon, { rotation: open ? rot : 0, duration: d, ease, overwrite: true });
    };
    gsap.set(parts.map((p) => p.content), { overflow: 'hidden' });
    parts.forEach((p, i) => setOpen(p, openIdx === 'all' || openIdx === i, true));
    const toggle = (p) => {
      const next = !p.open;
      if (next && single) parts.forEach((q) => q !== p && q.open && setOpen(q, false));
      setOpen(p, next);
    };
    const onClick = (e) => {
      const p = parts.find((q) => q.trig.contains(e.target));
      if (!p) return;
      if (p.trig.tagName === 'A') e.preventDefault();
      toggle(p);
    };
    const onKey = (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const p = parts.find((q) => q.trig === e.target);
      if (!p || p.trig.tagName === 'BUTTON') return;
      e.preventDefault();
      toggle(p);
    };
    el.addEventListener('click', onClick);
    el.addEventListener('keydown', onKey);
    return () => {
      el.removeEventListener('click', onClick);
      el.removeEventListener('keydown', onKey);
      added.forEach(([n, a]) => n.removeAttribute(a));
      parts.forEach((p) => p.item.classList.remove('is-open'));
    };
  };
  /*@end*/

  /* ------------------------------------------------------------------ */
  /*  Navigation: data-nav am Header                                     */
  /*  [data-nav-toggle] Burger · [data-nav-menu] Menü-Panel              */
  /*  [data-nav-dropdown] mit [data-nav-dropdown-toggle] und             */
  /*  [data-nav-dropdown-list] · [data-nav-indicator] · [data-nav-backdrop] */
  /*  Sections: [data-nav-theme="dark"] → Klasse is-dark am Header       */
  /* ------------------------------------------------------------------ */
  /*@block nav*/
  const NAV_FOCUS = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
  let navUid = 0;
  const visibleEl = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';

  const bindNav = (nav, reduce) => {
    const ds = nav.dataset;
    const bp = num(ds.navBreakpoint, 991);
    const toggle = nav.querySelector('[data-nav-toggle]');
    const menu = nav.querySelector('[data-nav-menu]');
    const backdrop = nav.querySelector('[data-nav-backdrop]');
    const ind = nav.querySelector('[data-nav-indicator]');
    const modal = ds.navModal !== 'false';
    const lock = modal && ds.navScrollLock !== 'false';
    const dur = reduce ? 0 : num(ds.navDuration, 0.6);
    const added = [];
    const offs = [];
    const on = (t, ev, fn, opt) => {
      t.addEventListener(ev, fn, opt);
      offs.push(() => t.removeEventListener(ev, fn, opt));
    };
    const setAttr = (el, name, value) => {
      if (!el.hasAttribute(name)) added.push([el, name]);
      el.setAttribute(name, value);
    };
    const ensureId = (el, prefix) => {
      if (!el.id) {
        el.id = `${prefix}-${++navUid}`;
        added.push([el, 'id']);
      }
      return el.id;
    };
    const asButton = (el) => {
      if (el.tagName === 'BUTTON') return;
      if (!el.hasAttribute('role')) setAttr(el, 'role', 'button');
      if (!(el.tagName === 'A' && el.hasAttribute('href')) && !el.hasAttribute('tabindex')) setAttr(el, 'tabindex', '0');
    };
    const realLink = (el) => el.tagName === 'A' && el.getAttribute('href') && el.getAttribute('href') !== '#';
    let mobile = false;

    if (toggle && !menu) warn('nav: data-nav-toggle ohne data-nav-menu', nav);

    /* ---------- Dropdowns: Desktop Hover/Klick, Mobile Akkordeon ---------- */
    const drops = Array.from(nav.querySelectorAll('[data-nav-dropdown]')).map((d) => {
      const t = d.querySelector('[data-nav-dropdown-toggle]');
      const l = d.querySelector('[data-nav-dropdown-list]');
      if (!t || !l) {
        warn('nav: Dropdown ohne data-nav-dropdown-toggle oder data-nav-dropdown-list', d);
        return null;
      }
      setAttr(t, 'aria-controls', ensureId(l, 'wfa-nav-list'));
      setAttr(t, 'aria-expanded', 'false');
      asButton(t);
      return { d, t, l, icon: d.querySelector('[data-nav-dropdown-icon]'), open: false, hover: false, timer: 0 };
    }).filter(Boolean);

    const dropSet = (p, open, instant) => {
      clearTimeout(p.timer);
      if (p.open === open && !instant) return;
      p.open = open;
      p.d.classList.toggle('is-open', open);
      p.t.setAttribute('aria-expanded', String(open));
      const d = instant || reduce ? 0 : 0.35;
      const hide = () => !p.open && gsap.set(p.l, { visibility: 'hidden' });
      if (open) gsap.set(p.l, { visibility: 'visible' });
      if (mobile) gsap.to(p.l, { height: open ? 'auto' : 0, opacity: open ? 1 : 0, duration: d, ease: 'power3.inOut', overwrite: true, onComplete: hide });
      else gsap.to(p.l, { opacity: open ? 1 : 0, y: open ? 0 : -8, duration: d, ease: 'power3.out', overwrite: true, onComplete: hide });
      if (p.icon) gsap.to(p.icon, { rotation: open ? num(ds.navIconRotate, 180) : 0, duration: d, overwrite: true });
    };
    const dropOpen = (p) => {
      drops.forEach((q) => q !== p && q.open && dropSet(q, false));
      dropSet(p, true);
    };
    drops.forEach((p) => {
      on(p.t, 'click', (e) => {
        if (p.t.tagName === 'A' && (mobile || !realLink(p.t))) e.preventDefault();
        if (!mobile && p.hover) return dropOpen(p);
        if (p.open) dropSet(p, false);
        else dropOpen(p);
      });
      on(p.t, 'keydown', (e) => {
        if ((e.key === 'Enter' || e.key === ' ') && p.t.tagName !== 'BUTTON' && !realLink(p.t)) {
          e.preventDefault();
          if (p.open) dropSet(p, false);
          else dropOpen(p);
        }
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          dropOpen(p);
          const f = p.l.querySelector(NAV_FOCUS);
          if (f) f.focus();
        }
      });
      on(p.d, 'keydown', (e) => {
        if (e.key === 'Escape' && p.open) {
          e.stopPropagation();
          dropSet(p, false);
          p.t.focus();
          return;
        }
        if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && p.l.contains(e.target)) {
          e.preventDefault();
          const list = Array.from(p.l.querySelectorAll(NAV_FOCUS));
          const i = list.indexOf(e.target);
          const n = list[(i + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length];
          if (n) n.focus();
        }
      });
      on(p.d, 'focusout', (e) => {
        if (!mobile && !p.d.contains(e.relatedTarget)) dropSet(p, false);
      });
      on(p.d, 'pointerenter', (e) => {
        if (mobile || e.pointerType === 'touch') return;
        p.hover = true;
        clearTimeout(p.timer);
        p.timer = setTimeout(() => dropOpen(p), num(ds.navHoverDelay, 80));
      });
      on(p.d, 'pointerleave', (e) => {
        if (mobile || e.pointerType === 'touch') return;
        p.hover = false;
        clearTimeout(p.timer);
        p.timer = setTimeout(() => dropSet(p, false), num(ds.navCloseDelay, 200));
      });
    });

    /* ---------- Mobile-Menü ---------- */
    let open = false;
    let onMenuToggle = () => {};
    let tl = null;
    let ownLabel = false;
    let prevOverflow = '';
    const inerted = [];
    const labelOpen = ds.navLabelOpen || 'Menü öffnen';
    const labelClose = ds.navLabelClose || 'Menü schließen';
    if (toggle && menu) {
      setAttr(toggle, 'aria-controls', ensureId(menu, 'wfa-nav-menu'));
      setAttr(toggle, 'aria-expanded', 'false');
      if (!toggle.textContent.trim() && !toggle.hasAttribute('aria-label')) {
        setAttr(toggle, 'aria-label', labelOpen);
        ownLabel = true;
      }
      asButton(toggle);
    }
    // Burger-Linien: [data-nav-burger-line] oder leere Kinder des Burgers
    const lines = !toggle
      ? []
      : toggle.querySelectorAll('[data-nav-burger-line]').length
        ? Array.from(toggle.querySelectorAll('[data-nav-burger-line]'))
        : Array.from(toggle.children).filter((c) => !c.textContent.trim());
    const burger = (o, instant) => {
      if (lines.length < 2 || ds.navBurger === 'false') return;
      const d = instant || reduce ? 0 : 0.4;
      const c = (el) => el.offsetTop + el.offsetHeight / 2;
      const first = lines[0];
      const last = lines[lines.length - 1];
      const mid = (c(first) + c(last)) / 2;
      gsap.to(first, { y: o ? mid - c(first) : 0, rotation: o ? 45 : 0, duration: d, ease: 'power3.inOut', overwrite: true });
      gsap.to(last, { y: o ? mid - c(last) : 0, rotation: o ? -45 : 0, duration: d, ease: 'power3.inOut', overwrite: true });
      lines.slice(1, -1).forEach((l) => gsap.to(l, { opacity: o ? 0 : 1, duration: d * 0.5, overwrite: true }));
    };
    const navItems = () => {
      const marked = menu.querySelectorAll('[data-nav-item]');
      if (marked.length) return Array.from(marked);
      return Array.from(menu.querySelectorAll('a, [data-nav-dropdown-toggle]')).filter((a) => !a.closest('[data-nav-dropdown-list]'));
    };
    // Alles außerhalb der Navigation für Tastatur und Screenreader sperren
    const setInert = (v) => {
      if (!v) return inerted.splice(0).forEach((s) => s.removeAttribute('inert'));
      for (let n = nav; n && n !== document.body && n.parentElement; n = n.parentElement) {
        Array.from(n.parentElement.children).forEach((sib) => {
          if (sib === n || sib.hasAttribute('inert') || /^(SCRIPT|STYLE|LINK|TEMPLATE|NOSCRIPT)$/.test(sib.tagName)) return;
          sib.setAttribute('inert', '');
          inerted.push(sib);
        });
      }
    };
    const panel = (v) => {
      switch (v) {
        case 'side': return [{ xPercent: 100 }, { xPercent: 0 }];
        case 'side-left': return [{ xPercent: -100 }, { xPercent: 0 }];
        case 'fade': return [{ opacity: 0 }, { opacity: 1 }];
        case 'circle': {
          const r = menu.getBoundingClientRect();
          const t = (toggle || menu).getBoundingClientRect();
          const x = t.left + t.width / 2 - r.left;
          const y = t.top + t.height / 2 - r.top;
          const rad = Math.hypot(Math.max(x, r.width - x), Math.max(y, r.height - y));
          return [{ clipPath: `circle(0px at ${x}px ${y}px)` }, { clipPath: `circle(${rad}px at ${x}px ${y}px)` }];
        }
        default: return [{ clipPath: 'inset(0% 0% 100% 0%)' }, { clipPath: 'inset(0% 0% 0% 0%)' }];
      }
    };
    const resetPanel = () => {
      gsap.set(menu, { clearProps: 'transform,opacity,clipPath' });
      gsap.set(navItems(), { clearProps: 'opacity,transform' });
    };
    const setOpen = (want, instant) => {
      if (!menu || (!mobile && want) || want === open) return;
      open = want;
      nav.classList.toggle('is-open', open);
      // Am Panel bleibt is-open beim Schließen bis zum Ende der Animation (für Combo-Klassen in Webflow)
      if (open) menu.classList.add('is-open');
      html.classList.toggle('wfa-nav-open', open);
      if (toggle) {
        toggle.setAttribute('aria-expanded', String(open));
        if (ownLabel) toggle.setAttribute('aria-label', open ? labelClose : labelOpen);
      }
      burger(open, instant);
      onMenuToggle(open);
      if (tl) tl.kill();
      const items = navItems();
      if (open) {
        // Panel und Overlay dürfen in Webflow auf Display none stehen (sauber im Designer
        // und für Kunden im Editor) – die Library blendet sie beim Öffnen ein
        menu.style.display = '';
        if (getComputedStyle(menu).display === 'none') menu.style.display = ds.navMenuDisplay || 'flex';
        if (backdrop) {
          backdrop.style.display = '';
          if (getComputedStyle(backdrop).display === 'none') backdrop.style.display = 'block';
        }
        if (lock) {
          prevOverflow = html.style.overflow;
          html.style.overflow = 'hidden';
        }
        if (modal) setInert(true);
        const [from, to] = panel(nav.dataset.navOpen || 'down');
        tl = gsap.timeline();
        tl.fromTo(menu, from, Object.assign({ duration: dur, ease: 'power3.inOut' }, to));
        if (backdrop) tl.fromTo(backdrop, { autoAlpha: 0 }, { autoAlpha: 1, duration: dur }, 0);
        if (items.length && !reduce) {
          // Links einblenden: Abstand (stagger), Dauer je Link, Start nach Öffnen, Weg
          tl.fromTo(
            items,
            { opacity: 0, y: toPx(ds.navItemDistance || '24px') },
            {
              opacity: 1,
              y: 0,
              duration: num(ds.navItemDuration, 0.5),
              ease: ds.navItemEase || 'power3.out',
              stagger: num(ds.navStagger, 0.06),
            },
            num(ds.navItemDelay, dur * 0.45)
          );
        }
        if (modal) {
          const f = items.find((i) => i.matches(NAV_FOCUS)) || menu.querySelector(NAV_FOCUS);
          if (f) f.focus({ preventScroll: true });
        }
      } else {
        if (lock) html.style.overflow = prevOverflow;
        if (modal) setInert(false);
        drops.forEach((p) => p.open && dropSet(p, false, true));
        if (menu.contains(document.activeElement) && toggle) toggle.focus({ preventScroll: true });
        const [from] = panel(nav.dataset.navOpen || 'down');
        const done = () => {
          if (open) return;
          menu.classList.remove('is-open');
          menu.style.display = mobile ? 'none' : '';
          if (backdrop) backdrop.style.display = '';
          resetPanel();
        };
        if (instant) return done();
        tl = gsap.timeline({ onComplete: done });
        tl.to(menu, Object.assign({ duration: dur * 0.8, ease: 'power3.inOut' }, from));
        if (backdrop) tl.to(backdrop, { autoAlpha: 0, duration: dur * 0.8 }, 0);
      }
    };
    if (toggle && menu) {
      on(toggle, 'click', (e) => {
        e.preventDefault();
        setOpen(!open);
      });
      on(toggle, 'keydown', (e) => {
        if ((e.key === 'Enter' || e.key === ' ') && toggle.tagName !== 'BUTTON') {
          e.preventDefault();
          setOpen(!open);
        }
      });
      // Klick auf einen Link im Menü schließt es (wichtig bei Ankerlinks)
      on(menu, 'click', (e) => {
        const a = e.target.closest && e.target.closest('a[href]');
        if (a && open && !a.matches('[data-nav-dropdown-toggle]')) setOpen(false);
      });
      if (backdrop) on(backdrop, 'click', () => setOpen(false));
      on(document, 'keydown', (e) => {
        if (e.key === 'Escape' && open) {
          setOpen(false);
          if (toggle) toggle.focus({ preventScroll: true });
        }
      });
      // Fokusfalle: Tab bleibt im offenen Menü
      on(nav, 'keydown', (e) => {
        if (!open || !modal || e.key !== 'Tab') return;
        const f = Array.from(nav.querySelectorAll(NAV_FOCUS)).filter(visibleEl);
        if (!f.length) return;
        const first = f[0];
        const last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      });
    }

    /* ---------- Desktop / Mobile umschalten ---------- */
    const mmNav = gsap.matchMedia();
    // "always" sorgt dafür, dass die Funktion auch auf dem Desktop läuft
    mmNav.add({ always: 'all', isMobile: `(max-width: ${bp}px)` }, (c) => {
      mobile = c.conditions.isMobile;
      if (menu) {
        menu.classList.toggle('is-static', !mobile);
        menu.style.display = mobile ? 'none' : '';
      }
      if (backdrop) gsap.set(backdrop, { autoAlpha: 0 });
      drops.forEach((p) => {
        p.open = false;
        p.d.classList.remove('is-open');
        p.t.setAttribute('aria-expanded', 'false');
        if (mobile) gsap.set(p.l, { visibility: 'hidden', opacity: 0, height: 0, overflow: 'hidden' });
        else gsap.set(p.l, { visibility: 'hidden', opacity: 0, y: -8 });
      });
      if (ind) gsap.set(ind, { display: mobile ? 'none' : '' });
      return () => {
        setOpen(false, true);
        burger(false, true);
        drops.forEach((p) => {
          clearTimeout(p.timer);
          gsap.killTweensOf(p.l);
        });
        if (menu) {
          menu.style.display = '';
          menu.classList.remove('is-static', 'is-open');
        }
      };
    });

    /* ---------- Gleitender Indikator ---------- */
    if (ind) {
      const box = ind.parentElement;
      const pill = ds.navIndicator === 'pill' || ind.dataset.navIndicator === 'pill';
      const links = () => Array.from(box.querySelectorAll('a, [data-nav-dropdown-toggle]')).filter((a) => !a.closest('[data-nav-dropdown-list]'));
      if (getComputedStyle(box).position === 'static') gsap.set(box, { position: 'relative' });
      if (getComputedStyle(ind).position === 'static') gsap.set(ind, pill ? { position: 'absolute', top: 0 } : { position: 'absolute', bottom: 0 });
      gsap.set(ind, { left: 0, pointerEvents: 'none', opacity: 0 });
      const current = () => links().find((a) => a.classList.contains('w--current') || a.classList.contains('is-active') || a.getAttribute('aria-current'));
      let hovering = null;
      const moveTo = (a, instant) => {
        if (mobile) return;
        if (!a) return gsap.to(ind, { opacity: 0, duration: instant || reduce ? 0 : 0.25, overwrite: 'auto' });
        const br = box.getBoundingClientRect();
        const r = a.getBoundingClientRect();
        const v = { x: r.left - br.left, width: r.width, opacity: 1, duration: instant || reduce ? 0 : 0.45, ease: 'power3.out', overwrite: 'auto' };
        if (pill) Object.assign(v, { y: r.top - br.top, height: r.height });
        gsap.to(ind, v);
      };
      on(box, 'pointerover', (e) => {
        const a = e.target.closest && e.target.closest('a, [data-nav-dropdown-toggle]');
        if (a && links().includes(a) && a !== hovering) {
          hovering = a;
          moveTo(a);
        }
      });
      on(box, 'pointerleave', () => {
        hovering = null;
        moveTo(current());
      });
      on(box, 'focusin', (e) => links().includes(e.target) && moveTo(e.target));
      on(box, 'focusout', (e) => !box.contains(e.relatedTarget) && moveTo(current()));
      on(nav, 'wfa:navchange', () => !hovering && moveTo(current()));
      if (window.ResizeObserver) {
        const ro = new ResizeObserver(() => moveTo(hovering || current(), true));
        ro.observe(box);
        offs.push(() => ro.disconnect());
      }
      moveTo(current(), true);
    }

    /* ---------- Scroll-Spy (data-nav-spy) ---------- */
    const spied = [];
    if (bool(ds.navSpy)) {
      const pairs = Array.from(nav.querySelectorAll('a[href*="#"]'))
        .map((a) => {
          let u;
          try {
            u = new URL(a.getAttribute('href'), window.location.href);
          } catch (_) {
            return null;
          }
          if (u.pathname !== window.location.pathname || u.hash.length < 2) return null;
          const t = document.getElementById(decodeURIComponent(u.hash.slice(1)));
          return t ? { a, t } : null;
        })
        .filter(Boolean);
      let act = null;
      const setAct = (t) => {
        if (act === t) return;
        act = t;
        pairs.forEach((q) => {
          const isOn = q.t === t;
          q.a.classList.toggle('is-active', isOn);
          if (isOn) q.a.setAttribute('aria-current', 'location');
          else if (q.a.getAttribute('aria-current') === 'location') q.a.removeAttribute('aria-current');
        });
        nav.dispatchEvent(new CustomEvent('wfa:navchange'));
      };
      const targets = Array.from(new Set(pairs.map((p) => p.t)));
      targets.forEach((t) =>
        ScrollTrigger.create({
          trigger: t,
          start: 'top center',
          end: 'bottom center',
          refreshPriority: -1, // nach Pins weiter oben berechnen
          onToggle: (self) => {
            if (self.isActive) setAct(t);
            else if (act === t) setAct(null);
          },
        })
      );
      spied.push(...pairs.map((p) => p.a));
    }

    /* ---------- Nav-Farbe passend zur Section ---------- */
    // An der Nav: data-nav-theme-dark="transparent, #ffffff" (Hintergrund, Schrift, optional Rahmen)
    // An der Section: data-nav-theme="dark" → Farben werden animiert, Klasse is-dark kommt dazu
    let theme = null;
    const themes = {};
    // Kommas innerhalb von Klammern (rgba, var) nicht trennen
    const splitList = (v) => {
      const out = [];
      let depth = 0;
      let cur = '';
      for (const ch of v) {
        if (ch === '(') depth++;
        if (ch === ')') depth--;
        if (ch === ',' && depth === 0) {
          out.push(cur.trim());
          cur = '';
        } else cur += ch;
      }
      out.push(cur.trim());
      return out.map((x) => x || undefined);
    };
    Array.from(nav.attributes).forEach((a) => {
      const m = /^data-nav-theme-(.+)$/.exec(a.name);
      if (!m || m[1] === 'duration' || m[1] === 'at') return;
      const [bg, color, border] = splitList(a.value);
      themes[m[1]] = { bg, color, border };
    });
    const themed = Array.from(document.querySelectorAll('[data-nav-theme]'));
    const usesColors = Object.keys(themes).length > 0;
    const usesBorder = Object.values(themes).some((t) => t.border);
    const tDur = reduce ? 0 : num(ds.navThemeDuration, 0.25);
    let themeTween = null;
    let frozen = false;
    let lastDir = 1;
    // Standardfarben aus Webflow lesen (Inline-Farben kurz entfernen)
    const readDefault = () => {
      const st = nav.style;
      const saved = [st.backgroundColor, st.color, st.borderColor];
      st.backgroundColor = st.color = '';
      if (usesBorder) st.borderColor = '';
      const cs = getComputedStyle(nav);
      const d = { bg: cs.backgroundColor, color: cs.color, border: cs.borderBottomColor };
      [st.backgroundColor, st.color] = saved;
      if (usesBorder) st.borderColor = saved[2];
      return d;
    };
    const clearColors = () => {
      nav.style.backgroundColor = '';
      nav.style.color = '';
      if (usesBorder) nav.style.borderColor = '';
    };
    const applyTheme = (th, instant) => {
      if (th === theme && !instant) return;
      if (theme) nav.classList.remove('is-' + theme);
      theme = th;
      if (theme) nav.classList.add('is-' + theme);
      if (!usesColors) return;
      if (themeTween) themeTween.kill();
      const d = instant ? 0 : tDur;
      const t = theme && themes[theme];
      const target = t ? { bg: t.bg, color: t.color, border: t.border } : readDefault();
      const v = { duration: d, ease: 'power2.out' };
      if (t ? t.bg : true) v.backgroundColor = resolveColor(target.bg, nav);
      if (t ? t.color : true) v.color = resolveColor(target.color, nav);
      if (usesBorder && (t ? t.border : true)) v.borderColor = resolveColor(target.border, nav);
      if (!t) v.onComplete = clearColors; // zurück zur Gestaltung aus Webflow
      themeTween = gsap.to(nav, v);
    };
    // Position der Nav ohne nav-hide-Verschiebung
    const navEdges = () => {
      const r = nav.getBoundingClientRect();
      const shift = ((gsap.getProperty(nav, 'yPercent') || 0) * nav.offsetHeight) / 100 + (gsap.getProperty(nav, 'y') || 0);
      return { top: r.top - shift, bottom: r.top - shift + nav.offsetHeight };
    };
    const computeTheme = (instant) => {
      if (frozen) return;
      const e = navEdges();
      // Rechtzeitig: runter → Unterkante der Nav, hoch → Oberkante; Option center
      const y = ds.navThemeAt === 'center' ? (e.top + e.bottom) / 2 : lastDir >= 0 ? e.bottom - 1 : e.top + 1;
      let hit = null;
      themed.forEach((sec) => {
        const r = sec.getBoundingClientRect();
        if (r.height && r.top <= y && r.bottom > y) hit = sec;
      });
      applyTheme(hit ? hit.getAttribute('data-nav-theme') : null, instant);
    };
    if (themed.length) {
      ScrollTrigger.create({
        start: 0,
        end: 'max',
        onUpdate: (self) => {
          lastDir = self.direction;
          computeTheme();
        },
        onRefresh: () => computeTheme(true),
      });
      computeTheme(true);
      // Offenes Mobile-Menü: Standardfarben, kein Wechsel beim Scrollen
      onMenuToggle = (o) => {
        if (o) {
          applyTheme(null);
          frozen = true;
        } else {
          frozen = false;
          computeTheme();
        }
      };
    }

    return () => {
      mmNav.revert();
      offs.forEach((f) => f());
      setInert(false);
      html.classList.remove('wfa-nav-open');
      nav.classList.remove('is-open');
      if (theme) nav.classList.remove('is-' + theme);
      if (themeTween) themeTween.kill();
      if (usesColors) clearColors();
      spied.forEach((a) => {
        a.classList.remove('is-active');
        if (a.getAttribute('aria-current') === 'location') a.removeAttribute('aria-current');
      });
      added.forEach(([n, a]) => n.removeAttribute(a));
    };
  };
  /*@end*/

  /* ------------------------------------------------------------------ */
  /*  Hover-Effekte: data-hover="img-zoom lift" an die Card              */
  /*  Signatur: (card, x) → { tl?, move?, leave?, cleanup? }             */
  /* ------------------------------------------------------------------ */
  /*@block hover:img-zoom,hover:img-zoom-out,hover:img-darken,hover:lift,hover:reveal,hover:tilt,hover:underline,hover:arrow,hover:arrow-in,hover:fill,hover:text-roll,hover:magnetic,magnetic,tilt*/
  const H = {};
  // Diese Effekte laufen auch bei "Bewegung reduzieren" (ohne Bewegung)
  const HOVER_SAFE = new Set(['img-darken', 'fill', 'underline', 'reveal', 'arrow-in']);

  // Ziel finden: data-hover-target="effekt" > data-hover-target (ohne Wert) > Standard
  const hoverTarget = (card, name, fallback) => {
    const marked = Array.from(card.querySelectorAll('[data-hover-target]'));
    const exact = marked.find((t) => t.dataset.hoverTarget === name);
    if (exact) return exact;
    const generic = marked.find((t) => !t.dataset.hoverTarget || t.dataset.hoverTarget === 'true');
    if (generic) return generic;
    if (fallback === 'self') return card;
    return (fallback && card.querySelector(fallback)) || null;
  };

  const bindHover = (card, names, reduce, legacy) => {
    // Modifier: erst am Ziel, dann an der Card; alte data-anim-* nur für magnetic/tilt
    const get = (t, key, fb) => {
      for (const el of [t, card]) {
        if (!el) continue;
        let v = el.dataset['hover' + key];
        if ((v === undefined || v === '') && legacy) v = el.dataset['anim' + key];
        if (v !== undefined && v !== '') return v;
      }
      return fb;
    };
    const x = {
      reduce,
      get,
      dur: (t, fb) => num(get(t, 'Duration'), fb),
      ease: (t, fb) => get(t, 'Ease', fb || 'power3.out'),
    };
    const fx = [];
    names.forEach((n) => {
      const f = H[n];
      if (!f) return warn(`Unbekannter Hover-Effekt "${n}"`, card);
      if (reduce && !HOVER_SAFE.has(n)) return;
      try {
        const r = f(card, x);
        if (r) fx.push(r);
      } catch (err) {
        warn(`Fehler bei Hover "${n}"`, err, card);
      }
    });
    if (!fx.length) return;

    let hover = false;
    let focus = false;
    let on = false;
    // Aktiver Link (Webflow: w--current / aria-current="page") hält den Hover-Zustand,
    // z. B. bleibt der Pfeil von arrow-in in der Navigation stehen. Aus: data-hover-current="false"
    const keepCurrent = get(null, 'Current', 'true') !== 'false';
    const isCurrent = () => keepCurrent && (card.classList.contains('w--current') || card.getAttribute('aria-current') === 'page');
    let current = isCurrent();
    const sync = () => {
      const want = hover || focus || current;
      if (want === on) return;
      on = want;
      fx.forEach((f) => {
        if (f.tl) on ? f.tl.play() : f.tl.reverse();
        if (!on && f.leave) f.leave();
      });
    };
    // Verschiebt der Effekt das Layout (z. B. arrow-in in einer umbrechenden Zeile), rutscht
    // die Card unter dem ruhenden Mauszeiger weg und der Browser meldet "verlassen" –
    // ohne Schutz entsteht eine Endlosschleife. Daher: Verlassen ohne Mausbewegung zählt erst,
    // wenn sich die Maus wirklich außerhalb der Card bewegt (oder die Seite scrollt).
    let px = null;
    let py = null;
    let ghost = false;
    let home = null; // Position der Card beim Betreten
    const track = (e) => {
      px = e.clientX;
      py = e.clientY;
    };
    const outside = () => {
      const el = px === null ? null : document.elementFromPoint(px, py);
      return !el || !card.contains(el);
    };
    const ghostMove = (e) => {
      if (e.clientX === px && e.clientY === py) return;
      track(e);
      const atHome = home && px >= home.left && px <= home.right && py >= home.top && py <= home.bottom;
      if (!card.contains(e.target) && !atHome) endGhost(true);
    };
    const ghostScroll = () => {
      home = null; // nach dem Scrollen stimmt die alte Position nicht mehr
      if (outside()) endGhost(true);
    };
    const ghostOut = (e) => !e.relatedTarget && endGhost(true); // Maus verlässt das Fenster
    const G = [[document, 'pointermove', ghostMove], [window, 'scroll', ghostScroll], [document, 'pointerout', ghostOut]];
    const endGhost = (left) => {
      if (!ghost) return;
      ghost = false;
      G.forEach(([t, ev, f]) => t.removeEventListener(ev, f, { passive: true }));
      if (left) {
        hover = false;
        sync();
      }
    };
    const enter = (e) => {
      if (e.pointerType === 'touch') return;
      track(e);
      if (!ghost) home = card.getBoundingClientRect();
      endGhost(false);
      hover = true;
      sync();
    };
    const leave = (e) => {
      if (on && e && e.pointerType !== 'touch' && e.clientX === px && e.clientY === py) {
        if (!ghost) {
          ghost = true;
          G.forEach(([t, ev, f]) => t.addEventListener(ev, f, { passive: true }));
        }
        return;
      }
      hover = false;
      sync();
    };
    const move = (e) => {
      if (e.pointerType === 'touch') return;
      track(e);
      fx.forEach((f) => f.move && f.move(e));
    };
    // Tastatur: nur bei sichtbarem Fokus (Tab), nicht beim Antippen
    const fin = (e) => {
      let kb = true;
      try { kb = e.target.matches(':focus-visible'); } catch (_) {}
      if (kb) {
        focus = true;
        sync();
      }
    };
    const fout = (e) => {
      if (card.contains(e.relatedTarget)) return;
      focus = false;
      sync();
    };
    const L = [['pointerenter', enter], ['pointerleave', leave], ['pointermove', move], ['focusin', fin], ['focusout', fout]];
    L.forEach(([t, f]) => card.addEventListener(t, f));
    // Schon beim Laden aktiv: Endzustand ohne Animation
    if (current) {
      on = true;
      fx.forEach((f) => f.tl && f.tl.progress(1));
    }
    // Klasse/Attribut kann später gesetzt werden (z. B. per Script auf Unterseiten)
    let mo = null;
    if (keepCurrent && typeof MutationObserver !== 'undefined') {
      mo = new MutationObserver(() => {
        const c = isCurrent();
        if (c === current) return;
        current = c;
        sync();
      });
      mo.observe(card, { attributes: true, attributeFilter: ['class', 'aria-current'] });
    }
    return () => {
      if (mo) mo.disconnect();
      L.forEach(([t, f]) => card.removeEventListener(t, f));
      endGhost(false);
      fx.forEach((f) => f.cleanup && f.cleanup());
    };
  };
  /*@end*/

  /*@block hover:img-zoom,hover:img-zoom-out*/
  const zoomFx = (out) => (card, x) => {
    const img = hoverTarget(card, out ? 'img-zoom-out' : 'img-zoom', 'img');
    if (!img) return;
    if (img.parentElement) gsap.set(img.parentElement, { overflow: 'hidden' });
    const s = num(x.get(img, 'Scale'), 1.08);
    return {
      tl: gsap.fromTo(img, { scale: out ? s : 1 }, {
        scale: out ? 1 : s, duration: x.dur(img, 0.6), ease: x.ease(img), paused: true,
      }),
    };
  };
  H['img-zoom'] = zoomFx(false);
  H['img-zoom-out'] = zoomFx(true);
  /*@end*/

  /*@block hover:img-darken*/
  H['img-darken'] = (card, x) => {
    const img = hoverTarget(card, 'img-darken', 'img');
    if (!img) return;
    const b = num(x.get(img, 'Brightness'), 0.7);
    return {
      tl: gsap.fromTo(img, { filter: 'brightness(1)' }, {
        filter: `brightness(${b})`, duration: x.dur(img, 0.5), ease: x.ease(img), paused: true,
      }),
    };
  };
  /*@end*/

  /*@block hover:lift*/
  H['lift'] = (card, x) => {
    const t = hoverTarget(card, 'lift', 'self');
    const d = toPx(x.get(t, 'Distance', '6px'));
    const from = { y: 0 };
    const to = { y: -d, duration: x.dur(t, 0.45), ease: x.ease(t), paused: true };
    const sh = x.get(t, 'Shadow', 'rgba(0, 0, 0, 0.35) 0px 20px 40px -18px');
    if (sh !== 'false' && sh !== 'none') {
      const cur = getComputedStyle(t).boxShadow;
      from.boxShadow = cur && cur !== 'none' ? cur : 'rgba(0, 0, 0, 0) 0px 0px 0px 0px';
      to.boxShadow = sh;
    }
    return { tl: gsap.fromTo(t, from, to) };
  };
  /*@end*/

  /*@block hover:reveal*/
  H['reveal'] = (card, x) => {
    const t = hoverTarget(card, 'reveal', null);
    if (!t) return warn('reveal: Element mit data-hover-target fehlt', card);
    const d = x.reduce ? 0 : toPx(x.get(t, 'Distance', '10px'));
    return {
      tl: gsap.fromTo(t, { opacity: 0, y: d }, {
        opacity: 1, y: 0, duration: x.dur(t, 0.4), ease: x.ease(t), paused: true,
      }),
    };
  };
  /*@end*/

  /*@block hover:tilt,tilt*/
  H['tilt'] = (card, x) => {
    const t = hoverTarget(card, 'tilt', 'self');
    const max = num(x.get(t, 'Max'), 8);
    gsap.set(t, { transformPerspective: num(x.get(t, 'Perspective'), 800) });
    const rx = gsap.quickTo(t, 'rotationX', { duration: 0.5, ease: 'power3.out' });
    const ry = gsap.quickTo(t, 'rotationY', { duration: 0.5, ease: 'power3.out' });
    return {
      move: (e) => {
        const r = card.getBoundingClientRect();
        ry(((e.clientX - r.left) / r.width - 0.5) * max * 2);
        rx(-((e.clientY - r.top) / r.height - 0.5) * max * 2);
      },
      leave: () => {
        rx(0);
        ry(0);
      },
    };
  };
  /*@end*/

  /*@block hover:magnetic,magnetic*/
  H['magnetic'] = (card, x) => {
    const t = hoverTarget(card, 'magnetic', 'self');
    const s = num(x.get(t, 'Strength'), 0.3);
    const xTo = gsap.quickTo(t, 'x', { duration: 0.5, ease: 'power3.out' });
    const yTo = gsap.quickTo(t, 'y', { duration: 0.5, ease: 'power3.out' });
    return {
      move: (e) => {
        const r = card.getBoundingClientRect();
        xTo((e.clientX - (r.left + r.width / 2)) * s);
        yTo((e.clientY - (r.top + r.height / 2)) * s);
      },
      leave: () => {
        xTo(0);
        yTo(0);
      },
    };
  };
  /*@end*/

  /*@block hover:underline*/
  H['underline'] = (card, x) => {
    const t = hoverTarget(card, 'underline', 'self');
    const th = x.get(t, 'Thickness', '0.08em');
    const color = x.get(t, 'Color', 'currentColor');
    gsap.set(t, {
      backgroundImage: `linear-gradient(${color}, ${color})`,
      backgroundRepeat: 'no-repeat',
      backgroundPosition: '0% 100%',
      backgroundSize: `0% ${th}`,
    });
    return {
      tl: gsap.to(t, {
        backgroundSize: `100% ${th}`, duration: x.reduce ? 0.01 : x.dur(t, 0.45), ease: x.ease(t), paused: true,
      }),
    };
  };
  /*@end*/

  /*@block hover:arrow*/
  H['arrow'] = (card, x) => {
    const t = hoverTarget(card, 'arrow', 'svg') || card.lastElementChild;
    if (!t) return;
    const d = toPx(x.get(t, 'Distance', '6px'));
    const dirs = { right: { x: d }, left: { x: -d }, up: { y: -d }, down: { y: d }, 'up-right': { x: d, y: -d } };
    const v = dirs[x.get(t, 'Direction', 'right')] || dirs.right;
    return { tl: gsap.to(t, Object.assign({ duration: x.dur(t, 0.35), ease: x.ease(t), paused: true }, v)) };
  };
  /*@end*/

  /*@block hover:arrow-in*/
  // Pfeil fährt beim Hover ein und schiebt den Text zur Seite.
  // Ziel: eigenes Element mit data-hover-target="arrow-in" (z. B. SVG) –
  // sonst wird ein Zeichen (data-hover-icon, Standard ⟶) in das erste Textelement eingefügt.
  let inkCanvas = null;
  // Mitte der sichtbaren Zeichenfläche über der Grundlinie (in px)
  const inkMid = (txt, el) => {
    inkCanvas = inkCanvas || document.createElement('canvas');
    const c = inkCanvas.getContext('2d');
    const cs = getComputedStyle(el);
    c.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const m = c.measureText(txt);
    return (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2;
  };
  H['arrow-in'] = (card, x) => {
    let t = hoverTarget(card, 'arrow-in', null);
    // Markiertes Element mit Text (z. B. Überschrift-Wrapper in einer Card) = Ort für den Pfeil,
    // markiertes Icon (SVG, Bild oder ein einzelnes Zeichen) = der Pfeil selbst
    let area = card;
    if (t && !t.querySelector('svg, img') && t.tagName !== 'svg' && t.textContent.trim().length > 2) {
      area = t;
      t = null;
    }
    const right = x.get(t || area, 'Direction', 'left') === 'right';
    let injected = false;
    // Modifier: am eigenen Pfeil, sonst am markierten Bereich, sonst an der Card
    const g = (k, fb) => x.get(injected ? area : t, k, fb);
    let glyph = null;
    let host = null;
    if (!t) {
      // erstes Element mit eigenem Text (z. B. die Überschrift im Listeneintrag)
      const walker = document.createTreeWalker(area, NodeFilter.SHOW_TEXT, {
        acceptNode: (n) => (n.textContent.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT),
      });
      const node = walker.nextNode();
      host = node ? node.parentElement : area;
      t = document.createElement('span');
      injected = true;
      t.setAttribute('aria-hidden', 'true');
      // line-height 0: der Pfeil macht die Zeile nicht höher
      t.setAttribute('style', 'display:inline-block;line-height:0;vertical-align:baseline');
      glyph = document.createElement('span');
      glyph.setAttribute('style', 'position:relative');
      glyph.textContent = x.get(area, 'Icon', '\u27F6');
      t.append(glyph);
      const size = g('Size', '');
      if (size) t.style.fontSize = size;
      if (right) host.append(t);
      else host.prepend(t);
    }
    const prev = t.getAttribute('style');
    if (getComputedStyle(t).display === 'inline') t.style.display = 'inline-block';
    // Nur seitlich beschneiden (overflow:hidden würde die Grundlinie verschieben)
    t.style.clipPath = 'inset(-1em 0)';
    t.style.whiteSpace = 'nowrap';
    t.style.flexShrink = '0';
    // Zeichen auf die optische Mitte der Großbuchstaben setzen (data-hover-align="x": Mitte der Kleinbuchstaben)
    const center = () => {
      if (!glyph) return;
      // Text wurde nachträglich ersetzt (z. B. per textContent durch ein anderes Skript): Pfeil wieder einsetzen
      if (!t.isConnected && host.isConnected) {
        if (right) host.append(t);
        else host.prepend(t);
      }
      try {
        const fs = parseFloat(getComputedStyle(t).fontSize) || 16;
        const ref = g('Align', 'cap') === 'x' ? 'x' : 'H';
        const off = inkMid(glyph.textContent, t) - inkMid(ref, host);
        glyph.style.top = `${off / fs}em`;
      } catch (_) {}
    };
    center();
    // Bleibt der Pfeil stehen (aktiver Link), nach dem Laden der Schrift neu ausrichten
    if (glyph && document.fonts && document.fonts.ready) document.fonts.ready.then(center).catch(() => {});
    // Breite in em messen, damit sie mit fluiden Schriftgrößen mitwächst
    t.style.width = 'auto';
    const fs = parseFloat(getComputedStyle(t).fontSize) || 16;
    const w = t.getBoundingClientRect().width / fs || 1.2; // unsichtbar beim Start → Schätzwert
    const gap = g('Gap', '0.3em');
    const side = right ? 'marginLeft' : 'marginRight';
    const d = x.reduce ? 0 : toPx(g('Distance', '10px'));
    const anim = { duration: x.reduce ? 0.01 : num(g('Duration'), 0.4), ease: g('Ease', 'power3.out'), paused: true, onStart: center }; // onStart: Schrift ist dann sicher geladen
    let tl;
    if (g('Push', 'true') === 'false') {
      // Ohne Schieben: Platz fest, aber per negativem Rand neutralisiert – Text und Nachbarn bleiben stehen,
      // der Pfeil erscheint im Abstand daneben (z. B. in der Navigation)
      t.style.width = `${w}em`;
      t.style[side] = gap;
      t.style[right ? 'marginRight' : 'marginLeft'] = `calc(-${w}em - ${gap})`;
      tl = gsap.fromTo(t, { opacity: 0, x: right ? -d : d }, Object.assign({ opacity: 1, x: 0 }, anim));
    } else {
      tl = gsap.fromTo(
        t,
        { width: 0, [side]: 0, opacity: 0, x: right ? d : -d },
        Object.assign({ width: `${w}em`, [side]: gap, opacity: 1, x: 0 }, anim)
      );
    }
    return {
      tl,
      cleanup: () => {
        tl.kill();
        if (injected) t.remove();
        else if (prev === null) t.removeAttribute('style');
        else t.setAttribute('style', prev);
      },
    };
  };
  /*@end*/

  /*@block hover:fill*/
  H['fill'] = (card, x) => {
    const t = hoverTarget(card, 'fill', 'self');
    const color = x.get(t, 'Color', 'rgba(0, 0, 0, 0.12)');
    const dir = x.get(t, 'Direction', 'left');
    const cs = getComputedStyle(t);
    const prev = { position: t.style.position, isolation: t.style.isolation, overflow: t.style.overflow };
    if (cs.position === 'static') t.style.position = 'relative';
    t.style.isolation = 'isolate';
    t.style.overflow = 'hidden';
    const span = document.createElement('span');
    span.setAttribute('aria-hidden', 'true');
    span.setAttribute('style', `position:absolute;inset:0;z-index:-1;pointer-events:none;border-radius:inherit;background:${color}`);
    t.prepend(span);
    const axis = dir === 'top' || dir === 'bottom' ? 'scaleY' : 'scaleX';
    const origin = { left: 'left center', right: 'right center', top: 'center top', bottom: 'center bottom' }[dir] || 'left center';
    const tl = gsap.timeline({ paused: true, defaults: { duration: x.dur(t, 0.45), ease: x.ease(t) } });
    if (x.reduce) tl.fromTo(span, { opacity: 0 }, { opacity: 1 });
    else tl.fromTo(span, { [axis]: 0, transformOrigin: origin }, { [axis]: 1 });
    // Textfarbe: an Elementen mit data-hover-target="fill-text" (z. B. Text über einem Overlay),
    // sonst am Ziel selbst. Farbe pro Element überschreibbar mit data-hover-text-color.
    const texts = Array.from(card.querySelectorAll('[data-hover-target="fill-text"]'));
    const painted = [];
    (texts.length ? texts : [t]).forEach((el) => {
      const c = texts.length ? x.get(el, 'TextColor', null) : x.get(t, 'TextColor', null);
      const to = c && resolveColor(c, el); // CSS-Variablen auflösen, GSAP kann var() nicht animieren
      if (!to) return;
      painted.push([el, el.style.color]);
      tl.fromTo(el, { color: getComputedStyle(el).color }, { color: to }, 0);
    });
    return {
      tl,
      cleanup: () => {
        span.remove();
        Object.assign(t.style, prev);
        painted.forEach(([el, c]) => (el.style.color = c));
      },
    };
  };
  /*@end*/

  /*@block hover:text-roll*/
  H['text-roll'] = (card, x) => {
    const t = hoverTarget(card, 'text-roll', 'self');
    if (!t.textContent.trim()) return;
    const wrap = document.createElement('span');
    wrap.setAttribute('style', 'display:inline-block;position:relative;overflow:hidden;vertical-align:top');
    const a = document.createElement('span');
    a.style.display = 'block';
    while (t.firstChild) a.appendChild(t.firstChild);
    const b = a.cloneNode(true);
    b.setAttribute('aria-hidden', 'true');
    b.setAttribute('style', 'display:block;position:absolute;left:0;top:100%;width:100%');
    b.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
    wrap.append(a, b);
    t.append(wrap);
    return {
      tl: gsap.to([a, b], { yPercent: -100, duration: x.dur(t, 0.5), ease: x.ease(t, 'power3.inOut'), paused: true }),
      cleanup: () => {
        while (a.firstChild) t.insertBefore(a.firstChild, wrap);
        wrap.remove();
      },
    };
  };
  /*@end*/

  // Ältere Schreibweise data-anim="magnetic" / "tilt" funktioniert weiter
  /*@block magnetic*/
  A['magnetic'] = (el) => (finePointer() ? bindHover(el, ['magnetic'], false, true) : undefined);
  /*@end*/
  /*@block tilt*/
  A['tilt'] = (el) => (finePointer() ? bindHover(el, ['tilt'], false, true) : undefined);
  /*@end*/

  /* ------------------------------------------------------------------ */
  /*  Init / Destroy                                                     */
  /* ------------------------------------------------------------------ */
  // Diese Animationen laufen auch bei "Bewegung reduzieren", weil sie direkt
  // an den Scroll gekoppelt bzw. für die Bedienung nötig sind.
  const RUN_IN_REDUCED = new Set(['progress-bar', 'horizontal', 'bg-color', 'nav-hide', 'preloader', 'video', 'scrolly', 'accordion']);

  // Wenn eine Animation ausgeschaltet ist (Mobile, reduzierte Bewegung, Fehler):
  // so bleibt die Seite benutzbar
  const OFF = {
    cursor: (el) => gsap.set(el, { display: 'none' }),
    preloader: () => {
      html.classList.add('wfa-preloaded');
      resolvePre();
    },
    accordion: (el) => el.querySelectorAll('[data-accordion-content]').forEach((c) => gsap.set(c, { height: 'auto' })),
    'deck-grid': (el) => (typeof deckOff === 'function' ? deckOff(el) : show(el)),
  };
  const turnOff = (type, el) => (OFF[type] ? OFF[type](el) : show(el));

  // Preloader: Intro-Animationen warten, bis er verschwindet
  let preloaderDone = null;
  let resolvePre = () => {};

  /* ------------------------------------------------------------------ */
  /*  Debug: ?wfanim-debug in der URL, data-anim-debug am body oder an   */
  /*  einzelnen Elementen, oder WFAnimConfig.debug = true                */
  /* ------------------------------------------------------------------ */
  const debugAll = () => {
    if (cfg.debug) return true;
    try {
      if (/[?&]wfanim-debug\b/.test(window.location.search)) return true;
    } catch (_) {}
    return document.body.hasAttribute('data-anim-debug');
  };
  const isTransparent = (c) => !c || c === 'transparent' || /rgba\(.*,\s*0\)$/.test(c);
  // Typische Einrichtungsfehler in Webflow erkennen
  const CHECKS = {
    parallax: (el) => {
      const img = el.querySelector('img');
      if (!img) return 'Kein Bild im Wrapper gefunden.';
      if (img.offsetHeight <= el.offsetHeight + 1 && el.dataset.animAmount === undefined)
        return 'Das Bild ist nicht höher als der Wrapper – Parallax hat keinen Spielraum. Bildhöhe z. B. auf 110 % stellen oder data-anim-amount setzen.';
    },
    'image-expand': (el) => {
      if (el.getBoundingClientRect().width < window.innerWidth * 0.9)
        return 'Der Wrapper ist nicht annähernd voll breit. Er sollte außerhalb eines Containers liegen, sonst kann der Inhalt nicht auf volle Breite wachsen.';
    },
    stack: (el) => {
      for (let n = el; n && n !== html; n = n.parentElement) {
        const ov = getComputedStyle(n).overflow;
        if (ov !== 'visible' && ov !== 'clip') return `Ein Element hat overflow: ${ov} – damit kleben die Cards nicht fest: ${n.className || n.tagName}`;
      }
    },
    cover: (el) => {
      const next = el.nextElementSibling;
      if (!next) return 'Nach dieser Section folgt kein Element, das sie überdecken kann.';
      if (isTransparent(getComputedStyle(next).backgroundColor)) return 'Die nächste Section hat keinen Hintergrund – die stehende Section scheint durch.';
    },
    'bg-color': (el) => {
      if (!isTransparent(getComputedStyle(el).backgroundColor)) return 'Die Section hat einen eigenen Hintergrund und verdeckt damit den Farbwechsel. In Webflow transparent stellen.';
      if (!el.dataset.animColor && !el.dataset.animTextColor) return 'Weder data-anim-color noch data-anim-text-color gesetzt.';
    },
    'nav-hide': (el) => {
      const p = getComputedStyle(el).position;
      if (p !== 'fixed' && p !== 'sticky') return `Die Navbar hat position: ${p}. Für nav-hide auf fixed oder sticky stellen.`;
    },
    scrolly: (el) => {
      const s = el.querySelectorAll('[data-scrolly-step]').length;
      const m = el.querySelectorAll('[data-scrolly-media]').length;
      if (!s) return 'Keine Elemente mit data-scrolly-step.';
      if (m && m !== s) return `${s} Abschnitte, aber ${m} Medien. Überzählige Abschnitte zeigen das letzte Bild.`;
    },
    accordion: (el) => {
      if (!el.querySelector('[data-accordion-item]')) return 'Keine Elemente mit data-accordion-item.';
    },
    video: (el) => {
      if (el.tagName !== 'VIDEO' && !el.querySelector('video')) return 'Kein <video> im Element.';
    },
    cursor: (el) => {
      if (el.offsetWidth === 0 && el.offsetHeight === 0) return 'Das Cursor-Element hat keine Größe. In Webflow Breite und Höhe setzen.';
    },
  };
  CHECKS['image-shrink'] = CHECKS['box-expand'] = CHECKS['box-shrink'] = CHECKS['image-expand'];
  const debugReport = [];
  let debugBadge = null;
  const debugInspect = (type, el, note, late) => {
    // Element hat noch keine Größe (z. B. Seite beim Laden ausgeblendet, Slider noch nicht bereit):
    // erst nach dem Laden prüfen, sonst gäbe es Fehlalarme
    if (!late && !el.offsetWidth && !el.offsetHeight) {
      const later = () =>
        setTimeout(() => {
          debugInspect(type, el, note, true);
          showDebugBadge();
        }, 800);
      if (document.readyState === 'complete') later();
      else window.addEventListener('load', later, { once: true });
      return;
    }
    const issues = [];
    if (el.hasAttribute('data-w-id')) issues.push('Element hat zusätzlich eine Webflow Interaction – beide setzen transform und können sich stören.');
    const chk = CHECKS[type] && CHECKS[type](el);
    if (chk) issues.push(chk);
    debugReport.push({ Animation: type + (note ? ` (${note})` : ''), Element: el, Hinweise: issues.join(' ') || '–' });
    issues.forEach((t) => warn(`[Debug] ${type}: ${t}`, el));
  };
  const debugRun = (type, el, fn) => {
    debugInspect(type, el); // vor der Animation prüfen (z. B. bevor pin das Element umbaut)
    ScrollTrigger.defaults({ markers: true, id: type });
    try {
      return fn();
    } finally {
      ScrollTrigger.defaults({ markers: false, id: undefined });
    }
  };
  const showDebugBadge = () => {
    if (!debugReport.length) return;
    const n = debugReport.filter((r) => r.Hinweise !== '–').length;
    console.groupCollapsed(`[WFAnim] Debug · ${debugReport.length} Animationen · ${n} mit Hinweisen`);
    console.table(debugReport.map((r) => ({ Animation: r.Animation, Element: r.Element.className || r.Element.tagName, Hinweise: r.Hinweise })));
    console.groupEnd();
    if (!debugBadge) {
      debugBadge = document.createElement('div');
      debugBadge.setAttribute('style', 'position:fixed;left:12px;bottom:12px;z-index:2147483647;font:600 12px/1.4 system-ui,sans-serif;background:#141824;color:#fff;padding:8px 12px;border-radius:8px;box-shadow:0 6px 20px rgba(0,0,0,.3);pointer-events:none');
      document.body.appendChild(debugBadge);
    }
    debugBadge.textContent = `WF Anim Debug · ${debugReport.length} Animationen · ${n ? n + ' mit Hinweisen (Konsole)' : 'keine Hinweise'}`;
    debugBadge.style.background = n ? '#b4231b' : '#141824';
  };

  // Einblende-Animationen: Diese bleiben im Startbildschirm ruhig (außer mit data-anim-intro).
  // Scroll-gekoppelte Effekte (parallax, pin, marquee …) laufen immer.
  const ENTRY = new Set([
    ...REVEALS, 'stagger', 'grid-stagger', 'split-lines', 'split-words', 'split-chars',
    'scramble', 'highlight', 'counter', 'draw-svg', 'typewriter', 'image-curtain',
  ]);
  const isIntro = (el) => el.hasAttribute('data-anim-intro') && el.dataset.animIntro !== 'false';
  // im sichtbaren Bereich oder darüber (bereits vorbeigescrollt)
  const onScreen = (el) => el.getBoundingClientRect().top < window.innerHeight;

  // Animation eines Elements sofort ans Ende setzen
  const finish = (el) => {
    ScrollTrigger.getAll()
      .filter((s) => s.trigger === el)
      .forEach((s) => {
        if (s.animation) s.animation.progress(1);
        s.kill(false, true);
      });
  };

  // Tastatur: Bekommt etwas in einem noch unsichtbaren Element den Fokus, sofort zeigen
  const onFocus = (e) => {
    const t = e.target;
    if (!t || !t.closest || !t.closest('[data-anim]')) return;
    ScrollTrigger.getAll().forEach((s) => {
      const a = s.animation;
      if (a && !s.vars.scrub && s.trigger && s.trigger.contains(t) && a.progress() < 1) a.progress(1);
    });
  };
  let focusBound = false;

  // Bilder, die noch laden und (mangels fester Höhe) noch keinen Platz einnehmen
  const collapsedImages = () =>
    Array.from(document.images).filter((i) => !i.complete && i.offsetParent !== null && i.offsetHeight < 2);
  const layoutPending = () => collapsedImages().length > 0;
  let layoutPromise = null;
  const layoutReady = () =>
    layoutPromise ||
    (layoutPromise = new Promise((resolve) => {
      const imgs = collapsedImages();
      let left = imgs.length;
      const done = () => {
        clearTimeout(timer);
        requestAnimationFrame(() => {
          refresh();
          resolve();
        });
      };
      const timer = setTimeout(done, num(cfg.imageWait, 2500)); // höchstens so lange warten (ms)
      if (!left) return done();
      imgs.forEach((i) => {
        const one = () => --left <= 0 && done();
        i.addEventListener('load', one, { once: true });
        i.addEventListener('error', one, { once: true });
      });
    }));
  // Später geladene Bilder (lazy) verschieben das Layout: Scroll-Positionen neu berechnen
  let imgRefresh = 0;
  const onImageLoad = (e) => {
    if (!e.target || e.target.tagName !== 'IMG') return;
    clearTimeout(imgRefresh);
    imgRefresh = setTimeout(refresh, 150);
  };
  let imgBound = false;
  let smoothMM = null;

  const done = new WeakSet();
  const doneHover = new WeakSet();
  const doneNav = new WeakSet();
  const contexts = [];
  let registered = false;

  function init(scope) {
    scope = scope || document;
    if (!window.gsap || !window.ScrollTrigger) {
      warn('GSAP oder ScrollTrigger nicht gefunden – Animationen deaktiviert.');
      html.classList.remove('js-anim');
      return;
    }
    if (!registered) {
      const plugins = ['ScrollTrigger', 'SplitText', 'ScrambleTextPlugin', 'DrawSVGPlugin']
        .map((n) => window[n])
        .filter(Boolean);
      gsap.registerPlugin(...plugins);
      registered = true;
    }
    // Smooth Scroll einmalig starten (nicht bei "Bewegung reduzieren")
    if (!smoothMM && typeof smooth === 'object') {
      const val = cfg.smoothScroll !== undefined ? cfg.smoothScroll : document.body.getAttribute('data-anim-smooth');
      if (val !== undefined && val !== null && val !== false && val !== 'false') {
        smoothMM = gsap.matchMedia();
        smoothMM.add('(prefers-reduced-motion: no-preference)', () => {
          smooth.start(val);
          return () => smooth.stop();
        });
      }
    }
    if (!focusBound) {
      document.addEventListener('focusin', onFocus);
      focusBound = true;
    }
    if (!imgBound) {
      document.addEventListener('load', onImageLoad, true); // load bubbelt nicht – Capture
      imgBound = true;
    }

    const collect = (sel) => {
      const list = Array.from(scope.querySelectorAll(sel));
      if (scope !== document && scope.matches && scope.matches(sel)) list.unshift(scope);
      return list;
    };
    const fresh = collect('[data-anim]').filter((el) => !done.has(el));
    // data-hover="true/false" gehört zu Webflow-Dropdowns – ignorieren
    const freshHover = collect('[data-hover]').filter((el) => {
      const v = (el.dataset.hover || '').trim();
      return !doneHover.has(el) && v && v !== 'true' && v !== 'false' && !el.classList.contains('w-dropdown');
    });
    const freshNav = collect('[data-nav]').filter((el) => !doneNav.has(el));
    if (!fresh.length && !freshHover.length && !freshNav.length) return;
    freshNav.forEach((el) => doneNav.add(el));
    fresh.forEach((el) => done.add(el));
    const dbgAll = debugAll();
    if (!preloaderDone) {
      const pre = document.querySelector('[data-anim="preloader"]');
      if (pre && !html.classList.contains('wfa-preloaded') && A.preloader) preloaderDone = new Promise((r) => (resolvePre = r));
    }
    freshHover.forEach((el) => doneHover.add(el));

    const mm = gsap.matchMedia();
    mm.add(
      {
        always: 'all',
        mobile: `(max-width: ${cfg.mobileBreakpoint - 1}px)`,
        reduce: '(prefers-reduced-motion: reduce)',
        canHover: '(hover: hover) and (pointer: fine)',
      },
      (ctx) => {
        const { mobile, reduce, canHover } = ctx.conditions;
        const cleanups = [];
        // Hover-Effekte nur mit Maus/Trackpad; auf Touch bleibt alles wie gestaltet
        // Navigation (läuft immer, auch bei reduzierter Bewegung – dann ohne Animation)
        if (typeof bindNav === 'function') {
          freshNav.forEach((nav) => {
            try {
              const c = bindNav(nav, reduce);
              if (c) cleanups.push(c);
            } catch (err) {
              warn('Fehler bei der Navigation', err, nav);
            }
          });
        }
        if (canHover && typeof bindHover === 'function') {
          freshHover.forEach((card) => {
            const c = bindHover(card, card.dataset.hover.trim().split(/\s+/), reduce, false);
            if (c) cleanups.push(c);
          });
        }
        fresh.forEach((el) => {
          const type = (el.dataset.anim || '').trim(); // Leerzeichen aus Webflow ignorieren
          const fn = A[type];
          if (!fn) {
            warn(`Unbekannte Animation "${type}"`, el);
            show(el);
            return;
          }
          const off = (mobile && el.dataset.animMobile === 'false') || (reduce && !RUN_IN_REDUCED.has(type));
          if (off) {
            turnOff(type, el);
            return;
          }
          const dbg = dbgAll || el.hasAttribute('data-anim-debug');
          const run = () => {
            try {
              const c = dbg ? debugRun(type, el, () => fn(el, opts(el), ctx)) : fn(el, opts(el), ctx);
              if (typeof c === 'function') cleanups.push(c);
              return true;
            } catch (err) {
              warn(`Fehler bei "${type}"`, err, el);
              turnOff(type, el);
              return false;
            }
          };
          // Intro-Animationen warten auf den Preloader
          if (preloaderDone && type !== 'preloader' && isIntro(el) && ENTRY.has(type)) {
            preloaderDone.then(() => ctx.add(run));
            return;
          }
          // data-anim-intro ergibt nur bei Einblende-Animationen Sinn – sonst nicht versteckt lassen
          if (isIntro(el) && !ENTRY.has(type)) unhide(el);
          // Startbildschirm: ruhig lassen, wie in Webflow gestaltet
          const decide = () => {
            const still = cfg.staticOnLoad && ENTRY.has(type) && !isIntro(el) && onScreen(el);
            if (still && type !== 'highlight') {
              if (dbg) debugInspect(type, el, 'Startbildschirm, ruht');
              show(el);
              return;
            }
            if (run() && still) finish(el); // highlight: Markierung direkt fertig zeigen
          };
          // Bilder ohne feste Höhe sind beim Start noch 0 px hoch – erst nach dem Laden stimmt die Position
          if (cfg.staticOnLoad && ENTRY.has(type) && !isIntro(el) && layoutPending()) {
            layoutReady().then(() => ctx.add(decide));
            return;
          }
          decide();
        });
        if (dbgAll || fresh.some((el) => el.hasAttribute('data-anim-debug'))) showDebugBadge();
        return () => cleanups.forEach((c) => c());
      }
    );
    contexts.push({ mm, els: fresh, hov: freshHover, navs: freshNav });
    html.classList.add('anim-ready');
  }

  function destroy() {
    if (smoothMM) {
      smoothMM.revert();
      smoothMM = null;
    }
    debugReport.length = 0;
    if (debugBadge) {
      debugBadge.remove();
      debugBadge = null;
    }
    contexts.forEach((c) => {
      c.mm.revert();
      c.els.forEach((el) => done.delete(el));
      c.hov.forEach((el) => doneHover.delete(el));
      c.navs.forEach((el) => doneNav.delete(el));
    });
    contexts.length = 0;
    if (focusBound) {
      document.removeEventListener('focusin', onFocus);
      focusBound = false;
    }
  }

  function refresh() {
    if (window.ScrollTrigger) ScrollTrigger.refresh();
  }

  function register(name, fn) {
    A[name] = fn;
  }

  // Smooth Scroll per Code an- oder ausschalten: WFAnim.smoothScroll(true | false | 0.08)
  function smoothScroll(v) {
    if (typeof smooth !== 'object') return warn('Smooth Scroll ist in diesem Build nicht enthalten.');
    if (v === false) smooth.stop();
    else smooth.start(v);
  }

  window.WFAnim = { init, destroy, refresh, register, smoothScroll, config: cfg, animations: A, version: '1.17.0', hover: typeof H === 'object' ? H : {} };

  const start = () => {
    if (!cfg.autoInit) return;
    init();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(refresh);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
