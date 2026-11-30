/**
 * Seeds Customers (B2C + B2B), Online Orders, and Support Chat Sessions/Messages.
 */
const { Client } = require('pg');
const crypto = require('crypto');

const uuid = () => crypto.randomUUID();
const minsAgo = (m) => new Date(Date.now() - m * 60000);
const daysAgo = (d) => new Date(Date.now() - d * 86400000);

function dbClient(database) {
  return new Client({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 5432),
    user: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASSWORD || 'postgres',
    database,
  });
}

async function main() {
  const authDb = dbClient('sfwms_auth');
  const ordDb = dbClient('sfwms_order');
  const prodDb = dbClient('sfwms_product');
  const whDb = dbClient('sfwms_warehouse');

  await Promise.all([authDb.connect(), ordDb.connect(), prodDb.connect(), whDb.connect()]);

  try {
    const { rows: products } = await prodDb.query('SELECT id, sku, name, price FROM products LIMIT 20');
    const { rows: warehouses } = await whDb.query("SELECT id, code, name FROM warehouses WHERE code = 'WH-006' LIMIT 1");
    const wh = warehouses[0] || { id: '66666666-6666-6666-6666-666666666666', code: 'WH-006', name: 'Kho Hàng Gò Vấp (HCM Northwest)' };

    // Hash for 'password123' (same bcrypt hash used in demo users)
    const demoPassHash = '$2b$10$gqcy7Ur5xv3IpmxP7HIWZuCc1Hs/wLxu.wxgKsgKT52OdmOWzzau6';

    // 1. Seed B2B & B2C Customers
    console.log('1. Seeding B2B & B2C Customers...');
    const customerSpecs = [
      {
        name: 'Công ty TNHH Thực Phẩm Xanh Sài Gòn',
        email: 'muahang@thucphamxanhsg.vn',
        phone: '0908111222',
        company: 'Công ty TNHH Thực Phẩm Xanh Sài Gòn',
        tax: '0314567891',
        b2b: 'MONTHLY',
        credit: 150000000,
        debt: 32500000,
        disc: 8,
        addr: '128 Nguyễn Văn Lượng, P.17, Gò Vấp, TP.HCM',
        tier: 'Đối tác Kim Cương',
        pts: 4500,
      },
      {
        name: 'Hệ thống Bếp Ăn Hoa Sen',
        email: 'bepan@hoasenfood.vn',
        phone: '0909222333',
        company: 'Công ty CP Suất Ăn Công Nghiệp Hoa Sen',
        tax: '0315678902',
        b2b: 'MONTHLY',
        credit: 200000000,
        debt: 48000000,
        disc: 10,
        addr: '45 Quang Trung, P.10, Gò Vấp, TP.HCM',
        tier: 'Đối tác Vàng',
        pts: 3200,
      },
      {
        name: 'Nhà hàng Hải Sản Phố Biển',
        email: 'bep@phobienrestaurant.vn',
        phone: '0918333444',
        company: 'Hộ KD Nhà hàng Hải Sản Phố Biển',
        tax: '0316789013',
        b2b: 'MONTHLY',
        credit: 80000000,
        debt: 12000000,
        disc: 5,
        addr: '310 Phan Văn Trị, P.5, Gò Vấp, TP.HCM',
        tier: 'Đối tác Bạc',
        pts: 1850,
      },
      {
        name: 'Trường Mầm Non Ánh Dương',
        email: 'ketoan@anhduongschool.edu.vn',
        phone: '0938444555',
        company: 'Trường Mầm Non Tư Thục Ánh Dương',
        tax: '0317890124',
        b2b: 'MONTHLY',
        credit: 60000000,
        debt: 8500000,
        disc: 6,
        addr: '88 Lê Đức Thọ, P.15, Gò Vấp, TP.HCM',
        tier: 'Đối tác Bạc',
        pts: 1400,
      },
      {
        name: 'Siêu thị Mini Mart 24H',
        email: 'import@minimart24h.vn',
        phone: '0977555666',
        company: 'Công ty TNHH Bán Lẻ 24H',
        tax: '0318901235',
        b2b: 'MONTHLY',
        credit: 120000000,
        debt: 19400000,
        disc: 7,
        addr: '214 Thống Nhất, P.11, Gò Vấp, TP.HCM',
        tier: 'Đối tác Vàng',
        pts: 2700,
      },
      {
        name: 'Nguyễn Thị Lan Anh',
        email: 'lananh.nguyen@gmail.com',
        phone: '0903666777',
        company: null,
        tax: null,
        b2b: 'DAILY',
        credit: 5000000,
        debt: 0,
        disc: 0,
        addr: '19 Dương Quảng Hàm, P.5, Gò Vấp, TP.HCM',
        tier: 'Thành viên Vàng',
        pts: 820,
      },
      {
        name: 'Trần Minh Tuấn',
        email: 'tuan.tranminh@gmail.com',
        phone: '0912777888',
        company: null,
        tax: null,
        b2b: 'DAILY',
        credit: 5000000,
        debt: 0,
        disc: 0,
        addr: '72 Nguyễn Oanh, P.7, Gò Vấp, TP.HCM',
        tier: 'Thành viên Bạc',
        pts: 410,
      },
      {
        name: 'Lê Thảo Vy',
        email: 'vy.lethao@gmail.com',
        phone: '0945888999',
        company: null,
        tax: null,
        b2b: 'DAILY',
        credit: 5000000,
        debt: 0,
        disc: 0,
        addr: '105 Cây Trâm, P.9, Gò Vấp, TP.HCM',
        tier: 'Thành viên mới',
        pts: 120,
      },
    ];

    const seededCustomers = [];
    for (const c of customerSpecs) {
      const existing = await authDb.query('SELECT id, name, phone, company_name FROM users WHERE email = $1', [c.email]);
      if (existing.rows.length > 0) {
        seededCustomers.push({ ...existing.rows[0], addr: c.addr });
        continue;
      }
      const id = uuid();
      await authDb.query(
        `INSERT INTO users (id, name, email, password_hash, role, phone, warehouse_code, shift, status, tier, points, company_name, tax_code, b2b_type, credit_limit, debt_balance, discount_rate, billing_address, created_at)
         VALUES ($1,$2,$3,$4,'CUSTOMER',$5,'WH-006','HANH_CHINH','ACTIVE',$6,$7,$8,$9,$10,$11,$12,$13,$14,NOW())`,
        [id, c.name, c.email, demoPassHash, c.phone, c.tier, c.pts, c.company, c.tax, c.b2b, c.credit, c.debt, c.disc, c.addr]
      );
      seededCustomers.push({ id, name: c.name, phone: c.phone, company_name: c.company, addr: c.addr });
    }

    // 2. Seed additional B2B & B2C Orders
    console.log('2. Seeding B2B & B2C Orders...');
    const statuses = ['PENDING', 'PROCESSING', 'PICKING', 'PACKED', 'DELIVERING', 'COMPLETED'];
    for (let i = 0; i < seededCustomers.length; i++) {
      const cust = seededCustomers[i];
      const st = statuses[i % statuses.length];
      const p1 = products[i % products.length];
      const p2 = products[(i + 5) % products.length];
      const qty1 = cust.company_name ? 25 : 2;
      const qty2 = cust.company_name ? 15 : 1;
      const total = (Number(p1.price) || 40000) * qty1 + (Number(p2.price) || 50000) * qty2 + (cust.company_name ? 0 : 15000);
      const ordId = uuid();

      await ordDb.query(
        `INSERT INTO orders (id, "customerId", status, "totalAmount", "customerName", "customerPhone", "customerAddress", note, "deliveryMethod", "paymentMethod", "shippingFee", discount, "assignedWarehouseId", "assignedWarehouseCode", "assignedWarehouseName", "currentTemperature", "createdAt", "updatedAt", "isPaid", "codCollectedAmount")
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'STANDARD',$9,$10,0,$11,$12,$13,2.9,$14,$14,$15,$16)`,
        [
          ordId,
          cust.id,
          st,
          total,
          cust.name,
          cust.phone,
          cust.addr,
          cust.company_name ? 'Đơn B2B giao sáng sớm xe lạnh' : 'Giao giờ hành chính',
          cust.company_name ? 'BANK_TRANSFER' : 'COD',
          cust.company_name ? 0 : 15000,
          wh.id,
          wh.code,
          wh.name,
          daysAgo(i % 3),
          Boolean(cust.company_name) || st === 'COMPLETED',
          !cust.company_name && st === 'COMPLETED' ? total : 0,
        ]
      );

      await ordDb.query(
        `INSERT INTO order_items (id, "productId", sku, "productName", quantity, price, "orderId") VALUES ($1,$2,$3,$4,$5,$6,$7), ($8,$9,$10,$11,$12,$13,$7)`,
        [uuid(), p1.id, p1.sku, p1.name, qty1, Number(p1.price) || 40000, ordId, uuid(), p2.id, p2.sku, p2.name, qty2, Number(p2.price) || 50000]
      );
    }

    // 3. Seed Chat Sessions & Messages
    console.log('3. Seeding Support Chat Sessions & Messages...');
    const chatSpecs = [
      {
        custIdx: 0,
        status: 'WAITING_FOR_STAFF',
        unread: 2,
        summary: 'Khách B2B hỏi báo giá sỉ 100kg thịt heo CP & giao 5h sáng mai.',
        msgs: [
          { sender: 'CUSTOMER', name: 'Thực Phẩm Xanh SG', text: 'Chào shop, bên mình cần nhập gấp 100kg thịt heo CP giao lúc 5h sáng mai ở Gò Vấp.', mAgo: 18 },
          { sender: 'AI', name: 'Trợ lý AI', text: 'Dạ chào anh/chị! Hiện Kho Gò Vấp còn sẵn hàng. Để áp dụng mức chiết khấu B2B Kim Cương (8%), em xin chuyển nhân viên kinh doanh báo giá trực tiếp ạ.', mAgo: 17 },
          { sender: 'CUSTOMER', name: 'Thực Phẩm Xanh SG', text: 'Ok em, báo sớm giúp anh trong 10 phút nhé để anh chốt lịch bếp.', mAgo: 5 },
        ],
      },
      {
        custIdx: 5,
        status: 'WAITING_FOR_STAFF',
        unread: 1,
        summary: 'Khách hỏi đổi địa chỉ nhận hàng đơn vừa đặt tại Quang Trung.',
        msgs: [
          { sender: 'CUSTOMER', name: 'Nguyễn Thị Lan Anh', text: 'Shop ơi, đơn hàng rau củ mình vừa đặt cho mình đổi địa chỉ sang 19 Dương Quảng Hàm được không?', mAgo: 8 },
        ],
      },
      {
        custIdx: 2,
        status: 'WAITING_FOR_STAFF',
        unread: 1,
        summary: 'Nhà hàng hỏi xuất hóa đơn VAT cho đơn thủy sản hôm nay.',
        msgs: [
          { sender: 'CUSTOMER', name: 'Nhà hàng Hải Sản Phố Biển', text: 'Bên mình cần xuất hóa đơn đỏ VAT cho đơn cá hồi Na Uy vừa đặt, gửi qua email ketoan giúp mình nhé.', mAgo: 12 },
        ],
      },
      {
        custIdx: 6,
        status: 'AI_ACTIVE',
        unread: 0,
        summary: 'AI đã tư vấn thành công combo sữa thanh trùng Đà Lạt Milk.',
        msgs: [
          { sender: 'CUSTOMER', name: 'Trần Minh Tuấn', text: 'Sữa tươi Đà Lạt Milk hạn sử dụng còn bao lâu vậy shop?', mAgo: 45 },
          { sender: 'AI', name: 'Trợ lý AI', text: 'Dạ sữa thanh trùng Đà Lạt Milk lô mới tại Kho Mát Gò Vấp (2.6°C) có hạn sử dụng đến 12 ngày nữa ạ. Anh có muốn đặt kèm mã FREESHIP15 không ạ?', mAgo: 44 },
        ],
      },
      {
        custIdx: 1,
        status: 'STAFF_CONNECTED',
        unread: 0,
        summary: 'Nhân viên Sales đang xử lý hợp đồng cung ứng tháng 12.',
        msgs: [
          { sender: 'CUSTOMER', name: 'Hệ thống Bếp Ăn Hoa Sen', text: 'Gửi giúp chị bảng công nợ tháng 11 nhé em.', mAgo: 90 },
          { sender: 'STAFF', name: 'Nguyễn Hoàng Nam', text: 'Dạ chị kiểm tra email, em vừa gửi đối chiếu công nợ tháng 11 kèm chiết khấu 10% rồi ạ.', mAgo: 75 },
        ],
      },
    ];

    for (const cs of chatSpecs) {
      const cust = seededCustomers[cs.custIdx % seededCustomers.length];
      const exists = await ordDb.query('SELECT id FROM chat_sessions WHERE customer_id = $1', [cust.id]);
      if (exists.rows.length > 0) continue;

      const sessId = uuid();
      const lastMsg = cs.msgs[cs.msgs.length - 1];
      await ordDb.query(
        `INSERT INTO chat_sessions (id, customer_id, customer_name, customer_phone, status, ai_summary, unread_count, last_message, last_message_at, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,NOW(),NOW())`,
        [sessId, cust.id, cust.name, cust.phone, cs.status, cs.summary, cs.unread, lastMsg.text, minsAgo(lastMsg.mAgo)]
      );

      for (const m of cs.msgs) {
        await ordDb.query(
          `INSERT INTO chat_messages (id, session_id, sender, sender_name, text, created_at)
           VALUES ($1,$2,$3,$4,$5,$6)`,
          [uuid(), sessId, m.sender, m.name, m.text, minsAgo(m.mAgo)]
        );
      }
    }

    console.log('✅ Seeded customers, orders, and chat sessions successfully!');
  } finally {
    await Promise.all([authDb.end(), ordDb.end(), prodDb.end(), whDb.end()]);
  }
}

main().catch((err) => {
  console.error('❌ Seed error:', err);
  process.exit(1);
});
