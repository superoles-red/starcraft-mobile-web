// Run against tools/serve.py and a local repack. Only touches a fresh browser profile.
const assert = require('node:assert/strict');
const {chromium, webkit} = require('playwright');
const base = new URL(process.argv[2] || 'http://127.0.0.1:8847/');
const safari = process.argv[3] === 'webkit';
assert(['localhost', '127.0.0.1'].includes(base.hostname));

async function test(browser) {
  const page = await browser.newPage({viewport: {width:390, height:844},
    isMobile:true, hasTouch:true, deviceScaleFactor: safari ? 2 : 1});
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const wait = ms => page.waitForTimeout(ms);
  const tap = async (x, y, delay = 350) => { await page.touchscreen.tap(x, y); await wait(delay); };
  const key = async (code, delay = 300) => { await page.keyboard.press(code); await wait(delay); };
  const squad = () => page.locator('.group-member:visible').count();
  const progress = () => page.evaluate(() => JSON.parse(localStorage['starcraft-mobile.launcher']));
  const group = i => page.locator('.group-key').nth(i - 1);
  const ready = () => page.locator('.game-groups').waitFor({state:'visible', timeout:30000});
  const start = async () => {
    await page.locator('.game-menu-label[data-button]:visible').first().waitFor({timeout:45000});
    await key('Enter', 1500);
    await ready();
  };
  await page.goto(new URL('?mission=terran/terran01', base).href);
  await start();
  assert.equal(await page.locator('.group-key:visible').count(), 9);
  if (!safari) {
    const cdp = await page.context().newCDPSession(page);
    const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', {
      type:'touch' + type, touchPoints:x == null ? [] : [{x,y}],
    });
    const hold = async (x,y) => {
      await touch('Start',x,y);
      await wait(680);
      await touch('End');
      await wait(300);
    };
    const box = async (x,y,a,b) => {
      await tap(x,y,145); // let the first tap commit before extending the selection
      await touch('Start',x,y);
      await touch('Move',a,b);
      await wait(65);
      await touch('End');
      await wait(350);
    };
    await box(96,291,186,388);
    assert.equal(await squad(), 5);
    await box(190,295,254,397);
    assert.equal(await squad(), 10);
    await hold(362,279);
    assert.equal(await group(9).getAttribute('aria-pressed'), 'true');
    await hold(208,376);
    assert.equal(await squad(), 9);
    await hold(30,94);
    assert.equal(await squad(), 8);
    await hold(362,279);
    assert.equal(await page.locator('.group-roster').count(), 2);
    await page.locator('.game-group-review button').last().click();
    await tap(362,279);
    assert.equal(await squad(), 10);
    await tap(208,376,150);
    await tap(208,376);
    assert.equal(await squad(), 10);
    await hold(362,279);
    assert.equal(await page.locator('.group-roster').count(), 1);
    await page.locator('.game-group-review button').first().click();
    await page.waitForSelector('.group-key.occupied', {state:'detached'});
  } else {
    await tap(208,376);
    await tap(208,376,140);
    await tap(208,376);
    assert.equal(await squad(), 5);
  }
  await page.keyboard.down('9');
  await wait(700);
  await page.keyboard.up('9');
  await wait(550);
  assert.equal(await group(9).getAttribute('aria-pressed'), 'true');
  await page.evaluate(() => Module.kpLauncher._commit);
  assert.equal((await progress()).save.id, 'terran/terran01');
  await page.setViewportSize({width:844,height:390});
  await wait(600);
  await page.goto(base.href);
  const first = page.locator('.game-menu-label[data-button]:visible').first();
  await first.waitFor();
  await tap(420,96);
  await key('Enter');
  await ready();
  assert.equal(await page.locator('.group-key.occupied').count(), 1);
  await tap(463,291);
  await tap(812,260);
  assert.equal(await squad(), safari ? 5 : 10);
  // Use the game's single-player victory command to exercise the real end-of-game flow.
  await key('Enter');
  await page.keyboard.type('there is no cow level', {delay:45});
  await key('Enter');
  await page.waitForFunction(() => JSON.parse(localStorage['starcraft-mobile.launcher']).nextMission === 'terran/terran02');
  assert.equal((await progress()).save, undefined);
  if (safari) {
    // Simulate leaving at the results, before the next game has ever been saved.
    await page.goto(base.href);
    await first.waitFor();
    assert.equal((await progress()).nextMission, 'terran/terran02');
    await tap(420,96);
    await key('Enter', 1500);
  } else {
    await key('Enter', 4500);
    await key('Enter', 1500);
  }
  await start();
  await page.waitForFunction(() => JSON.parse(localStorage['starcraft-mobile.launcher']).save?.id === 'terran/terran02');
  assert.equal(await page.locator('.group-key.occupied').count(), 0);
  assert.deepEqual(errors, []);
  await page.close();
  console.log('PASS', safari ? 'WebKit' : 'Chromium', 'selection, groups, rotation, resume, victory and next autosave');
}

// The 13 Pro Max drawable crosses the engine's integer-scale threshold. Keep
// the HUD proportions and type size consistent with a lower-density screen.
async function checkPhoneHud(browser) {
  const page = await browser.newPage({viewport: {width:428, height:926},
    screen: {width:428, height:926}, isMobile:true, hasTouch:true, deviceScaleFactor:3});
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'standalone', {value:true});
    Object.defineProperty(navigator, 'platform', {value:'iPhone'});
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent = '@media (orientation: portrait) { #safe-area { padding:47px 0 34px !important } } ' +
        '@media (orientation: landscape) { #safe-area { padding:0 47px 21px !important } }';
      document.head.append(style);
    });
  });
  await page.goto(new URL('?mission=terran/terran01', base).href);
  await page.locator('.game-menu-label[data-button]:visible').first().waitFor({timeout:45000});
  await page.keyboard.press('Enter');
  await page.waitForSelector('.game-groups:visible');
  for (const [width,height] of [[428,926],[926,428],[390,844],[320,568]]) {
    await page.setViewportSize({width,height});
    await page.waitForFunction(([w,h]) => {
      const canvas = document.querySelector('#canvas');
      return canvas.width === 3*w && canvas.height === 3*h;
    }, [width,height]);
    await page.waitForTimeout(650);
    const metrics = await page.evaluate(() => {
      const resources = [...document.querySelectorAll('[data-kind^="hud resource"]:not([hidden])')];
      const menu = document.querySelector('[data-kind="hud menu"]').getBoundingClientRect();
      const grid = document.querySelector('.game-groups').getBoundingClientRect();
      return {
        sizes:resources.map(n => parseFloat(getComputedStyle(n).fontSize)),
        overflow:resources.some(n => n.scrollWidth > n.clientWidth + 1),
        width:grid.width, height:grid.height,
        offset:menu.x + menu.width/2 - grid.x - grid.width/2,
      };
    });
    assert.equal(metrics.sizes.length, 3);
    assert.equal(new Set(metrics.sizes).size, 1);
    assert.ok(metrics.sizes[0] >= 15);
    assert.equal(metrics.overflow, false);
    if (height > width) {
      assert.ok(Math.abs(metrics.offset) < 2);
      assert.ok(Math.abs(metrics.width / width - 0.31) < 0.01);
      assert.ok(Math.abs(metrics.width - metrics.height) < 1);
    }
  }
  await page.close();
  console.log('PASS', safari ? 'WebKit' : 'Chromium', 'high density HUD at 3x');
}

(async () => {
  const browser = safari ? await webkit.launch() :
    await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
  try {
    await checkPhoneHud(browser);
    await test(browser);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
