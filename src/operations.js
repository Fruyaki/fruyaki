import { badge, date, escape, field, grams, list, select, statusName, today, usd } from './format.js';

const decimal = {type:'number',min:0,step:'0.001',max:9999999999};
const units = {type:'number',min:0,step:1,max:9999999};
const money = {type:'number',min:0,step:'0.01',max:999999999};
const active = value => field('Visible y disponible','active',{type:'checkbox',value:value ?? true});
const options = pairs => pairs.map(([id,name]) => ({id,name}));
const find = (data,key,id) => list(data,key).find(item => item.id===id);
const hidden = (key,value) => `<input type="hidden" name="${key}" value="${escape(value)}">`;
const requiredSetup = labels => `<p class="muted">Primero registra ${labels} en el panel.</p>`;

const simple = {
  material:{
    key:'materials', title:'Insumo',
    fields: row => field('Nombre','name',{value:row?.name,length:100})+
      (row ? '' : select('Tipo','kind',options([['ingrediente','Ingrediente'],['mermelada','Mermelada']]),'ingrediente'))+
      field('Cantidad mínima en gramos','minimum',{...decimal,value:row?.minimum ?? 0})
  },
  supplier:{
    key:'suppliers',title:'Proveedor',
    fields: row => field('Nombre','name',{value:row?.name,length:120})+
      field('Contacto','contact',{value:row?.contact,length:250,required:false})
  },
  product:{
    key:'products',title:'Producto',
    fields: row => field('Código','code',{value:row?.code,length:32})+field('Nombre','name',{value:row?.name,length:100})+
      field('Sabor','flavor',{value:row?.flavor,length:100})+
      field('Descripción','description',{type:'textarea',value:row?.description,length:1500,required:false})+
      field('Precio en dólares','price',{...money,min:0.01,value:row?.price})+
      '<label>Sube una foto (opcional)<input name="upload" type="file" accept="image/jpeg,image/png,image/webp"><small>JPG, PNG o WebP. Hasta 5 MB.</small></label>'+
      field('Enlace público de la foto (opcional)','photo',{type:'url',value:row?.photo?.startsWith('https://') ? row.photo : '',length:1000,required:false,placeholder:'https://'})+
      (row?.photo?.startsWith('fotos-productos/') ? field('Quitar foto actual','remove_photo',{type:'checkbox'}) : '')+
      active(row?.active)
  },
  zone:{
    key:'zones',title:'Barrio de entrega',
    fields: row => field('Nombre del barrio','name',{value:row?.name,length:120})+
      field('Tarifa de entrega en dólares','fee',{...money,value:row?.fee ?? 0})+active(row?.active)
  }
};

