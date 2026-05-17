'use strict';

let currentTab = null;
let currentSite = null;      // { id, matchPattern, enabled, banners: [] }
let currentBannerIdx = null; // 編集中のバナーのインデックス
let pendingImages = [];       // 編集中のバナーの画像リスト

// ── 初期化 ──────────────────────────────────────────
async function init() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  currentTab = tab;

  const url = tab.url || '';
  const display = url.replace(/^https?:\/\//, '').split('/')[0] || url;
  document.getElementById('currentSiteUrl').textContent = display;

  const syncData = await chrome.storage.sync.get('globalEnabled');
  document.getElementById('globalToggle').checked = syncData.globalEnabled !== false;

  // 現在のURLにマッチするサイト設定を取得（複数対応）
  const sites = await chrome.runtime.sendMessage({ type: 'GET_SITE_CONFIGS', url });
  const site = sites && sites[0];

  if (site) {
    currentSite = site;
    showBannerList();
  } else {
    showNoSite(url);
  }

  bindTopEvents(url);
}

// ── 表示切替 ────────────────────────────────────────
function showNoSite(url) {
  document.getElementById('noSiteMsg').style.display = 'block';
  document.getElementById('sitePanel').style.display = 'none';
  document.getElementById('bannerEditPanel').style.display = 'none';
  document.getElementById('addSiteBtn').style.display = url.startsWith('http') ? 'inline-block' : 'none';
}

function showBannerList() {
  document.getElementById('noSiteMsg').style.display = 'none';
  document.getElementById('sitePanel').style.display = 'block';
  document.getElementById('bannerEditPanel').style.display = 'none';
  renderBannerList();
}

function showBannerEdit(idx) {
  currentBannerIdx = idx;
  const banner = currentSite.banners[idx];
  pendingImages = JSON.parse(JSON.stringify(banner.images || []));

  document.getElementById('sitePanel').style.display = 'none';
  document.getElementById('bannerEditPanel').style.display = 'block';

  document.getElementById('matchPattern').value = currentSite.matchPattern || '';
  document.getElementById('siteEnabled').checked = currentSite.enabled !== false;

  document.querySelectorAll('.pos-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.pos === banner.position);
  });

  selectPreset(banner.width || 728, banner.height || 90);

  const mode = banner.displayMode || 'slideshow';
  document.querySelector(`input[name="displayMode"][value="${mode}"]`).checked = true;
  document.getElementById('slideshowInterval').value = banner.slideshowInterval || 5;
  document.getElementById('intervalGroup').style.display = mode === 'slideshow' ? 'block' : 'none';

  document.getElementById('bannerEditTitle').textContent = `バナー ${idx + 1} を編集`;

  renderImageList();
}

// ── バナー一覧の描画 ─────────────────────────────────
function renderBannerList() {
  const list = document.getElementById('bannerList');
  list.innerHTML = '';

  const banners = currentSite.banners || [];

  if (banners.length === 0) {
    list.innerHTML = '<p class="empty-hint">バナーがまだありません</p>';
  }

  banners.forEach((banner, idx) => {
    const posLabel = { top:'上', bottom:'下', left:'左', right:'右' }[banner.position] || banner.position;
    const item = document.createElement('div');
    item.className = 'banner-list-item';
    item.innerHTML = `
      <div class="banner-list-info">
        <span class="banner-list-name">バナー ${idx + 1}</span>
        <span class="banner-list-sub">${posLabel} / ${banner.width}×${banner.height} / 画像${(banner.images||[]).length}枚</span>
      </div>
      <div class="banner-list-actions">
        <button class="btn btn-secondary btn-sm" data-edit="${idx}">編集</button>
        <button class="btn btn-danger btn-sm" data-del="${idx}">削除</button>
      </div>
    `;
    list.appendChild(item);
  });

  list.querySelectorAll('[data-edit]').forEach(btn => {
    btn.addEventListener('click', () => showBannerEdit(+btn.dataset.edit));
  });

  list.querySelectorAll('[data-del]').forEach(btn => {
    btn.addEventListener('click', () => {
      if (!confirm(`バナー ${+btn.dataset.del + 1} を削除しますか？`)) return;
      currentSite.banners.splice(+btn.dataset.del, 1);
      saveSite();
      renderBannerList();
    });
  });
}

function selectPreset(w, h) {
  document.querySelectorAll('.preset-btn').forEach(btn => {
    btn.classList.toggle('active', +btn.dataset.w === w && +btn.dataset.h === h);
  });
  document.getElementById('sizePreview').textContent = `${w} × ${h} px`;
}

