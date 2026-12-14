/* ==========================================
   FLORÊNCIO — scroll-driven experience
   Vanilla JS, sem dependências.
========================================== */
(() => {
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;

    const $ = (s, c = document) => c.querySelector(s);
    const $$ = (s, c = document) => [...c.querySelectorAll(s)];
    const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
    const lerp = (a, b, t) => a + (b - a) * t;
    const range = (p, start, end) => clamp((p - start) / (end - start));
    const easeOut = t => 1 - Math.pow(1 - t, 3);
    const easeInOut = t => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

    // Progress of a tall section with a sticky child: 0 when it pins, 1 when it releases
    const pinProgress = el => {
        const r = el.getBoundingClientRect();
        const total = r.height - window.innerHeight;
        return total > 0 ? clamp(-r.top / total) : 0;
    };

    /* ---------- Loader ---------- */
    const loader = $('#loader');
    document.body.classList.add('is-loading');
    const finishLoading = () => {
        if (!loader || loader.classList.contains('is-done')) return;
        loader.classList.add('is-done');
        document.body.classList.remove('is-loading');
    };
    window.addEventListener('load', () => setTimeout(finishLoading, reduceMotion ? 0 : 700));
    setTimeout(finishLoading, 3000);

    /* ---------- Header ---------- */
    const header = $('#header');
    const toggle = $('#headerToggle');
    const nav = $('#nav');

    const closeMenu = () => {
        nav.classList.remove('is-open');
        toggle.classList.remove('is-active');
        header.classList.remove('menu-open');
        toggle.setAttribute('aria-expanded', 'false');
        document.body.style.overflow = '';
    };

    toggle?.addEventListener('click', () => {
        const open = !nav.classList.contains('is-open');
        if (!open) return closeMenu();
        nav.classList.add('is-open');
        toggle.classList.add('is-active');
        header.classList.add('menu-open');
        toggle.setAttribute('aria-expanded', 'true');
        document.body.style.overflow = 'hidden';
    });
    $$('.nav__link').forEach(l => l.addEventListener('click', closeMenu));

    /* ---------- Hero sequence ---------- */
    const hero = $('#hero');
    const heroGlow = $('.hero__glow');
    const heroFlower = $('#heroFlower');
    const heroGroup = $('.hero__petals');
    const heroIntro = $('[data-hero="intro"]');
    const heroCopy = $('[data-hero="copy"]');
    const heroHint = $('[data-hero="hint"]');
    const heroLines = $$('.hero__title .line > span');

    // Deterministic "explosion" start for each petal
    const petals = $$('.hp').map((el, i) => {
        const r = +el.dataset.r;
        const ang = (r - 90 + 25) * Math.PI / 180;
        const dist = 320 + (i % 3) * 90;
        return {
            el, r,
            dx: Math.cos(ang) * dist,
            dy: Math.sin(ang) * dist,
            spin: (i % 2 ? 1 : -1) * (140 + i * 25),
        };
    });

    let flowerTargetY = 0;
    const FLOWER_END_SCALE = 0.26;

    const measureHero = () => {
        if (!heroCopy || !heroFlower) return;
        const copyTop = heroCopy.getBoundingClientRect().top - heroCopy.parentElement.getBoundingClientRect().top;
        const flowerSize = heroFlower.getBoundingClientRect().width / (heroFlower._scale || 1);
        const finalRadius = (flowerSize * FLOWER_END_SCALE) / 2;
        const centerY = window.innerHeight / 2;
        const target = copyTop - 28 - finalRadius;
        flowerTargetY = Math.min(0, target - centerY);
    };

    const renderHero = () => {
        if (!hero) return;
        const p = pinProgress(hero);

        // 1. Petals fly in and assemble (0 → .42)
        const a = easeInOut(range(p, 0, .42));
        petals.forEach(({ el, r, dx, dy, spin }) => {
            const k = 1 - a;
            el.setAttribute('transform',
                `translate(${(dx * k).toFixed(2)} ${(dy * k).toFixed(2)}) rotate(${(r + spin * k).toFixed(2)}) scale(${lerp(.55, 1, a).toFixed(3)})`);
            el.style.opacity = lerp(.18, 1, a).toFixed(3);
        });

        // Whole flower keeps turning gently
        heroGroup.setAttribute('transform', `rotate(${(p * 90).toFixed(2)})`);

        // 2. Flower shrinks and rises (.46 → .66)
        const m = easeInOut(range(p, .46, .66));
        const s = lerp(1, FLOWER_END_SCALE, m);
        heroFlower._scale = s;
        heroFlower.style.transform =
            `translate(-50%, calc(-50% + ${(flowerTargetY * m).toFixed(1)}px)) scale(${s.toFixed(3)})`;

        // Intro title fades & grows away, hint disappears
        const out = range(p, .02, .22);
        heroIntro.style.opacity = (1 - out).toFixed(3);
        heroIntro.style.transform = `translate(-50%, -50%) scale(${lerp(1, 1.25, out).toFixed(3)})`;
        heroIntro.style.filter = `blur(${(out * 10).toFixed(1)}px)`;
        heroHint.style.opacity = (1 - range(p, 0, .06)).toFixed(3);

        // Glow breathes with assembly
        heroGlow.style.setProperty('--glow', lerp(.35, 1, a).toFixed(3));
        heroGlow.style.setProperty('--glow-scale', lerp(.8, 1.15, a).toFixed(3));

        // 3. Headline reveal (.58 → .86)
        heroCopy.style.opacity = range(p, .58, .7).toFixed(3);
        heroLines.forEach((line, i) => {
            const t = easeOut(range(p, .58 + i * .06, .76 + i * .06));
            line.style.setProperty('--ty', `${((1 - t) * 110).toFixed(1)}%`);
        });
        heroCopy.style.pointerEvents = p > .7 ? 'auto' : 'none';
    };

    /* ---------- Manifesto word reveal ---------- */
    const manifesto = $('.manifesto');
    const manifestoText = $('[data-words]');
    let words = [];

    if (manifestoText) {
        const split = node => {
            [...node.childNodes].forEach(child => {
                if (child.nodeType === 3) {
                    const frag = document.createDocumentFragment();
                    child.textContent.split(/(\s+)/).forEach(part => {
                        if (!part) return;
                        if (/^\s+$/.test(part)) return frag.appendChild(document.createTextNode(' '));
                        const span = document.createElement('span');
                        span.className = 'w';
                        span.textContent = part;
                        frag.appendChild(span);
                    });
                    child.replaceWith(frag);
                } else if (child.nodeType === 1) {
                    split(child);
                }
            });
        };
        split(manifestoText);
        words = $$('.w', manifestoText);
    }

    const renderManifesto = () => {
        if (!manifesto || !words.length) return;
        const p = range(pinProgress(manifesto), .05, .85);
        const on = Math.round(p * words.length);
        words.forEach((w, i) => w.classList.toggle('is-on', i < on));
    };

    /* ---------- Services horizontal scroll ---------- */
    const servicos = $('#servicos');
    const track = $('#servicosTrack');

    const measureServicos = () => {
        if (!servicos || !track || reduceMotion) return;
        const overflow = Math.max(0, track.scrollWidth - window.innerWidth);
        servicos.style.height = `${overflow + window.innerHeight * 1.4}px`;
    };

    const renderServicos = () => {
        if (!servicos || !track || reduceMotion) return;
        const p = range(pinProgress(servicos), .08, .92);
        const overflow = Math.max(0, track.scrollWidth - window.innerWidth);
        track.style.transform = `translate3d(${(-overflow * p).toFixed(1)}px,0,0)`;
    };

    /* ---------- Process ---------- */
    const steps = $$('.step');
    const stepsList = $('.processo__steps');
    const processLine = $('#processLine');
    const stepCounter = $('#stepCounter');

    if (steps.length) {
        const io = new IntersectionObserver(entries => {
            entries.forEach(e => {
                if (!e.isIntersecting) return;
                steps.forEach(s => s.classList.toggle('is-active', s === e.target));
                const n = e.target.dataset.step;
                if (stepCounter && stepCounter.textContent !== n) {
                    stepCounter.classList.add('is-swap');
                    setTimeout(() => {
                        stepCounter.textContent = n;
                        stepCounter.classList.remove('is-swap');
                    }, 220);
                }
            });
        }, { rootMargin: '-45% 0px -45% 0px' });
        steps.forEach(s => io.observe(s));
    }

    const renderProcess = () => {
        if (!stepsList || !processLine) return;
        const r = stepsList.getBoundingClientRect();
        const p = clamp((window.innerHeight * .5 - r.top) / r.height);
        processLine.style.transform = `scaleY(${p.toFixed(3)})`;
    };

    /* ---------- CTA circle ---------- */
    const cta = $('#cta');
    const ctaCircle = $('#ctaCircle');
    const ctaContent = $('#ctaContent');
    let ctaLight = false;

    const renderCta = () => {
        if (!cta) return;
        const p = pinProgress(cta);
        const s = easeInOut(range(p, 0, .5));
        ctaCircle.style.setProperty('--s', s.toFixed(4));
        const c = easeOut(range(p, .32, .6));
        ctaContent.style.setProperty('--o', c.toFixed(3));
        ctaContent.style.setProperty('--y', `${((1 - c) * 50).toFixed(1)}px`);
        ctaContent.style.setProperty('--cs', lerp(.94, 1, c).toFixed(3));
        const r = cta.getBoundingClientRect();
        ctaLight = s > .55 && r.top <= 0 && r.bottom > 0;
    };

    /* ---------- Header theme + page progress ---------- */
    const progress = $('#progress');
    const lightSections = [servicos, $('#contato')].filter(Boolean);

    const renderChrome = () => {
        const y = window.scrollY;
        const max = document.documentElement.scrollHeight - window.innerHeight;
        progress.style.transform = `scaleX(${(max > 0 ? y / max : 0).toFixed(4)})`;
        header.classList.toggle('is-scrolled', y > 20);

        const probe = 36;
        const overLight = ctaLight || lightSections.some(sec => {
            const r = sec.getBoundingClientRect();
            return r.top <= probe && r.bottom >= probe;
        });
        header.classList.toggle('is-light', overLight && !header.classList.contains('menu-open'));
    };

    /* ---------- Main loop ---------- */
    let ticking = false;
    const frame = () => {
        ticking = false;
        if (!reduceMotion) {
            renderHero();
            renderManifesto();
            renderServicos();
            renderCta();
        }
        renderProcess();
        renderChrome();
    };
    const requestFrame = () => {
        if (!ticking) {
            ticking = true;
            requestAnimationFrame(frame);
        }
    };

    const onResize = () => {
        measureServicos();
        measureHero();
        requestFrame();
    };

    window.addEventListener('scroll', requestFrame, { passive: true });
    window.addEventListener('resize', onResize);
    document.fonts?.ready.then(onResize);
    onResize();

    /* ---------- Reveal on view ---------- */
    const revealIO = new IntersectionObserver(entries => {
        entries.forEach(e => {
            if (!e.isIntersecting) return;
            const siblings = [...e.target.parentElement.children].filter(c => c.classList.contains('reveal'));
            e.target.style.transitionDelay = `${siblings.indexOf(e.target) * 90}ms`;
            e.target.classList.add('is-in');
            revealIO.unobserve(e.target);
        });
    }, { threshold: .15 });
    $$('.reveal').forEach(el => revealIO.observe(el));

    /* ---------- Counters ---------- */
    const countIO = new IntersectionObserver(entries => {
        entries.forEach(e => {
            if (!e.isIntersecting) return;
            const el = e.target;
            const target = +el.dataset.count;
            countIO.unobserve(el);
            if (reduceMotion) return (el.textContent = target);
            const start = performance.now();
            const dur = 1800;
            const tick = now => {
                const t = easeOut(clamp((now - start) / dur));
                el.textContent = Math.round(target * t);
                if (t < 1) requestAnimationFrame(tick);
            };
            requestAnimationFrame(tick);
        });
    }, { threshold: .6 });
    $$('[data-count]').forEach(el => countIO.observe(el));

    /* ---------- Marquee: duplicate for a seamless loop ---------- */
    const marquee = $('.marquee__track');
    if (marquee) {
        $$('.quote', marquee).forEach(q => {
            const clone = q.cloneNode(true);
            clone.setAttribute('aria-hidden', 'true');
            marquee.appendChild(clone);
        });
    }

    /* ---------- Pointer effects (desktop only) ---------- */
    if (finePointer && !reduceMotion) {
        // Cursor
        const cursor = $('#cursor');
        let cx = innerWidth / 2, cy = innerHeight / 2, tx = cx, ty = cy;
        window.addEventListener('mousemove', e => {
            tx = e.clientX;
            ty = e.clientY;
            cursor.classList.add('is-visible');
        });
        document.addEventListener('mouseleave', () => cursor.classList.remove('is-visible'));
        const follow = () => {
            cx = lerp(cx, tx, .2);
            cy = lerp(cy, ty, .2);
            cursor.style.transform = `translate3d(${cx}px, ${cy}px, 0)`;
            requestAnimationFrame(follow);
        };
        follow();
        $$('a, button, input, textarea').forEach(el => {
            const classe = el.matches('.whatsapp-float, .instagram-float') ? 'is-off' : 'is-hover';
            el.addEventListener('mouseenter', () => cursor.classList.add(classe));
            el.addEventListener('mouseleave', () => cursor.classList.remove(classe));
        });

        // Magnetic buttons
        $$('.magnetic').forEach(btn => {
            btn.addEventListener('mousemove', e => {
                const r = btn.getBoundingClientRect();
                const x = e.clientX - r.left - r.width / 2;
                const y = e.clientY - r.top - r.height / 2;
                btn.style.transform = `translate(${x * .25}px, ${y * .35}px)`;
            });
            btn.addEventListener('mouseleave', () => (btn.style.transform = ''));
        });

        // 3D tilt + light follow on portfolio cards
        $$('.tilt').forEach(card => {
            card.addEventListener('mousemove', e => {
                const r = card.getBoundingClientRect();
                const x = (e.clientX - r.left) / r.width;
                const y = (e.clientY - r.top) / r.height;
                card.style.setProperty('--ry', `${((x - .5) * 10).toFixed(2)}deg`);
                card.style.setProperty('--rx', `${((.5 - y) * 8).toFixed(2)}deg`);
                card.style.setProperty('--mx', `${(x * 100).toFixed(1)}%`);
                card.style.setProperty('--my', `${(y * 100).toFixed(1)}%`);
            });
            card.addEventListener('mouseleave', () => {
                card.style.setProperty('--rx', '0deg');
                card.style.setProperty('--ry', '0deg');
            });
        });
    }

    /* ---------- Contato: monta a mensagem e abre o WhatsApp ---------- */
    const zapForm = $('#zapForm');
    if (zapForm) {
        const WHATS = '5517981613939';
        const zapText = $('#zapText');
        const zapPreview = $('#zapPreview');
        const zapBtn = $('#zapBtn');
        const zapNome = $('#zapNome');
        // segmento: trecho que completa "tenho uma marca ..." ('' = Outro); null = nada escolhido
        const escolha = { segmento: null, necessidade: '' };

        const montarMensagem = () => {
            const nome = zapNome.value.trim();
            const marca = escolha.segmento ? `tenho uma marca ${escolha.segmento}` : '';
            const partes = ['Olá!'];
            if (nome && marca) partes.push(`Sou ${nome} e ${marca}.`);
            else if (nome) partes.push(`Sou ${nome}.`);
            else if (marca) partes.push(`T${marca.slice(1)}.`);
            partes.push(escolha.necessidade
                ? `Quero solicitar um posicionamento com a Florêncio. Hoje, o que mais preciso é ${escolha.necessidade}.`
                : 'Quero solicitar um posicionamento para a minha marca com a Florêncio.');
            partes.push('Podemos conversar?');
            return partes.join(' ');
        };

        const atualizar = (bump = true) => {
            const msg = montarMensagem();
            zapText.textContent = msg;
            zapBtn.href = `https://wa.me/${WHATS}?text=${encodeURIComponent(msg)}`;
            zapBtn.classList.toggle('is-ready', escolha.segmento !== null && Boolean(escolha.necessidade));
            if (bump && !reduceMotion) {
                zapPreview.classList.remove('is-bump');
                void zapPreview.offsetWidth; // reinicia a animação
                zapPreview.classList.add('is-bump');
            }
        };

        $$('.zap__chips', zapForm).forEach(grupo => {
            const chave = grupo.dataset.group;
            $$('.chip', grupo).forEach(chip => {
                chip.setAttribute('aria-pressed', 'false');
                chip.addEventListener('click', () => {
                    const jaMarcado = chip.classList.contains('is-on');
                    $$('.chip', grupo).forEach(c => {
                        c.classList.remove('is-on');
                        c.setAttribute('aria-pressed', 'false');
                    });
                    if (!jaMarcado) {
                        chip.classList.add('is-on');
                        chip.setAttribute('aria-pressed', 'true');
                    }
                    const vazio = chave === 'segmento' ? null : '';
                    escolha[chave] = jaMarcado ? vazio : chip.dataset.value;
                    atualizar();
                });
            });
        });

        zapNome.addEventListener('input', () => atualizar(false));
        zapForm.addEventListener('submit', e => {
            e.preventDefault();
            zapBtn.click();
        });
        atualizar(false);

        // Esconde os botões flutuantes enquanto a prévia do WhatsApp está na tela
        const flutuantes = document.querySelectorAll('.whatsapp-float, .instagram-float');
        const phone = $('.phone');
        if (flutuantes.length && phone) {
            new IntersectionObserver(([e]) => flutuantes.forEach(b => b.classList.toggle('is-hidden', e.isIntersecting)))
                .observe(phone);
        }
    }
})();
