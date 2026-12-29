// Run against tests/serve-shared-footer-fixtures.mjs with Playwright on NODE_PATH.
// The fixture host is fixed. No test submits a request to the production site.
const { chromium, webkit } = require("playwright");
const assert = require("node:assert/strict");
const catalog = require("../assets/data/services.json");
const directory = require("../assets/data/projects.json");
const base = "http://adovasio.localhost:" + (process.env.ADOVASIO_FIXTURE_PORT || "8765");
const campaigns = {
  edb15f7e71: ["business.html", "business"], "62acb2c50b": ["residential.html", "home"],
  "641634802f": ["contact.html", "web"], "39f2acf11a": ["contact.html", "cloud"],
  "7e737cc781": ["contact.html", "apps"], "0847c840b5": ["", "general"],
  "91c447c797": ["contact.html", "partners"], "9a89b7819d": ["portfolio.html", "projects"]
};

async function check(browser, mobile) {
  const page = await browser.newPage({
    viewport: mobile ? {width:390, height:844} : {width:1440, height:900},
    isMobile: mobile, hasTouch: mobile, reducedMotion: "reduce"
  });
  page.setDefaultTimeout(30000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", msg => {
    if (msg.type() === "error" && !msg.location().url.includes("/api/inquiry")) errors.push(msg.text());
  });
  let response = {accepted:false}, submitted;
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin !== base) return route.abort();
    if (url.pathname !== "/api/inquiry") return route.continue();
    submitted = route.request().postDataJSON();
    return route.fulfill({json:response});
  });
  const goto = async path => {
    await page.goto(base + "/" + path, {waitUntil:"domcontentloaded"});
    await page.evaluate(() => window.serviceCatalog);
    if (await page.locator("#service").count()) await page.waitForSelector("#other-choice", {state:"attached"});
  };
  const get = selector => page.locator(selector);
  const assertChoice = async expected => {
    await page.waitForSelector("#other-choice", {state:"attached"});
    assert.equal(await get("#service").inputValue(), expected, page.url());
  };
  const checked = () => get("#app-choices :checked").evaluateAll(nodes => nodes.map(n => n.value));
  await goto("");
  assert.equal(await get(".hero-path-shortcuts a").count(), 4);
  if (mobile) {
    await get(".nav-toggle").tap();
    await get(".services-links a").first().waitFor();
    assert.equal(await get(".services-links a:visible").count(), 3);
    await page.keyboard.press("Escape");
    assert.equal(await get(".nav-toggle").getAttribute("aria-expanded"), "false");
    await get(".nav-toggle").tap();
  } else {
    await get("summary").focus();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.activeElement.innerText), "Business IT");
    await page.keyboard.press("Escape");
    assert.equal(await get("summary:focus").count(), 1);
    await get("summary").click();
  }
  await get(".nav-cloud").waitFor({state:"visible"});
  for (const selector of [".nav-cloud", ".hero-path-shortcuts a:last-child", ".cloud-feature .button", "[data-footer-cloud]"]) {
    assert.equal(await get(selector).getAttribute("href"), "https://adovasio.cloud");
  }
  await get(".cloud-stack img").evaluate(image => image.decode());
  assert.ok((await get(".cloud-stack img").evaluate(image => image.currentSrc)).endsWith("cloud-stack.svg"));
  await goto("cloud.html#applications");
  await get('#applications a[data-cloud-route]').click();
  await assertChoice("apps");
  for (const choice of await get("#app-choices input").all()) await choice.check();
  assert.deepEqual(await checked(), [...catalog.applications.map(item => item.name), "other"]);
  assert.ok(await get("#custom-app").isVisible());
  await get("#custom-app").fill("Sample app");
  await get("#contact-email").fill("person@example.test");
  await get("#contact-name").fill("Fixture");
  await get("#contact-message").fill("Only a local test");
  await get("#contact-preference").selectOption("Phone");
  await get("#contact-form button").click();
  assert.equal(submitted, undefined);
  await get("#contact-phone").fill("202-555-0100");
  await get("#contact-form button").click();
  await get('#form-note[data-state="error"]').waitFor();
  assert.equal(submitted.app.length, catalog.applications.length + 1);
  assert.equal(submitted.customApp, "Sample app");
  assert.equal(await get("#contact-message").inputValue(), "Only a local test");
  await get("#service").selectOption("docker");
  response = {accepted:true};
  await get("#contact-form button").click();
  await get('#form-note[data-state="success"]').waitFor();
  assert.deepEqual(submitted.app, []);
  assert.equal(submitted.customApp, undefined);
  assert.equal(submitted.service, "docker");

  await goto("cloud.html#server");
  await get("#server a").click();
  await assertChoice("vps");
  // Already-open server drafts from the previous version still restore.
  await page.evaluate(() => sessionStorage.setItem("server-123-456", JSON.stringify({cpu:"3"})));
  await goto("contact.html?service=vps&draft=123-456");
  assert.equal(await get("#spec-cpu").inputValue(), "3");
  await get("#spec-os").selectOption("Custom ISO");
  for (const [key, value] of Object.entries({image:"Test ISO", cpu:"4", memory:"16", storage:"256", requirements:"Sample requirements"})) {
    await get("#spec-" + key).fill(value);
  }
  await get("#spec-backup").selectOption("Weekly requested");
  await get("#spec-management").selectOption("Self-managed");
  await assertChoice("vps");
  assert.ok(!page.url().includes("Sample"));
  assert.equal(await get("#spec-requirements").inputValue(), "Sample requirements");
  await get("#contact-name").fill("Test");
  await get("#contact-email").fill("test@example.test");
  await get("#contact-message").fill("Test spec");
  await get("#contact-form button").click();
  await get('#form-note[data-state="success"]').waitFor();
  assert.equal(submitted.image, "Test ISO");
  assert.equal(submitted.storage, "256");
  assert.equal(submitted.management, "Self-managed");
  assert.equal(submitted.os, "Custom ISO");
  assert.equal(submitted.backup, "Weekly requested");
  assert.equal(submitted.cpu, "4");
  assert.equal(submitted.memory, "16");

  for (const [id, [path, service]] of Object.entries(campaigns)) {
    await goto(path + "?ref=" + id);
    if (path !== "contact.html") await get(".header-cta").evaluate(link => link.click());
    await assertChoice(service);
    assert.equal(new URL(page.url()).searchParams.get("ref"), id);
  }
  const query = "ref=7e737cc781&utm_source=flyer&app=Immich&app=Nextcloud";
  await goto("contact.html?" + query);
  assert.equal(await get("#cloud-inquiry").getAttribute("href"), "https://adovasio.cloud/?" + query);
  await goto("contact.html?ref=39f2acf11a&utm_source=print");
  assert.equal(await get("#cloud-inquiry").getAttribute("href"), "https://adovasio.cloud/?ref=39f2acf11a&utm_source=print");
  await goto("contact.html?ref=7e737cc781&service=business");
  await assertChoice("business");
  assert.ok(await get("#cloud-inquiry").isHidden());
  await goto("form.html?path=residential&ref=bogus");
  await assertChoice("home");
  for (const name of ["Immich", "Nextcloud"]) {
    await goto(name.toLowerCase() + ".html");
    await get(".library-hero .button").click();
    await assertChoice("apps");
    assert.deepEqual(await checked(), [name]);
  }
  const launched = structuredClone(catalog);
  launched.cloudRoutes.apps.enabled = true;
  const servicePath = base + "/assets/data/services.json";
  await page.route(servicePath, route => route.fulfill({json:launched}));
  await goto("contact.html?" + query + "&draft=local");
  const destination = "https://adovasio.cloud/apps?" + query;
  assert.equal(await get("#cloud-inquiry").getAttribute("href"), destination);
  // Simulate a temporary Cloud redirect back. Only a click can leave the main site.
  let outbound = 0;
  await page.route("https://adovasio.cloud/**", route => {
    outbound++;
    const back = base + "/contact.html?" + query;
    // WebKit cannot synthesize an HTTP redirect through route.fulfill.
    if (mobile) return route.fulfill({contentType:"text/html", body:`<script>location.replace("${back}")</script>`});
    return route.fulfill({status:302, headers:{location:back}});
  });
  await get("#cloud-inquiry").click();
  await page.waitForURL(base + "/contact.html?" + query);
  await assertChoice("apps");
  assert.equal(page.url(), base + "/contact.html?" + query);
  assert.equal(outbound, 1);
  await goto("managed-apps.html");
  const both = new URL(await get(".offer-list [data-cloud-route]").getAttribute("href"));
  assert.equal(both.pathname, "/apps");
  assert.deepEqual(both.searchParams.getAll("app"), ["Nextcloud","Immich"]);
  await page.unroute(servicePath);
  await goto("web-apps.html");
  await get(".sample-options button").first().waitFor();
  for (const [index, button] of (await get(".sample-options button").all()).entries()) {
    await button.click();
    assert.equal(await get(".work-sample:visible h3").textContent(), await button.textContent());
    await get(".work-sample:visible").scrollIntoViewIfNeeded();
    await get(".work-sample:visible img").evaluateAll(images => Promise.all(images.map(img => img.decode())));
  }
  await goto("portfolio.html");
  await get(".directory-card").first().waitFor();
  assert.equal(await get(".directory-card").count(), directory.projects.length);
  await get("#directory-search").fill("Immich");
  assert.equal(await get(".directory-card:visible").count(), 1);
  await get("#directory-search").fill("nonexistenttest");
  await get("[data-directory-reset]").click();
  assert.equal(await get(".directory-card:visible").count(), directory.projects.length);
  await get('[data-directory-filter="tools"]').click();
  assert.equal(await get(".directory-card:visible").count(), directory.projects.filter(p => p.category === "Tools").length);
  await page.emulateMedia({reducedMotion:"no-preference"});
  await goto("residential.html");
  for (const step of [0,1,2,3,4]) {
    await page.evaluate(i => {
      const story = document.querySelector("#coverage");
      window.scrollTo({top: story.offsetTop + (story.offsetHeight - innerHeight) * (i + .5) / 5, behavior:"instant"});
    }, step);
    await page.waitForTimeout(100);
    if (!mobile) assert.equal(await get("#coverage").getAttribute("data-active-step"), String(step));
  }
  await goto("");
  assert.ok(await page.evaluate(() => document.getAnimations().length > 0));
  assert.ok((await get(".cloud-stack img").evaluate(image => image.currentSrc)).endsWith("cloud-stack.svg#motion"));
  assert.deepEqual(errors, []);
  console.log(mobile ? "WebKit mobile" : "Chromium desktop", "passed");
}

(async () => {
  for (const mobile of [false,true]) {
    const browser = mobile
      ? await webkit.launch({executablePath:process.env.WEBKIT_EXECUTABLE})
      : await chromium.launch({channel:"chromium"});
    try { await check(browser, mobile); } finally { await browser.close(); }
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
