const delaySelect = document.getElementById("delay");
const dailyLimitInput = document.getElementById("dailyLimit");
const todayCount = document.getElementById("todayCount");
const historyCount = document.getElementById("historyCount");
const saveButton = document.getElementById("save");
const resetTodayButton = document.getElementById("resetToday");
const message = document.getElementById("message");

async function refresh() {
  const status = await chrome.runtime.sendMessage({ type: "GET_STATUS" });
  delaySelect.value = String(status.settings.delayMs);
  dailyLimitInput.value = String(status.settings.dailyLimit);
  todayCount.textContent = `${status.dailyUsage.count}/${status.settings.dailyLimit}`;
  historyCount.textContent = `${status.followedUsers.length}`;
}

saveButton.addEventListener("click", async () => {
  const delayMs = Number(delaySelect.value);
  const dailyLimit = Math.max(1, Math.min(500, Number(dailyLimitInput.value) || 60));

  const status = await chrome.runtime.sendMessage({
    type: "SAVE_SETTINGS",
    settings: { delayMs, dailyLimit }
  });

  todayCount.textContent = `${status.dailyUsage.count}/${status.settings.dailyLimit}`;
  historyCount.textContent = `${status.followedUsers.length}`;
  message.textContent = "已保存";
});

resetTodayButton.addEventListener("click", async () => {
  const status = await chrome.runtime.sendMessage({ type: "RESET_TODAY_USAGE" });
  todayCount.textContent = `${status.dailyUsage.count}/${status.settings.dailyLimit}`;
  historyCount.textContent = `${status.followedUsers.length}`;
  message.textContent = "今日计数已重置";
});

refresh();
