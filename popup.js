const usersInput = document.getElementById("users");
const startButton = document.getElementById("start");
const stopButton = document.getElementById("stop");
const settingsButton = document.getElementById("settings");
const clearHistoryButton = document.getElementById("clearHistory");
const stateText = document.getElementById("state");
const detailText = document.getElementById("detail");
const quotaText = document.getElementById("quota");
const bar = document.getElementById("bar");
const resultsList = document.getElementById("results");
const historyList = document.getElementById("historyList");

const STATUS_LABELS = {
  idle: "空闲",
  running: "运行中",
  stopped: "已停止",
  done: "完成"
};

function parseUsers(value) {
  return [...new Set(
    value
      .split(/[,\s，、]+/)
      .map((item) => item.trim().replace(/^@+/, ""))
      .filter(Boolean)
      .filter((item) => /^[A-Za-z0-9_]{1,15}$/.test(item))
  )];
}

function resultClass(result) {
  if (result.status === "followed" || result.status === "already-following") return "ok";
  if (result.status === "stopped" || result.status === "skipped" || result.status === "remembered") return "warn";
  return "bad";
}

function resultText(result) {
  const labels = {
    followed: "已点击关注",
    "already-following": "已经关注",
    skipped: "跳过",
    failed: "失败",
    stopped: "已停止",
    remembered: "历史已添加"
  };
  return `${result.user}: ${labels[result.status] || result.status}${result.message ? ` - ${result.message}` : ""}`;
}

function renderHistory(followedUsers = []) {
  historyList.innerHTML = "";

  if (!followedUsers.length) {
    const item = document.createElement("li");
    item.className = "empty";
    item.textContent = "暂无记录";
    historyList.appendChild(item);
    return;
  }

  for (const entry of followedUsers.slice(0, 120)) {
    const item = document.createElement("li");
    item.title = `${entry.user} - ${entry.status === "already-following" ? "原本已关注" : "已点击关注"}`;
    item.textContent = `@${entry.user}`;
    historyList.appendChild(item);
  }
}

function renderStatus(status) {
  const total = status.queue?.length || 0;
  const current = Math.min(status.index || 0, total);
  const percent = total ? Math.round((current / total) * 100) : 0;

  stateText.textContent = STATUS_LABELS[status.state] || status.state || "空闲";
  bar.style.width = `${percent}%`;

  if (status.state === "running" && status.currentUser) {
    detailText.textContent = `正在处理 @${status.currentUser} (${current + 1}/${total})`;
  } else if (total) {
    detailText.textContent = `已处理 ${current}/${total}`;
  } else {
    detailText.textContent = "等待输入用户列表。";
  }

  if (status.settings && status.dailyUsage) {
    const remaining = Math.max(0, status.settings.dailyLimit - status.dailyUsage.count);
    quotaText.textContent = `今日额度：已新关注 ${status.dailyUsage.count}/${status.settings.dailyLimit}，剩余 ${remaining}`;
  } else {
    quotaText.textContent = "今日额度：读取中";
  }

  resultsList.innerHTML = "";
  for (const result of status.results || []) {
    const item = document.createElement("li");
    item.className = resultClass(result);
    item.textContent = resultText(result);
    resultsList.appendChild(item);
  }

  renderHistory(status.followedUsers || []);

  startButton.disabled = status.state === "running";
  stopButton.disabled = status.state !== "running";
  clearHistoryButton.disabled = status.state === "running";
}

async function refresh() {
  const status = await chrome.runtime.sendMessage({ type: "GET_STATUS" });
  renderStatus(status);
}

startButton.addEventListener("click", async () => {
  const users = parseUsers(usersInput.value);
  if (!users.length) {
    detailText.textContent = "请输入有效用户名，只保留字母、数字和下划线。";
    return;
  }

  await chrome.storage.local.set({ lastUsers: usersInput.value });
  const status = await chrome.runtime.sendMessage({ type: "START_FOLLOWING", users });
  renderStatus(status);
});

stopButton.addEventListener("click", async () => {
  const status = await chrome.runtime.sendMessage({ type: "STOP_FOLLOWING" });
  renderStatus(status);
});

clearHistoryButton.addEventListener("click", async () => {
  const status = await chrome.runtime.sendMessage({ type: "CLEAR_FOLLOWED_USERS" });
  renderStatus(status);
});

settingsButton.addEventListener("click", () => {
  chrome.runtime.openOptionsPage();
});

chrome.runtime.onMessage.addListener((message) => {
  if (message.type === "STATUS_UPDATED") {
    renderStatus(message.status);
  }
});

chrome.storage.local.get("lastUsers").then(({ lastUsers }) => {
  usersInput.value = lastUsers || "";
  refresh();
});
