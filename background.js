const PROFILE_HOST = "https://x.com";
const DEFAULT_SETTINGS = {
  delayMs: 1000,
  dailyLimit: 60
};

let run = {
  state: "idle",
  queue: [],
  index: 0,
  currentUser: null,
  currentTabId: null,
  results: [],
  stopped: false
};

let settings = { ...DEFAULT_SETTINGS };
let dailyUsage = {
  date: todayKey(),
  count: 0
};
let followedUsers = {};

function todayKey() {
  return new Date().toLocaleDateString("en-CA");
}

async function loadSettings() {
  const stored = await chrome.storage.local.get(["settings", "dailyUsage", "followedUsers"]);
  settings = normalizeSettings(stored.settings);
  dailyUsage = normalizeDailyUsage(stored.dailyUsage);
  followedUsers = normalizeFollowedUsers(stored.followedUsers);
  await chrome.storage.local.set({ settings, dailyUsage, followedUsers });
}

function normalizeSettings(value = {}) {
  const allowedDelays = new Set([500, 1000, 2000]);
  const delayMs = allowedDelays.has(Number(value.delayMs)) ? Number(value.delayMs) : DEFAULT_SETTINGS.delayMs;
  const dailyLimit = Math.max(1, Math.min(500, Number(value.dailyLimit) || DEFAULT_SETTINGS.dailyLimit));
  return { delayMs, dailyLimit };
}

function normalizeDailyUsage(value = {}) {
  const currentDate = todayKey();
  if (value.date !== currentDate) {
    return { date: currentDate, count: 0 };
  }

  return {
    date: currentDate,
    count: Math.max(0, Number(value.count) || 0)
  };
}

function normalizeFollowedUsers(value = {}) {
  const normalized = {};
  for (const [key, entry] of Object.entries(value || {})) {
    const user = String(entry.user || key || "").replace(/^@+/, "");
    if (!/^[A-Za-z0-9_]{1,15}$/.test(user)) continue;
    normalized[user.toLowerCase()] = {
      user,
      status: entry.status === "already-following" ? "already-following" : "followed",
      addedAt: entry.addedAt || new Date().toISOString()
    };
  }
  return normalized;
}

async function rememberFollowedUser(user, status) {
  const cleanUser = String(user || "").replace(/^@+/, "");
  if (!/^[A-Za-z0-9_]{1,15}$/.test(cleanUser)) return;

  followedUsers[cleanUser.toLowerCase()] = {
    user: cleanUser,
    status,
    addedAt: new Date().toISOString()
  };
  await chrome.storage.local.set({ followedUsers });
}

function isRememberedUser(user) {
  return Boolean(followedUsers[String(user || "").toLowerCase()]);
}

function followedList() {
  return Object.values(followedUsers).sort((a, b) => String(b.addedAt).localeCompare(String(a.addedAt)));
}

async function incrementDailyUsage() {
  dailyUsage = normalizeDailyUsage(dailyUsage);
  dailyUsage.count += 1;
  await chrome.storage.local.set({ dailyUsage });
}

function remainingToday() {
  dailyUsage = normalizeDailyUsage(dailyUsage);
  return Math.max(0, settings.dailyLimit - dailyUsage.count);
}

async function snapshot() {
  await loadSettings();
  return {
    state: run.state,
    queue: [...run.queue],
    index: run.index,
    currentUser: run.currentUser,
    results: [...run.results],
    settings: { ...settings },
    dailyUsage: { ...dailyUsage },
    followedUsers: followedList()
  };
}

async function broadcast() {
  chrome.runtime.sendMessage({ type: "STATUS_UPDATED", status: await snapshot() }).catch(() => {});
}

async function record(user, status, message = "") {
  if (status === "followed") {
    await incrementDailyUsage();
  }
  if (status === "followed" || status === "already-following") {
    await rememberFollowedUser(user, status);
  }

  run.results.push({ user, status, message });
  run.index += 1;
  run.currentUser = null;
  broadcast();
}

async function closeCurrentTab() {
  if (!run.currentTabId) return;

  try {
    await chrome.tabs.remove(run.currentTabId);
  } catch {
    // The user may have closed the tab manually.
  } finally {
    run.currentTabId = null;
  }
}

async function finish(state = "done") {
  await closeCurrentTab();
  run.state = state;
  run.currentUser = null;
  broadcast();
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function processNext() {
  await loadSettings();

  if (run.stopped) {
    await finish("stopped");
    return;
  }

  if (run.index >= run.queue.length) {
    await finish("done");
    return;
  }

  if (remainingToday() <= 0) {
    const pending = run.queue.slice(run.index);
    for (const user of pending) {
      run.results.push({ user, status: "skipped", message: `已达到每日上限 ${settings.dailyLimit}` });
    }
    run.index = run.queue.length;
    await finish("done");
    return;
  }

  await closeCurrentTab();

  const user = run.queue[run.index];
  run.currentUser = user;
  run.state = "running";
  broadcast();

  const tab = await chrome.tabs.create({
    url: `${PROFILE_HOST}/${encodeURIComponent(user)}`,
    active: false
  });
  run.currentTabId = tab.id;
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "START_FOLLOWING") {
    (async () => {
      await loadSettings();
      const skipped = [];
      const queue = [];
      for (const user of message.users) {
        if (isRememberedUser(user)) {
          skipped.push({ user, status: "remembered", message: "已在历史列表中，跳过" });
        } else {
          queue.push(user);
        }
      }

      run = {
        state: "running",
        queue,
        index: 0,
        currentUser: null,
        currentTabId: null,
        results: skipped,
        stopped: false
      };

      processNext();
      sendResponse(await snapshot());
    })();
    return true;
  }

  if (message.type === "STOP_FOLLOWING") {
    (async () => {
      run.stopped = true;
      sendResponse(await snapshot());
    })();
    return true;
  }

  if (message.type === "GET_STATUS") {
    snapshot().then(sendResponse);
    return true;
  }

  if (message.type === "SAVE_SETTINGS") {
    (async () => {
      settings = normalizeSettings(message.settings);
      await chrome.storage.local.set({ settings });
      sendResponse(await snapshot());
      broadcast();
    })();
    return true;
  }

  if (message.type === "RESET_TODAY_USAGE") {
    (async () => {
      dailyUsage = { date: todayKey(), count: 0 };
      await chrome.storage.local.set({ dailyUsage });
      sendResponse(await snapshot());
      broadcast();
    })();
    return true;
  }

  if (message.type === "CLEAR_FOLLOWED_USERS") {
    (async () => {
      followedUsers = {};
      await chrome.storage.local.set({ followedUsers });
      sendResponse(await snapshot());
      broadcast();
    })();
    return true;
  }

  if (message.type === "PROFILE_RESULT") {
    (async () => {
      const expectedTab = run.currentTabId && sender.tab?.id === run.currentTabId;
      const expectedUser = message.user?.toLowerCase() === run.currentUser?.toLowerCase();
      if (!expectedTab || !expectedUser || run.state !== "running") {
        sendResponse({ ok: false });
        return;
      }

      await record(message.user, message.status, message.message);
      wait(settings.delayMs).then(processNext);
      sendResponse({ ok: true });
    })();
    return true;
  }

  return false;
});

chrome.tabs.onRemoved.addListener((tabId) => {
  if (tabId === run.currentTabId) {
    run.currentTabId = null;
  }
});

loadSettings();
