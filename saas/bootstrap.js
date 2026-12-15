"use strict";
(async function bootstrapWorkspace() {
  if (window.workspaceRedirect) return;
  const bundled = document.currentScript?.hasAttribute?.("data-bundled");
  const notice = document.getElementById("notice");
  function allowedUrl(value, kind) {
    if (!value) return "";
    const parsed = new URL(value);
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname) || parsed.hostname.endsWith(".localhost");
    if (parsed.username || parsed.password || parsed.search || parsed.hash || (parsed.protocol !== "https:" && !(local && parsed.protocol === "http:"))) throw new Error("Runtime configuration requires a reviewed HTTPS address.");
    if ((kind === "backend" && parsed.pathname !== "/") || (kind === "api" && !/^\/api\/?$/.test(parsed.pathname))) throw new Error("Runtime configuration has an unexpected address.");
    return value;
  }
  function loadScript(path) {
    return new Promise((resolve, reject) => {
      const script = document.createElement("script");
      const preload = document.querySelector('link[rel="preload"][href^="' + path + '?v="]');
      const version = preload?.getAttribute?.("href")?.slice(path.length) || "";
      script.src = path + (/^\?v=[a-f0-9]{16}$/.test(version) ? version : "");
      script.onload = resolve;
      script.onerror = () => reject(new Error("A workspace file could not be loaded. Refresh to try again."));
      document.head.append(script);
    });
  }
  try {
    // The release builder stamps the same reviewed origins as the admin page.
    const parsed = document;
    const backend = allowedUrl(parsed.querySelector('meta[name="app-backend-base-url"]')?.content || "", "backend");
    const api = allowedUrl(parsed.querySelector('meta[name="app-api-base-url"]')?.content || "", "api");
    if (!backend || !api || new URL(api).origin !== new URL(backend).origin) throw new Error("The existing administrator configuration has conflicting API addresses.");
    document.querySelector('meta[name="app-backend-base-url"]').content = backend;
    document.querySelector('meta[name="app-api-base-url"]').content = api;
    if (!bundled) await loadScript("../js/app-config.js");
    if (window.APP_RUNTIME_CONFIG?.RUNTIME_CONFIG_DIAGNOSTICS?.hasMissingExplicitRuntimeConfig) throw new Error("The existing administrator API configuration needs review.");
    // Reviewed page availability only. Server sessions, grants and SQL gates
    // remain authoritative; a client-side flag cannot activate a domain.
    window.APP_RUNTIME_CONFIG.TASK8_DOMAIN_OBSERVATION_ENABLED =
      document.querySelector('meta[name="app-task8-domain-observation-enabled"]')?.content === "true";
    window.APP_RUNTIME_CONFIG.TASK8_PROVIDER_BILLING_ENABLED =
      document.querySelector('meta[name="app-task8-provider-billing-enabled"]')?.content === "true";
    if (bundled) window.workspaceConfigReady = true;
    else await loadScript("./workspace.js");
  } catch (error) {
    notice.className = "notice error";
    notice.textContent = error.message || "Workspace configuration is unavailable.";
    document.getElementById("content").setAttribute("aria-busy", "false");
    document.getElementById("content").textContent = "Open the existing administrator workspace to review configuration and sign in.";
  }
}());
