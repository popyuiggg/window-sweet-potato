export async function enterDeveloperMode(page) {
  await page.locator('#dev-toggle').click();
  const confirm=page.locator('#dev-confirm');
  for (let step=0;step<3;step++) await confirm.click();
  await page.waitForSelector('body[data-ui="dev"]');
}
