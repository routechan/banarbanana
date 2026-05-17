'use strict';

(function () {
  const HOST_PREFIX = 'banarbanana-host-';
  let timers = {};
  let closedThisLoad = new Set(); // 閉じたバナーID

  // ── 全バナーを構築 ────────────────────────────────────
  function buildAllBanners(sites) {
    removeAllBanners();
    for (const site of sites) {
      for (const banner of (site.banners || [])) {
        if (!closedThisLoad.has(banner.id)) {
          buildBanner(banner);
        }
      }
    }
  }

  function buildBanner(banner) {
    if (!banner.images || banner.images.length === 0) return;

    const hostId = HOST_PREFIX + banner.id;
    const host = document.createElement('div');
    host.id = hostId;
    document.documentElement.appendChild(host);

    const shadow = host.attachShadow({ mode: 'closed' });

    const style = document.createElement('style');
    style.textContent = buildStyle(banner);
    shadow.appendChild(style);

    const container = document.createElement('div');
    container.id = 'bb-container';

    const closeBtn = document.createElement('button');
    closeBtn.id = 'bb-close';
    closeBtn.textContent = '×';
    closeBtn.title = '閉じる';

    // 画像を2枚重ねてクロスフェード用に使う
    const imgA = document.createElement('img');
    imgA.className = 'bb-img bb-img-a active';
    const imgB = document.createElement('img');
    imgB.className = 'bb-img bb-img-b';

    const linkA = document.createElement('a');
    linkA.className = 'bb-link bb-link-a active';
    linkA.target = '_blank';
    linkA.rel = 'noopener noreferrer';

    const linkB = document.createElement('a');
    linkB.className = 'bb-link bb-link-b';
    linkB.target = '_blank';
    linkB.rel = 'noopener noreferrer';

    linkA.appendChild(imgA);
    linkB.appendChild(imgB);
    container.appendChild(closeBtn);
    container.appendChild(linkA);
    container.appendChild(linkB);
    shadow.appendChild(container);

    const images = banner.images;
    let currentIndex = banner.displayMode === 'random'
      ? Math.floor(Math.random() * images.length)
      : 0;
    let useA = true;

    // 最初の画像を表示
    applyImage(linkA, imgA, images[currentIndex]);

    // スライドショー（フェード付き）
    if (banner.displayMode === 'slideshow' && images.length > 1) {
      const interval = (banner.slideshowInterval || 5) * 1000;
      timers[banner.id] = setInterval(() => {
        currentIndex = (currentIndex + 1) % images.length;
        const nextEntry = images[currentIndex];

        // 裏レイヤーに次の画像をセット
        const [front, back] = useA
          ? [linkA, linkB]
          : [linkB, linkA];

        const backImg = back.querySelector('.bb-img');
        applyImage(back, backImg, nextEntry);

        // クロスフェード
        back.classList.add('active');
        front.classList.remove('active');
        useA = !useA;
      }, interval);
    }

    closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      e.preventDefault();
      closedThisLoad.add(banner.id);
      clearTimer(banner.id);
      const el = document.getElementById(hostId);
      if (el) el.remove();
    });
  }

  function applyImage(link, img, entry) {
    img.src = entry.dataUrl;
    img.alt = entry.alt || '';
    const ox = entry.cropX ?? 50;
    const oy = entry.cropY ?? 50;
    img.style.objectPosition = `${ox}% ${oy}%`;
    if (entry.linkUrl) {
      link.href = entry.linkUrl;
      link.style.pointerEvents = 'auto';
      link.style.cursor = 'pointer';
    } else {
      link.removeAttribute('href');
      link.style.pointerEvents = 'none';
      link.style.cursor = 'default';
    }
  }

  // ── CSS生成 ──────────────────────────────────────────
  function buildStyle(banner) {
    const { position, width, height } = banner;
    let posCSS = '';
    switch (position) {
      case 'top':
        posCSS = `top:0; left:50%; transform:translateX(-50%); width:${width}px; height:${height}px;`;
        break;
      case 'bottom':
        posCSS = `bottom:0; left:50%; transform:translateX(-50%); width:${width}px; height:${height}px;`;
        break;
      case 'left':
        posCSS = `top:50%; left:0; transform:translateY(-50%); width:${width}px; height:${height}px;`;
        break;
      case 'right':
        posCSS = `top:50%; right:0; transform:translateY(-50%); width:${width}px; height:${height}px;`;
        break;
      default:
        posCSS = `top:0; left:50%; transform:translateX(-50%); width:${width}px; height:${height}px;`;
    }

    return `
      :host { all: initial; }
      #bb-container {
        position: fixed;
        ${posCSS}
        z-index: 2147483647;
        background: #000;
        box-shadow: 0 2px 8px rgba(0,0,0,0.4);
        overflow: hidden;
      }
      #bb-close {
        position: absolute;
        top: 4px;
        right: 6px;
        z-index: 10;
        background: rgba(0,0,0,0.55);
        color: #fff;
        border: none;
        border-radius: 50%;
        width: 22px;
        height: 22px;
        font-size: 14px;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 0;
        opacity: 0;
        transition: opacity 0.2s;
      }
      #bb-container:hover #bb-close { opacity: 1; }
      .bb-link {
        position: absolute;
        inset: 0;
        display: block;
        opacity: 0;
        transition: opacity 0.6s ease;
      }
      .bb-link.active { opacity: 1; }
      .bb-img {
        width: 100%;
        height: 100%;
        object-fit: cover;
        display: block;
      }
    `;
  }

  // ── クリーンアップ ────────────────────────────────────
  function clearTimer(id) {
    if (timers[id]) {
      clearInterval(timers[id]);
      delete timers[id];
    }
  }

  function removeAllBanners() {
    document.querySelectorAll(`[id^="${HOST_PREFIX}"]`).forEach(el => el.remove());
    Object.keys(timers).forEach(clearTimer);
  }

  // ── メッセージ受信 ────────────────────────────────────
  chrome.runtime.onMessage.addListener((message) => {
    if (message.type === 'CONFIG_UPDATED' || message.type === 'URL_CHANGED') {
      setTimeout(() => fetchAndBuild(), 300);
    }
  });

  async function fetchAndBuild() {
    try {
      const sites = await chrome.runtime.sendMessage({
        type: 'GET_SITE_CONFIGS',
        url: location.href
      });
      buildAllBanners(sites || []);
    } catch {
      // 拡張機能が無効または通信不能な場合は無視
    }
  }

  fetchAndBuild();
})();
