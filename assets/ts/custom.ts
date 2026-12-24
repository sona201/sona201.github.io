import { setupReadingTools } from './reading';

function bindCopyButton(button: HTMLButtonElement, getText: () => string, label: string) {
    const original = button.textContent;
    let resetTimer: number;
    button.setAttribute('aria-label', label);
    button.setAttribute('aria-live', 'polite');
    button.hidden = false;
    button.addEventListener('click', async () => {
        window.clearTimeout(resetTimer);
        try {
            await navigator.clipboard.writeText(getText());
            button.textContent = '已复制';
            button.setAttribute('aria-label', '已复制');
        } catch {
            button.textContent = '复制失败';
            button.setAttribute('aria-label', '复制失败，请手动复制');
        }
        resetTimer = window.setTimeout(() => {
            button.textContent = original;
            button.setAttribute('aria-label', label);
        }, 1800);
    });
}

function setupPermalinkCopy() {
    const button = document.querySelector<HTMLButtonElement>('[data-copy-link]');
    const link = document.querySelector<HTMLAnchorElement>('.article-permalink a');
    if (button && link) bindCopyButton(button, () => link.href, '复制链接');
}

function setupCodeCopyButtons() {
    document.querySelectorAll<HTMLElement>('.article-content .code-block').forEach(block => {
        const highlight = block.querySelector<HTMLElement>('.highlight');
        const code = block.querySelector<HTMLElement>('code[data-lang]');
        if (!highlight || !code) return;

        // Replace Stack's button to keep a single clipboard handler and feedback state.
        const button = document.createElement('button');
        const language = block.querySelector('.code-block__language')?.textContent || '代码';
        const label = language === '代码' ? '复制代码' : `复制 ${language} 代码`;
        button.type = 'button';
        button.className = 'copyCodeButton';
        button.textContent = '复制';
        const existing = highlight.querySelector('.copyCodeButton');
        if (existing) existing.replaceWith(button);
        else highlight.appendChild(button);

        const numberColumn = block.querySelector('.lntd:first-child');
        if (numberColumn) numberColumn.setAttribute('aria-hidden', 'true');

        bindCopyButton(button, () => {
            const copy = code.cloneNode(true) as HTMLElement;
            copy.querySelectorAll('.ln, .lnt').forEach(number => number.remove());
            return copy.textContent || '';
        }, label);
    });
}

function setupSearchShortcut() {
    const searchInput = document.querySelector<HTMLInputElement>('#search-keyword');
    if (searchInput && window.sessionStorage.getItem('blog-focus-search') === '1') {
        window.sessionStorage.removeItem('blog-focus-search');
        searchInput.focus();
    }

    const searchLink = document.querySelector<HTMLAnchorElement>('.top-navigation__search');
    if (searchLink && searchInput) {
        searchLink.addEventListener('click', (event) => {
            event.preventDefault();
            searchInput.focus();
            searchInput.select();
        });
    }

    document.addEventListener('keydown', (event) => {
        const target = event.target as HTMLElement | null;
        const isTyping = target && (
            target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable
        );

        const isCmdK = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k';
        const isSlash = !event.metaKey && !event.ctrlKey && !event.altKey && event.key === '/' && !isTyping;
        if (!isCmdK && !isSlash) return;

        event.preventDefault();
        if (searchInput) {
            searchInput.focus();
            searchInput.select();
        } else if (searchLink) {
            window.sessionStorage.setItem('blog-focus-search', '1');
            window.location.href = searchLink.href;
        }
    });
}

function setupImageLightbox() {
    const content = document.querySelector<HTMLElement>('.article-content');
    if (!content) return;

    const images = Array.from(content.querySelectorAll<HTMLImageElement>('img')).filter((img) => {
        if (img.closest('a')) return false;
        return true;
    });
    if (!images.length) return;

    let overlay: HTMLDivElement | null = null;
    let lastActive: HTMLElement | null = null;

    const close = () => {
        if (!overlay) return;
        overlay.remove();
        overlay = null;
        document.body.style.overflow = '';
        if (lastActive) lastActive.focus();
    };

    const open = (img: HTMLImageElement) => {
        if (overlay) close();
        lastActive = document.activeElement as HTMLElement | null;

        overlay = document.createElement('div');
        overlay.className = 'image-lightbox';
        overlay.setAttribute('role', 'dialog');
        overlay.setAttribute('aria-modal', 'true');
        overlay.setAttribute('aria-label', img.alt || '查看原图');

        const closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.className = 'image-lightbox__close';
        closeBtn.setAttribute('aria-label', '关闭图片预览');
        closeBtn.textContent = '×';
        closeBtn.addEventListener('click', close);

        const figure = document.createElement('figure');
        figure.className = 'image-lightbox__figure';

        const fullImg = document.createElement('img');
        fullImg.src = img.currentSrc || img.src;
        fullImg.alt = img.alt || '';
        fullImg.addEventListener('click', close);
        figure.appendChild(fullImg);

        if (img.alt) {
            const caption = document.createElement('figcaption');
            caption.textContent = img.alt;
            figure.appendChild(caption);
        }

        overlay.appendChild(closeBtn);
        overlay.appendChild(figure);
        overlay.addEventListener('click', (event) => {
            if (event.target === overlay) close();
        });

        document.body.appendChild(overlay);
        document.body.style.overflow = 'hidden';
        closeBtn.focus();
    };

    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && overlay) close();
    });

    images.forEach((img) => {
        img.dataset.zoomable = 'true';
        img.addEventListener('click', () => open(img));
    });
}

