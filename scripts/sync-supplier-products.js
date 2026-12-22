const { execSync } = require('child_process');

function detectContainer() {
  if (process.env.PG_CONTAINER) return process.env.PG_CONTAINER;
  const running = execSync('docker ps --format "{{.Names}}"', { encoding: 'utf8' })
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (running.includes('sfwms-postgres-ec2')) return 'sfwms-postgres-ec2';
  if (running.includes('sfwms-postgres')) return 'sfwms-postgres';
  throw new Error('Không tìm thấy container PostgreSQL (sfwms-postgres hoặc sfwms-postgres-ec2).');
}

function psql(container, db, sql) {
  return execSync(
    `docker exec -i ${container} psql -U postgres -d ${db} -t -A`,
    { input: sql, encoding: 'utf8' }
  ).trim();
}

const container = detectContainer();
console.log(`>> Using PostgreSQL container: ${container}`);

// 1. Ensure column product_ids exists
psql(
  container,
  'sfwms_inventory',
  `ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS product_ids jsonb DEFAULT '[]'::jsonb;`
);

// 2. Load suppliers + lot product links + products catalog
const suppliersJson = psql(
  container,
  'sfwms_inventory',
  `SELECT COALESCE(json_agg(s), '[]'::json) FROM (SELECT id, code, name, short_name, category, product_ids FROM suppliers) s;`
);
const lotLinksJson = psql(
  container,
  'sfwms_inventory',
  `SELECT COALESCE(json_agg(r), '[]'::json) FROM (SELECT DISTINCT supplier_id, product_id FROM lots WHERE supplier_id IS NOT NULL) r;`
);
const productsJson = psql(
  container,
  'sfwms_product',
  `SELECT COALESCE(json_agg(p), '[]'::json) FROM (SELECT id, sku, name, category, origin, storage_type FROM products) p;`
);

const suppliers = JSON.parse(suppliersJson || '[]');
const lotLinks = JSON.parse(lotLinksJson || '[]');
const products = JSON.parse(productsJson || '[]');

const lotMap = new Map();
for (const row of lotLinks) {
  if (!lotMap.has(row.supplier_id)) lotMap.set(row.supplier_id, new Set());
  lotMap.get(row.supplier_id).add(String(row.product_id));
}

const CATEGORY_HINTS = {
  RAU_CU_QUA: /rau|củ|quả|trái cây|nông sản|organic|đà lạt/i,
  THIT_CA_TUOI: /thịt|cá|hải sản|tôm|mực|vissan|san hà|c\.p|cp|heo|bò|gà/i,
  DO_DONG_LANH: /đông lạnh|frozen|cầu tre|cj|chả giò|há cảo|bánh cuốn|viên/i,
  SUA_BO_TRUNG: /sữa|trứng|bơ|phô mai|vinamilk|dalat milk|th true|nutifood|yến/i,
  KHO_GIA_VI: /mì|gia vị|nước mắm|tương|masan|acecook|chinsu|hảo hảo|gạo|khô/i,
  DONG_GOI_BAO_BI: /khăn|nồi|chảo|gối|gia dụng|bao bì|hộp|túi/i,
};

const BRAND_HINTS = [
  { supRe: /vinamilk/i, prodRe: /vinamilk/i },
  { supRe: /dalat milk|th group/i, prodRe: /dalat milk|th true|đà lạt/i },
  { supRe: /vissan/i, prodRe: /vissan/i },
  { supRe: /masan/i, prodRe: /masan|chinsu|nam ngư|omachi|kokomi/i },
  { supRe: /c\.p\.|chăn nuôi c\.p/i, prodRe: /c\.p|cp|trứng|thịt/i },
  { supRe: /acecook/i, prodRe: /acecook|hảo hảo|phở|miến/i },
  { supRe: /san hà/i, prodRe: /san hà|gà|vịt/i },
  { supRe: /cầu tre|cj/i, prodRe: /cầu tre|cj|chả giò|há cảo|kim chi/i },
  { supRe: /dalat organic|đà lạt/i, prodRe: /đà lạt|rau|cải|cà chua|xà lách|dâu|dưa/i },
];

const esc = (v) => `'${String(v).replace(/'/g, "''")}'`;
const updates = ['BEGIN;'];

for (const sup of suppliers) {
  const merged = new Set(Array.isArray(sup.product_ids) ? sup.product_ids.map(String) : []);
  const fromLots = lotMap.get(sup.id);
  if (fromLots) {
    for (const pid of fromLots) merged.add(pid);
  }

  // Match products by brand/origin and category if supplier has < 3 linked products
  if (merged.size < 3) {
    for (const hint of BRAND_HINTS) {
      if (hint.supRe.test(sup.name || '')) {
        for (const p of products) {
          const text = `${p.name || ''} ${p.origin || ''} ${p.category || ''}`;
          if (hint.prodRe.test(text)) merged.add(String(p.id));
        }
      }
    }
    const catRe = CATEGORY_HINTS[sup.category];
    if (catRe && merged.size < 3) {
      for (const p of products) {
        const text = `${p.name || ''} ${p.category || ''}`;
        if (catRe.test(text)) {
          merged.add(String(p.id));
          if (merged.size >= 15) break;
        }
      }
    }
  }

  const arr = Array.from(merged).filter(Boolean);
  updates.push(
    `UPDATE suppliers SET product_ids = ${esc(JSON.stringify(arr))}::jsonb WHERE id = ${esc(sup.id)};`
  );
  console.log(`  - ${sup.name}: ${arr.length} sản phẩm`);
}

updates.push('COMMIT;');
psql(container, 'sfwms_inventory', updates.join('\n'));
console.log(`>> Đã đồng bộ product_ids cho ${suppliers.length} nhà cung cấp!`);
