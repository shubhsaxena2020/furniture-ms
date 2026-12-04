import { expect, test } from "@playwright/test";
import { login } from "./helpers";

// WCAG 1.4.13: the stake tip appears on hover and focus, can be hovered itself, and Esc dismisses it.
test("owner dashboard CTA stake: hover, hoverable tip, Esc dismiss, focus", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page, "owner");
  await page.goto("/dashboard");
  const tip = page.getByTestId("cta-stake");
  await expect(tip).toHaveCount(1);
  const id = await tip.getAttribute("id");
  const link = page.locator(`a[aria-describedby="${id}"]`);
  await expect(link).toHaveAccessibleDescription(await tip.innerText());
  await expect(tip).toHaveCSS("opacity", "0");
  await link.hover();
  await expect(tip).toHaveCSS("opacity", "1");
  await tip.hover(); // moving onto the tip keeps it open
  await expect(tip).toHaveCSS("opacity", "1");
  await page.keyboard.press("Escape"); // hover-only, no focus inside: still dismissible
  await expect(tip).toHaveCSS("opacity", "0");
  await page.mouse.move(0, 0);
  await link.focus();
  await expect(tip).toHaveCSS("opacity", "1");
  await page.keyboard.press("Escape");
  await expect(tip).toHaveCSS("opacity", "0");
  await expect(link).toBeFocused();
});
