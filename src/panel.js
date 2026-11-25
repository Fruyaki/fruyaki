import { badge, button, date, escape, field, grams, list, select, statusName, table, today, usd } from './format.js';
import { brand } from './store.js';

const sections = [
  ['dashboard','Resumen','⌂',['administracion','produccion','ventas']],
  ['supply','Compras e inventario','▤',['administracion','produccion']],
  ['production','Producción y empaque','◫',['administracion','produccion']],
  ['orders','Pedidos y ventas','▧',['administracion','ventas']],
  ['configuration','Configuración','⚙',['administracion']],
  ['notices','Avisos','●',['administracion','produccion','ventas']]
];
const settingsTabs = [['products','Productos'],['zones','Barrios de entrega'],['people','Personal']];
const supplyTabs = [['materials','Inventario'],['suppliers','Proveedores'],['purchases','Compras'],['history','Movimientos']];
const productionTabs = [['lots','Órdenes y lotes'],['recipes','Recetas'],['packages','Empaque']];
const salesTabs = [['orders','Pedidos'],['payments','Cobros']];

export function tabs(options, active) {
  return `<div class="tabs" aria-label="Secciones">${options.map(([id,label]) =>
    `<button type="button" data-action="tab" data-id="${id}" ${active===id ? 'aria-current="page"' : ''}>${label}</button>`
  ).join('')}</div>`;
}

const head = (label, title, action = '') => `<div class="page-title"><div><p class="kicker">${label}</p><h1>${title}</h1></div>${action}</div>`;
const card = (title,content,action='') => `<section class="surface"><div class="section-heading"><h2>${title}</h2>${action}</div>${content}</section>`;
const byId = (data,key,id) => list(data,key).find(row => row.id===id);
const name = (data,key,id) => escape(byId(data,key,id)?.name || '—');
const edit = (label,action,id) => button(label,action,id,'secondary small');
const add = (label,action) => button(label,action,'','primary');
const empty = title => `<p class="empty-inline">${title}</p>`;

export function panel(state) {
  const {dashboard:data, tab} = state;
  const {role,name:person} = data.profile;
  const allowedSections = sections.filter(section => section[3].includes(role));
  const page = allowedSections.some(section => section[0]===state.page) ? state.page : 'dashboard';
  const unread = data.notices.filter(n => !n.seen).length;
  const pages = {
    dashboard: () => overview(data),
    supply: () => supply(data,tab),
    production: () => production(data,tab),
    orders: () => orders(data,tab),
    configuration: () => settings(data,tab),
    notices: () => head('Centro de notificaciones','Avisos')+card('Actividad reciente',noticeList(data))
  };
  return `<div class="panel-layout">
    <aside class="sidebar">
      <button class="brand-button" data-action="panel">${brand}</button>
      <nav aria-label="Panel interno">${allowedSections.map(([key,label,symbol]) =>
        `<button type="button" data-action="panel-page" data-id="${key}" ${page===key ? 'aria-current="page"' : ''}>
          <span class="nav-symbol" aria-hidden="true">${symbol}</span>${label}${key==='notices' && unread ? `<b>${unread}</b>` : ''}</button>`
      ).join('')}</nav>
      <div class="sidebar-footer">${button('Ver tienda','shop','','quiet')}${button('Cerrar sesión','logout','','quiet')}</div>
    </aside>
    <div class="panel-body">
      <header class="panel-top"><span>Panel de Fruyaki</span><div class="profile-chip"><span aria-hidden="true">${escape(person[0].toUpperCase())}</span><div><strong>${escape(person)}</strong><small>${escape(statusName(role))}</small></div></div></header>
      <main class="panel-main">${(pages[page] || pages.dashboard)()}</main>
    </div>
  </div>`;
}

