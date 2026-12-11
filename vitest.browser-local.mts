// Local-only test harness (not part of the published config). The default
// vitest.config.mts is unchanged. This variant exists solely so browser tests
// can run inside this sandbox, which denies binding to the IPv6 "::1" that
// "localhost" resolves to and blocks the default browser port 63315.
// Run with: npx vitest run --config vitest.browser-local.mts
import { defineConfig } from "vitest/config";
import base from "./vitest.config.mts";

// Local-only override: pin every browser/API server to IPv4 loopback because
// this sandbox denies binding to the IPv6 "::1" that "localhost" resolves to.
export default defineConfig({
    ...base,
    server: { host: "127.0.0.1" },
    test: {
        ...(base.test ?? {}),
        projects: (base.test?.projects ?? []).map((project: any) =>
            project.test?.browser
                ? {
                      ...project,
                      test: {
                          ...project.test,
                          api: { ...(project.test.api ?? {}), host: "127.0.0.1", port: 51999, strictPort: true },
                          browser: {
                              ...project.test.browser,
                              instances: project.test.browser.instances.filter(
                                  (instance: any) => instance.browser === "chromium",
                              ),
                          },
                      },
                  }
                : project,
        ),
    },
});
