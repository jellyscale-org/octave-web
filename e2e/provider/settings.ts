import { join } from "node:path";
import { fileURLToPath } from "node:url";

// Provider mode reads every address, account and selector from the environment, so none is ever committed.
export interface Selectors {
  username: string;
  password: string;
  submit: string;
  consent: string;
  // A control on a fresh-login or account-picker page to press before the login form shows.
  reauth: string;
}

interface Preset {
  selectors: Selectors;
  // Cookies set on the server's address before each test: only the local fake needs them, to show its sign-in page.
  cookies: { name: string; value: string }[];
}

// Starting points for each provider, from their login pages as documented; a real run proves or corrects them, and each
// selector can be replaced from the environment.
const presets: Record<string, Preset> = {
  keycloak: {
    selectors: { username: "#username", password: "#password", submit: "#kc-login", consent: "input[name='accept'], button[name='accept']", reauth: "" },
    cookies: [],
  },
  zitadel: {
    selectors: {
      username: "#loginName, [data-testid='username-text-input']",
      password: "#password, [data-testid='password-text-input']",
      submit: "#submit-button, [data-testid='submit-button']",
      consent: "",
      reauth: "",
    },
    cookies: [],
  },
  // e2e/fake/server.ts: its sign-in page is one Continue link, and it asks for no account.
  fake: {
    selectors: { username: "", password: "", submit: "", consent: "a:has-text('Continue')", reauth: "" },
    cookies: [{ name: "fake-outcome", value: "provider" }],
  },
};

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set: provider mode needs it. See the provider section of README.md.`);
  return value;
}

function address(name: string): string {
  const parsed = URL.parse(required(name));
  if (!parsed || (parsed.protocol !== "http:" && parsed.protocol !== "https:")) throw new Error(`${name} must be an http or https address.`);
  return parsed.href;
}

// With a trailing slash, so that relative paths resolve under the address and not beside it.
const folderAddress = (href: string) => (href.endsWith("/") ? href : `${href}/`);

function readSettings() {
  const provider = required("OIDC_PROVIDER");
  const preset = presets[provider] ?? { selectors: { username: "", password: "", submit: "", consent: "", reauth: "" }, cookies: [] };
  const fromEnvironment = (name: string, fallback: string) => process.env[name] ?? fallback;
  const selectors: Selectors = {
    username: fromEnvironment("OIDC_USERNAME_SELECTOR", preset.selectors.username),
    password: fromEnvironment("OIDC_PASSWORD_SELECTOR", preset.selectors.password),
    submit: fromEnvironment("OIDC_SUBMIT_SELECTOR", preset.selectors.submit),
    consent: fromEnvironment("OIDC_CONSENT_SELECTOR", preset.selectors.consent),
    reauth: fromEnvironment("OIDC_REAUTH_SELECTOR", preset.selectors.reauth),
  };
  if (selectors.username) required("OIDC_USERNAME");
  if (selectors.password) required("OIDC_PASSWORD");
  return {
    provider,
    baseUrl: folderAddress(address("OCTAVE_E2E_BASE_URL")),
    // Any page whose address starts with this one is the provider's.
    providerUrl: address("OIDC_PROVIDER_URL"),
    username: process.env.OIDC_USERNAME ?? "",
    password: process.env.OIDC_PASSWORD ?? "",
    selectors,
    cookies: preset.cookies,
    resultsDir: resultsDirectory(provider),
  };
}

// One directory per run, named once in the main process so the workers it starts write to the same place.
function resultsDirectory(provider: string): string {
  const repository = fileURLToPath(new URL("../../", import.meta.url));
  process.env.OCTAVE_E2E_RESULTS_DIR ??= join(repository, "e2e-evidence", `${provider}-${new Date().toISOString().replace(/[:.]/g, "-")}`);
  return process.env.OCTAVE_E2E_RESULTS_DIR;
}

export const settings = readSettings();

// A name for the server that isn't loopback, mapped to it in the browser, so its plain http is treated as insecure.
export const plainHost = "octave-plain.test";