function overview(data) {
  const orders = list(data,'orders');
  const isProduction = data.profile.role==='produccion';
  const isAdmin = data.profile.role==='administracion';
  const open = orders.filter(order => order.status==='pendiente');
  const pending = list(data,'lots').filter(lot => lot.status!=='elaborado');
  const paid = orders.reduce((sum,order) => sum+Number(order.payment?.amount || 0),0);
  const low = list(data,'materials').filter(material => Number(material.grams)<Number(material.minimum));
  const metrics = isProduction
    ? [['Órdenes por elaborar',pending.length],['Insumos bajo el mínimo',low.length],['Avisos sin leer',data.notices.filter(notice => !notice.seen).length]]
    : [['Pedidos por confirmar',open.length],['Cobros registrados',usd(paid)],isAdmin
      ? ['Insumos bajo el mínimo',low.length] : ['Pedidos listos',orders.filter(order => order.status==='listo').length]];
  const pendingItems = [
      ...low.map(material => `<li><span>${escape(material.name)} por debajo del mínimo</span><strong>${grams(material.grams)} g</strong></li>`),
      ...open.slice(0,5).map(order => `<li><span>Pedido #${order.number} por confirmar</span><strong>${usd(order.total)}</strong></li>`),
      ...pending.slice(0,5).map(lot => `<li><span>Lote #${lot.number} · ${escape(byId(data,'recipes',lot.recipe_id)?.name || '')}</span><strong>${date(lot.date)}</strong></li>`),
      ...list(data,'purchases').filter(purchase => !purchase.received_at).slice(0,5).map(purchase => `<li><span>Compra pendiente · ${name(data,'materials',purchase.material_id)}</span><strong>${grams(purchase.grams)} g</strong></li>`)
  ];
  return head('Operaciones','Resumen',button('Actualizar','refresh','','secondary'))+
    `<div class="metrics">${metrics.map(([label,value]) => `<div class="metric"><span>${label}</span><strong>${value}</strong></div>`).join('')}</div>`+
    card('Pendientes operativos',pendingItems.length ? '<ul class="line-list">'+pendingItems.join('')+'</ul>' : empty('Todo al día.'))+
    card('Avisos recientes',noticeList(data,5),button('Ver todos','panel-page','notices','quiet'));
}

function supply(data,selected) {
  const tab = selected || 'materials';
  const body = {
    materials: () => card('Ingredientes y mermeladas',table(['Nombre','Tipo','Existencias','Mínimo','Costo por kg','Acciones'],data.materials.map(row => [
      '<strong>'+escape(row.name)+'</strong>',escape(statusName(row.kind)),`${grams(row.grams)} g${row.grams<row.minimum ? ' <span class="badge badge-pendiente">Bajo mínimo</span>' : ''}`,
      grams(row.minimum)+' g',usd(row.unit_cost*1000),
      edit('Editar','material',row.id)+edit('Corregir','adjust',row.id)
    ]),'Registra el primer insumo para empezar.'),add('Nuevo insumo','material')),
    suppliers: () => card('Proveedores',table(['Nombre','Contacto','Acciones'],data.suppliers.map(row => [
      escape(row.name),escape(row.contact || '—'),edit('Editar','supplier',row.id)
    ])),add('Nuevo proveedor','supplier')),
    purchases: () => card('Registro de compras',table(['Fecha','Proveedor','Insumo','Cantidad','Importe','Recepción'],data.purchases.map(row => [
      date(row.purchase_date),name(data,'suppliers',row.supplier_id),name(data,'materials',row.material_id),
      grams(row.grams)+' g',usd(row.total),row.received_at ? badge('recibido')+' '+date(row.received_at) : edit('Recibir compra','receive',row.id)
    ])),add('Nueva compra','purchase')),
    history: () => card('Últimos movimientos',table(['Fecha','Registro','Movimiento','Cantidad','Motivo'],data.inventory.map(row => [
      date(row.created_at),row.material_id ? name(data,'materials',row.material_id) : 'Lote #'+(byId(data,'lots',row.lot_id)?.number || ''),
      escape(statusName(row.kind)),(row.delta>0 ? '+' : '')+grams(row.delta)+(row.material_id ? ' g' : ' un.'),escape(row.note || '—')
    ])))
  };
  return head('Abastecimiento','Compras e inventario')+tabs(supplyTabs,tab)+body[tab]();
}