// ── トップレベルのイベント ────────────────────────────
function bindTopEvents(currentUrl) {
  document.getElementById('globalToggle').addEventListener('change', async (e) => {
    await chrome.runtime.sendMessage({ type: 'SET_GLOBAL_ENABLED', enabled: e.target.checked });
  });

  document.getElementById('addSiteBtn').addEventListener('click', () => addNewSite(currentUrl));
  document.getElementById('addSiteBtn2').addEventListener('click', () => addNewSite(currentUrl));

  document.getElementById('addBannerBtn').addEventListener('click', () => {
    if (!currentSite) return;
    const newBanner = {
      id: crypto.randomUUID(),
      position: 'top',
      width: 728,
      height: 90,
      displayMode: 'slideshow',
      slideshowInterval: 5,
      images: []
    };
    currentSite.banners.push(newBanner);
    showBannerEdit(currentSite.banners.length - 1);
  });

  // 編集パネルのタブ切り替え
  document.querySelectorAll('.tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
      document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
      tab.classList.add('active');
      document.getElementById(`tab-${tab.dataset.tab}`).classList.add('active');
    });
  });

  // 位置ボタン
  document.querySelectorAll('.pos-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.pos-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
    });
  });

  // プリセットボタン
  document.querySelectorAll('.preset-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      selectPreset(+btn.dataset.w, +btn.dataset.h);
      renderImageList(); // アスペクト比が変わるのでプレビュー再描画
    });
  });

  // 表示モード切替
  document.querySelectorAll('input[name="displayMode"]').forEach(radio => {
    radio.addEventListener('change', () => {
      document.getElementById('intervalGroup').style.display =
        radio.value === 'slideshow' ? 'block' : 'none';
    });
  });

  // 画像追加
  document.getElementById('imageInput').addEventListener('change', async (e) => {
    for (const file of e.target.files) {
      const dataUrl = await compressImage(file, 1200);
      pendingImages.push({ id: crypto.randomUUID(), dataUrl, linkUrl: '', alt: file.name, cropX: 50, cropY: 50 });
    }
    e.target.value = '';
    renderImageList();
  });

  // 保存ボタン
  document.getElementById('saveBtn').addEventListener('click', () => saveCurrentBanner());
  document.getElementById('saveImagesBtn').addEventListener('click', () => saveCurrentBanner());
  document.getElementById('saveDisplayBtn').addEventListener('click', () => saveCurrentBanner());

  // 「一覧に戻る」ボタン
  document.getElementById('backToListBtn').addEventListener('click', () => {
    showBannerList();
  });

  // サイト削除ボタン
  document.getElementById('deleteSiteBtn').addEventListener('click', async () => {
    if (!currentSite) return;
    if (!confirm('このサイトの全バナー設定を削除しますか？')) return;
    const bannerIds = (currentSite.banners || []).map(b => b.id);
    await chrome.runtime.sendMessage({ type: 'DELETE_SITE_CONFIG', siteId: currentSite.id, bannerIds });
    currentSite = null;
    showNoSite(currentTab.url || '');
    showFlash('削除しました');
  });
}

// ── 新規サイト追加 ───────────────────────────────────
function addNewSite(url) {
  let pattern = '';
  try {
    const u = new URL(url);
    pattern = `${u.origin}/*`;
  } catch {
    pattern = url;
  }
  currentSite = {
    id: crypto.randomUUID(),
    matchPattern: pattern,
    enabled: true,
    banners: []
  };
  document.getElementById('addSiteBtn').style.display = 'none';
  showBannerList();
}

// ── バナー保存 ───────────────────────────────────────
async function saveCurrentBanner() {
  if (!currentSite || currentBannerIdx === null) return;

  const activePreset = document.querySelector('.preset-btn.active');
  const width = activePreset ? +activePreset.dataset.w : 728;
  const height = activePreset ? +activePreset.dataset.h : 90;
  const position = document.querySelector('.pos-btn.active')?.dataset.pos || 'top';
  const mode = document.querySelector('input[name="displayMode"]:checked')?.value || 'slideshow';

  currentSite.matchPattern = document.getElementById('matchPattern').value.trim() || currentSite.matchPattern;
  currentSite.enabled = document.getElementById('siteEnabled').checked;

  currentSite.banners[currentBannerIdx] = {
    ...currentSite.banners[currentBannerIdx],
    position,
    width,
    height,
    displayMode: mode,
    slideshowInterval: parseInt(document.getElementById('slideshowInterval').value) || 5,
    images: pendingImages
  };

  await saveSite();
  showFlash('保存しました！');
}

async function saveSite() {
  await chrome.runtime.sendMessage({ type: 'SAVE_SITE_CONFIG', site: currentSite });
}

