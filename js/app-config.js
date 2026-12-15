"use strict";

(function configureRuntime() {
  // Preserve caller cancellation and the deadline through response body reads.
  // Streaming responses use their own heartbeat watchdog instead.
  window.serveFetch = async function serveFetch(url, options = {}) {
    const write = !/^(GET|HEAD)$/i.test(options.method || "GET");
    const timeout = options.body instanceof FormData ? 90000 : write ? 35000 : 18000;
    const controller = new AbortController();
    const cancel = () => controller.abort();
    const timer = window.setTimeout(() => controller.abort(new DOMException("Request timed out", "TimeoutError")), timeout);
    if (options.signal?.aborted) cancel();
    else options.signal?.addEventListener("abort", cancel, { once: true });
    try {
      const response = await fetch(url, { ...options, signal:controller.signal });
      // Finish reading JSON before clearing the timer. Never turn an interrupted
      // write into a successful empty response or automatically submit it again.
      if (response.body && /json/i.test(response.headers.get("Content-Type") || "")) {
        const body = await response.arrayBuffer();
        return new Response(body, { status:response.status, statusText:response.statusText, headers:response.headers });
      }
      return response;
    } catch (error) {
      if (options.signal?.aborted) throw error;
      if (controller.signal.aborted || error.name === "TypeError") {
        throw new Error(write ? "Connection interrupted. Check the current status before submitting again." :
          "Could not reach the service. Check your connection and retry.");
      }
      throw error;
    } finally {
      window.clearTimeout(timer);
      options.signal?.removeEventListener("abort", cancel);
    }
  };
  const existingConfig = window.APP_RUNTIME_CONFIG || {};
  const hostname = window.location.hostname;

  const isLocalHost =
    !hostname ||
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname.endsWith(".localhost");

  const localBackendUrl = `http://${hostname || "localhost"}:5000`;
  const invalidRuntimeConfigBasePath = "/__missing-runtime-config__";

  function getMetaConfigElement(name) {
    return typeof document !== "undefined"
      ? document.querySelector(`meta[name="${name}"]`)
      : null;
  }

  function hasMetaConfigTag(name) {
    return Boolean(getMetaConfigElement(name));
  }

  function getMetaConfig(name) {
    const element = getMetaConfigElement(name);
    const content = element?.getAttribute("content");

    return typeof content === "string" && content.trim() ? content.trim() : "";
  }

  function cleanUrl(value, fallback) {
    const url =
      typeof value === "string" && value.trim()
        ? value.trim()
        : fallback;
    return url.replace(/\/+$/, "");
  }

  function stripApiSuffix(value = "") {
    return cleanText(value).replace(/\/api\/?$/i, "");
  }

  function ensureApiSuffix(value = "") {
    const normalizedValue = cleanText(value);

    if (!normalizedValue) {
      return "";
    }

    return /\/api\/?$/i.test(normalizedValue)
      ? normalizedValue.replace(/\/+$/, "")
      : `${normalizedValue.replace(/\/+$/, "")}/api`;
  }

  function cleanText(value, fallback = "") {
    return typeof value === "string" && value.trim()
      ? value.trim()
      : fallback;
  }

  function cleanBoolean(value, fallback = false) {
    if (typeof value === "boolean") {
      return value;
    }

    if (typeof value === "string") {
      const normalizedValue = value.trim().toLowerCase();

      if (normalizedValue === "true") {
        return true;
      }

      if (normalizedValue === "false") {
        return false;
      }
    }

    return fallback;
  }

  function deriveBackendBaseUrl(apiBaseUrl = "") {
    const normalizedUrl = cleanText(apiBaseUrl);

    if (!normalizedUrl) {
      return "";
    }

    return stripApiSuffix(normalizedUrl);
  }

  const metaBackendBaseUrl = getMetaConfig("app-backend-base-url");
  const metaApiBaseUrl = getMetaConfig("app-api-base-url");
  const metaContactSheetUrl = getMetaConfig("app-contact-sheet-url");
  const metaAllowOrderWhatsAppFallbackOnSaveFailure = getMetaConfig(
    "app-allow-order-whatsapp-fallback-on-save-failure"
  );
  const metaOpenWhatsAppAfterVerifiedOnlinePayment = getMetaConfig(
    "app-open-whatsapp-after-verified-online-payment"
  );
  const metaRoomCombinedCheckoutFrontendEnabled = getMetaConfig(
    "app-room-combined-checkout-frontend-enabled"
  );
  const hasBackendMetaTag = hasMetaConfigTag("app-backend-base-url");
  const hasApiMetaTag = hasMetaConfigTag("app-api-base-url");
  const hasContactSheetMetaTag = hasMetaConfigTag("app-contact-sheet-url");
  const hasOrderFallbackMetaTag = hasMetaConfigTag(
    "app-allow-order-whatsapp-fallback-on-save-failure"
  );
  const hasVerifiedPaymentWhatsAppMetaTag = hasMetaConfigTag(
    "app-open-whatsapp-after-verified-online-payment"
  );
  const rawConfiguredApiBaseUrl = cleanText(
    existingConfig.API_BASE_URL || metaApiBaseUrl
  );
  const rawConfiguredBackendBaseUrl = cleanText(
    existingConfig.BACKEND_BASE_URL || metaBackendBaseUrl
  );
  const configuredBackendBaseUrl = cleanText(
    stripApiSuffix(rawConfiguredBackendBaseUrl) ||
      deriveBackendBaseUrl(rawConfiguredApiBaseUrl)
  );
  const configuredApiBaseUrl = cleanText(
    ensureApiSuffix(rawConfiguredApiBaseUrl) ||
      (
        configuredBackendBaseUrl
          ? `${configuredBackendBaseUrl}/api`
          : ""
      )
  );
  const hasExplicitBackendBaseUrl = Boolean(configuredBackendBaseUrl);
  const hasExplicitApiBaseUrl = Boolean(configuredApiBaseUrl);
  const hasExplicitRuntimeConfig =
    hasExplicitBackendBaseUrl || hasExplicitApiBaseUrl;
  const hasRuntimeMetaWiring = hasBackendMetaTag && hasApiMetaTag;
  const requiresExplicitRuntimeConfig = !isLocalHost;
  const hasMissingExplicitRuntimeConfig =
    requiresExplicitRuntimeConfig && !hasExplicitRuntimeConfig;
  const runtimeConfigDiagnostics = {
    hasBackendMetaTag,
    hasApiMetaTag,
    hasContactSheetMetaTag,
    hasOrderFallbackMetaTag,
    hasVerifiedPaymentWhatsAppMetaTag,
    hasRuntimeMetaWiring,
    hasExplicitBackendBaseUrl,
    hasExplicitApiBaseUrl,
    hasExplicitRuntimeConfig,
    requiresExplicitRuntimeConfig,
    hasMissingExplicitRuntimeConfig
  };

  const backendBaseUrl = hasMissingExplicitRuntimeConfig
    ? invalidRuntimeConfigBasePath
    : cleanUrl(configuredBackendBaseUrl, localBackendUrl);
  const apiBaseUrl = hasMissingExplicitRuntimeConfig
    ? `${invalidRuntimeConfigBasePath}/api`
    : cleanUrl(configuredApiBaseUrl, `${backendBaseUrl}/api`);

  const normalizedApiMetaFixApplied =
    !!rawConfiguredApiBaseUrl &&
    rawConfiguredApiBaseUrl !== configuredApiBaseUrl;
  const normalizedBackendMetaFixApplied =
    !!rawConfiguredBackendBaseUrl &&
    rawConfiguredBackendBaseUrl !== configuredBackendBaseUrl;

  if (hasMissingExplicitRuntimeConfig && typeof console !== "undefined") {
    console.error(
      "[app-config] Missing explicit runtime config on a non-local page. Configure <meta name=\"app-backend-base-url\"> and <meta name=\"app-api-base-url\"> or stamp them with the frontend runtime prepare script before sharing this page."
    );
  }

  if (!hasRuntimeMetaWiring && typeof console !== "undefined") {
    console.warn(
      "[app-config] Runtime config meta wiring is incomplete on this page. Add both <meta name=\"app-backend-base-url\"> and <meta name=\"app-api-base-url\"> to keep deployment wiring explicit."
    );
  }

  if (normalizedApiMetaFixApplied && typeof console !== "undefined") {
    console.warn(
      `[app-config] Normalized app-api-base-url to "${configuredApiBaseUrl}". Production API base URLs should include the /api path.`
    );
  }

  if (normalizedBackendMetaFixApplied && typeof console !== "undefined") {
    console.warn(
      `[app-config] Normalized app-backend-base-url to "${configuredBackendBaseUrl}". Backend base URLs should not include the /api path.`
    );
  }

  window.APP_RUNTIME_CONFIG = {
    API_BASE_URL: apiBaseUrl,
    BACKEND_BASE_URL: backendBaseUrl,
    RUNTIME_CONFIG_INVALID: hasMissingExplicitRuntimeConfig,
    RUNTIME_CONFIG_DIAGNOSTICS: runtimeConfigDiagnostics,
    RUNTIME_CONFIG_ERROR: hasMissingExplicitRuntimeConfig
      ? "missing-explicit-runtime-config"
      : "",
    RUNTIME_CONFIG_SOURCE: cleanText(
      existingConfig.RUNTIME_CONFIG_SOURCE,
      configuredApiBaseUrl || configuredBackendBaseUrl
        ? "explicit-runtime-config"
        : isLocalHost
          ? "localhost-default"
          : hasMissingExplicitRuntimeConfig
            ? "missing-explicit-runtime-config"
            : "derived-default"
    ),

    DEFAULT_HOTEL_SLUG: cleanText(
      existingConfig.DEFAULT_HOTEL_SLUG
    ),

    CONTACT_SHEET_URL: cleanText(
      existingConfig.CONTACT_SHEET_URL || metaContactSheetUrl
    ),

    ALLOW_ORDER_WHATSAPP_FALLBACK_ON_SAVE_FAILURE: cleanBoolean(
      existingConfig.ALLOW_ORDER_WHATSAPP_FALLBACK_ON_SAVE_FAILURE,
      cleanBoolean(metaAllowOrderWhatsAppFallbackOnSaveFailure, true)
    ),

    OPEN_WHATSAPP_AFTER_VERIFIED_ONLINE_PAYMENT: cleanBoolean(
      existingConfig.OPEN_WHATSAPP_AFTER_VERIFIED_ONLINE_PAYMENT,
      cleanBoolean(metaOpenWhatsAppAfterVerifiedOnlinePayment, false)
    ),

    PAYMENT_GATEWAY_ENABLED:
      typeof existingConfig.PAYMENT_GATEWAY_ENABLED === "boolean"
        ? existingConfig.PAYMENT_GATEWAY_ENABLED
        : true,

    PAYMENT_GATEWAY_PROVIDER:
      existingConfig.PAYMENT_GATEWAY_PROVIDER || "razorpay",

    PAYMENT_GATEWAY_CHECKOUT_ENABLED:
      typeof existingConfig.PAYMENT_GATEWAY_CHECKOUT_ENABLED === "boolean"
        ? existingConfig.PAYMENT_GATEWAY_CHECKOUT_ENABLED
        : true,

    ROOM_COMBINED_CHECKOUT_FRONTEND_ENABLED: cleanBoolean(
      existingConfig.ROOM_COMBINED_CHECKOUT_FRONTEND_ENABLED,
      cleanBoolean(metaRoomCombinedCheckoutFrontendEnabled, false)
    ),

    PAYMENT_GATEWAY_SCRIPT_URL:
      existingConfig.PAYMENT_GATEWAY_SCRIPT_URL ||
      "https://checkout.razorpay.com/v1/checkout.js"
  };
})();
