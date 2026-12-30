import { preview } from "vite";
import { chromium } from "playwright-core";
import { AxeBuilder } from "@axe-core/playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || "msedge",
});
const server = await preview({
  preview: { host: "127.0.0.1", port: 4195, strictPort: true },
});
try {
  for (const width of [320, 360, 390, 768, 1024, 1440]) {
    const context = await browser.newContext({
      isMobile: width <= 390,
      hasTouch: width <= 390,
    });
    const page = await context.newPage();
    page.setDefaultTimeout(4000);

    await page.setViewportSize({ width, height: 850 });
    for (const route of ["", "claims", "approvals", "sign-in"]) {
      await page.goto("http://127.0.0.1:4195/" + route);
      await page.locator("h1").waitFor();
      await page.evaluate(() => document.fonts.ready);
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth),
        width,
        route + " " + width,
      );
      if ([360, 1440].includes(width)) {
        const { violations } = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
          .analyze();
        for (const v of violations) {
          console.log(route, v.id, v.nodes[0].target);
          process.exitCode = 1;
        }
        if (process.env.CAPTURE)
          await page.screenshot({
            path: "dist/final-" + (route || "dashboard") + width + ".png",
            fullPage: true,
          });
      }
      if (route === "sign-in") {
        assert(
          await page.getByRole("button", { name: "Sign in" }).isDisabled(),
        );
        await page.getByText(/Explore sample/).click();
        await page.getByRole("heading", { name: "Dashboard" }).waitFor();
        continue;
      }
      if (route === "") {
        assert.equal(await page.locator("table").count(), 2);
        await page.getByText("Verify now").click();
        await page.getByText(/Live verification/).waitFor();
        if (width <= 760) {
          const menu = page.getByLabel("Toggle navigation");
          await menu.press("Enter");
          await page.getByRole("link", { name: "Budgets" }).waitFor();
          await page.keyboard.press("Escape");
          assert.equal(await menu.getAttribute("aria-expanded"), "false");
        }
        await page.getByLabel("Date range").selectOption("Last month");
        await page.getByText("No sample records", { exact: false }).waitFor();
      } else if (route === "claims") {
        await page.getByText("Retire cash advance").click();
        await page.locator("select").selectOption("Meals");
        await page.locator("[name=amount]").fill("0");
        assert(
          !(await page
            .locator("[name=amount]")
            .evaluate((e) => e.checkValidity())),
        );
        await page.locator("[name=amount]").fill("100");
        await page.locator("[name=vendor]").fill("Sample cafe");
        await page.locator("[name=purpose]").fill("Team meal");
        await page.locator("[type=file]").setInputFiles({
          name: "receipt.pdf",
          mimeType: "application/pdf",
          buffer: Buffer.from("sample"),
        });
        await page.getByText("receipt.pdf").waitFor();
        const date = page.locator("[name=date]");
        await date.fill("31/02/2026");
        assert.equal(await date.evaluate((el) => el.checkValidity()), false);
        await date.fill("12/09/2026");
        assert(await date.evaluate((el) => el.checkValidity()));
        await page.getByText("Save draft").click();
        await date.fill("");
        await page.getByText("Restore draft").click();
        assert.equal(await date.inputValue(), "12/09/2026");
        await page.getByText("Submit claim").click();
        await page.getByText(/Preview complete/).waitFor();
      } else {
        assert.equal(await page.locator(".warning li").count(), 3);
        await page.getByText("Enlarge receipt").click();
        await page.getByText("Reduce receipt").click();
        for (const label of ["Reject", "Ask for more information"]) {
          await page.getByRole("button", { name: label }).click();
          assert((await page.getByRole("status").innerText()).includes(label));
        }
        const reason = page.locator("textarea");
        await reason.fill("   ");
        assert.equal(await reason.evaluate((el) => el.checkValidity()), false);
        await reason.fill("Reviewed");
        await page.getByText("Override flag and approve").click();
        await page.getByText(/No decision recorded/).waitFor();
      }
    }
    await context.close();
    console.log(width, "checked");
  }
} finally {
  await browser.close();
  server.httpServer.close();
}
