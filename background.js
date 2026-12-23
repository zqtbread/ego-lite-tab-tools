/**
 * 标签页优化 · ego lite —— 五件事：
 *
 * 0) 地址栏搜索在新标签页打开（无需修改任何浏览器设置）
 *    - 主路径：webNavigation.onCommitted 用 transitionType=generated /
 *      keyword / keyword_generated 且带 from_address_bar 限定符识别「地址栏搜索」，
 *      新标签打开结果，原标签退回导航前的页面；网页内表单/链接搜索不受影响。
 *    - 兼容路径：若搜索引擎查询网址末尾带 __wb_newtab=1 标记，则由
 *      rules.json 把主框架请求重定向到 204（当前页不跳转），
 *      webNavigation.onBeforeNavigate 捕获后去掉标记并开新标签。
 *    - 另提供 omnibox 快捷入口：地址栏输入 s + Tab + 搜索词直接新标签搜索，
 *      支持前缀 g / bing / sogou 切换引擎，默认百度。
 *
 * 1) 点书签在新标签页打开
 *    浏览器原生书签栏无法被扩展直接拦截，因此采用标记 + 204 机制：
 *    - 把 http/https 书签 URL 加上 userinfo 标记：https://a.com -> https://newtab@a.com
 *      （标记只存在于本地书签中，不影响Target站点；卸载前可在选项页一键还原）
 *    - rules.json 把带标记的主框架请求重定向到返回 204 的端点：
 *      按 HTTP 规范 204 让浏览器留在当前页，当前页面不刷新、不丢输入与滚动位置
 *      默认 https://www.gstatic.com/generate_204；国内网络不通时可改为
 *      https://www.sina.com.cn/generate_204（改完到扩展页点「重新加载」）
 *    - 本脚本通过 webNavigation.onBeforeNavigate 捕获这次导航，去掉标记，
 *      用 chrome.tabs.create 在新标签页打开真实地址
 *    - 中键 / Cmd+点击：Chrome 自己已开新标签，直接把该标签导航到真实地址
 *
 * 2) 关闭最后一个标签页时不退出浏览器
 *    Chrome 在最后一个标签关闭时立即销毁窗口，扩展来不及拦截，
 *    因此单窗口时保留一个 pinned 的 guard 标签：
 *    优先直接固定启动自带的那个空间管理页（不多占空白标签），
 *    只有没有现成空间管理页时才新建 about:blank 兜底；
 *    最后一个普通标签被关闭时，补新 guard 并把旧 guard 解除固定显示给用户。
 *    关闭最后一个普通标签后，先补一个新 guard，再把旧 guard 解除固定并显示，
 *    这样连按 Cmd+W 也始终有 guard 兜底，主程序不会退出。
 *    多窗口时自动移除 guard，不影响正常的多窗口关闭行为。
 *    只管理本扩展本次会话创建的 guard，绝不关闭用户自己的固定标签。
 *
 * 3) 双击网页空白处关闭当前标签（content.js 负责防误触判断，此处执行关闭）
 *    注意：Chromium 标签栏属于浏览器原生 UI，扩展无法监听标签栏双击；
 *    Chrome/ego lite 中关闭标签栏上的标签请用鼠标中键点击。
 */

const MARKER_USERNAME = "newtab";
const SEARCH_MARKER = "__wb_newtab";
const NEW_TAB_GRACE_MS = 2500;
const GUARDS_KEY = "guardTabIds";
// ego lite / Chrome 的新标签页地址是 chrome://new-tab-page/（不是 chrome://newtab/）
const NEW_TAB = "chrome://new-tab-page/";
// 没有现成空间管理页可复用时，兜底标签才用 about:blank
const GUARD_URL = "about:blank";

function isNewTabUrl(url) {
  return url === NEW_TAB || url === "chrome://new-tab-page" || url === "chrome://newtab/";
}

/* ================================================================== *
 * 功能 0：地址栏搜索 -> 新标签页
 * ================================================================== */

const SEARCH_ENGINES = {
  baidu: "https://www.baidu.com/s?wd=%s",
  google: "https://www.google.com/search?q=%s",
  bing: "https://www.bing.com/search?q=%s",
  sogou: "https://www.sogou.com/web?query=%s",
};

function hasSearchMarker(raw) {
  try {
    return new URL(raw).searchParams.get(SEARCH_MARKER) === "1";
  } catch {
    return false;
  }
}

