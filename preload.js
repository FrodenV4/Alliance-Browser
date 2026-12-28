const { contextBridge, ipcRenderer } = require("electron");
if (process.argv.includes("--alliance-guest")) {
  addEventListener("input", () => ipcRenderer.send("page-edited"), {
    capture: true,
    once: true,
  });
}
if (
  process.argv.includes("--alliance-guest") &&
  process.isMainFrame &&
  location.protocol === "https:"
) {
  for (const type of ["pointerdown", "click", "keydown"])
    addEventListener(
      type,
      (e) => {
        if (
          e.isTrusted &&
          (type === "keydown"
            ? e.key === "Enter" ||
              e.key === " " ||
              (e.ctrlKey && e.code === "KeyC")
            : e.button === 0)
        )
          ipcRenderer.send("page-action");
      },
      true,
    );
}
if (
  location.protocol === "file:" &&
  !process.argv.includes("--alliance-guest")
) {
  contextBridge.exposeInMainWorld("desktop", {
    torInitial: ipcRenderer.sendSync("tor-initial"),
    tor: (action, code) => ipcRenderer.invoke("tor-toggle", action, code),
    guard: (data) => ipcRenderer.invoke("guard", data),
    site: (data) => ipcRenderer.invoke("site-panel", data),
    request: (action, data) => ipcRenderer.invoke("feature", action, data),
    control: (action, id) => ipcRenderer.send("control", action, id),
    listen: (fn) => ipcRenderer.on("event", (_, ...args) => fn(...args)),
  });
} else if (location.protocol === "https:" && process.isMainFrame) {
  // Only notify the browser of eligible fields. Never send typed values.
  let offered = false;
  function notify(e) {
    if (!e.isTrusted) return;
    const el = e.target;
    const eligible =
      el instanceof HTMLInputElement &&
      ["password", "email", "text", "tel"].includes(el.type) &&
      !el.readOnly &&
      !el.disabled &&
      el.autocomplete !== "off" &&
      el.form?.autocomplete !== "off" &&
      !/new-password|one-time-code|cc-/.test(el.autocomplete);
    if (eligible && (e.type === "click" || e.type === "focusin")) {
      const login =
        el.type === "password" ||
        el.autocomplete === "username" ||
        !!el.form?.querySelector("input[type=password]");
      if (
        login ||
        el.type === "email" ||
        el.type === "tel" ||
        el.autocomplete
      ) {
        offered = true;
        ipcRenderer.sendToHost("alliance-field", login ? "login" : "contact");
        return;
      }
    }
    if (offered) {
      offered = false;
      ipcRenderer.sendToHost("alliance-field", "");
    }
  }
  for (const type of ["click", "focusin", "input", "keydown", "scroll"])
    addEventListener(type, notify, true);
}

// The isolated guest only hands a submitted HTTPS login to the local vault.
// No keystrokes, hidden fields, payment codes, or child frames.
if (location.protocol === "https:" && process.isMainFrame) {
  let enabled = false;
  ipcRenderer.on("vault-enabled", (_, value) => {
    enabled = value === true;
  });
  window.addEventListener(
    "submit",
    (event) => {
      if (
        !enabled ||
        !event.isTrusted ||
        !navigator.userActivation.isActive ||
        !document.hasFocus()
      )
        return;
      const form = event.target;
      if (!(form instanceof HTMLFormElement)) return;
      const action =
        event.submitter?.getAttribute("formaction") ||
        form.getAttribute("action") ||
        location.href;
      if (new URL(action, document.baseURI).protocol !== "https:") return;
      const fields = [...form.elements].filter(
        (el) =>
          el instanceof HTMLInputElement &&
          !el.disabled &&
          !el.readOnly &&
          el.value &&
          el.checkVisibility({
            opacityProperty: true,
            visibilityProperty: true,
          }) &&
          el.getBoundingClientRect().width > 0 &&
          !/one-time-code|cc-|pin|otp|cvv|cvc/i.test(
            el.autocomplete + " " + el.name,
          ),
      );
      const passwords = fields.filter((el) => el.type === "password");
      const fresh = passwords.filter((el) =>
        el.autocomplete.endsWith("new-password"),
      );
      const chosen = fresh[0] || passwords[0];
      if (
        !chosen ||
        chosen.value.length > 4096 ||
        (fresh.length ? fresh : passwords).some(
          (el) => el.value !== chosen.value,
        )
      )
        return;
      const possible = fields.filter((el) =>
        ["email", "text", "tel"].includes(el.type),
      );
      const login =
        possible.find((el) => el.autocomplete.endsWith("username")) ||
        possible.find((el) => el.type === "email") ||
        possible
          .filter((el) => fields.indexOf(el) < fields.indexOf(chosen))
          .at(-1);
      const user = login?.value.trim() || "";
      if (user.length > 320 || (!user && !fresh.length)) return;
      ipcRenderer.send("vault-submit", {
        user,
        pass: chosen.value,
        change: !!fresh.length,
        origin: location.origin,
      });
    },
    true,
  );
}

for (const type of ["mousedown", "mouseup", "auxclick"]) {
  window.addEventListener(
    type,
    (event) => {
      if (!event.isTrusted || (event.button !== 3 && event.button !== 4))
        return;
      event.preventDefault();
      if (type === "mouseup") ipcRenderer.send("side-button", event.button - 2);
    },
    true,
  );
}