export function operation(action,id,data) {
  const lookup = simple[action];
  if (lookup) {
    return form((id ? 'Editar ' : 'Registrar ')+lookup.title.toLowerCase(),action,
      lookup.fields(find(data,lookup.key,id)),id);
  }

  const materials = list(data,'materials');
  const lot = find(data,'lots',id);
  const order = find(data,'orders',id);
  const material = find(data,'materials',id);
  const team = list(data,'team').filter(person => ['administracion','produccion'].includes(person.role));
  switch (action) {
    case 'purchase':
      if (!data.suppliers.length || !materials.length) return {title:'Registrar compra',body:requiredSetup('un proveedor y un insumo')};
      return form('Registrar compra',action,
        select('Proveedor','supplier',data.suppliers)+select('Insumo','material',materials)+
        field('Cantidad comprada en gramos','grams',{...decimal,min:0.001})+field('Importe total en dólares','total',money)+
        field('Fecha de compra','date',{type:'date',max:today(),value:today()}));
    case 'receive': {
      const purchase = find(data,'purchases',id);
      return form('Recibir compra',action,`<p>Se añadirán <strong>${grams(purchase.grams)} g</strong> al inventario de ${escape(find(data,'materials',purchase.material_id)?.name)}.</p>`,id,'Confirmar recepción');
    }
    case 'adjust':
      return form('Corregir existencias',action,
        `<p>${escape(material.name)} · ${grams(material.grams)} g registrados</p>`+
        field('Existencias correctas en gramos','grams',{...decimal,value:material.grams})+
        field('Motivo de la corrección','note',{length:250,type:'textarea'}),id,'Guardar corrección');
    case 'recipe':
      if (!materials.length || !(data.products.length || materials.some(row => row.kind==='mermelada'))) {
        return {title:'Registrar receta',body:requiredSetup('los ingredientes y el producto o la mermelada que se elabora')};
      }
      return form('Registrar receta',action,
        field('Nombre de la receta','name',{length:120})+
        select('Resultado de la receta','output',[
          ...materials.filter(row => row.kind==='mermelada').map(row => ({id:'material|'+row.id,name:row.name+' · mermelada'})),
          ...data.products.map(row => ({id:'product|'+row.id,name:row.name+' · dorayaki'}))
        ])+
        field('Rendimiento por lote (gramos de mermelada o unidades de dorayaki)','yield',{...decimal,min:0.001})+
        '<fieldset><legend>Ingredientes por lote</legend><div id="components">'+componentRow(materials)+'</div><button type="button" class="button secondary small" data-action="component">Añadir ingrediente</button></fieldset>');
    case 'plan':
    case 'edit_plan': {
      if (!data.recipes.length) return {title:'Orden de producción',body:requiredSetup('una receta')};
      const choices = data.recipes.map(row => ({id:row.id,name:row.name}));
      return form(id ? 'Reprogramar lote #'+lot.number : 'Nueva orden de producción',action,
        select('Receta','recipe',choices,lot?.recipe_id,{disabled:Boolean(id)})+
        field('Cantidad que se espera obtener','quantity',{...decimal,min:0.001,value:lot?.planned})+
        field('Fecha prevista de elaboración y empaque','date',{type:'date',min:today(),value:lot?.date || today()})+
        select('Responsable','responsible',team,lot?.responsible || data.profile.id)+
        '<div id="recipe-estimate" class="estimate" aria-live="polite"></div>',id);
    }
    case 'start':
      return form('Iniciar lote #'+lot.number,action,'<p>La orden quedará en producción.</p>',id,'Iniciar elaboración');
    case 'finish':
      return form('Registrar elaboración del lote #'+lot.number,action,
        field(lot.material_id ? 'Mermelada obtenida en gramos' : 'Dorayakis obtenidos en unidades','quantity',{
          ...(lot.material_id ? decimal : units),value:lot.planned
        })+
        '<fieldset><legend>Consumo real en gramos</legend>'+
        lot.required.map(row => `<div class="actual-input">${field(row.name+' (g)','actual_'+row.id,{
          ...decimal,value:row.grams
        })}<small>Plan: ${grams(row.grams)} g · Disponibles: ${grams(find(data,'materials',row.id)?.grams ?? 0)} g</small></div>`).join('')+
        '</fieldset>',id,'Confirmar elaboración');
    case 'pack':
      return form('Empacar lote #'+lot.number,action,
        `<p>Quedan <strong>${lot.actual-lot.packed}</strong> unidades por empacar.</p>`+
        field('Unidades a empacar','quantity',{...units,min:1,max:lot.actual-lot.packed})+
        field('Presentación','presentation',{length:100})+field('Ubicación de almacenamiento','location',{length:120}),id,'Registrar empaque');
    case 'lot-detail':
      return {title:'Lote #'+lot.number,body:
        `<div class="order-heading"><strong>${escape(find(data,'recipes',lot.recipe_id)?.name)}</strong>${badge(lot.status)}</div>
          <p>Fecha prevista: ${date(lot.date)}. Responsable: ${escape(find(data,'team',lot.responsible)?.name || '—')}.</p>
          <p>Planificado: ${grams(lot.planned)} ${lot.material_id ? 'g' : 'unidades'}.${lot.status==='elaborado'
            ? ' Elaborado: '+grams(lot.actual)+' '+(lot.material_id ? 'g' : 'unidades')+'.' : ''}</p>
          ${lot.product_id ? `<p>Empacados: ${lot.packed} · Comprometidos o vendidos: ${lot.reserved} · Disponibles: ${lot.available}</p>` : ''}
          ${lot.cost === undefined || lot.status!=='elaborado' ? '' : '<p>Costo de ingredientes: '+usd(lot.cost)+'</p>'}
          <ul class="line-list">${lot.required.map(row => `<li><span>${escape(row.name)}</span><strong>${grams(row.grams)} g planificados
            ${lot.actual_inputs ? ' · '+grams(lot.actual_inputs.find(item => item.id===row.id)?.grams)+' g utilizados' : ''}</strong></li>`).join('')}</ul>`};
    case 'confirm':
    case 'reassign':
      return form(action==='confirm' ? 'Aceptar pedido #'+order.number : 'Reasignar pedido #'+order.number,action,
        '<p>Se utilizarán primero las unidades disponibles. Si faltan, se apartarán unidades de lotes previstos hasta la fecha seleccionada.</p>'+
        field('Fecha acordada de entrega o retiro','date',{type:'date',min:today(),value:order.due >= today() ? order.due : today()}),id,
        action==='confirm' ? 'Aceptar y apartar' : 'Reasignar unidades');
    case 'order-status': {
      const [orderId,status] = id.split('|');
      if (status==='rechazado') {
        const rejectedOrder = find(data,'orders',orderId);
        return form('Rechazar pedido #'+rejectedOrder.number,'status',
          '<p>El cliente verá el estado Rechazado en Mis pedidos.</p>'+hidden('status',status),orderId,'Confirmar rechazo');
      }
      return form(status==='cancelado' ? 'Cancelar pedido' : 'Actualizar pedido','status',
        `<p>El pedido quedará como <strong>${escape(statusName(status).toLowerCase())}</strong>.${status==='cancelado' ? ' Se liberarán las unidades apartadas.' : ''}</p>`+hidden('status',status),
        orderId,status==='cancelado' ? 'Confirmar cancelación' : 'Guardar estado');
    }
    case 'pay':
      return form('Registrar pago del pedido #'+order.number,action,
        `<p>Importe completo: <strong>${usd(order.total)}</strong>. Registra el pago después de recibirlo.</p>`+
        hidden('amount',order.total)+select('Medio de pago','method',options([['transferencia','Transferencia'],['tarjeta','Tarjeta (cobro externo)']]))+
        field('Referencia de pago (opcional)','reference',{length:100,required:false}),id,'Registrar pago');
    case 'invite':
      return form('Invitar a una persona',action,
        field('Nombre','name',{length:120})+field('Correo electrónico','email',{type:'email',length:254})+
        select('Acceso','role',options([['produccion','Producción'],['ventas','Ventas']]))+
        '<p class="muted"><strong>Producción</strong> gestiona compras, inventario, recetas, lotes y empaque.</p>'+
        '<p class="muted"><strong>Ventas</strong> acepta o rechaza pedidos, coordina entregas y registra cobros.</p>',id,'Enviar invitación');
    case 'team': {
      const person = find(data,'team',id);
      return form('Cambiar acceso del personal',action,`<p>${escape(person.name)}</p>`+
        select('Acceso','role',options([['produccion','Producción'],['ventas','Ventas'],['inactivo','Desactivar acceso']]),person.role),id);
    }
    default: return null;
  }
}

