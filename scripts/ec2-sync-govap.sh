#!/usr/bin/env bash
# ==============================================================================
# Đồng bộ Vị trí kệ (sfwms_warehouse) & Nhân viên Kho Gò Vấp (sfwms_auth.users)
# từ bản chụp local lên PostgreSQL trên EC2 mà không làm mất đơn hàng hiện có.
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

echo ">> [1/4] Đồng bộ cấu trúc Kho, Khu vực, Kệ & Ô chứa (sfwms_warehouse)..."
sudo docker exec -i "${CONTAINER_NAME}" psql -U postgres -d sfwms_warehouse < scripts/data/sync_warehouse.sql

echo ">> [2/4] Đồng bộ Nhân viên & Tài xế Kho Gò Vấp (sfwms_auth.users)..."
sudo docker exec -i "${CONTAINER_NAME}" psql -U postgres -d sfwms_auth < scripts/data/sync_users.sql

echo ">> [2b/4] Chuẩn hóa tên Kho Gò Vấp trên đơn hàng (sfwms_order.orders)..."
sudo docker exec -i "${CONTAINER_NAME}" psql -U postgres -d sfwms_order -c 'UPDATE orders SET "assignedWarehouseName" = '\''Kho Gò Vấp'\'' WHERE "assignedWarehouseCode" = '\''WH-006'\'' OR "assignedWarehouseName" ~* '\''Gò Vấp'\'';' || true

if [ -f "scripts/normalize-lot-locations.js" ]; then
    echo ">> [3/4] Chuẩn hóa vị trí kệ cho các lô tồn kho (sfwms_inventory.lots)..."
    node scripts/normalize-lot-locations.js || true
fi

if [ -f "scripts/sync-supplier-products.js" ]; then
    echo ">> [3b/4] Đồng bộ danh sách sản phẩm gắn với Nhà cung cấp (suppliers.product_ids)..."
    node scripts/sync-supplier-products.js || true
fi

echo ">> [4/4] Khởi động lại các service liên quan..."
pm2 restart user-service inventory-service outbound-service inbound-service order-service || pm2 restart all

echo ""
echo ">> ĐỒNG BỘ VỊ TRÍ KỆ & NHÂN VIÊN KHO GÒ VẤP THÀNH CÔNG!"
