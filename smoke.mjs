// Optional browser check. Needs playwright-core and CHROME=/path/to/chrome. Server must be running.
import { chromium } from 'playwright-core';
const b = await chromium.launch({ executablePath: process.env.CHROME });
const p = await b.newPage();
await p.goto('http://localhost:5000/#/events');
await p.waitForSelector('text=Annual Tech Summit');
console.log('Smoke test passed: events page lists events.');
await b.close();