function production(data, selected) {
  const tab = selected || 'lots';
  const body = {
    lots: () => card('Órdenes y lotes',table(['Lote','Producto','Fecha','Responsable','Cantidades','Estado','Acciones'],data.lots.map(row => {
      const unit = row.material_id ? ' g' : ' un.';
      const label = row.material_id ? name(data,'materials',row.material_id) : name(data,'products',row.product_id);
      const start = row.status==='pendiente' ? edit('Iniciar','start',row.id) : '';
      const finish = row.status!=='elaborado' ? edit('Registrar elaboración','finish',row.id) : '';
      const pack = row.product_id && row.status==='elaborado' && row.actual>row.packed ? edit('Empacar','pack',row.id) : '';
      const revise = row.status==='pendiente' ? edit('Reprogramar','edit_plan',row.id) : '';
      return ['#'+row.number,label,date(row.date),name(data,'team',row.responsible),
        `<div>Plan: ${grams(row.planned)}${unit}</div>`+(row.status==='elaborado' ? `<div>Real: ${grams(row.actual)}${unit}</div>` : '')+
        (row.product_id ? `<div>Disponible: ${row.available} un.</div>` : ''),badge(row.status),
        '<div class="row-actions">'+edit('Ver lote','lot-detail',row.id)+start+finish+pack+revise+'</div>'
      ];
    }), 'Todavía no hay órdenes de producción.'),add('Nueva orden','plan')),
    recipes: () => card('Recetas registradas',table(['Receta','Elabora','Rendimiento','Ingredientes'],data.recipes.map(row => [
      escape(row.name),row.material_id ? name(data,'materials',row.material_id) : name(data,'products',row.product_id),
      grams(row.yield_qty)+(row.material_id ? ' g' : ' un.'),
      row.components.map(component => `${escape(component.name)} · ${grams(component.grams)} g`).join('<br>')
    ])),add('Nueva receta','recipe')),
    packages: () => card('Empaque y almacenamiento',table(['Lote de origen','Fecha','Unidades','Presentación','Ubicación'],data.packages.map(row => [
      '#'+(byId(data,'lots',row.lot_id)?.number || ''),date(row.packed_at),row.qty,escape(row.presentation),escape(row.location)
    ])) + '<p class="muted">Para empacar, abre un lote elaborado desde Órdenes y lotes.</p>')
  };
  return head('Elaboración y almacenamiento','Producción y empaque')+tabs(productionTabs,tab)+body[tab]();
}

function pendingOrderActions(order) {
  return order.status==='pendiente'
    ? edit('Aceptar pedido','confirm',order.id)+button('Rechazar pedido','order-status',order.id+'|rechazado','danger small')
    : '';
}

function canRecordPayment(order) {
  return !order.payment && ['confirmado','en_produccion','listo','en_entrega','entregado'].includes(order.status);
}

function orders(data,selected) {
  const tab = selected || 'orders';
  const entries = list(data,'orders');
  const paid = entries.filter(order => order.payment);
  const total = paid.reduce((sum,order) => sum+Number(order.payment.amount),0);
  const summaries = [
    ['Pendientes de confirmar',entries.filter(order => order.status==='pendiente').length],
    ['Pagos recibidos',paid.length],['Total cobrado',usd(total)]
  ];
  const body = tab==='payments'
    ? card('Pendientes de cobro',table(['Pedido','Cliente','Importe','Acciones'],entries.filter(canRecordPayment).map(row => [
      '#'+row.number,escape(row.customer_name),usd(row.total),
      '<div class="row-actions">'+edit('Registrar pago','pay',row.id)+edit('Ver pedido','order-detail',row.id)+'</div>'
    ]),'Cuando aceptes un pedido, podrás registrar aquí el pago recibido.'))+
    card('Cobros registrados',table(['Pedido','Cliente','Importe','Medio de pago','Fecha'],paid.map(row => [
      '#'+row.number,escape(row.customer_name),usd(row.payment.amount),escape(statusName(row.payment.method)),date(row.payment.received_at)
    ]),'Todavía no hay cobros registrados.'))
    : card('Pedidos registrados',table(['Pedido','Cliente','Entrega','Importe','Estado','Pago','Acciones'],entries.map(row => [
      `<strong>#${row.number}</strong><br><small>${date(row.created_at)}</small>`,escape(row.customer_name),
      escape(statusName(row.method))+(row.due ? '<br><small>'+date(row.due)+'</small>' : ''),
      usd(row.total),badge(row.status),row.payment ? 'Cobrado' : canRecordPayment(row) ? 'Pendiente' : '—',
      '<div class="row-actions">'+edit('Ver pedido','order-detail',row.id)+pendingOrderActions(row)+'</div>'
    ]),'Aquí aparecerán los pedidos de la tienda para que puedas aceptarlos o rechazarlos.'));
  return head('Atención y cobros','Pedidos y ventas',button('Actualizar','refresh','','secondary'))+
    tabs(salesTabs,tab)+
    `<div class="metrics">${summaries.map(([label,value]) => `<div class="metric"><span>${label}</span><strong>${value}</strong></div>`).join('')}</div>`+body;
}

