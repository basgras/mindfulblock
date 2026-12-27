import { DEFAULT_SETTINGS, loadSettings, normalizeDomain, updateSettings } from "./defaults.js";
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

  elements.enabledToggle.addEventListener("change", async () => {
    const enabled = elements.enabledToggle.checked;
    await changeSettings(() => ({ enabled }));
    showMessage(enabled ? "Calm Guard enabled." : "Calm Guard paused.", "info");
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
  console.error("Options initialization failed", error);
  showMessage("Failed to load settings.");
});