function stripSearchMarker(raw) {
  try {
    if (new URL(raw).searchParams.get(SEARCH_MARKER) !== "1") return raw;
  } catch { return raw; }
  // 只删标记参数，保持其余查询参数的原始百分号编码不变
  return raw
    .replace(/([?&])__wb_newtab=1(?=&|#|$)/g, (m, sep, offset, str) => {
      if (sep === "?" && str[offset + m.length] === "&") return "?";
      return "";
    })
    .replace(/\?($|#)/, "$1");
}

if (chrome.omnibox) {
chrome.omnibox.onInputStarted.addListener(() => {
  chrome.omnibox.setDefaultSuggestion({ description: "在新标签页搜索：%s" });
});
chrome.omnibox.onInputEntered.addListener((text) => {
  const input = (text || "").trim();
  if (!input) return;
  let engine = "baidu";
  let query = input;
  const m = input.match(/^(g|google|b|baidu|bing|sogou)\s+(.+)$/i);
  if (m) {
    const prefix = m[1].toLowerCase();
    engine = prefix === "g" || prefix === "google" ? "google" :
             prefix === "bing" ? "bing" :
             prefix === "sogou" ? "sogou" : "baidu";
    query = m[2];
  }
  const url = (SEARCH_ENGINES[engine] || SEARCH_ENGINES.baidu)
    .replace("%s", encodeURIComponent(query));
  chrome.tabs.create({ url }).catch(() => {});
});
}

/* ================================================================== *
 * 功能 0B：地址栏搜索 -> 结果一定在新标签页（零配置，不用改搜索引擎）
 *   只认「从地址栏发起的搜索导航」，网页内点链接 / 提交表单不碰。
 * ================================================================== */

const SEARCH_TRANSITIONS = new Set(["generated", "keyword", "keyword_generated"]);
const tabUrlBefore = new Map();       // tabId -> 本次导航前的 URL
const spawnedByExtension = new Set(); // 本扩展刚为搜索新建的标签

chrome.tabs.onRemoved.addListener((tabId) => {
  tabUrlBefore.delete(tabId);
  spawnedByExtension.delete(tabId);
});

function rememberPreviousUrl(tabId, nextUrl) {
  if (tabId === undefined || tabId < 0) return;
  chrome.tabs.get(tabId).then((tab) => {
    if (tab && tab.url && tab.url !== nextUrl) {
      tabUrlBefore.set(tabId, tab.url);
    }
  }).catch(() => {});
}

chrome.webNavigation.onCommitted.addListener((details) => {
  if (details.frameId !== 0 || details.tabId === undefined || details.tabId < 0) return;

  // 本扩展刚开的结果标签，正常放行，避免二次搬运
  if (spawnedByExtension.delete(details.tabId)) return;
  if (!SEARCH_TRANSITIONS.has(details.transitionType)) return;

  const qualifiers = details.transitionQualifiers || [];
  // generated 必须确认来自地址栏；keyword / keyword_generated 本身就是地址栏快捷字词
  if (details.transitionType === "generated" &&
      !qualifiers.includes("from_address_bar")) return;
  // 带 __wb_newtab=1 的已由 onBeforeNavigate 的 204 路径接管，避免重复开标签
  if (hasSearchMarker(details.url)) return;

  const previous = tabUrlBefore.get(details.tabId);
  tabUrlBefore.delete(details.tabId);
  const previousUrl = previous && previous !== details.url ? previous : NEW_TAB;

  chrome.tabs.create({ url: details.url, active: true })
    .then((tab) => { spawnedByExtension.add(tab.id); })
    .catch(() => {});
  if (previousUrl !== details.url) {
    chrome.tabs.update(details.tabId, { url: previousUrl }).catch(() => {});
  }
});

/* ================================================================== *
 * 功能 1：书签左键点击 -> 新标签页
 * ================================================================== */

function isHttp(raw) {
  try {
    const u = new URL(raw);
    return (u.protocol === "http:" || u.protocol === "https:") && u.username === "";
  } catch {
    return false;
  }
}

function hasMarker(raw) {
  try {
    const u = new URL(raw);
    return u.username === MARKER_USERNAME && u.password === "";
  } catch {
    return false;
  }
}

function addMarker(raw) {
  try {
    const u = new URL(raw);
    if ((u.protocol !== "http:" && u.protocol !== "https:") || u.username !== "") return raw;
    u.username = MARKER_USERNAME;
    return u.href;
  } catch {
    return raw;
  }
}

function stripMarker(raw) {
  try {
    const u = new URL(raw);
    if (u.username === MARKER_USERNAME && u.password === "") {
      u.username = "";
      return u.href;
    }
    return raw;
  } catch {
    return raw;
  }
}

function walkBookmarks(nodes, fn) {
  for (const node of nodes) {
    fn(node);
    if (node.children) walkBookmarks(node.children, fn);
  }
}

async function isSuspended() {
  const { markingSuspended } = await chrome.storage.local.get("markingSuspended");
  return markingSuspended === true;
}

async function syncAllBookmarks() {
  if (await isSuspended()) return 0;
  const tree = await chrome.bookmarks.getTree();
  const updates = [];
  walkBookmarks(tree, (node) => {
    if (!node.url) return;
    const next = hasMarker(node.url) || isHttp(node.url) ? addMarker(node.url) : node.url;
    if (next !== node.url) updates.push([node.id, next]);
  });
  for (const [id, url] of updates) {
    await chrome.bookmarks.update(id, { url }).catch(() => {});
  }
  return updates.length;
}

async function syncBookmark(id, url) {
  if (!url || (await isSuspended())) return;
  const next = hasMarker(url) || isHttp(url) ? addMarker(url) : url;
  if (next !== url) {
    await chrome.bookmarks.update(id, { url: next }).catch(() => {});
  }
}

chrome.runtime.onInstalled.addListener(() => {
  syncAllBookmarks().catch(() => {});
  run();
});
chrome.runtime.onStartup.addListener(() => {
  syncAllBookmarks().catch(() => {});
  run();
});
chrome.bookmarks.onCreated.addListener((id, node) => {
  syncBookmark(id, node.url).catch(() => {});
});
chrome.bookmarks.onChanged.addListener((id, info) => {
  syncBookmark(id, info.url).catch(() => {});
});

// 最近新建的标签：中键 / Cmd+点击的书签会落在新标签里，把它变成书签本身而不是再开一个
const recentTabs = new Map();
chrome.tabs.onCreated.addListener((tab) => {
  if (tab.id !== undefined && tab.id !== chrome.tabs.TAB_ID_NONE) {
    recentTabs.set(tab.id, Date.now());
  }
});
chrome.tabs.onRemoved.addListener((tabId) => recentTabs.delete(tabId));

chrome.webNavigation.onBeforeNavigate.addListener((details) => {
  if (details.frameId !== 0) return;
  rememberPreviousUrl(details.tabId, details.url);
  if (hasSearchMarker(details.url)) {
    const cleanUrl = stripSearchMarker(details.url);
    chrome.tabs.create({ url: cleanUrl }).catch(() => {});
    return;
  }
  if (!hasMarker(details.url)) {
    if (/^https?:/i.test(details.url)) recentTabs.delete(details.tabId);
    return;
  }
  const cleanUrl = stripSearchMarker(stripMarker(details.url));
  const createdAt = recentTabs.get(details.tabId);
  if (createdAt !== undefined && Date.now() - createdAt < NEW_TAB_GRACE_MS) {
    recentTabs.delete(details.tabId);
    chrome.tabs.update(details.tabId, { url: cleanUrl }).catch(() => {});
    return;
  }
  chrome.tabs.create({ url: cleanUrl }).catch(() => {});
});

// 选项页「还原书签」：清除所有标记，便于安全卸载
async function unmarkAllBookmarks() {
  await chrome.storage.local.set({ markingSuspended: true });
  const tree = await chrome.bookmarks.getTree();
  const updates = [];
  walkBookmarks(tree, (node) => {
    if (node.url && hasMarker(node.url)) updates.push([node.id, stripMarker(node.url)]);
  });
  for (const [id, url] of updates) {
    await chrome.bookmarks.update(id, { url }).catch(() => {});
  }
  return updates.length;
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.type === "unmarkAll") {
    unmarkAllBookmarks()
      .then((count) => sendResponse({ count }))
      .catch(() => sendResponse({ count: 0 }));
    return true;
  }
  if (msg && msg.type === "closeTabOnDblClick") {
    if (sender.tab && sender.tab.id !== undefined) {
      chrome.tabs.remove(sender.tab.id).catch(() => {});
    }
    sendResponse({ ok: true });
  }
});

