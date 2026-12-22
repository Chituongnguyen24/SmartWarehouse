#!/usr/bin/env bash
# ==============================================================================
# Xóa toàn bộ đơn hàng (E-Commerce, Xuất kho, Nhập kho, COD, Giữ tồn)
# có thời gian tạo TRƯỚC ngày hôm nay (theo múi giờ Việt Nam Asia/Ho_Chi_Minh).
# Có thể truyền ngày cụ thể làm mốc: bash scripts/ec2-clean-old-orders.sh 2026-12-22
# ==============================================================================

set -e

CONTAINER_NAME="${PG_CONTAINER:-sfwms-postgres-ec2}"

if ! sudo docker ps --format '{{.Names}}' | grep -q "^${CONTAINER_NAME}$"; then
    if sudo docker ps --format '{{.Names}}' | grep -q "^sfwms-postgres$"; then
        CONTAINER_NAME="sfwms-postgres"
    else
        echo "[!] Không tìm thấy container PostgreSQL (${CONTAINER_NAME} hoặc sfwms-postgres)."
        exit 1
    fi
fi

TARGET_DATE="${1:-}"
if [ -n "$TARGET_DATE" ]; then
    CUTOFF_EXPR="(('${TARGET_DATE} 00:00:00+07')::timestamptz AT TIME ZONE 'UTC')"
else
    CUTOFF_EXPR="(((NOW() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh') AT TIME ZONE 'UTC')"
fi

echo ">> Mốc xóa (UTC tương ứng 00:00:00 giờ VN): ${TARGET_DATE:-Hôm nay}"

echo ">> [1/4] Dọn đơn E-Commerce & COD cũ trong sfwms_order..."
sudo docker exec -i "${CONTAINER_NAME}" psql -U postgres -d sfwms_order <<EOF
BEGIN;
DELETE FROM order_items
WHERE "orderId" IN (SELECT id FROM orders WHERE "createdAt" < ${CUTOFF_EXPR});
DELETE FROM orders WHERE "createdAt" < ${CUTOFF_EXPR};
DELETE FROM cod_settlements WHERE "createdAt" < ${CUTOFF_EXPR};
COMMIT;
EOF

echo ">> [2/4] Dọn phiếu xuất kho cũ trong sfwms_outbound..."
sudo docker exec -i "${CONTAINER_NAME}" psql -U postgres -d sfwms_outbound <<EOF
BEGIN;
DELETE FROM outbound_order_items
WHERE outbound_order_id IN (SELECT id FROM outbound_orders WHERE created_at < ${CUTOFF_EXPR});
DELETE FROM outbound_orders WHERE created_at < ${CUTOFF_EXPR};
DELETE FROM outbox_events WHERE created_at < ${CUTOFF_EXPR};
COMMIT;
EOF

echo ">> [3/4] Dọn phiếu nhập kho cũ trong sfwms_inbound..."
sudo docker exec -i "${CONTAINER_NAME}" psql -U postgres -d sfwms_inbound <<EOF
BEGIN;
DELETE FROM quality_checks
WHERE inbound_order_id IN (SELECT id::text FROM inbound_orders WHERE created_at < ${CUTOFF_EXPR});
DELETE FROM inbound_order_items
WHERE inbound_order_id IN (SELECT id FROM inbound_orders WHERE created_at < ${CUTOFF_EXPR});
DELETE FROM inbound_orders WHERE created_at < ${CUTOFF_EXPR};
COMMIT;
EOF

echo ">> [4/4] Dọn giữ tồn cũ & tính lại reserved_qty thực tế trong sfwms_inventory..."
sudo docker exec -i "${CONTAINER_NAME}" psql -U postgres -d sfwms_inventory <<EOF
BEGIN;
DELETE FROM stock_reservations WHERE "updatedAt" < ${CUTOFF_EXPR};
UPDATE lots SET reserved_qty = 0;
UPDATE lots l
SET reserved_qty = agg.qty
FROM (
    SELECT
        (elem->>'lotId')::uuid AS lot_id,
        SUM((elem->>'quantity')::numeric) AS qty
    FROM stock_reservations sr,
         jsonb_array_elements(sr.allocations) AS elem
    WHERE sr.state = 'HELD'
      AND (elem->>'lotId') IS NOT NULL
    GROUP BY (elem->>'lotId')::uuid
) agg
WHERE l.id = agg.lot_id;
COMMIT;
EOF

echo ">> Khởi động lại các service liên quan..."
pm2 restart order-service outbound-service inbound-service inventory-service report-service || pm2 restart all

echo ""
echo ">> HOÀN TẤT! Đã xóa toàn bộ đơn hàng trước ngày ${TARGET_DATE:-hôm nay} trên DB deploy."
