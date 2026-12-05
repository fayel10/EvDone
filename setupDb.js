// Creates the database (if allowed), runs schema.sql and seed.sql. DROPS existing tables.
// Usage: npm run db:setup            (with sample data)
//        npm run db:setup -- --no-seed
const fs = require('fs'), path = require('path');
const { config, DB_NAME, mysql } = require('./db');

(async () => {
  const noSeed = process.argv.includes('--no-seed');
  let conn;
  try {
    conn = await mysql.createConnection(config({ multipleStatements: true }));
    try { await conn.query(`CREATE DATABASE IF NOT EXISTS \`${DB_NAME}\``); }
    catch (e) { console.warn('Could not create database (continuing, it may already exist):', e.message); }
    await conn.query(`USE \`${DB_NAME}\``);
    const dir = path.join(__dirname, '..', '..', 'database');
    await conn.query(fs.readFileSync(path.join(dir, 'schema.sql'), 'utf8'));
    console.log('Tables created.');
    if (!noSeed) { await conn.query(fs.readFileSync(path.join(dir, 'seed.sql'), 'utf8')); console.log('Sample data loaded.'); }
    console.log(`Database "${DB_NAME}" is ready.`);
    await conn.end();
  } catch (e) {
    console.error('Database setup failed:', e.message);
    if (conn) await conn.end().catch(() => {});
    process.exit(1);
  }
})();
