// The UI is shipped as a pre-built single-file bundle (EvDone-standalone.html).
// "build" copies it to dist/index.html, which the Express server serves.
const fs = require('fs'), path = require('path');
const dist = path.join(__dirname, 'dist');
fs.mkdirSync(dist, { recursive: true });
fs.copyFileSync(path.join(__dirname, 'EvDone-standalone.html'), path.join(dist, 'index.html'));
console.log('Frontend ready: frontend/dist/index.html');
