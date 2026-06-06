(async function main() {
  const user = extractProfileUser();
  if (!user) return;

  const result = await followProfile(user);
  chrome.runtime.sendMessage({ type: "PROFILE_RESULT", user, ...result }).catch(() => {});
})();

function extractProfileUser() {
  const parts = window.location.pathname.split("/").filter(Boolean);
  if (!parts.length) return null;

  const reserved = new Set([
    "home",
    "explore",
    "notifications",
    "messages",
    "i",
    "settings",
    "search"
  ]);
  const user = parts[0].replace(/^@+/, "");
  if (reserved.has(user.toLowerCase())) return null;
  if (!/^[A-Za-z0-9_]{1,15}$/.test(user)) return null;
  return user;
}

async function followProfile(user) {
  await waitForSettledPage();

  if (isUnavailableProfile()) {
    return { status: "failed", message: "页面不可用或用户不存在" };
  }

  if (findFollowingButton(user)) {
    return { status: "already-following", message: "页面显示已关注" };
  }

  const followButton = await waitForFollowButton(user, 15000);
  if (!followButton) {
    return { status: "failed", message: "没有找到关注按钮，可能已关注、被限制或页面结构变化" };
  }

  followButton.scrollIntoView({ block: "center", inline: "center" });
  await delay(250);
  followButton.click();
  await delay(1200);

  if (findFollowingButton(user) || !isVisible(followButton)) {
    return { status: "followed", message: "点击完成" };
  }

  return { status: "followed", message: "已点击按钮，请留意是否出现额外确认" };
}

function waitForSettledPage() {
  return new Promise((resolve) => {
    let lastHeight = 0;
    let stableTicks = 0;
    const started = Date.now();

    const timer = setInterval(() => {
      const height = document.body?.scrollHeight || 0;
      stableTicks = height === lastHeight ? stableTicks + 1 : 0;
      lastHeight = height;

      if (stableTicks >= 2 || Date.now() - started > 5000) {
        clearInterval(timer);
        resolve();
      }
    }, 500);
  });
}

async function waitForFollowButton(user, timeoutMs) {
  const started = Date.now();

  while (Date.now() - started < timeoutMs) {
    const button = findFollowButton(user);
    if (button) return button;
    await delay(400);
  }

  return null;
}

function findFollowButton(user) {
  const candidates = [...document.querySelectorAll('button, [role="button"]')].filter(isVisible);
  const normalizedUser = user.toLowerCase();

  const testIdMatch = candidates.find((button) => {
    const testId = (button.getAttribute("data-testid") || "").toLowerCase();
    const label = normalizedText(button.getAttribute("aria-label") || button.textContent || "");
    return testId.endsWith("-follow") && !isFollowingText(label) && labelMentionsUser(label, normalizedUser);
  });
  if (testIdMatch) return testIdMatch;

  const profileFollow = candidates.find((button) => {
    const label = normalizedText(button.getAttribute("aria-label") || button.textContent || "");
    return isFollowText(label) && labelMentionsUser(label, normalizedUser);
  });
  if (profileFollow) return profileFollow;

  return candidates.find((button) => {
    const testId = (button.getAttribute("data-testid") || "").toLowerCase();
    const label = normalizedText(button.getAttribute("aria-label") || button.textContent || "");
    return testId.endsWith("-follow") && isFollowText(label) && !isFollowingText(label);
  });
}

function findFollowingButton(user) {
  const normalizedUser = user.toLowerCase();
  return [...document.querySelectorAll('button, [role="button"]')].filter(isVisible).find((button) => {
    const testId = (button.getAttribute("data-testid") || "").toLowerCase();
    const label = normalizedText(button.getAttribute("aria-label") || button.textContent || "");
    return (
      testId.endsWith("-unfollow") ||
      (isFollowingText(label) && labelMentionsUser(label, normalizedUser))
    );
  });
}

function isUnavailableProfile() {
  const pageText = normalizedText(document.body?.textContent || "");
  return [
    "this account doesn't exist",
    "account suspended",
    "these posts are protected",
    "此账号不存在",
    "账号已被冻结",
    "这些帖子受保护"
  ].some((phrase) => pageText.includes(phrase));
}

function isFollowText(value) {
  const text = normalizedText(value);
  return /\bfollow\b/.test(text) || text.includes("关注");
}

function isFollowingText(value) {
  const text = normalizedText(value);
  return /\bfollowing\b/.test(text) || /\bunfollow\b/.test(text) || text.includes("正在关注") || text.includes("已关注") || text.includes("取消关注");
}

function labelMentionsUser(label, user) {
  const text = normalizedText(label);
  return text.includes(`@${user}`) || text.includes(user) || !text.includes("@");
}

function normalizedText(value) {
  return String(value).replace(/\s+/g, " ").trim().toLowerCase();
}

function isVisible(element) {
  const rect = element.getBoundingClientRect();
  const style = window.getComputedStyle(element);
  return rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && style.display !== "none";
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