/* ================================================================== *
 * 功能 2：关闭最后一个标签页 -> 不退出浏览器（guard tab）
 * ================================================================== */

let guards = null; // 本次会话由本扩展创建的 guard 标签 id
async function loadGuards() {
  if (!guards) {
    const data = await chrome.storage.session.get(GUARDS_KEY);
    guards = new Set(data[GUARDS_KEY] || []);
  }
  return guards;
}
function saveGuards() {
  return chrome.storage.session.set({ [GUARDS_KEY]: [...guards] });
}

let creatingGuard = false; // 避免自己创建 guard 时触发的 onCreated 造成重复重算
async function createGuard(windowId) {
  creatingGuard = true;
  try {
    const tab = await chrome.tabs.create({
      windowId,
      index: 0,
      pinned: true,
      active: false,
      url: GUARD_URL,
    });
    guards.add(tab.id);
    await saveGuards();
    return tab;
  } finally {
    creatingGuard = false;
  }
}

// 串行化所有窗口/标签调整，避免事件交错
let chain = Promise.resolve();
function enqueue(fn) {
  chain = chain.then(fn).catch((err) => {
    console.debug("标签页优化:", err && err.message);
    setTimeout(() => enqueue(reconcile), 250);
  });
  return chain;
}

const toRelease = new Set(); // 用户主动取消固定的标签
let pendingLastRegularRemoval = false; // 刚发生「普通标签被关闭」，只有这时才需要把 guard 放出来给用户

