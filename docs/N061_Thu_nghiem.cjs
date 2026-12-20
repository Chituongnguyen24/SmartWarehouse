require('reflect-metadata');
require('ts-node').register({transpileOnly:true,skipProject:true,compilerOptions:{module:'commonjs',target:'es2021',experimentalDecorators:true,emitDecoratorMetadata:true}});
const {TransportService}=require('../backend/services/transport-service/src/transport/transport.service');
const {quantity}=require('../backend/services/inbound-service/src/inbound-order/receiving');
const s=Object.create(TransportService.prototype);
const p=(name,x,y,demand,requiredVehicleType='NORMAL')=>({id:name,name,lat:10.8231+y/100,lng:106.6297+x/100,demand,requiredVehicleType});
const pts=[p('A',1,0,6),p('B',2,0,5),p('C',3,0,4),p('D',0,2,3),p('E',0,3,7),p('F',-1,1,2)];
const w={name:'Thuong',vehicleType:'NORMAL'},c={name:'Lanh',vehicleType:'REFRIGERATED'};
const tests=[];
function run(key,points,cap,drivers=[]){
 let r={key,points,cap,drivers};tests.push(r);
 try{const {routes}=s.solveVrp(points,cap,drivers);r.routes=routes;r.km=+routes.reduce((a,b)=>a+b.estimatedDistanceKm,0).toFixed(1);
 r.covers=routes.flatMap(t=>t.stops.map(x=>x.name)).sort().join()==points.map(p=>p.name).sort().join();r.load=routes.every(t=>t.totalDemandKg<=cap);
 }catch(e){r.error=e.message}
}
for(const cap of [7,8,10,12,15,27])run('C'+cap,pts,cap);
for(const [i,x] of [0,-1,11,10].entries())run('B'+i,[p('X',1,0,x)],10);
for(const [i,ds] of [[w],[w,c],[c,w],[]].entries())run('T'+i,[p('K',1,0,8,'REFRIGERATED'),p('N',2,0,6)],10,ds);
const P=p('P',1,0,6),Q=p('Q',-1,0,6),R=p('R',2,0,4);
run('D0',[P,Q,R],10);run('D1',[Q,P,R],10);
let counts=['','0','1.25','1,25','6.125','6.1251','-1','1e2','1000000000000',null].map(x=>[x,...['kg','hộp'].map(u=>{try{return quantity(x,u,'X')}catch{return 'reject'}})]);
console.log(JSON.stringify({node:process.version,tests,counts},null,2));
