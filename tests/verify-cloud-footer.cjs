// Run with the local fixture server. Intercept every request, including both
// production-shaped origins, and serve only loopback responses.
const assert = require("node:assert/strict");
const { chromium, webkit } = require("playwright");
const { cloudRoutes } = require("../assets/data/services.json");
const server = "http://127.0.0.1:" + (process.env.ADOVASIO_FIXTURE_PORT || "8765");

async function check(browser, mobile) {
  const page = await browser.newPage({
    viewport: mobile ? {width:390, height:844} : {width:1440, height:900},
    isMobile:mobile, reducedMotion:"reduce"
  });
  page.setDefaultTimeout(30000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", msg => {
    if (["error","warning"].includes(msg.type())) errors.push(msg.text());
  });
  let origin, routes, fixture;
  await page.route("**/*", async route => {
    const {origin: host, pathname} = new URL(route.request().url());
    if (host !== origin) {
      errors.push("Unexpected origin " + host);
      return route.abort();
    }
    if (routes && pathname === "/_adovasio-shared/assets/data/services.json") {
      return route.fulfill({json:{cloudRoutes:routes}});
    }
    const path = route.request().isNavigationRequest() ? "/_footer-fixture.html" : pathname;
    const response = await page.request.get(server + path, {headers:{Host:fixture}});
    if (!response.ok()) errors.push(response.status() + " " + path);
    return route.fulfill({response});
  });
  for (const host of ["adovasio.cloud","www.adovasio.cloud","tools.adovasio.com","time.adovasio.com"]) {
    const onCloud = host.endsWith(".cloud");
    origin = "https://" + host;
    fixture = onCloud ? "cloud.localhost" : host.replace(".com", ".localhost");
    routes = null;
    await page.goto(origin);
    const footer = page.locator("[data-shared-footer]");
    await footer.locator('[data-footer-client][aria-busy="false"]').waitFor();
    await page.evaluate(async () => {
      await document.fonts.ready;
      await document.querySelector("[data-shared-footer] img").decode();
    });
    assert.equal(await footer.count(), 1);
    assert.equal(await footer.locator("nav").count(), 4);
    assert.equal(await footer.locator("[data-footer-cloud]").getAttribute("href"), "https://adovasio.cloud");
    assert.equal(await footer.locator("[data-footer-cloud]").getAttribute("aria-current"), onCloud ? "page" : null);
    assert.match(await footer.locator('a[href="https://cloud.adovasio.com/"]').innerText(), /Nextcloud Login/);
    assert.equal(await footer.locator('a[href^="https://cloud.adovasio.com/index.php/apps/calendar/"]').count(), 1);
    assert.equal(await footer.locator('a[href="https://sso.adovasio.com/"]').count(), 1);
    assert.equal(await footer.locator('a[href^="/"]').count(), 0);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    if (!onCloud) continue;
    routes = structuredClone(cloudRoutes);
    for (const entry of Object.values(routes)) entry.enabled = true;
    routes.storage.enabled = false;
    routes.unsafe = {enabled:true, path:"//other.invalid", label:"Invalid"};
    await page.goto(origin + "/apps/");
    await footer.locator('[aria-label="Cloud services"]').waitFor();
    const paths = await footer.locator('[aria-label="Cloud services"] a').evaluateAll(links => links.map(a => a.href));
    assert.deepEqual(paths, ["web-hosting","vps","apps","custom"].map(path => "https://adovasio.cloud/" + path));
    assert.equal(await footer.locator('[aria-current="page"]').getAttribute("href"), "https://adovasio.cloud/apps");
  }
  assert.deepEqual(errors, []);
  console.log(mobile ? "WebKit mobile" : "Chromium desktop", "passed for Cloud, www, Tools and Time");
}

(async () => {
  for (const mobile of [false, true]) {
    const browser = mobile
      ? await webkit.launch({executablePath:process.env.WEBKIT_EXECUTABLE})
      : await chromium.launch({channel:"chromium"});
    try { await check(browser, mobile); } finally { await browser.close(); }
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
