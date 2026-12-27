import { DEFAULT_SETTINGS, loadSettings, normalizeDomain, updateSettings } from "./defaults.js";
import { renderImpact, setupShareImpact } from "./impact.js";

const REDIRECT_ENGINES = ["ecosia.org", "oceanhero.today"];

const elements = {
  hero: document.getElementById("hero"),
  pausedBadge: document.getElementById("paused-badge"),
  enabledToggle: document.getElementById("enabledToggle"),
  blockCurrentTab: document.getElementById("blockCurrentTab"),
  domainForm: document.getElementById("domainForm"),
  domainInput: document.getElementById("domainInput"),
  domainList: document.getElementById("domainList"),
  toggleEcosia: document.getElementById("toggle-ecosia"),
  toggleOceanHero: document.getElementById("toggle-oceanhero"),
  toggleImageSearch: document.getElementById("toggle-image-search"),
  promptForm: document.getElementById("promptForm"),
  promptInput: document.getElementById("promptInput"),
  promptList: document.getElementById("promptList"),
  message: document.getElementById("message"),
  reviewNudge: document.getElementById("review-nudge"),
  reviewLink: document.getElementById("review-link"),
  reviewDismiss: document.getElementById("review-dismiss"),
  treesCount: document.getElementById("trees-count"),
  bottlesCount: document.getElementById("bottles-count"),
  shareImpact: document.getElementById("shareImpact"),
  impactInfo: document.getElementById("impactInfo")
};

let state = { ...DEFAULT_SETTINGS };

function showMessage(text, type = "error") {
  elements.message.textContent = text;
  elements.message.dataset.type = type;
  elements.message.classList.add("visible");
  window.setTimeout(() => {
    if (elements.message.textContent === text) {
      elements.message.textContent = "";
      elements.message.classList.remove("visible");
    }
  }, 3000);
}

// Saves a change and shows the result. Returns false if there was nothing to save.
async function changeSettings(getPatch) {
  const { saved, settings } = await updateSettings(getPatch);
  state = settings;
  render();
  return saved;
}

async function refreshState() {
  state = await loadSettings();
}

function isRedirectEngine(domain) {
  return REDIRECT_ENGINES.some(
    (engine) => domain === engine || domain.endsWith(`.${engine}`)
  );
}

function renderList(listElement, values, onRemove) {
  listElement.innerHTML = "";

  values.forEach((value) => {
    const item = document.createElement("li");
    const text = document.createElement("span");
    text.textContent = value;

    const removeButton = document.createElement("button");
    removeButton.type = "button";
    removeButton.textContent = "Remove";
    removeButton.className = "remove-button";
    removeButton.addEventListener("click", () => onRemove(value));

    item.append(text, removeButton);
    listElement.appendChild(item);
  });
}

function render() {
  elements.hero.classList.toggle("is-paused", !state.enabled);
  elements.pausedBadge.hidden = state.enabled;
  elements.enabledToggle.checked = state.enabled;
  elements.toggleEcosia.checked = state.ecosiaEnabled;
  elements.toggleOceanHero.checked = state.oceanHeroEnabled;
  elements.toggleImageSearch.checked = state.imageSearchEnabled;

  renderList(elements.domainList, state.blockedDomains, async (value) => {
    await changeSettings((current) => ({
      blockedDomains: current.blockedDomains.filter((domain) => domain !== value)
    }));
  });

  renderList(elements.promptList, state.prompts, async (value) => {
    await changeSettings((current) => ({
      prompts: current.prompts.filter((prompt) => prompt !== value)
    }));
  });
}

async function addCurrentTabDomain() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

  let tabUrl;
  try {
    tabUrl = tab?.url ? new URL(tab.url) : null;
  } catch {
    tabUrl = null;
  }

  if (!tabUrl || !["http:", "https:"].includes(tabUrl.protocol)) {
    showMessage("Only regular web sites can be blocked.");
    return;
  }

  const domain = normalizeDomain(tab.url);
  if (!domain) {
    showMessage("Only regular web sites can be blocked.");
    return;
  }

  if (isRedirectEngine(domain)) {
    showMessage("You can't block the redirect search engines. :-)");
    return;
  }

  if (!(await addDomain(domain))) {
    showMessage(`Already blocking ${domain}. :-)`);
    return;
  }

  showMessage(`Blocked ${domain}`, "info");
}

const REVIEW_URL_FIREFOX = "https://addons.mozilla.org/firefox/addon/mindful-block/reviews/";
const REVIEW_URL_CHROME = "https://chromewebstore.google.com/detail/mindful-block/nolneohpbighdcjiajppnmlcgncocenc/reviews";

function reviewUrl() {
  // Detect browser by extension URL scheme — no UA sniffing.
  // moz-extension:// → Firefox; chrome-extension:// → all Chromium browsers.
  return chrome.runtime.getURL("").startsWith("moz-extension://")
    ? REVIEW_URL_FIREFOX
    : REVIEW_URL_CHROME;
}

