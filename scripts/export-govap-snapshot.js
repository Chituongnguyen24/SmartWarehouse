const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const dataDir = path.join(__dirname, 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

// 1. Export sfwms_warehouse (warehouses, zones, shelves, storage_slots)
const whSqlPath = path.join(dataDir, 'sync_warehouse.sql');
console.log('>> Exporting sfwms_warehouse...');
execSync(
  `docker exec sfwms-postgres pg_dump -U postgres --clean --if-exists --no-owner --no-privileges sfwms_warehouse > "${whSqlPath}"`,
  { stdio: 'inherit', shell: true }
);

// 2. Export sfwms_auth.users with safe idempotent UPSERT + sync WH-006 list
console.log('>> Exporting sfwms_auth.users...');
const usersJson = execSync(
  'docker exec sfwms-postgres psql -U postgres -d sfwms_auth -t -A -c "SELECT json_agg(u) FROM users u;"',
  { encoding: 'utf8' }
).trim();

const users = JSON.parse(usersJson);
const esc = (v) => (v === null || v === undefined ? 'NULL' : `'${String(v).replace(/'/g, "''")}'`);
const cols = Object.keys(users[0]);

const lines = ['BEGIN;'];
const wh6Ids = users.filter((u) => u.warehouse_code === 'WH-006').map((u) => esc(u.id));
if (wh6Ids.length > 0) {
  lines.push(`DELETE FROM users WHERE warehouse_code = 'WH-006' AND id NOT IN (${wh6Ids.join(',')});`);
}

for (const u of users) {
  if (u.email) {
    lines.push(`DELETE FROM users WHERE email = ${esc(u.email)} AND id <> ${esc(u.id)};`);
  }
  const vals = cols.map((c) => esc(u[c]));
  const sets = cols
    .filter((c) => c !== 'id')
    .map((c) => `${c} = EXCLUDED.${c}`)
    .join(', ');
  lines.push(
    `INSERT INTO users (${cols.join(', ')}) VALUES (${vals.join(', ')}) ON CONFLICT (id) DO UPDATE SET ${sets};`
  );
}
lines.push('COMMIT;');

const usersSqlPath = path.join(dataDir, 'sync_users.sql');
fs.writeFileSync(usersSqlPath, lines.join('\n') + '\n', 'utf8');
console.log(`>> Done! Warehouse SQL: ${whSqlPath}, Users SQL (${users.length} users): ${usersSqlPath}`);
