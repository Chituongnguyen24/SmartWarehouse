// Local WMS demo only. Run from the repository root after starting services.
const fs = require('node:fs');
const assert = require('node:assert/strict');
require('reflect-metadata');
require('ts-node').register({transpileOnly:true,skipProject:true,compilerOptions:{
  module:'commonjs',target:'es2021',experimentalDecorators:true,emitDecoratorMetadata:true,
}});
const {DataSource} = require('typeorm');
const Redis = require('ioredis');
const load = (service,file)=>require('../backend/services/'+service+'-service/src/'+file);
const {InboundOrder}=load('inbound','inbound-order/inbound-order.entity');
const {InboundOrderItem}=load('inbound','inbound-order/inbound-order-item.entity');
const {receiptPayload}=load('inbound','inbound-order/receiving');
const {OutboundOrder}=load('outbound','outbound-order/outbound-order.entity');
const {OutboundOrderItem}=load('outbound','outbound-order/outbound-order-item.entity');
const {InventoryService}=load('inventory','inventory/inventory.service');
const {InventoryOutboxService}=load('inventory','outbox/outbox.service');
const {InventoryOutboxEvent}=load('inventory','outbox/outbox.entity');
const {ProductService}=load('inventory','product/product.service');
const {Lot}=load('inventory','inventory/entities/lot.entity');
const {StockMovement}=load('inventory','inventory/entities/stock-movement.entity');
const {PostedReceipt}=load('inventory','inventory/entities/posted-receipt.entity');
const {Supplier}=load('inventory','inventory/entities/supplier.entity');
const wh='WH-006', actor='Nhân viên kho Gò Vấp', tag='GV26';
const batches=[
  ['MILK-YOGURT-01','Vinamilk',4,7,4],
  ['MILK-YOGURT-01','Vinamilk',100,24,5],
  ['FRUIT-ORANGE-01','Trái cây Hoàng Gia',85,12,8],
  ['DRINK-TEA-01','Suntory PepsiCo',144,190,22],
  ['DRY-RICE-01','Gạo Cỏ May',80,160,23],
  ['SEAFOOD-SHRIMP-01','Hải sản Hùng Vương',90,100,-18],
  ['SEAFOOD-SQUID-01','Hải sản Hùng Vương',96,115,-18],
];
const dbs=[];
async function connect(service, entities) {
  const db=await new DataSource({type:'postgres',host:'127.0.0.1',port:5432,
    username:process.env.PGUSER||'postgres',database:'sfwms_'+service,entities,
    password:process.env.PGPASSWORD||fs.readFileSync('docker-compose.yml','utf8').match(/POSTGRES_PASSWORD:\s*(\S+)/)?.[1],
    synchronize:false,installExtensions:false}).initialize();
  dbs.push(db);
  return db;
}
const dateAfter=n=>new Date(Date.now()+n*86400000+7*3600000).toISOString().slice(0,10);
async function get(url) {
  const response=await fetch('http://127.0.0.1:'+url);
  assert(response.ok,url+' '+response.status);
  return response.json();
}
const surnames=['Nguyễn','Trần','Lê','Phạm','Võ','Đặng','Bùi','Huỳnh','Phan','Đỗ','Hoàng'];
const names=['Hải Yến','Minh Khang','Thùy Dương','Khánh Linh','Hoài An','Anh Tú','Quang Huy','Thảo Vy','Đức Minh','Thanh Trúc','Tuấn Anh','Nhật Nam','Mai Chi','Hồng Nhung','Phương Thảo','Gia Bảo','Thanh Tâm','Ngọc Hà','Minh Châu','Tấn Phát'];
const streets=['Quang Trung','Lê Đức Thọ','Nguyễn Oanh','Phan Văn Trị','Thống Nhất','Lê Văn Thọ','Phạm Văn Chiêu','Nguyễn Văn Lượng','Dương Quảng Hàm','Lý Thường Kiệt'];
// Reproducible fictional recipients. Non-dialable test phone numbers.
let seed=61219;
const random=n=>Math.floor((seed=seed*16807%2147483647)/2147483647*n);
const recipients=Array.from({length:54},(_,i)=>({
  name:surnames[random(surnames.length)]+' '+names[random(names.length)],
  phone:'000062'+String(i+1).padStart(4,'0'),
  address:(12+random(270))+' '+streets[i%streets.length]+', Gò Vấp, TP.HCM',
}));
const baskets=[[1,2],[3,4],[5,6],[2,3],[1,3,4],[4,5],[1,2,3],[3,6],[2,4],[1,5]];
let redis;
async function main() {
  assert(process.env.NODE_ENV!=='production' && process.argv.includes('--local-demo'),'Use --local-demo on a development machine only');
  for(const key of ['INBOUND_SERVICE_URL','WAREHOUSE_SERVICE_URL','PRODUCT_SERVICE_URL'])
    assert(!process.env[key] || ['localhost','127.0.0.1'].includes(new URL(process.env[key]).hostname));
  const incoming=(await connect('inbound',[InboundOrder,InboundOrderItem])).getRepository(InboundOrder);
  const outgoing=await connect('outbound',[OutboundOrder,OutboundOrderItem]);
  const stock=await connect('inventory',[Lot,StockMovement,PostedReceipt,Supplier,InventoryOutboxEvent]);
  const products=new ProductService();
  redis=new Redis({host:'127.0.0.1',maxRetriesPerRequest:1});
  await redis.ping();
  const inventory=Object.assign(Object.create(InventoryService.prototype),{
    lotRepository:stock.getRepository(Lot), productService:products, redisClient:redis,
    outboxService:Object.create(InventoryOutboxService.prototype),
  });
  const warehouse=await get('3005/warehouses/code/'+wh);
  const slots=await inventory.receivingSlots(wh);
  const plan=[];
  for(const [sku,vendor,qty,days,temp] of batches) {
    const p=await products.findOneBySku(sku);
    assert(p?.sku===sku && p.price>0 && temp>=p.minTemp && temp<=p.maxTemp && days>=p.minShelfLifeDays,sku);
    const supplier=await stock.getRepository(Supplier).findOneByOrFail({name:vendor,status:'ACTIVE'});
    const orderCode='INB-'+tag+'-'+String(plan.length+1).padStart(2,'0');
    const existing=await incoming.findOneBy({orderCode});
    const pos=slots.findIndex(s=>s.zone===p.storageType && s.availableKg>=qty);
    if(!existing)assert(pos>=0,'No free slot for '+sku);
    const slot=existing?.items[0].assignedSlotId||slots.splice(pos,1)[0].code;
    plan.push({p,supplier,qty,days,temp,orderCode,existing,slot});
  }
  for(const [index,row] of plan.entries()) {
    const {p,supplier,qty,days,temp,orderCode,existing,slot}=row;
    const unitPrice=Math.round(p.price*0.8/100)*100;
    const event=action=>({at:new Date().toISOString(),actor,actorId:tag,role:'DEMO',action,detail:slot});
    const receipt=existing||await incoming.save(incoming.create({
      orderCode,warehouseCode:wh,warehouseId:warehouse.id,transactionType:'NHAP_MUA_NCC',
      supplierId:supplier.id,supplierName:supplier.name,invoiceNumber:'HD-'+orderCode,invoiceDate:dateAfter(0),
      requestedBy:actor,checkedBy:actor,countedBy:actor,delivererName:recipients[index].name,
      notes:'Dữ liệu mô phỏng • '+tag,arrivedAt:new Date(),status:'POSTING',totalItems:1,
      totalAmount:qty*unitPrice,acceptedAmount:qty*unitPrice,totalQuantity:qty,qualityCheckPassed:true,
      packageCondition:'PACKED_OK',measuredTemperature:temp,history:[event('Nhận hàng và QC')],
      items:[{sku:p.sku,productName:p.name,unit:p.unit,unitPrice,expectedQuantity:qty,receivedQuantity:qty,
        acceptedQuantity:qty,expiryDate:new Date(dateAfter(days)),status:'QC_PASSED',storageType:p.storageType,
        minTemp:p.minTemp,maxTemp:p.maxTemp,minShelfLifeDays:p.minShelfLifeDays,measuredTemperature:temp,
        batchNumber:'NSX-'+tag+'-'+(index+1),assignedZone:p.storageType,assignedSlotId:slot,scannedSlot:slot,
        packageCondition:'PACKED_OK'}],
    }));
    assert(receipt.requestedBy===actor && receipt.items[0].sku===p.sku && receipt.warehouseCode===wh);
    if(receipt.status==='POSTING'){
      const posted=await inventory.postReceipt(receiptPayload(receipt),actor);
      Object.assign(receipt.items[0],{lotCode:posted.lines[0].lotCode,status:'STORED'});
      receipt.status='COMPLETED';
      receipt.receivedDate=new Date();
      receipt.history.push(event('Đã ghi tồn'));
      receipt.revision++;
      await incoming.save(receipt);
    }
    assert.equal(receipt.status,'COMPLETED');
    row.lot=await stock.getRepository(Lot).findOneByOrFail({lotCode:receipt.items[0].lotCode,warehouseCode:wh});
    assert(row.lot.productId===p.id && row.lot.location===slot && row.lot.expiryDate>new Date());
    console.log(orderCode,p.sku,slot,row.lot.remainingQty);
  }
  const repo=outgoing.getRepository(OutboundOrder);
  const csv=['nguon,ma_don,nguoi_nhan,dien_thoai,dia_chi,kho,sku,so_luong,cod'];
  const demand=batches.map(()=>0);
  for(const [i,{name,phone,address}] of recipients.entries()){
    const items=baskets[i%baskets.length].map(k=>[k,1+random(k===3?4:2)]);
    const serial=String(i+1).padStart(3,'0');
    if(i>=24){
      const cod=i%4===0?0:items.reduce((s,[k,q])=>s+plan[k].p.price*q,0);
      for(const [k,q] of items){
        demand[k]+=q;
        csv.push(['ERP-GV',tag+'-'+serial,name,phone,'"'+address+'"',wh,plan[k].p.sku,q,cod].join(','));
      }
      continue;
    }
    const orderCode='OB-'+tag+'-'+serial;
    const status=i===23?'FAILED_DELIVERY':i<10?'PENDING':i<16?'PICKING':i<20?'PACKING':'PACKED';
    const lines=i===0?[[0,4],[1,2],[2,1.5]]:items;
    const picked=['PACKING','PACKED','FAILED_DELIVERY'].includes(status);
    let order=await repo.findOne({where:{orderCode},relations:['items']});
    if(order && !(i===23 && order.status==='PACKED' && order.requestedBy===actor))continue;
    if(!order){
      for(const [k,q] of lines)demand[k]+=q;
      order=await outgoing.transaction(async manager=>{
        const header=await manager.save(OutboundOrder,{
          orderCode,warehouseCode:wh,warehouseId:warehouse.id,requestedBy:actor,requesterName:name,
          customerPhone:phone,destination:address,status:status==='FAILED_DELIVERY'?'PACKED':status,
          totalItems:lines.length,totalQuantity:lines.reduce((s,[,q])=>s+q,0),
          notes:'['+tag+'] '+lines.map(([k])=>plan[k].orderCode).join(' · '),
        });
        header.items=await manager.save(OutboundOrderItem,lines.map(([k,q])=>{
          const {p,lot}=plan[k];
          return {outboundOrderId:header.id,sku:p.sku,productName:p.name,unit:p.unit,
            lotId:lot.id,lotCode:lot.lotCode,slotId:lot.location,expiryDate:lot.expiryDate,
            requestedQuantity:q,pickedQuantity:picked?q:0,status:picked?'PICKED':status==='PICKING'?'SUGGESTED':'PENDING'};
        }));
        return header;
      });
    }
    if(status==='FAILED_DELIVERY'){
      await inventory.postOutbound({id:order.id,orderCode,warehouseCode:wh,actor,disposal:false,
        lines:order.items.map(l=>({sku:l.sku,lotId:l.lotId,lotCode:l.lotCode,quantity:l.requestedQuantity}))});
      await outgoing.transaction(async manager=>{
        await manager.update(OutboundOrderItem,{outboundOrderId:order.id},{status:'CONFIRMED'});
        await manager.update(OutboundOrder,order.id,{status,confirmedBy:actor,confirmedAt:new Date(),
          failureReason:'Không liên hệ được người nhận, tài xế mang hàng về kho.'});
      });
    }
  }
  assert(demand.every((q,k)=>q<=batches[k][2]),'Demand exceeds sample stock');
  fs.writeFileSync('frontend/web-dashboard/public/don-giao-gv26.csv','\ufeff'+csv.join('\r\n')+'\r\n');
  await Promise.all([...new Set(plan.map(({p})=>p.sku))].map(sku=>inventory.syncProductServiceStock(sku)));
  console.log('CSV rows',csv.length-1,'new demand',demand);
}
main().catch(err=>{console.error(err.message,err.stack?.split('\n').slice(1,4));process.exitCode=1})
  .finally(async()=>{redis?.disconnect();await Promise.all(dbs.map(db=>db.destroy()))});
