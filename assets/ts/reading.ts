type ReadingToggle = 'focus' | 'spotlight' | 'anchors' | 'serif' | 'warm';
type ReadingFontSize = 'standard' | 'large' | 'xlarge';
type ReadingSettings = Record<ReadingToggle, boolean> & { size: ReadingFontSize };
const storageKey = 'RicardoReadingPreferences';
const fontSizes: ReadingFontSize[] = ['standard', 'large', 'xlarge'];
const fontSizeLabels: Record<ReadingFontSize, string> = {
    standard: '标准字号',
    large: '稍大字号',
    xlarge: '大号字体'
};
const toggleLabels: Record<ReadingToggle, string> = {
    focus: '沉浸阅读',
    spotlight: '段聚焦',
    anchors: 'ADHD 阅读',
    serif: '宋体排版',
    warm: '暖纸底色'
};

const ANCHOR_COLOR_COUNT = 4;
const ANCHOR_SKIP_SELECTOR = 'pre, code, .code-block, table, kbd, samp, script, style, svg, button, mark, a, h1, h2, h3, h4, h5, h6, figcaption, .reading-anchor';
const ANCHOR_TOKEN_RE = /[\u4e00-\u9fff]|[A-Za-z0-9]+|[^\u4e00-\u9fffA-Za-z0-9]+/g;
const ANCHOR_CANDIDATE_RE = /^([\u4e00-\u9fff]|[A-Za-z0-9]{2,})$/;

function createSeededRandom(seed: number) {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6D2B79F5) >>> 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function hashSeed(text: string) {
    let hash = 2166136261;
    for (let i = 0; i < text.length; i++) {
        hash ^= text.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
}

function applyVisualAnchors(root: HTMLElement) {
    if (root.dataset.anchorsApplied === 'true') return;

    const rand = createSeededRandom(hashSeed(window.location.pathname || 'reading-anchors'));
    const nextStride = () => 5 + Math.floor(rand() * 5); // 5–9 valid tokens between anchors
    let remaining = 2 + Math.floor(rand() * 3);
    let lastColor = -1;

    const pickColor = () => {
        let color = Math.floor(rand() * ANCHOR_COLOR_COUNT);
        if (color === lastColor) {
            color = (color + 1 + Math.floor(rand() * (ANCHOR_COLOR_COUNT - 1))) % ANCHOR_COLOR_COUNT;
        }
        lastColor = color;
        return color + 1;
    };

    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
        acceptNode(node) {
            if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
            const parent = node.parentElement;
            if (!parent) return NodeFilter.FILTER_REJECT;
            if (!parent.closest('p, li, blockquote')) return NodeFilter.FILTER_REJECT;
            if (parent.closest(ANCHOR_SKIP_SELECTOR)) return NodeFilter.FILTER_REJECT;
            return NodeFilter.FILTER_ACCEPT;
        }
    });

    const textNodes: Text[] = [];
    let current = walker.nextNode();
    while (current) {
        textNodes.push(current as Text);
        current = walker.nextNode();
    }

    for (const textNode of textNodes) {
        const text = textNode.nodeValue || '';
        const tokens = text.match(ANCHOR_TOKEN_RE);
        if (!tokens || !tokens.length) continue;

        let changed = false;
        const fragment = document.createDocumentFragment();
        let buffer = '';

        const flushBuffer = () => {
            if (!buffer) return;
            fragment.appendChild(document.createTextNode(buffer));
            buffer = '';
        };

        for (const token of tokens) {
            if (!ANCHOR_CANDIDATE_RE.test(token)) {
                buffer += token;
                continue;
            }
            if (remaining <= 0) {
                flushBuffer();
                const span = document.createElement('span');
                span.className = `reading-anchor reading-anchor--c${pickColor()}`;
                span.textContent = token;
                fragment.appendChild(span);
                changed = true;
                remaining = nextStride();
            } else {
                remaining -= 1;
                buffer += token;
            }
        }

        if (changed) {
            flushBuffer();
            textNode.parentNode?.replaceChild(fragment, textNode);
        }
    }

    root.dataset.anchorsApplied = 'true';
}

function clearVisualAnchors(root: HTMLElement) {
    if (root.dataset.anchorsApplied !== 'true') return;
    const spans = root.querySelectorAll<HTMLSpanElement>('span.reading-anchor');
    const parents = new Set<Node>();
    spans.forEach(span => {
        const parent = span.parentNode;
        if (!parent) return;
        parent.replaceChild(document.createTextNode(span.textContent || ''), span);
        parents.add(parent);
    });
    parents.forEach(parent => parent.normalize());
    delete root.dataset.anchorsApplied;
}