function settings(data,selected) {
  const tab = selected || 'products';
  const views = {
    products: () => card('Productos del catálogo',table(['Código','Nombre','Sabor','Precio','En tienda','Acciones'],data.products.map(row => [
      escape(row.code),escape(row.name),escape(row.flavor),usd(row.price),row.active ? 'Publicado' : 'Oculto',edit('Editar','product',row.id)
    ])),add('Nuevo producto','product')),
    zones: () => card('Barrios del norte de Quito',table(['Barrio','Tarifa','Disponible','Acciones'],data.zones.map(row => [
      escape(row.name),usd(row.fee),row.active ? 'Sí' : 'No',edit('Editar','zone',row.id)
    ]),'La entrega a domicilio se activa al publicar el primer barrio.'),add('Nuevo barrio','zone')),
    people: () => card('Accesos del personal',table(['Nombre','Acceso','Acciones'],data.team.map(row => [
      escape(row.name),escape(statusName(row.role)),row.role==='administracion' ? '—' : edit('Cambiar acceso','team',row.id)
    ])),add('Invitar a una persona','invite'))
  };
  return head('Administración','Configuración')+tabs(settingsTabs,tab)+views[tab]();
}

export function noticeList(data,limit=100) {
  const materialAlerts = list(data,'materials').filter(material => Number(material.grams)<Number(material.minimum));
  const purchaseAlerts = list(data,'purchases').filter(purchase => !purchase.received_at);
  const alerts = [
    ...materialAlerts.map(material => `<li><div><strong>Insumo bajo el mínimo</strong><p>${escape(material.name)} · ${grams(material.grams)} g disponibles</p></div></li>`),
    ...purchaseAlerts.map(purchase => `<li><div><strong>Compra pendiente de recepción</strong><p>${name(data,'materials',purchase.material_id)} · ${grams(purchase.grams)} g</p></div></li>`)
  ];
  const notices = list(data,'notices').slice(0,limit).map(notice => `<li>
    <div><strong>${escape(notice.message)}</strong><p>${date(notice.created_at)}</p></div>
    ${notice.seen ? '' : button('Marcar leído','read_notice',notice.id,'quiet small')}</li>`);
  return alerts.length || notices.length ? '<ul class="notices">'+alerts.join('')+notices.join('')+'</ul>' : empty('No tienes avisos.');
}

export function orderDetail(data,id) {
  const order = byId(data,'orders',id);
  const possible = {
    pendiente:[],
    confirmado:['en_produccion','listo'],
    en_produccion:['listo'],
    listo:order.method==='retiro' ? ['entregado'] : ['en_entrega'],
    en_entrega:['entregado']
  }[order.status] || [];
  const cancel = !order.payment && ['confirmado','en_produccion','listo'].includes(order.status);
  const reassign = ['confirmado','en_produccion'].includes(order.status) ? edit('Reasignar disponibilidad','reassign',id) : '';
  const pay = canRecordPayment(order) ? edit('Registrar pago','pay',id) : '';
  return `<div class="order-heading"><div><strong>${escape(order.customer_name)}</strong><p>${escape(statusName(order.method))}${order.zone ? ' · '+escape(order.zone) : ''}</p></div>${badge(order.status)}</div>
    <p>Correo: ${escape(order.email || '—')}</p>
    ${order.address ? `<p>Dirección: ${escape(order.address)}</p>` : ''}
    ${order.due ? `<p>Fecha acordada: ${date(order.due)}</p>` : ''}
    <ul class="line-list">${order.lines.map(line => `<li><span>${line.qty} × ${escape(line.name)}</span><strong>${usd(line.price*line.qty)}</strong></li>`).join('')}
    ${order.method==='domicilio' ? `<li><span>Costo de entrega</span><strong>${usd(order.delivery_fee)}</strong></li>` : ''}</ul>
    <div class="order-total"><span>Total</span><strong>${usd(order.total)}</strong></div>
    ${order.payment ? '<p>Pago recibido · '+escape(statusName(order.payment.method))+' · '+date(order.payment.received_at)+'</p>' : pay ? '<p>Pago pendiente</p>' : ''}
    <div class="row-actions">${pendingOrderActions(order)}${reassign}${pay}${possible.map(status => button('Marcar '+statusName(status).toLowerCase(),'order-status',id+'|'+status,'secondary small')).join('')}
    ${cancel ? button('Cancelar pedido','order-status',id+'|cancelado','danger small') : ''}</div>
    <details><summary>Historial del pedido</summary><ul>${order.history.map(entry => `<li>${escape(statusName(entry.status))} · ${date(entry.date)}</li>`).join('')}</ul></details>`;
}