function syncGiscusTheme(scheme: 'light' | 'dark') {
    const iframe = document.querySelector<HTMLIFrameElement>('iframe.giscus-frame');
    if (!iframe || !iframe.contentWindow) return;
    iframe.contentWindow.postMessage(
        { giscus: { setConfig: { theme: scheme === 'dark' ? 'dark_dimmed' : 'light' } } },
        'https://giscus.app'
    );
}

function setupColorSchemeToggle() {
    const toggle = document.querySelector<HTMLButtonElement>('#dark-mode-toggle');
    if (!toggle) return;
    const key = 'StackColorScheme';
    const apply = (scheme: 'light' | 'dark') => {
        document.documentElement.dataset.scheme = scheme;
        syncGiscusTheme(scheme);
    };

    toggle.addEventListener('click', () => {
        const next: 'light' | 'dark' = document.documentElement.dataset.scheme === 'dark' ? 'light' : 'dark';
        localStorage.setItem(key, next);
        apply(next);
    });

    window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener('change', (event) => {
        if (localStorage.getItem(key) === 'auto') {
            apply(event.matches ? 'dark' : 'light');
        }
    });
}

function setupTocPopover() {
    const button = document.querySelector<HTMLButtonElement>('[data-toc-toggle]');
    const popover = document.querySelector<HTMLElement>('#reading-toc-popover');
    if (!button || !popover) return;

    const close = () => {
        popover.hidden = true;
        button.setAttribute('aria-expanded', 'false');
    };

    button.addEventListener('click', (event) => {
        event.stopPropagation();
        const willOpen = popover.hidden;
        popover.hidden = !willOpen;
        button.setAttribute('aria-expanded', String(willOpen));
    });

    popover.querySelectorAll('a').forEach((link) => {
        link.addEventListener('click', () => close());
    });

    document.addEventListener('click', (event) => {
        if (!popover.hidden && !popover.contains(event.target as Node) && event.target !== button) {
            close();
        }
    });

    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && !popover.hidden) {
            close();
            button.focus();
        }
    });
}

function setupLazyDisqus() {
    const container = document.querySelector<HTMLElement>('.disqus-container[data-disqus-shortname]');
    if (!container) return;
    const shortname = container.dataset.disqusShortname;
    if (!shortname) return;

    let loaded = false;
    const loadDisqus = () => {
        if (loaded) return;
        loaded = true;
        if (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') {
            const thread = container.querySelector('#disqus_thread');
            if (thread) thread.innerHTML = '<p class="disqus-placeholder">本地预览模式下不加载外部 Disqus 评论。</p>';
            return;
        }
        const win = window as unknown as Record<string, unknown>;
        win.disqus_config = function (this: { page: { url?: string; identifier?: string } }) {
            this.page.url = container.dataset.disqusUrl;
            this.page.identifier = container.dataset.disqusIdentifier;
        };
        const script = document.createElement('script');
        script.src = `https://${shortname}.disqus.com/embed.js`;
        script.async = true;
        script.setAttribute('data-timestamp', String(Date.now()));
        document.body.appendChild(script);
    };

    container.querySelector<HTMLButtonElement>('[data-load-disqus]')?.addEventListener('click', loadDisqus);

    if ('IntersectionObserver' in window) {
        const observer = new IntersectionObserver((entries) => {
            if (entries.some((entry) => entry.isIntersecting)) {
                observer.disconnect();
                loadDisqus();
            }
        }, { rootMargin: '250px' });
        observer.observe(container);
    }
}

function setupLazyGiscus() {
    const container = document.querySelector<HTMLElement>('.giscus-container[data-giscus-repo]');
    if (!container) return;

    let loaded = false;
    const loadGiscus = () => {
        if (loaded) return;
        loaded = true;
        const scheme = document.documentElement.dataset.scheme === 'dark' ? 'dark_dimmed' : 'light';
        const script = document.createElement('script');
        script.src = 'https://giscus.app/client.js';
        script.async = true;
        script.crossOrigin = 'anonymous';
        script.setAttribute('data-repo', container.dataset.giscusRepo || '');
        script.setAttribute('data-repo-id', container.dataset.giscusRepoId || '');
        script.setAttribute('data-category', container.dataset.giscusCategory || '');
        script.setAttribute('data-category-id', container.dataset.giscusCategoryId || '');
        script.setAttribute('data-mapping', container.dataset.giscusMapping || 'pathname');
        script.setAttribute('data-strict', container.dataset.giscusStrict || '0');
        script.setAttribute('data-reactions-enabled', container.dataset.giscusReactionsEnabled || '1');
        script.setAttribute('data-emit-metadata', container.dataset.giscusEmitMetadata || '0');
        script.setAttribute('data-input-position', container.dataset.giscusInputPosition || 'top');
        script.setAttribute('data-theme', scheme);
        script.setAttribute('data-lang', container.dataset.giscusLang || 'zh-CN');
        script.setAttribute('data-loading', 'lazy');
        container.appendChild(script);
    };

    if ('IntersectionObserver' in window) {
        const observer = new IntersectionObserver((entries) => {
            if (entries.some((entry) => entry.isIntersecting)) {
                observer.disconnect();
                loadGiscus();
            }
        }, { rootMargin: '250px' });
        observer.observe(container);
    } else {
        loadGiscus();
    }
}

// This deferred script runs after the article DOM is parsed, before image loading finishes.
setupColorSchemeToggle();
setupReadingTools();
setupTocPopover();
setupPermalinkCopy();
setupSearchShortcut();
setupImageLightbox();
setupCodeCopyButtons();
setupLazyDisqus();
setupLazyGiscus();
