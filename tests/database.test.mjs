import assert from 'node:assert/strict';
import test from 'node:test';
import { database, call, submit, people } from './database-fixture.mjs';

const ecuadorDay = days => {
  const date = new Date(Date.now()+days*86400000);
  return new Intl.DateTimeFormat('en-CA',{timeZone:'America/Guayaquil',dateStyle:'short'}).format(date);
};

test('compras, dos tipos de producción, empaque, pedidos, cobro e historial',async t => {
  const db = await database();
  t.after(() => db.close());
  const as = (person,action,data,token) => submit(db,person,action,data,token);
  const admin = (action,data,token) => as('admin',action,data,token);
  const maker = (action,data,token) => as('maker',action,data,token);
  const sales = (action,data) => as('sales',action,data);
  const panel = (person='admin') => call(db,person,'dashboard');
  const catalog = () => call(db,null,'catalog');
  const place = (person,product,qty,extra={}) => as(person,'place_order',{
    method:'retiro',total:String(qty*2.5),lines:[{id:product,qty,price:2.5}],request_id:crypto.randomUUID(),...extra
  });
  const today = ecuadorDay(0);
  const tomorrow = ecuadorDay(1);
  const getStock = async id => (await panel()).materials.find(row => row.id===id).grams;

  assert.deepEqual(await catalog(),{products:[],zones:[]});
  await assert.rejects(() => as('buyer','material',{name:'Bloqueado',kind:'ingrediente',minimum:'0'}),/Tu rol/);
  await assert.rejects(() => call(db,'buyer','operate',['material',{}]),/permission denied/);
  await assert.rejects(() => call(db,'buyer','bootstrap',['buyer@example.invalid']),/permission denied/);
  await assert.rejects(() => call(db,null,'dashboard'),/permission denied/);
  for (const action of ['product','zone','team','confirm','reassign','status','pay']) {
    await assert.rejects(() => maker(action,{}),/Tu rol/);
  }
  for (const action of ['material','supplier','purchase','receive','adjust','recipe','plan','edit_plan','start','finish','pack']) {
    await assert.rejects(() => sales(action,{}),/Tu rol/);
  }
  await maker('material',{name:'Insumo de prueba',kind:'ingrediente',minimum:'250'});
  await maker('material',{name:'Mermelada de prueba',kind:'mermelada',minimum:'0'});
  const material=(await panel()).materials.find(row => row.kind==='ingrediente').id;
  const jam=(await panel()).materials.find(row => row.kind==='mermelada').id;
  await maker('supplier',{name:'Proveedor de prueba',contact:''});
  const supplier=(await panel('maker')).suppliers[0].id;
  await maker('purchase',{supplier,material,grams:'1000',total:'5',date:today});
  assert.equal(await getStock(material),0);
  const receipt=(await panel('maker')).purchases[0].id;
  await maker('receive',{id:receipt});
  await assert.rejects(() => admin('receive',{id:receipt}),/ya fue recibida/);
  await admin('purchase',{supplier,material,grams:'500',total:'5',date:today});
  await admin('receive',{id:(await panel()).purchases.find(row => !row.received_at).id});
  const ingredient=(await panel()).materials.find(row => row.id===material);
  assert.equal(ingredient.grams,1500);
  assert.equal(ingredient.unit_cost,0.006666667);
  assert.equal((await panel('maker')).materials.find(row => row.id===material).unit_cost,ingredient.unit_cost);
  assert.equal((await panel('maker')).zones,undefined);

  await admin('product',{code:'PRB',name:'Dorayaki de prueba',flavor:'Fruta de prueba',price:'2.50',active:true});
  await admin('zone',{name:'Barrio de prueba',fee:'1.25',active:true});
  const product=(await panel()).products[0].id;
  const zone=(await panel()).zones[0].id;
  await maker('recipe',{name:'Mermelada prevista',material:jam,yield:'100',components:[{id:material,grams:'250'}]});
  await maker('recipe',{name:'Dorayakis previstos',product,yield:'5',components:[{id:material,grams:'100'},{id:jam,grams:'50'}]});
  const jamRecipe=(await panel()).recipes.find(row => row.material_id).id;
  const dorayakiRecipe=(await panel()).recipes.find(row => row.product_id).id;
  await maker('plan',{recipe:jamRecipe,responsible:people.admin,date:today,quantity:'200'});
  let lot=(await panel()).lots.find(row => row.material_id);
  assert.equal(lot.required[0].grams,500);
  await maker('edit_plan',{id:lot.id,responsible:people.admin,date:today,quantity:'160'});
  lot=(await panel()).lots.find(row => row.material_id);
  assert.equal(lot.required[0].grams,400);
  await maker('start',{id:lot.id});
  await assert.rejects(() => maker('finish',{id:lot.id,quantity:'145',components:[{id:material,grams:'1501'}]}),/Existencias insuficientes/);
  assert.equal(await getStock(material),1500);
  await maker('finish',{id:lot.id,quantity:'145',components:[{id:material,grams:'410'}]});
  await assert.rejects(() => maker('finish',{id:lot.id,quantity:'145',components:[{id:material,grams:'410'}]}),/ya fue registrada/);
  assert.equal(await getStock(material),1090);
  assert.equal(await getStock(jam),145);

  await admin('plan',{recipe:dorayakiRecipe,responsible:people.maker,date:tomorrow,quantity:'10'});
  const dorayakiLot=(await panel()).lots.find(row => row.product_id);
  assert.equal((await catalog()).products[0].planned,true);
  assert.equal((await catalog()).products[0].available,0);
  await assert.rejects(() => place('buyer',product,6,{total:'1.00'}),/Cambió el total/);
  const placed=await place('buyer',product,6,{method:'domicilio',zone,address:'Dirección de prueba',total:'16.25'});
  const order=(await panel('buyer')).orders.find(row => row.number===placed.number);
  assert.equal(order.total,16.25);
  assert.equal(order.email,null);
  assert.equal((await panel('other')).orders.length,0);
  assert.equal((await panel('maker')).orders,undefined);
  const salesPanel=await panel('sales');
  for (const key of ['materials','suppliers','purchases','inventory','recipes','lots','zones','team']) {
    assert.equal(salesPanel[key],undefined);
  }
  assert.equal(salesPanel.orders[0].payment,null);
  await assert.rejects(() => sales('pay',{id:order.id,amount:'16.25',method:'transferencia'}),/Confirma/);
  await assert.rejects(() => sales('confirm',{id:order.id,date:today}),/Faltan/);
  await sales('confirm',{id:order.id,date:tomorrow});
  await assert.rejects(() => sales('status',{id:order.id,status:'rechazado'}),/cambio de estado/);
  assert.equal((await panel('buyer')).orders[0].status,'en_produccion');
  assert.ok((await panel('buyer')).notices.some(n => n.message.includes('confirmado')));
  await assert.rejects(() => admin('edit_plan',{id:dorayakiLot.id,responsible:people.maker,date:tomorrow,quantity:'5'}),/afecta pedidos/);
  const anotherPlaced=await place('other',product,5);
  const otherOrder=(await panel('other')).orders.find(row => row.number===anotherPlaced.number);
  await assert.rejects(() => sales('confirm',{id:otherOrder.id,date:tomorrow}),/Faltan/);
  await sales('status',{id:otherOrder.id,status:'rechazado'});
  const rejectedPanel=await panel('other');
  assert.equal(rejectedPanel.orders[0].status,'rechazado');
  assert.deepEqual(rejectedPanel.orders[0].history.map(row => row.status),['pendiente','rechazado']);
  assert.ok(rejectedPanel.notices.some(n => n.message.includes('rechazado')));
  await assert.rejects(() => sales('confirm',{id:otherOrder.id,date:tomorrow}),/estado/);
  await assert.rejects(() => sales('pay',{id:otherOrder.id,amount:'12.50',method:'transferencia'}),/Confirma/);
  assert.equal((await panel()).lots.find(row => row.id===dorayakiLot.id).reserved,6);
  await assert.rejects(() => sales('status',{id:order.id,status:'listo'}),/unidades empacadas/);

  await assert.rejects(() => maker('finish',{id:dorayakiLot.id,quantity:'10',components:[
    {id:material,grams:'201'},{id:jam,grams:'146'}
  ]}),/Existencias insuficientes/);
  assert.equal(await getStock(material),1090);
  assert.equal((await panel()).lots.find(row => row.id===dorayakiLot.id).status,'pendiente');
  await maker('finish',{id:dorayakiLot.id,quantity:'10',components:[
    {id:material,grams:'201'},{id:jam,grams:'110'}
  ]});
  assert.equal(await getStock(jam),35);
  assert.equal(await getStock(material),889);
  const packageDetails={id:dorayakiLot.id,quantity:'6',presentation:'Caja prueba',location:'Estante prueba'};
  const submission=crypto.randomUUID();
  await maker('pack',packageDetails,submission);
  await maker('pack',packageDetails,submission);
  assert.equal((await panel()).packages.length,1);
  await assert.rejects(() => maker('pack',{...packageDetails,quantity:'4'},submission),/solicitud cambió/);
  assert.equal((await catalog()).products[0].available,0);
  await sales('status',{id:order.id,status:'listo'});
  await assert.rejects(() => sales('status',{id:order.id,status:'entregado'}),/cambio de estado/);
  await sales('status',{id:order.id,status:'en_entrega'});
  await sales('status',{id:order.id,status:'entregado'});
  await assert.rejects(() => sales('pay',{id:order.id,amount:'16.24',method:'transferencia'}),/importe completo/);
  await sales('pay',{id:order.id,amount:'16.25',method:'transferencia'});
  await assert.rejects(() => sales('pay',{id:order.id,amount:'16.25',method:'transferencia'}),/ya está registrado/);
  await maker('pack',{...packageDetails,quantity:'4'});
  assert.equal((await catalog()).products[0].available,4);

  const lastOrder=(await panel('buyer')).orders.find(row => row.number===(placed.number));
  assert.equal(lastOrder.status,'entregado');
  assert.equal(lastOrder.payment.amount,16.25);
  assert.deepEqual(lastOrder.history.map(row => row.status),['pendiente','confirmado','en_produccion','listo','en_entrega','entregado']);
  const notice=(await panel('buyer')).notices[0];
  await as('buyer','read_notice',{notice:notice.id});
  assert.equal((await panel('buyer')).notices[0].seen,true);
  await maker('adjust',{id:jam,grams:'50',note:'Conteo de prueba'});
  assert.equal(await getStock(jam),50);
  assert.ok((await panel('maker')).inventory.some(row => row.kind==='correccion' && row.delta===15 && row.actor===people.maker));

  const competing=await Promise.all([place('buyer',product,4),place('other',product,4)]);
  const candidates=(await panel()).orders.filter(row => competing.some(testOrder => row.number===testOrder.number));
  const outcomes=await Promise.allSettled(candidates.map(row => sales('confirm',{id:row.id,date:tomorrow})));
  assert.equal(outcomes.filter(result => result.status==='fulfilled').length,1);
  assert.equal((await catalog()).products[0].available,0);
  const confirmed=(await panel()).orders.find(row => row.status==='confirmado');
  await sales('status',{id:confirmed.id,status:'cancelado'});
  assert.equal((await catalog()).products[0].available,4);
  await admin('team',{id:people.maker,role:'inactivo'});
  await assert.rejects(() => panel('maker'),/no tiene acceso/);
  await assert.rejects(() => maker('pack',packageDetails,submission),/no tiene acceso/);
});
