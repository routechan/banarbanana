'use strict';

function matchesPattern(pattern, url) {
  try {
    const u = new URL(url);
    const escaped = pattern
      .replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replace(/\*/g, '.*');
    const re = new RegExp('^' + escaped + '$');
    return re.test(url) || re.test(u.origin + u.pathname);
  } catch {
    return false;
  }
}

// URLにマッチするSiteConfigを全件返す（複数バナー対応）
async function findSiteConfigs(url) {
  if (!url || url.startsWith('chrome://') || url.startsWith('chrome-extension://')) {
    return [];
  }

  const syncData = await chrome.storage.sync.get(null);
  const globalEnabled = syncData.globalEnabled !== false;
  if (!globalEnabled) return [];

  const matched = [];
  for (const [key, value] of Object.entries(syncData)) {
    if (!key.startsWith('site_')) continue;
    const site = value;
    if (!site.enabled) continue;
    if (matchesPattern(site.matchPattern, url)) {
      // バナーごとに画像データを取得
      const banners = site.banners || [];
      const bannersWithImages = await Promise.all(
        banners.map(async (banner) => {
          const localData = await chrome.storage.local.get(`images_${banner.id}`);
          return { ...banner, images: localData[`images_${banner.id}`] || [] };
        })
      );
      matched.push({ ...site, banners: bannersWithImages });
    }
  }
  return matched;
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'GET_SITE_CONFIGS') {
    const url = message.url || sender.tab?.url;
    findSiteConfigs(url).then(sendResponse);
    return true;
  }

  if (message.type === 'SAVE_SITE_CONFIG') {
    const { site } = message;
    // バナーから画像を分離して保存
    const banners = (site.banners || []).map(b => ({ ...b }));
    const saveImagesOps = banners.map(banner => {
      const images = banner.images || [];
      delete banner.images;
      return chrome.storage.local.set({ [`images_${banner.id}`]: images });
    });

    const siteToSave = { ...site, banners };
    delete siteToSave.images;

    Promise.all([
      chrome.storage.sync.set({ [`site_${site.id}`]: siteToSave }),
      ...saveImagesOps
    ]).then(() => {
      chrome.tabs.query({}, (tabs) => {
        for (const tab of tabs) {
          if (tab.url && matchesPattern(site.matchPattern, tab.url)) {
            chrome.tabs.sendMessage(tab.id, { type: 'CONFIG_UPDATED' }).catch(() => {});
          }
        }
      });
      sendResponse({ ok: true });
    }).catch((e) => sendResponse({ ok: false, error: e.message }));
    return true;
  }

  if (message.type === 'DELETE_SITE_CONFIG') {
    const { siteId, bannerIds } = message;
    const removeOps = (bannerIds || []).map(id => chrome.storage.local.remove(`images_${id}`));
    Promise.all([
      chrome.storage.sync.remove(`site_${siteId}`),
      ...removeOps
    ]).then(() => sendResponse({ ok: true }))
      .catch((e) => sendResponse({ ok: false, error: e.message }));
    return true;
  }

  if (message.type === 'GET_ALL_SITES') {
    chrome.storage.sync.get(null).then((data) => {
      const sites = Object.entries(data)
        .filter(([k]) => k.startsWith('site_'))
        .map(([, v]) => v);
      sendResponse(sites);
    });
    return true;
  }

  if (message.type === 'SET_GLOBAL_ENABLED') {
    chrome.storage.sync.set({ globalEnabled: message.enabled })
      .then(() => sendResponse({ ok: true }))
      .catch((e) => sendResponse({ ok: false, error: e.message }));
    return true;
  }
});

chrome.webNavigation.onHistoryStateUpdated.addListener((details) => {
  chrome.tabs.sendMessage(details.tabId, { type: 'URL_CHANGED', url: details.url }).catch(() => {});
});
