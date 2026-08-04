// ==========================================
// NAVBAR — SOMBRA AO ROLAR
// ==========================================
const header = document.getElementById('header');

if (header) {
    window.addEventListener('scroll', () => {
        if (window.scrollY > 20) {
            header.style.boxShadow = '0 4px 20px rgba(43, 43, 43, 0.06)';
        } else {
            header.style.boxShadow = 'none';
        }
    });
}

// ==========================================
// MENU MOBILE — TOGGLE
// ==========================================
const headerToggle = document.getElementById('headerToggle');
const nav = document.getElementById('nav');

if (headerToggle && nav) {
    headerToggle.addEventListener('click', () => {
        nav.classList.toggle('is-open');
        headerToggle.classList.toggle('is-active');
    });

    // Fecha o menu ao clicar em um link
    nav.querySelectorAll('.nav__link').forEach(link => {
        link.addEventListener('click', () => {
            nav.classList.remove('is-open');
            headerToggle.classList.remove('is-active');
        });
    });
}

// ==========================================
// FORMULÁRIO DE CONTATO — FEEDBACK VISUAL
// ==========================================
const contatoForm = document.getElementById('contatoForm');

if (contatoForm) {
    contatoForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const btn = contatoForm.querySelector('button[type="submit"]');
        const originalText = btn.textContent;

        btn.textContent = 'Mensagem enviada!';
        btn.disabled = true;

        setTimeout(() => {
            btn.textContent = originalText;
            btn.disabled = false;
            contatoForm.reset();
        }, 2500);

        // Substitua este trecho pela integração real (ex: envio para e-mail, CRM ou WhatsApp API)
    });
}

// ==========================================
// SCROLL REVEAL — ANIMAÇÃO SUTIL AO ROLAR
// ==========================================
const revealTargets = document.querySelectorAll(
    '.section-eyebrow, .section-title, .pillar, .servico-card, .step, .portfolio-card, .depoimento-card, .stats__item'
);

if (revealTargets.length && 'IntersectionObserver' in window) {
    revealTargets.forEach(el => el.classList.add('reveal'));

    const observer = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
            if (entry.isIntersecting) {
                entry.target.classList.add('reveal--visible');
                observer.unobserve(entry.target);
            }
        });
    }, { threshold: 0.15, rootMargin: '0px 0px -40px 0px' });

    revealTargets.forEach(el => observer.observe(el));
}
