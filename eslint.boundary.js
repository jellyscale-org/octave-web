// What app code may not touch. These catch mistakes, not a determined author:
// a name built at run time gets past them. The Content-Security-Policy limits where the browser
// connects and what it runs; nothing in the browser limits what app code stores.
// Each file allowed past one ban gets its own narrow exception in eslint.config.js.

const network = "Only the one client may use the network (same origin, redirect: 'error').";
const storage = "Only the preferences module may store its fixed non-secret preferences, the kept-colors module posters' colors, the tab-places module each tab's place, and only the page-key module a sign-in.";
const keyNames = "Only the page-key module names where a sign-in is kept.";
const markup = "No string becomes markup or code.";
const documentOpen = "document.open rewrites the page or opens a window past the link guard.";
const tabs = "Only the other-tabs module may message Octave's other tabs, and only that history must hide or ask.";

const banned = [
  {
    message: network,
    globals: [
      "fetch",
      "fetchLater",
      "XMLHttpRequest",
      "WebSocket",
      "WebTransport",
      "EventSource",
      "RTCPeerConnection",
      "Worker",
      "SharedWorker",
    ],
    // Reached only as a property.
    properties: ["sendBeacon", "serviceWorker"],
  },
  {
    message: storage,
    globals: ["localStorage", "sessionStorage", "indexedDB", "caches", "cookieStore"],
    properties: ["cookie", "storage"],
  },
  {
    message: tabs,
    globals: ["BroadcastChannel", "MessageChannel"],
    properties: [],
  },
  {
    message: markup,
    globals: ["DOMParser"],
    properties: [
      "innerHTML",
      "outerHTML",
      "insertAdjacentHTML",
      "setHTMLUnsafe",
      "parseHTMLUnsafe",
      "createContextualFragment",
      "srcdoc",
    ],
  },
];

// `window.fetch`, `window["fetch"]`, window[`fetch`] and `const { fetch } = window`.
function propertySelectors(names) {
  const pattern = `/^(${names.join("|")})$/`;
  return [
    `MemberExpression[computed=false] > Identifier.property[name=${pattern}]`,
    `MemberExpression[computed=true] > Literal.property[value=${pattern}]`,
    `MemberExpression[computed=true] > TemplateLiteral.property[expressions.length=0] > TemplateElement[value.cooked=${pattern}]`,
    `ObjectPattern > Property > Identifier.key[name=${pattern}]`,
    `ObjectPattern > Property > Literal.key[value=${pattern}]`,
  ];
}

// Lifts only the bare globals named; every property route to them stays banned.
function rulesWithout({ allowedGlobals = [], allowDocumentOpen = false, allowKeyNames = false } = {}) {
  const restrictedProperties = [
    { object: "document", property: "write", message: markup },
    { object: "document", property: "writeln", message: markup },
  ];
  if (!allowDocumentOpen) {
    restrictedProperties.push({ object: "document", property: "open", message: documentOpen });
  }
  return {
    "no-eval": "error",
    "no-implied-eval": "error",
    "no-new-func": "error",
    "no-script-url": "error",
    "no-restricted-globals": [
      "error",
      ...banned.flatMap(({ message, globals }) => globals
        .filter((name) => !allowedGlobals.includes(name))
        .map((name) => ({ name, message }))),
    ],
    "no-restricted-properties": ["error", ...restrictedProperties],
    "no-restricted-syntax": [
      "error",
      ...banned.flatMap(({ message, globals, properties }) =>
        propertySelectors([...globals, ...properties]).map((selector) => ({ selector, message })),
      ),
      // Storage names under "octave.web.sign-in" hold the page key, its times and a sign-in under way.
      ...(allowKeyNames ? [] : [
        { selector: "Literal[value=/^octave\\.web\\.sign-in/]", message: keyNames },
        { selector: "TemplateElement[value.cooked=/^octave\\.web\\.sign-in/]", message: keyNames },
      ]),
      // The page key is reached only by a static import that lint can see; a built module name could be anything.
      { selector: "ImportExpression[source.value=/pageKey/]", message: "Only the sign-in's own modules may reach the page key, and never by import()." },
      { selector: "ImportExpression[source.type!='Literal']", message: "import() names its module in a plain string, so lint can see what it loads." },
      // Reading any global off the global object by reflection gets past the name checks above.
      {
        selector: "CallExpression[callee.object.name=/^(Reflect|Object)$/][callee.property.name=/^(get|getOwnPropertyDescriptors?)$/][arguments.0.name=/^(window|globalThis|self)$/]",
        message: "Read globals by name, not by reflection on the global object.",
      },
      { selector: "JSXAttribute[name.name=/^(dangerouslySetInnerHTML|srcDoc)$/]", message: markup },
      // The same props built as an object and spread in.
      { selector: "Property > Identifier.key[name=/^(dangerouslySetInnerHTML|srcDoc)$/]", message: markup },
    ],
  };
}

export const boundaryRules = rulesWithout();

// The preferences module: the one place that stores the fixed, non-secret preferences.
export const preferenceStorageRules = rulesWithout({ allowedGlobals: ["localStorage"] });

// The kept-colors module: posters' links and their colors, cleared whenever who is watching may have changed.
export const keptColorStorageRules = rulesWithout({ allowedGlobals: ["localStorage"] });

// The tab-places module: each tab's place, the focused control's key and the scroll, cleared when the sign-in ends.
export const tabPlaceStorageRules = rulesWithout({ allowedGlobals: ["localStorage"] });

// The page-key module: the one place a sign-in is kept, in this origin's own storage.
export const pageKeyStorageRules = rulesWithout({ allowedGlobals: ["localStorage", "sessionStorage"], allowKeyNames: true });

// The one client: every request to the server (same origin, no redirect, the page key only there).
export const serverClientRules = rulesWithout({ allowedGlobals: ["fetch"] });

// The player's media client: the one place media and subtitles are fetched (same origin, no redirect, no credential).
export const mediaClientRules = rulesWithout({ allowedGlobals: ["fetch"] });

// The other-tabs module: tells Octave's other tabs to hide history or ask who's watching, and nothing else.
export const tabMessageRules = rulesWithout({ allowedGlobals: ["BroadcastChannel"] });

// Only the sign-in's own modules may reach the page key.
const pageKeyImporters = ["src/signIn/client.ts", "src/signIn/arrival.ts", "src/signIn/session.ts", "src/signIn/tvApproval.ts", "src/signIn/devices.ts"];
export const pageKeyImportRules = {
  "no-restricted-imports": ["error", {
    patterns: [{ group: ["**/pageKey", "**/pageKey.ts", "**/pageKey.js"], message: "Only the sign-in's own modules may reach the page key." }],
  }],
};
export { pageKeyImporters };

// The link guard: wraps document.open while a media link is held so three-argument calls cannot bypass window.open.
export const linkGuardRules = rulesWithout({ allowDocumentOpen: true });
