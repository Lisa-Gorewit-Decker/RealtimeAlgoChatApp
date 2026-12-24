import { isAllowedWebViewNavigation } from "./apiBase";

describe("WebView navigation policy", () => {
  const apiOrigin = "https://studio.example.test";

  it("allows the configured API origin and rejects other top-level origins", () => {
    expect(
      isAllowedWebViewNavigation(
        `${apiOrigin}/api/rooms/call`,
        apiOrigin,
        true,
      ),
    ).toBe(true);
    expect(
      isAllowedWebViewNavigation(
        "https://attacker.example.test",
        apiOrigin,
        true,
      ),
    ).toBe(false);
  });

  it("allows sandbox-only document URLs in subframes", () => {
    expect(isAllowedWebViewNavigation("about:srcdoc", apiOrigin, false)).toBe(
      true,
    );
    expect(
      isAllowedWebViewNavigation("data:text/html,preview", apiOrigin, false),
    ).toBe(true);
    expect(
      isAllowedWebViewNavigation("data:text/html,preview", apiOrigin, true),
    ).toBe(false);
  });
});