function form(title,action,content,id='',label='Guardar') {
  return {title,body:`<form data-form="operation" data-operation="${action}">${id ? hidden('id',id) : ''}
    ${content}<button class="button primary wide">${label}</button><p class="form-error" role="alert"></p></form>`};
}

export function componentRow(materials, removable=false) {
  return `<div class="component-row">${select('Insumo','material_component',materials)}${field('Gramos','grams_component',{...decimal,min:0.001})}
    ${removable ? '<button class="button quiet small" type="button" data-action="remove-component">Quitar</button>' : ''}</div>`;
}

export function prepareOperation(form) {
  const input = new FormData(form);
  const data = Object.fromEntries(input);
  const action = form.dataset.operation;
  if (action==='recipe') {
    const [kind,id] = data.output.split('|');
    data[kind] = id;
    data.components = input.getAll('material_component').map((id,index) => ({
      id,grams:input.getAll('grams_component')[index]
    }));
    delete data.output;
    delete data.material_component;
    delete data.grams_component;
  }
  if (action==='finish') {
    data.components = Object.keys(data).filter(key => key.startsWith('actual_')).map(key => {
      const row = {id:key.slice(7),grams:data[key]};
      delete data[key];
      return row;
    });
  }
  if (['product','zone'].includes(action)) data.active = input.has('active');
  return data;
}

export function updateEstimate(form,data) {
  const estimate = form.querySelector('#recipe-estimate');
  if (!estimate) return;
  const lot = find(data,'lots',form.elements.id?.value);
  const recipe = find(data,'recipes',form.elements.recipe?.value || lot?.recipe_id);
  const amount = Number(form.elements.quantity.value);
  if (recipe) {
    form.elements.quantity.step = recipe.product_id ? '1' : '0.001';
    form.elements.quantity.min = recipe.product_id ? '1' : '0.001';
  }
  estimate.innerHTML = recipe && amount>0 ? `<strong>Ingredientes previstos</strong><ul class="line-list">${recipe.components.map(row => {
    const needed = Math.round(row.grams*amount/recipe.yield_qty*1000)/1000;
    const available = find(data,'materials',row.id)?.grams || 0;
    return `<li><span>${escape(row.name)}</span><strong>${grams(needed)} g${needed>available ? ' · Existencias insuficientes' : ''}</strong></li>`;
  }).join('')}</ul>` : '';
}
