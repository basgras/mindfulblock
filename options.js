import { DEFAULT_SETTINGS, loadSettings, normalizeDomain } from "./defaults.js";
import { renderImpact, setupShareImpact } from "./impact.js";

const REDIRECT_ENGINES = ["ecosia.org", "oceanhero.today"];

const elements = {
  enabledToggle: document.getElementById("enabledToggle"),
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

function isRedirectEngine(domain) {
  return REDIRECT_ENGINES.some(
    (engine) => domain === engine || domain.endsWith(`.${engine}`)
  );
}

// Only write the settings that changed. Writing all of `state` could overwrite
// newer changes made in the popup, the options page or on another device.
async function saveSettings(patch) {
  Object.assign(state, patch);
  await chrome.storage.sync.set(patch);
}

async function refreshState() {
  state = await loadSettings();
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
  elements.enabledToggle.checked = state.enabled;
  elements.toggleEcosia.checked = state.ecosiaEnabled;
  elements.toggleOceanHero.checked = state.oceanHeroEnabled;
  elements.toggleImageSearch.checked = state.imageSearchEnabled;

  renderList(elements.domainList, state.blockedDomains, async (value) => {
    await refreshState();
    await saveSettings({ blockedDomains: state.blockedDomains.filter((domain) => domain !== value) });
    render();
  });

  renderList(elements.promptList, state.prompts, async (value) => {
    await refreshState();
    await saveSettings({ prompts: state.prompts.filter((prompt) => prompt !== value) });
    render();
  });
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

  elements.enabledToggle.addEventListener("change", async () => {
    const enabled = elements.enabledToggle.checked;
    await saveSettings({ enabled });
    showMessage(enabled ? "Calm Guard enabled." : "Calm Guard paused.", "info");
  });

  elements.toggleEcosia.addEventListener("change", async () => {
    const nextEcosia = elements.toggleEcosia.checked;
    if (!nextEcosia && !state.oceanHeroEnabled) {
      elements.toggleEcosia.checked = true;
      showMessage("At least one search engine must be active. :-)");
      return;
    }
    await saveSettings({ ecosiaEnabled: nextEcosia });
  });

  elements.toggleOceanHero.addEventListener("change", async () => {
    const nextOceanHero = elements.toggleOceanHero.checked;
    if (!nextOceanHero && !state.ecosiaEnabled) {
      elements.toggleOceanHero.checked = true;
      showMessage("At least one search engine must be active. :-)");
      return;
    }
    await saveSettings({ oceanHeroEnabled: nextOceanHero });
  });

  elements.toggleImageSearch.addEventListener("change", async () => {
    await saveSettings({ imageSearchEnabled: elements.toggleImageSearch.checked });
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

    await refreshState();
    if (state.blockedDomains.includes(domain)) {
      showMessage("Domain already in block list. :-)");
      return;
    }

    elements.domainInput.value = "";
    await saveSettings({ blockedDomains: [...state.blockedDomains, domain].sort() });
    render();
  });

  elements.promptForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const prompt = elements.promptInput.value.trim();

    if (!prompt) {
      showMessage("Search idea cannot be empty.");
      return;
    }

    await refreshState();
    if (state.prompts.includes(prompt)) {
      showMessage("Search idea already exists.");
      return;
    }

    elements.promptInput.value = "";
    await saveSettings({ prompts: [prompt, ...state.prompts] });
    render();
  });

  setupShareImpact(elements.shareImpact, showMessage);

  await renderImpact(elements);
  render();
}

setup().catch((error) => {
  console.error("Options initialization failed", error);
  showMessage("Failed to load settings.");
});
