// Requires local backend (:5000), website (:3000), dashboard (:3001), and Edge.
const { chromium, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const output = path.join(process.cwd(), '.qa');
  fs.mkdirSync(output, { recursive: true });
  const failures = [], checks = [], errors = [];
  const customer = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const admin = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await customer.newPage(), dash = await admin.newPage();
  for (const p of [page, dash]) {
    p.on('pageerror', error => errors.push({ url: p.url(), message: error.message }));
    p.on('response', res => { if (res.status() >= 500 && /localhost/.test(res.url())) errors.push({ url: res.url(), status: res.status() }); });
  }
  async function check(name, action) {
    try { await action(); checks.push(name); console.log(`PASS ${name}`); }
    catch (error) { failures.push({ name, error: error.message }); console.log(`FAIL ${name}: ${error.message}`); }
  }
  async function visit(p, url) {
    const response = await p.goto(url, { waitUntil: 'load', timeout: 60000 });
    expect(response.status()).toBe(200);
    await expect(p.locator('body')).not.toContainText('Application error:');
    await expect(p.locator('body')).not.toContainText('This page could not be found');
  }
  try {
    await check('customer login', async () => {
      await visit(page, 'http://localhost:3000/login');
      await page.locator('#email').fill('test@gmail.com');
      await page.locator('#password').fill('Abc@1234');
      await page.locator('button[type=submit]').click();
      await expect(page).toHaveURL(/\/dashboard$/, { timeout: 20000 });
      await expect(page.locator('body')).toContainText('Sample Groom');
    });
    await check('admin login', async () => {
      await visit(dash, 'http://localhost:3001/login');
      await dash.locator('input[type=email]').fill('admin@example.com');
      await dash.locator('input[type=password]').fill('Admin@12345');
      await dash.locator('button[type=submit]').click();
      await expect(dash).toHaveURL('http://localhost:3001/', { timeout: 20000 });
    });
    await check('customer login also opens all four studio sessions', async () => {
      for (const plan of ['free','basic','standard','premium']) {
        const response=await customer.request.get('http://localhost:3000/api/'+plan+'/session');
        expect((await response.json()).data.user.email).toBe('test@gmail.com');
      }
    });
    const websiteRoutes = ['/', '/about', '/templates', '/packages', '/contact', '/privacy', '/terms', '/free-invitation', '/free-invitation/dashboard', '/basic-invitation', '/basic-invitation/dashboard', '/standard-invitation', '/standard-invitation/dashboard', '/standard-invitation/preview', '/standard-invitation/saffron', '/standard-invitation/moonlit', '/standard-invitation/solstice', '/premium-invitation', '/premium-invitation/dashboard', '/premium-invitation/preview', '/premium-invitation/aureline', '/premium-invitation/evermore', '/premium-invitation/walawwa', '/dashboard', '/dashboard/settings', '/dashboard/guests', '/dashboard/invitations/3', '/dashboard/invitations/3/edit', '/dashboard/invitations/3/preview', '/dashboard/invitations/3/guests', '/invite/sample-groom-1796272500409-sample-bride'];
    for (const route of websiteRoutes) await check(`website ${route}`, () => visit(page, `http://localhost:3000${route}`));
    for (const route of ['/', '/customers', '/customers/1', '/submissions', '/submissions/3', '/messages', '/templates', '/users', '/profile', '/studios']) await check(`dashboard ${route}`, () => visit(dash, `http://localhost:3001${route}`));
    const samples=JSON.parse(fs.readFileSync(path.join(output,'shared-mysql-results.json'),'utf8')).samples;
    for(const sample of samples) {
      await check('admin studio '+sample.plan,async()=>{
        await visit(dash,'http://localhost:3001/studios/'+sample.plan+'/'+sample.id);
        await expect(dash.getByRole('heading',{name:'Sample '+sample.plan+' Bride & Sample Groom'})).toBeVisible();
        await expect(dash.getByText('Guest replies', {exact:false})).toBeVisible();
      });
      if(sample.plan!=='premium')await check('published studio '+sample.plan,()=>visit(page,sample.url));
    }
    await check('admin studio edits appear in customer studio',async()=>{
      const sample=samples.find(s=>s.plan==='basic');
      await visit(dash,'http://localhost:3001/studios/basic/'+sample.id);
      await dash.getByLabel('Venue name',{exact:true}).fill('Browser Admin Sample Hall');
      await dash.getByRole('button',{name:'Save draft details'}).click();
      await expect(dash.getByText('Invitation updated.',{exact:true})).toBeVisible();
      await visit(page,'http://localhost:3000/basic-invitation');
      await expect(page.getByLabel('Venue name',{exact:false}).first()).toHaveValue('Browser Admin Sample Hall');
    });
    await check('customer completes the invitation wizard and admin sees submission',async()=>{
      await visit(page,'http://localhost:3000/login?template=tpl_classic');
      await page.locator('#email').fill('test@gmail.com');await page.locator('#password').fill('Abc@1234');
      await page.locator('button[type=submit]').click();await expect(page).toHaveURL(/\/dashboard\/invitations\/\d+\/edit/);
      const id=page.url().match(/invitations\/(\d+)/)[1];
      await page.getByPlaceholder('e.g. Kaveen Perera').fill('Browser Wizard Groom');
      await page.getByPlaceholder('e.g. Ishara Silva').fill('Browser Wizard Bride');
      await page.getByRole('button',{name:/^Next/}).click();
      await page.locator('input[type=date]').first().fill('2099-12-20');
      await page.locator('input[type=time]').fill('16:30');
      await page.locator('input[type=date]').nth(1).fill('2099-12-01');
      await page.getByPlaceholder('e.g. Shangri-La Hotel').fill('Browser Wizard Hall');
      await page.getByRole('button',{name:/^Next/}).click();
      await page.locator('textarea').fill('Sample invitation created through every wizard step.');
      await page.getByRole('button',{name:/^Next/}).click();
      await page.getByRole('button',{name:/^Next/}).click();
      await page.getByRole('button',{name:'Submit Invitation',exact:true}).click();
      await expect(page.getByRole('heading',{name:'Submitted!',exact:true})).toBeVisible();
      await visit(dash,'http://localhost:3001/submissions/'+id);
      await expect(dash.locator('body')).toContainText('Browser Wizard Groom');
    });
    const subject = `Browser sample ${Date.now()}`;
    await check('contact form saves a message', async () => {
      await visit(page, 'http://localhost:3000/contact');
      const inputs = page.locator('form input');
      await inputs.nth(0).fill('Browser Sample Customer');
      await inputs.nth(1).fill('browser-sample@example.com');
      await inputs.nth(2).fill('0771234567');
      await inputs.nth(3).fill(subject);
      await page.locator('textarea').fill('Sample message created by the full project browser test.');
      const responsePromise = page.waitForResponse(res => res.url().endsWith('/api/v1/public/contact') && res.request().method() === 'POST');
      await page.getByRole('button', { name: 'Send Message' }).click();
      const response = await responsePromise;
      expect(response.status(), await response.text()).toBe(201);
      await expect(page.getByText('Message Sent!', { exact: true })).toBeVisible({ timeout: 15000 });
    });
    await check('website message appears in admin dashboard', async () => {
      await visit(dash, 'http://localhost:3001/messages');
      await expect(dash.getByText(subject, { exact: true })).toBeVisible();
      await dash.screenshot({ path: path.join(output, 'dashboard-messages.png'), fullPage: true });
    });
    await check('contact error keeps form available for retry', async () => {
      await visit(page, 'http://localhost:3000/contact');
      await page.route('**/api/v1/public/contact', route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, message: 'Sample temporary failure', code: 'TEST_UNAVAILABLE' }) }));
      const inputs = page.locator('form input');
      await inputs.nth(0).fill('Retry Sample');
      await inputs.nth(1).fill('retry@example.com');
      await page.locator('textarea').fill('Test a retry without writing another message.');
      await page.getByRole('button', { name: 'Send Message' }).click();
      await expect(page.getByText('Sample temporary failure')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Send Message' })).toBeEnabled();
      await page.unroute('**/api/v1/public/contact');
    });
    await check('mobile customer dashboard', async () => {
      await page.setViewportSize({ width: 390, height: 844 });
      await visit(page, 'http://localhost:3000/dashboard');
      await page.screenshot({ path: path.join(output, 'customer-mobile.png'), fullPage: true });
    });
    await check('mobile admin dashboard', async () => {
      await dash.setViewportSize({ width: 390, height: 844 });
      await visit(dash, 'http://localhost:3001/');
      await dash.screenshot({ path: path.join(output, 'admin-mobile.png'), fullPage: true });
    });
  } finally {
    // The intentionally simulated contact failure is not a real server error.
    const runtimeErrors = errors.filter(e => !(e.status === 503 && e.url.endsWith('/public/contact')));
    fs.writeFileSync(path.join(output, 'browser-results.json'), JSON.stringify({ checks, failures, runtimeErrors }, null, 2));
    console.log(JSON.stringify({ passed: checks.length, failures, runtimeErrors }, null, 2));
    await browser.close();
    if (failures.length || runtimeErrors.length) process.exitCode = 1;
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