async function unpinAsNormal(id, makeActive) {
  guards.delete(id);
  let url;
  if (makeActive) {
    // 纯 guard（about:blank）转给用户时换成新标签页；用户自己浏览过的页面保持原样
    try {
      const tab = await chrome.tabs.get(id);
      if (tab && (!tab.url || tab.url === GUARD_URL)) url = NEW_TAB;
    } catch {}
  }
  await chrome.tabs.update(id, {
    pinned: false,
    ...(makeActive ? { active: true } : {}),
    ...(url ? { url } : {}),
  });
}

async function reconcile() {
  await loadGuards();
  const hadLastRegularRemoval = pendingLastRegularRemoval;
  pendingLastRegularRemoval = false;
  const windows = await chrome.windows.getAll({ windowTypes: ["normal"] });
  const onlyOneWindow = windows.length === 1;

  const alive = new Set();
  const perWindow = [];
  for (const w of windows) {
    const tabs = await chrome.tabs.query({ windowId: w.id });
    for (const t of tabs) alive.add(t.id);
    perWindow.push({ w, tabs });
  }
  for (const id of [...guards]) if (!alive.has(id)) guards.delete(id);
  for (const id of [...toRelease]) if (!guards.has(id)) toRelease.delete(id);

  for (const { w, tabs } of perWindow) {
    const guardTabs = tabs.filter((t) => guards.has(t.id));
    const regular = tabs.filter((t) => !guards.has(t.id));
    const released = guardTabs.filter((t) => toRelease.has(t.id));
    const kept = guardTabs.filter((t) => !toRelease.has(t.id));
    released.forEach((t) => toRelease.delete(t.id));

    if (!onlyOneWindow) {
      for (const t of released) await unpinAsNormal(t.id, false).catch(() => {});
      for (const t of kept) {
        guards.delete(t.id);
        await chrome.tabs.remove(t.id).catch(() => {});
      }
      continue;
    }

    // 还没有 guard 时，优先把现成的空间管理页固定为 guard，不额外多开空白标签
    if (kept.length === 0) {
      const candidate = regular.find((t) => isNewTabUrl(t.url));
      if (candidate) {
        guards.add(candidate.id);
        await chrome.tabs.update(candidate.id, { pinned: true }).catch(() => {});
        kept.push(candidate);
      }
    }

    // 只有「最后一个普通标签确实被关掉」时才把 guard 放出来给用户；
    // 平时启动或重复重算时 regular 为空不代表用户关了标签，不能凭空多开兜底页
    const releaseForEmpty = hadLastRegularRemoval && regular.length === 0;
    let toShow = [...released];
    if (releaseForEmpty && toShow.length === 0 && kept.length > 0) {
      toShow = [kept.shift()];
    }

    // 硬约束：每个窗口最多一个 guard，多余的立即清掉，防止任何事件交错下连锁叠标签
    if (kept.length === 0) await createGuard(w.id);
    for (const extra of kept.slice(1)) {
      guards.delete(extra.id);
      await chrome.tabs.remove(extra.id).catch(() => {});
    }
    for (const t of toShow) {
      await unpinAsNormal(t.id, regular.length === 0).catch(() => {});
    }
  }

  await saveGuards();
}

const run = () => enqueue(reconcile);

chrome.tabs.onRemoved.addListener((tabId, info) => {
  if (info.isWindowClosing) return;
  loadGuards().then((g) => {
    if (!g.has(tabId)) pendingLastRegularRemoval = true;
    run();
  }).catch(() => run());
});
chrome.tabs.onCreated.addListener((tab) => {
  if (creatingGuard && tab.pinned) return;
  run();
});
chrome.tabs.onAttached.addListener(run);
chrome.tabs.onDetached.addListener(run);
chrome.windows.onCreated.addListener(run);
chrome.windows.onRemoved.addListener(run);
// 只有用户主动取消固定才算「要使用 guard」。
// 绝不把 URL / 激活态变化当成使用：ego lite 启动时会把 about:blank 替换成空间管理页、
// 也会自动切换激活标签，若据此释放 guard 就会「释放→补新 guard→再释放」连锁多开标签。
chrome.tabs.onUpdated.addListener(async (tabId, change) => {
  if (change.pinned !== false) return;
  if (!(await loadGuards()).has(tabId)) return;
  toRelease.add(tabId);
  run();
});

run();