export function setupReadingTools() {
    const toolbar = document.querySelector<HTMLElement>('.reading-tools');
    const content = document.querySelector<HTMLElement>('.article-content');
    if (!toolbar || !content) return;

    const buttons = toolbar.querySelectorAll<HTMLButtonElement>('[data-reading-option]');
    const focusButton = toolbar.querySelector<HTMLButtonElement>('[data-reading-option="focus"]');
    const decreaseButton = toolbar.querySelector<HTMLButtonElement>('[data-reading-size="decrease"]');
    const increaseButton = toolbar.querySelector<HTMLButtonElement>('[data-reading-size="increase"]');
    const progressBar = document.querySelector<HTMLElement>('.reading-progress__bar');
    const progressText = toolbar.querySelector<HTMLElement>('.reading-tools__progress');
    const status = toolbar.querySelector<HTMLElement>('.reading-tools__status');

    const settings: ReadingSettings = {
        focus: false,
        spotlight: false,
        anchors: false,
        serif: false,
        warm: false,
        size: 'standard'
    };

    try {
        const saved = JSON.parse(localStorage.getItem(storageKey) || '{}');
        for (const option of ['focus', 'spotlight', 'anchors', 'serif', 'warm'] as ReadingToggle[]) {
            settings[option] = saved?.[option] === true;
        }
        // Migrate legacy "guide" preference smoothly to "spotlight".
        if (saved?.spotlight === undefined && saved?.guide === true) {
            settings.spotlight = true;
        }
        if (fontSizes.includes(saved?.size)) {
            settings.size = saved.size;
        }
    } catch { /* Reading controls still work when storage is unavailable. */ }

    const blocks = Array.from(content.querySelectorAll<HTMLElement>('p, li, blockquote, .code-block, .table-wrapper, figure')).filter(element => {
        if (element.closest('pre, table, .code-block') && !element.classList.contains('code-block')) return false;
        if (element.closest('blockquote') && element.tagName !== 'BLOCKQUOTE') return false;
        if (element.closest('figure') && element.tagName !== 'FIGURE') return false;
        if (element.tagName === 'LI') return !element.querySelector('ul, ol');
        const item = element.closest('li');
        return !item || Boolean(item.querySelector('ul, ol'));
    });

    let activeBlock: HTMLElement | undefined;
    let activeParents: HTMLElement[] = [];
    let scrollFrame = 0;
    let keyboardSpotlight = false;

    function measureToolbar() {
        document.body.style.setProperty('--reading-toolbar-height', `${toolbar!.offsetHeight}px`);
    }

    function updateProgress() {
        if (!settings.focus) return;
        const rect = content!.getBoundingClientRect();
        const total = Math.max(1, content!.offsetHeight - window.innerHeight * 0.65);
        const passed = Math.max(0, -rect.top + window.innerHeight * 0.2);
        const ratio = Math.max(0, Math.min(1, passed / total));
        if (progressBar) progressBar.style.transform = `scaleX(${ratio.toFixed(4)})`;
        if (progressText) progressText.textContent = `${Math.round(ratio * 100)}%`;
    }

    function focusBlock(block?: HTMLElement) {
        if (block === activeBlock) return;
        activeBlock?.classList.remove('reader-focus-active');
        activeParents.forEach(parent => parent.classList.remove('reader-focus-parent'));
        activeParents = [];
        activeBlock = block;
        if (!activeBlock) return;

        activeBlock.classList.add('reader-focus-active');
        let ancestor = activeBlock.parentElement;
        while (ancestor && ancestor !== content) {
            ancestor.classList.add('reader-focus-parent');
            activeParents.push(ancestor);
            ancestor = ancestor.parentElement;
        }
    }

    function blockAt(target: Element) {
        let candidate = target.closest<HTMLElement>('p, li, blockquote, .code-block, .table-wrapper, figure');
        while (candidate && !blocks.includes(candidate)) {
            candidate = candidate.parentElement?.closest<HTMLElement>('p, li, blockquote, .code-block, .table-wrapper, figure') || null;
        }
        return candidate || undefined;
    }

    function visibleBlock() {
        const target = Math.max(140, window.innerHeight * 0.45);
        return blocks.find(block => {
            const bounds = block.getBoundingClientRect();
            return bounds.bottom > target && bounds.top < window.innerHeight;
        });
    }

    function applySettings() {
        keyboardSpotlight = false;
        document.body.dataset.readingFocus = String(settings.focus);
        document.body.dataset.readingSpotlight = String(settings.spotlight);
        document.body.dataset.readingAnchors = String(settings.anchors);
        document.body.dataset.readingSerif = String(settings.serif);
        document.body.dataset.readingWarm = String(settings.warm);
        document.body.dataset.readingSize = settings.size;

        if (settings.anchors) {
            applyVisualAnchors(content!);
        } else {
            clearVisualAnchors(content!);
        }

        buttons.forEach(button => {
            const option = button.dataset.readingOption as ReadingToggle;
            button.setAttribute('aria-pressed', String(settings[option]));
        });
        if (focusButton) {
            focusButton.textContent = settings.focus ? '退出沉浸' : '沉浸阅读';
        }
        const sizeIndex = fontSizes.indexOf(settings.size);
        if (decreaseButton) decreaseButton.disabled = sizeIndex <= 0;
        if (increaseButton) increaseButton.disabled = sizeIndex >= fontSizes.length - 1;

        focusBlock(settings.spotlight ? visibleBlock() : undefined);
        measureToolbar();
        updateProgress();
        window.dispatchEvent(new Event('resize'));
    }

    function saveSettings() {
        try { localStorage.setItem(storageKey, JSON.stringify(settings)); } catch { /* Optional persistence. */ }
    }

    buttons.forEach(button => button.addEventListener('click', () => {
        const option = button.dataset.readingOption as ReadingToggle;
        settings[option] = !settings[option];
        applySettings();
        saveSettings();
        if (status) {
            status.textContent = `${toggleLabels[option]}${settings[option] ? '已开启' : '已关闭'}`;
            if (option === 'spotlight' && settings.spotlight) status.textContent += '，可用 Alt + ↑ / ↓ 切换段落';
        }
    }));

    function stepFontSize(delta: -1 | 1) {
        const current = fontSizes.indexOf(settings.size);
        const next = Math.max(0, Math.min(fontSizes.length - 1, current + delta));
        if (next === current) return;
        settings.size = fontSizes[next];
        applySettings();
        saveSettings();
        if (status) status.textContent = `已切换为${fontSizeLabels[settings.size]}`;
    }

    decreaseButton?.addEventListener('click', () => stepFontSize(-1));
    increaseButton?.addEventListener('click', () => stepFontSize(1));

    content.addEventListener('pointerover', event => {
        if (!settings.spotlight || keyboardSpotlight) return;
        const block = blockAt(event.target as Element);
        if (block) focusBlock(block);
    });
    content.addEventListener('pointermove', event => {
        if (!settings.spotlight || (!event.movementX && !event.movementY)) return;
        keyboardSpotlight = false;
        const block = blockAt(event.target as Element);
        if (block) focusBlock(block);
    });
    content.addEventListener('focusin', event => {
        if (!settings.spotlight) return;
        keyboardSpotlight = false;
        const block = blockAt(event.target as Element);
        if (block) focusBlock(block);
    });
    window.addEventListener('scroll', () => {
        if ((!settings.spotlight && !settings.focus) || scrollFrame) return;
        scrollFrame = window.requestAnimationFrame(() => {
            scrollFrame = 0;
            if (settings.focus) updateProgress();
            if (settings.spotlight && !keyboardSpotlight) focusBlock(visibleBlock());
        });
    }, { passive: true });

    const resumeScrollSpotlight = () => { keyboardSpotlight = false; };
    window.addEventListener('wheel', resumeScrollSpotlight, { passive: true });
    window.addEventListener('touchstart', resumeScrollSpotlight, { passive: true });
    window.addEventListener('pointerdown', resumeScrollSpotlight, { passive: true });
    window.addEventListener('resize', () => {
        measureToolbar();
        updateProgress();
    });

    document.addEventListener('keydown', event => {
        if (event.key === 'Escape' && settings.focus) {
            settings.focus = false;
            applySettings();
            saveSettings();
            if (status) status.textContent = '沉浸阅读已关闭';
        }
        if (!settings.spotlight || !event.altKey || !['ArrowDown', 'ArrowUp'].includes(event.key) || (event.target as Element).closest('input, textarea, select, [contenteditable="true"]')) return;
        event.preventDefault();
        const current = activeBlock ? blocks.indexOf(activeBlock) : -1;
        const next = current + (event.key === 'ArrowDown' ? 1 : -1);
        const block = blocks[Math.max(0, Math.min(blocks.length - 1, next))];
        if (!block) return;
        keyboardSpotlight = true;
        block.scrollIntoView({ block: 'center', behavior: 'instant' as ScrollBehavior });
        focusBlock(block);
    });

    toolbar.hidden = false;
    applySettings();
}