// ── 画像リスト描画（ドラッグ式切り抜きエディタ）───────
function renderImageList() {
  const list = document.getElementById('imageList');
  list.innerHTML = '';

  if (pendingImages.length === 0) {
    list.innerHTML = '<p style="color:#aaa;font-size:12px;text-align:center;padding:12px">画像がありません</p>';
    return;
  }

  const activePreset = document.querySelector('.preset-btn.active');
  const bannerW = activePreset ? +activePreset.dataset.w : (currentSite?.banners?.[currentBannerIdx]?.width || 728);
  const bannerH = activePreset ? +activePreset.dataset.h : (currentSite?.banners?.[currentBannerIdx]?.height || 90);

  pendingImages.forEach((imgData, idx) => {
    const item = document.createElement('div');
    item.className = 'image-item';

    const meta = document.createElement('div');
    meta.className = 'image-item-meta';
    meta.innerHTML = `
      <span class="img-name">${imgData.alt}</span>
      <input type="text" placeholder="クリック先URL (任意)" value="${imgData.linkUrl || ''}" class="link-input">
    `;

    const editor = buildCropEditor(imgData, idx, bannerW, bannerH);

    const deleteBtn = document.createElement('button');
    deleteBtn.className = 'image-delete-btn';
    deleteBtn.textContent = '× 削除';

    item.appendChild(meta);
    item.appendChild(editor);
    item.appendChild(deleteBtn);
    list.appendChild(item);

    meta.querySelector('.link-input').addEventListener('input', (e) => {
      pendingImages[idx].linkUrl = e.target.value;
    });
    deleteBtn.addEventListener('click', () => {
      pendingImages.splice(idx, 1);
      renderImageList();
    });
  });
}

// ── ドラッグ式切り抜きエディタ ──────────────────────
function buildCropEditor(imgData, idx, bannerW, bannerH) {
  const PREVIEW_W = 280;
  const PREVIEW_H = Math.round(PREVIEW_W * (bannerH / bannerW));

  const wrapper = document.createElement('div');
  wrapper.className = 'crop-editor';
  wrapper.style.width = PREVIEW_W + 'px';
  wrapper.style.height = PREVIEW_H + 'px';

  const hint = document.createElement('div');
  hint.className = 'crop-hint';
  hint.textContent = 'ドラッグして表示位置を調整';

  const img = document.createElement('img');
  img.src = imgData.dataUrl;
  img.className = 'crop-img';
  img.draggable = false;

  const ox = imgData.cropX ?? 50;
  const oy = imgData.cropY ?? 50;
  img.style.objectPosition = `${ox}% ${oy}%`;

  wrapper.appendChild(img);
  wrapper.appendChild(hint);

  let dragging = false;
  let startX, startY, startOx, startOy;
  const naturalImg = new Image();
  naturalImg.src = imgData.dataUrl;

  function onPointerDown(e) {
    e.preventDefault();
    dragging = true;
    startX = e.clientX;
    startY = e.clientY;
    startOx = pendingImages[idx].cropX ?? 50;
    startOy = pendingImages[idx].cropY ?? 50;
    wrapper.classList.add('dragging');
  }

  function onPointerMove(e) {
    if (!dragging) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    const imgAspect = naturalImg.naturalWidth / (naturalImg.naturalHeight || 1);
    const previewAspect = PREVIEW_W / PREVIEW_H;
    let sensitivityX, sensitivityY;
    if (imgAspect > previewAspect) {
      const scaledImgW = PREVIEW_H * imgAspect;
      sensitivityX = 100 / Math.max(scaledImgW - PREVIEW_W, 1);
      sensitivityY = 0;
    } else {
      const scaledImgH = PREVIEW_W / imgAspect;
      sensitivityX = 0;
      sensitivityY = 100 / Math.max(scaledImgH - PREVIEW_H, 1);
    }
    const newOx = Math.min(100, Math.max(0, startOx - dx * sensitivityX));
    const newOy = Math.min(100, Math.max(0, startOy - dy * sensitivityY));
    pendingImages[idx].cropX = newOx;
    pendingImages[idx].cropY = newOy;
    img.style.objectPosition = `${newOx}% ${newOy}%`;
  }

  function onPointerUp() {
    if (!dragging) return;
    dragging = false;
    wrapper.classList.remove('dragging');
  }

  wrapper.addEventListener('pointerdown', onPointerDown);
  document.addEventListener('pointermove', onPointerMove);
  document.addEventListener('pointerup', onPointerUp);

  return wrapper;
}

// ── 画像圧縮 ─────────────────────────────────────────
function compressImage(file, maxWidth) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let { width, height } = img;
        if (width > maxWidth) {
          height = Math.round((height * maxWidth) / width);
          width = maxWidth;
        }
        canvas.width = width;
        canvas.height = height;
        canvas.getContext('2d').drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  });
}

// ── フラッシュメッセージ ─────────────────────────────
function showFlash(msg) {
  let el = document.querySelector('.flash');
  if (!el) {
    el = document.createElement('div');
    el.className = 'flash';
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.classList.add('show');
  setTimeout(() => el.classList.remove('show'), 1800);
}

document.addEventListener('DOMContentLoaded', init);