async function setupReviewNudge(blockedDomainsCount) {
  const ONE_DAY = 24 * 60 * 60 * 1000;
  const stored = await chrome.storage.local.get("reviewNudge");
  let nudge = stored.reviewNudge || {};
  const now = Date.now();

  if (!nudge.installDate) {
    nudge.installDate = now;
    await chrome.storage.local.set({ reviewNudge: nudge });
  }

  if (nudge.reviewClicked) return;
  if (blockedDomainsCount < 1) return;
  if (now - nudge.installDate < ONE_DAY) return;
  if (nudge.nextShowDate && now < nudge.nextShowDate) return;

  elements.reviewLink.href = reviewUrl();
  elements.reviewNudge.hidden = false;

  elements.reviewDismiss.addEventListener("click", async () => {
    elements.reviewNudge.hidden = true;
    const dismissCount = (nudge.dismissCount || 0) + 1;
    const delay = dismissCount === 1 ? 7 * ONE_DAY : 30 * ONE_DAY;
    nudge = { ...nudge, dismissCount, nextShowDate: Date.now() + delay };
    await chrome.storage.local.set({ reviewNudge: nudge });
  });

  elements.reviewLink.addEventListener("click", async (e) => {
    e.preventDefault();
    const href = e.currentTarget.href;
    try {
      nudge = { ...nudge, reviewClicked: true };
      await chrome.storage.local.set({ reviewNudge: nudge });
      chrome.tabs.create({ url: href });
    } catch (err) {
      console.error("Mindful Block: failed to save review click or open review tab.", err);
    }
  });
}

// Returns false if the domain was already on the list.
function addDomain(domain) {
  return changeSettings((current) =>
    current.blockedDomains.includes(domain)
      ? null
      : { blockedDomains: [...current.blockedDomains, domain].sort() }
  );
}

async function setEngine(key, active) {
  const saved = await changeSettings((current) => {
    const engines = {
      ecosiaEnabled: current.ecosiaEnabled,
      oceanHeroEnabled: current.oceanHeroEnabled,
      [key]: active
    };
    return engines.ecosiaEnabled || engines.oceanHeroEnabled ? engines : null;
  });
  if (!saved) showMessage("At least one search engine must be active. :-)");
}

async function setup() {
  await refreshState();

  chrome.storage.onChanged.addListener(async (changes, area) => {
    if (area !== "sync") return;
    try {
      await refreshState();
      render();
    } catch (error) {
      console.error("Mindful Block: failed to refresh settings", error);
    }
  });

  await setupReviewNudge(state.blockedDomains.length);

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.url) {
    try {
      const tabUrl = new URL(tab.url);
      if (["http:", "https:"].includes(tabUrl.protocol)) {
        const domain = normalizeDomain(tab.url);
        if (domain) {
          elements.blockCurrentTab.textContent = `Block ${domain}`;
          elements.blockCurrentTab.title = domain;
        }
      }
    } catch {
    }
  }

  elements.enabledToggle.addEventListener("change", async () => {
    const enabled = elements.enabledToggle.checked;
    elements.hero.classList.toggle("is-paused", !enabled);
    elements.pausedBadge.hidden = enabled;
    await changeSettings(() => ({ enabled }));

    if (enabled) {
      const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (activeTab?.url) {
        try {
          const { hostname } = new URL(activeTab.url);
          const h = hostname.toLowerCase();
          const isBlocked = state.blockedDomains.some(
            (d) => h === d || h.endsWith(`.${d}`)
          );
          if (isBlocked) {
            chrome.runtime.sendMessage({
              type: "redirect-tab",
              tabId: activeTab.id,
              hostname: h
            }).catch(() => {});
          }
        } catch {
        }
      }
    }
  });

  elements.blockCurrentTab.addEventListener("click", () => {
    addCurrentTabDomain().catch((error) => {
      console.error(error);
      showMessage("Could not block current tab.");
    });
  });

  elements.toggleEcosia.addEventListener("change", () => {
    setEngine("ecosiaEnabled", elements.toggleEcosia.checked);
  });

  elements.toggleOceanHero.addEventListener("change", () => {
    setEngine("oceanHeroEnabled", elements.toggleOceanHero.checked);
  });

  elements.toggleImageSearch.addEventListener("change", async () => {
    const imageSearchEnabled = elements.toggleImageSearch.checked;
    await changeSettings(() => ({ imageSearchEnabled }));
  });

  elements.domainForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const domain = normalizeDomain(elements.domainInput.value);
    if (!domain) {
      showMessage("Enter a valid domain or URL.");
      return;
    }

    if (isRedirectEngine(domain)) {
      showMessage("You can't block the redirect search engines. :-)");
      return;
    }

    if (!(await addDomain(domain))) {
      showMessage("Domain already in block list. :-)");
      return;
    }
    elements.domainInput.value = "";
  });

  elements.promptForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const prompt = elements.promptInput.value.trim();

    if (!prompt) {
      showMessage("Search idea cannot be empty.");
      return;
    }

    const added = await changeSettings((current) =>
      current.prompts.includes(prompt) ? null : { prompts: [prompt, ...current.prompts] }
    );
    if (!added) {
      showMessage("Search idea already exists.");
      return;
    }
    elements.promptInput.value = "";
  });

  setupShareImpact(elements.shareImpact, showMessage);

  await renderImpact(elements);
  render();
}

setup().catch((error) => {
  console.error("Popup initialization failed", error);
  showMessage("Failed to load settings.");
});
