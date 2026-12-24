export function apiBaseUrl(): string {
  const configuredDomain = process.env["EXPO_PUBLIC_DOMAIN"]?.trim();
  if (configuredDomain) {
    const url = new URL(
      configuredDomain.startsWith("https://")
        ? configuredDomain
        : `https://${configuredDomain}`,
    );
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash
    ) {
      throw new Error("EXPO_PUBLIC_DOMAIN must be a public HTTPS origin.");
    }
    return url.origin;
  }

  if (__DEV__) return "http://localhost:5000";
  throw new Error(
    "EXPO_PUBLIC_DOMAIN must be configured for production builds.",
  );
}

export function isAllowedWebViewNavigation(
  url: string,
  apiOrigin: string,
  isTopFrame: boolean,
): boolean {
  if (!isTopFrame && /^(about:blank|about:srcdoc|data:)/i.test(url))
    return true;
  try {
    return new URL(url).origin === apiOrigin;
  } catch {
    return false;
  }
}
