alter table fruyaki.orders
  drop constraint orders_status_check,
  add constraint orders_status_check
    check (status in ('pendiente','confirmado','en_produccion','listo','en_entrega','entregado','cancelado','rechazado'));

create or replace function public.fruyaki_dashboard() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  person uuid := auth.uid();
  access_role text := public.fruyaki_role();
  result jsonb;
begin
  if access_role is null or access_role='inactivo' then raise exception 'Esta cuenta no tiene acceso.'; end if;
  select jsonb_build_object(
    'profile',(select to_jsonb(p) from fruyaki.profiles p where p.id=person),
    'notices',coalesce((select jsonb_agg(n order by n.id desc) from (
      select v.*, s.user_id is not null as seen from fruyaki.notices v
      left join fruyaki.seen s on s.notice_id=v.id and s.user_id=person
      where v.recipient=person or v.role=access_role order by v.id desc limit 100
    ) n),'[]')) into result;
  if access_role in ('administracion','produccion') then
    result := result || jsonb_build_object(
      'materials',coalesce((select jsonb_agg(to_jsonb(m) order by m.name) from fruyaki.materials m),'[]'),
      'products',coalesce((select jsonb_agg(p order by p.name) from fruyaki.products p),'[]'),
      'recipes',coalesce((select jsonb_agg(r order by r.name) from fruyaki.recipes r),'[]'),
      'lots',coalesce((select jsonb_agg(case when access_role='administracion' then to_jsonb(l) else to_jsonb(l)-'cost' end order by l.number desc) from fruyaki.lot_stock l),'[]'),
      'packages',coalesce((select jsonb_agg(p order by p.packed_at desc) from fruyaki.packages p),'[]'),
      'team',coalesce((select jsonb_agg(p order by p.name) from fruyaki.profiles p where p.role in ('administracion','produccion','ventas','inactivo') and (access_role='administracion' or p.role in ('administracion','produccion'))),'[]'),
      'suppliers',coalesce((select jsonb_agg(s order by s.name) from fruyaki.suppliers s),'[]'),
      'purchases',coalesce((select jsonb_agg(p order by p.purchase_date desc,p.id) from fruyaki.purchases p),'[]'),
      'inventory',coalesce((select jsonb_agg(i order by i.id desc) from (select * from fruyaki.inventory_log order by id desc limit 200) i),'[]')
    );
  end if;
  if access_role='administracion' then
    result := result || jsonb_build_object(
      'zones',coalesce((select jsonb_agg(z order by z.name) from fruyaki.zones z),'[]')
    );
  end if;
  if access_role in ('administracion','ventas','cliente') then
    result := result || jsonb_build_object('orders',fruyaki.order_details(person,access_role<>'cliente'));
  end if;
  return result;
end;
$$;

create or replace function public.fruyaki_operate(action text, data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  person uuid := auth.uid();
  access_role text := public.fruyaki_role();
  business_date date := (now() at time zone 'America/Guayaquil')::date;
  row_id uuid;
  item_id uuid;
  item record;
  product fruyaki.products;
  material fruyaki.materials;
  purchase fruyaki.purchases;
  recipe fruyaki.recipes;
  lot fruyaki.lots;
  zone fruyaki.zones;
  customer_order fruyaki.orders;
  details jsonb;
  required_inputs jsonb;
  quantity numeric;
  amount numeric;
  state text;
  expected date;
  grand_total numeric := 0;
  remaining integer;
  packed_to_date integer;
  allocated integer;
  result jsonb := '{}'::jsonb;
begin
  if access_role is null or access_role='inactivo' then raise exception 'Esta cuenta no tiene acceso.'; end if;
  if not (case
    when action='read_notice' then true
    when action='place_order' then access_role='cliente'
    when action in ('product','zone','team') then access_role='administracion'
    when action in ('material','supplier','purchase','receive','adjust','recipe','plan','edit_plan','start','finish','pack')
      then access_role in ('administracion','produccion')
    when action in ('confirm','reassign','status','pay') then access_role in ('administracion','ventas')
    else false
  end) then raise exception 'Tu rol no permite realizar esta acción.'; end if;

  -- Serializa operaciones que afectan existencias y pedidos.
  perform pg_advisory_xact_lock(52755);
  if public.fruyaki_role() is distinct from access_role then raise exception 'El acceso de esta cuenta cambió.'; end if;
  row_id := nullif(data->>'id','')::uuid;
  case action
  when 'read_notice' then
    insert into fruyaki.seen(user_id,notice_id)
      select person,n.id from fruyaki.notices n
      where n.id=(data->>'notice')::bigint and (n.recipient=person or n.role=access_role)
      on conflict do nothing;
  when 'material' then
    if row_id is null then
      insert into fruyaki.materials(name,kind,minimum) values(trim(data->>'name'),data->>'kind',fruyaki.qty(data->>'minimum'));
    else
      update fruyaki.materials set name=trim(data->>'name'),minimum=fruyaki.qty(data->>'minimum') where id=row_id;
      if not found then raise exception 'El ingrediente no existe.'; end if;
    end if;
  when 'supplier' then
    if row_id is null then
      insert into fruyaki.suppliers(name,contact) values(trim(data->>'name'),trim(coalesce(data->>'contact','')));
    else
      update fruyaki.suppliers set name=trim(data->>'name'),contact=trim(coalesce(data->>'contact','')) where id=row_id;
      if not found then raise exception 'El proveedor no existe.'; end if;
    end if;
  when 'purchase' then
    if (data->>'date')::date > business_date then raise exception 'La fecha de compra debe ser de hoy o anterior.'; end if;
    insert into fruyaki.purchases(supplier_id,material_id,grams,total,purchase_date)
    values((data->>'supplier')::uuid,(data->>'material')::uuid,fruyaki.qty(data->>'grams'),fruyaki.money(data->>'total'),(data->>'date')::date);
  when 'receive' then
    select * into purchase from fruyaki.purchases where id=row_id;
    if not found then raise exception 'Compra no encontrada.'; end if;
    if purchase.received_at is not null then
      raise exception 'Esta compra ya fue recibida.';
    end if;
    update fruyaki.purchases set received_at=now() where id=row_id;
    update fruyaki.materials set
      unit_cost=(grams*unit_cost+purchase.total)/(grams+purchase.grams),
      grams=grams+purchase.grams where id=purchase.material_id;
    insert into fruyaki.inventory_log(material_id,delta,kind,reference,actor)
      values(purchase.material_id,purchase.grams,'recepcion',row_id,person);
  when 'adjust' then
    select * into material from fruyaki.materials where id=row_id;
    if not found then raise exception 'Insumo no encontrado.'; end if;
    if length(trim(coalesce(data->>'note',''))) not between 3 and 250 then raise exception 'Escribe el motivo de la corrección.'; end if;
    quantity:=fruyaki.qty(data->>'grams');
    if quantity=material.grams then raise exception 'La cantidad registrada ya coincide.'; end if;
    update fruyaki.materials set grams=quantity where id=row_id;
    insert into fruyaki.inventory_log(material_id,delta,kind,note,actor)
      values(row_id,quantity-material.grams,'correccion',trim(data->>'note'),person);
  when 'product' then
    if row_id is null then
      insert into fruyaki.products(code,name,flavor,description,price,photo,active)
      values(upper(trim(data->>'code')),trim(data->>'name'),trim(data->>'flavor'),trim(coalesce(data->>'description','')),
        fruyaki.money(data->>'price'),trim(coalesce(data->>'photo','')),coalesce((data->>'active')::boolean,false));
    else
      update fruyaki.products set code=upper(trim(data->>'code')),name=trim(data->>'name'),flavor=trim(data->>'flavor'),
        description=trim(coalesce(data->>'description','')),price=fruyaki.money(data->>'price'),photo=trim(coalesce(data->>'photo','')),
        active=coalesce((data->>'active')::boolean,false) where id=row_id;
      if not found then raise exception 'Producto no encontrado.'; end if;
    end if;
  when 'zone' then
    if row_id is null then
      insert into fruyaki.zones(name,fee,active) values(trim(data->>'name'),fruyaki.money(data->>'fee'),coalesce((data->>'active')::boolean,false));
    else
      update fruyaki.zones set name=trim(data->>'name'),fee=fruyaki.money(data->>'fee'),
        active=coalesce((data->>'active')::boolean,false) where id=row_id;
      if not found then raise exception 'Zona no encontrada.'; end if;
    end if;
  when 'recipe' then
    item_id := nullif(data->>'material','')::uuid;
    if item_id is not null and not exists(select 1 from fruyaki.materials where id=item_id and kind='mermelada') then
      raise exception 'Primero registra la mermelada en inventario.';
    end if;
    details := fruyaki.clean_inputs(data->'components');
    if item_id is not null and exists(select 1 from jsonb_array_elements(details) x where (x->>'id')::uuid=item_id) then
      raise exception 'Una receta no puede usar la misma mermelada que produce.';
    end if;
    -- Cada orden conserva los materiales y cantidades calculados al programarla.
    insert into fruyaki.recipes(name,material_id,product_id,yield_qty,components)
    values(trim(data->>'name'),item_id,nullif(data->>'product','')::uuid,fruyaki.qty(data->>'yield'),details);
  when 'plan','edit_plan' then
    if action='edit_plan' then
      select * into lot from fruyaki.lots where id=row_id and status='pendiente';
      if not found then raise exception 'Solo se pueden reprogramar órdenes pendientes.'; end if;
    end if;
    select * into recipe from fruyaki.recipes where id=coalesce(lot.recipe_id,(data->>'recipe')::uuid);
    if not found then raise exception 'Selecciona una receta.'; end if;
    item_id := (data->>'responsible')::uuid;
    if not exists(select 1 from fruyaki.profiles where id=item_id and role in ('administracion','produccion')) then
      raise exception 'Asigna la orden a una cuenta de producción o administración.';
    end if;
    quantity := case when recipe.product_id is null then fruyaki.qty(data->>'quantity') else fruyaki.units(data->>'quantity') end;
    expected := (data->>'date')::date;
    if expected is null or expected < business_date then raise exception 'Selecciona hoy o una fecha futura.'; end if;
    select jsonb_agg(jsonb_set(x,'{grams}',to_jsonb(round((x->>'grams')::numeric*quantity/recipe.yield_qty,3))))
      into required_inputs from jsonb_array_elements(recipe.components) x;
    if action='edit_plan' then
      if quantity < (select reserved from fruyaki.lot_stock where id=row_id) or exists(
        select 1 from fruyaki.allocations a join fruyaki.lines li on li.id=a.line_id
        join fruyaki.orders o on o.id=li.order_id
        where a.lot_id=row_id and o.status<>'cancelado' and o.due<expected
      ) then raise exception 'El cambio afecta pedidos confirmados. Reasigna esos pedidos primero.'; end if;
      update fruyaki.lots set planned=quantity,date=expected,responsible=item_id,required=required_inputs
      where id=row_id;
      insert into fruyaki.notices(recipient,message) values(item_id,format('Cambios en la orden · lote #%s',lot.number));
      if lot.responsible<>item_id then
        insert into fruyaki.notices(recipient,message) values(lot.responsible,format('El lote #%s fue reasignado',lot.number));
      end if;
    else
      insert into fruyaki.lots(recipe_id,product_id,material_id,planned,date,responsible,required)
        values(recipe.id,recipe.product_id,recipe.material_id,quantity,expected,item_id,required_inputs)
        returning id,number into row_id,remaining;
      insert into fruyaki.notices(recipient,message) values(item_id,format('Nueva orden de producción · lote #%s',remaining));
    end if;
    if exists (select 1 from jsonb_array_elements(required_inputs) r join fruyaki.materials m on m.id=(r->>'id')::uuid where (r->>'grams')::numeric>m.grams) then
      insert into fruyaki.notices(recipient,message) values(item_id,format('Revisa las existencias de los insumos del lote #%s',coalesce(lot.number,remaining)));
    end if;
  when 'team' then
    state := data->>'role';
    if state is null or state not in ('produccion','ventas','inactivo') then raise exception 'Selecciona un rol del personal.'; end if;
    update fruyaki.profiles set role=state where id=row_id and role in ('produccion','ventas','inactivo');
    if not found then raise exception 'La cuenta del personal no existe.'; end if;
  when 'start','finish','pack' then
    select * into lot from fruyaki.lots where id=row_id;
    if not found then raise exception 'Lote no encontrado.'; end if;
    if action='start' then
      if lot.status <> 'pendiente' then raise exception 'La orden ya fue iniciada.'; end if;
      update fruyaki.lots set status='en_produccion' where id=row_id;
    elsif action='finish' then
      if lot.status='elaborado' then raise exception 'La elaboración ya fue registrada.'; end if;
      quantity := case when lot.product_id is null then fruyaki.qty(data->>'quantity') else fruyaki.units(data->>'quantity') end;
      details := fruyaki.clean_inputs(data->'components',true);
      if jsonb_array_length(details)<>jsonb_array_length(lot.required) or exists(
        select 1 from jsonb_array_elements(details) x
        where not exists (select 1 from jsonb_array_elements(lot.required) y where y->>'id'=x->>'id')
      ) then raise exception 'Registra el consumo real de cada ingrediente de la orden.'; end if;
      for item in select (x->>'id')::uuid as id,(x->>'grams')::numeric as grams from jsonb_array_elements(details) x loop
        select * into material from fruyaki.materials where id=item.id;
        if item.grams>material.grams then raise exception 'Existencias insuficientes de %.',material.name; end if;
        if item.grams>0 then
          update fruyaki.materials set grams=grams-item.grams where id=item.id;
          insert into fruyaki.inventory_log(material_id,lot_id,delta,kind,reference,actor)
            values(item.id,row_id,-item.grams,'consumo',row_id,person);
          grand_total:=grand_total+item.grams*material.unit_cost;
        end if;
      end loop;
      if lot.material_id is not null and quantity>0 then
        update fruyaki.materials set grams=grams+quantity,
          unit_cost=(grams*unit_cost+grand_total)/(grams+quantity) where id=lot.material_id;
        insert into fruyaki.inventory_log(material_id,lot_id,delta,kind,reference,actor)
          values(lot.material_id,row_id,quantity,'mermelada_elaborada',row_id,person);
      elsif lot.product_id is not null and quantity>0 then
        insert into fruyaki.inventory_log(lot_id,delta,kind,reference,actor)
          values(row_id,quantity,'dorayakis_elaborados',row_id,person);
      end if;
      update fruyaki.lots set actual=quantity,actual_inputs=details,cost=grand_total,status='elaborado',finished_at=now() where id=row_id;
      if quantity < (select reserved from fruyaki.lot_stock where id=row_id) then
        insert into fruyaki.notices(role,message)
          values('ventas',format('Lote #%s con producción menor que lo reservado. Revisa los pedidos afectados.',lot.number));
      end if;
    else
      if lot.material_id is not null or lot.status <> 'elaborado' then raise exception 'Selecciona un lote de dorayakis elaborado.'; end if;
      quantity:=fruyaki.units(data->>'quantity');
      if quantity<=0 or quantity>lot.actual-lot.packed then raise exception 'La cantidad supera las unidades que quedan por empacar.'; end if;
      insert into fruyaki.packages(lot_id,qty,presentation,location,actor)
        values(row_id,quantity,trim(data->>'presentation'),trim(data->>'location'),person) returning id into item_id;
      update fruyaki.lots set packed=packed+quantity where id=row_id;
      insert into fruyaki.inventory_log(lot_id,delta,kind,reference,actor)
        values(row_id,quantity,'empaque',item_id,person);
    end if;
  when 'place_order' then
    item_id := (data->>'request_id')::uuid;
    select * into customer_order from fruyaki.orders where customer=person and request_id=item_id;
    if found then return jsonb_build_object('number',customer_order.number); end if;
    details := data->'lines';
    if jsonb_typeof(details) is distinct from 'array' or jsonb_array_length(details) not between 1 and 50 then
      raise exception 'Añade productos al carrito.';
    end if;
    state := data->>'method';
    if state='domicilio' then
      select * into zone from fruyaki.zones where id=(data->>'zone')::uuid and active;
      if not found then raise exception 'Selecciona un barrio de entrega disponible.'; end if;
      if length(trim(coalesce(data->>'address',''))) not between 5 and 350 then raise exception 'Escribe la dirección de entrega.'; end if;
      grand_total:=zone.fee;
    elsif state is distinct from 'retiro' then
      raise exception 'Selecciona retiro o entrega a domicilio.';
    end if;
    insert into fruyaki.orders(customer,method,zone,address,delivery_fee,request_id)
      values(person,state,zone.name,case when state='domicilio' then trim(data->>'address') end,grand_total,item_id)
      returning * into customer_order;
    for item in
      select (x->>'id')::uuid as id,sum(fruyaki.units(x->>'qty')) as qty,min(fruyaki.money(x->>'price')) as price,
        count(*) as occurrences from jsonb_array_elements(details) x group by 1
    loop
      select * into product from fruyaki.products where id=item.id and active;
      if not found then raise exception 'Un producto del carrito ya no está disponible.'; end if;
      if item.occurrences<>1 or item.qty not between 1 and 1000 then raise exception 'Revisa las cantidades del carrito.'; end if;
      if item.price<>product.price then raise exception 'Cambió un precio. Revisa el carrito y vuelve a enviar el pedido.'; end if;
      insert into fruyaki.lines(order_id,product_id,name,qty,price) values(customer_order.id,product.id,product.name,item.qty,product.price);
      grand_total:=grand_total+item.qty*product.price;
    end loop;
    if fruyaki.money(data->>'total') is distinct from grand_total then
      raise exception 'Cambió el total del pedido. Revisa el carrito y vuelve a enviarlo.';
    end if;
    update fruyaki.orders set total=grand_total where id=customer_order.id;
    perform fruyaki.set_order(customer_order,'pendiente',person);
    insert into fruyaki.notices(role,message) values
      ('administracion',format('Nuevo pedido #%s pendiente de confirmación',customer_order.number)),
      ('ventas',format('Nuevo pedido #%s pendiente de confirmación',customer_order.number));
    result:=jsonb_build_object('number',customer_order.number);
  when 'confirm','reassign','status','pay' then
    select * into customer_order from fruyaki.orders where id=row_id;
    if not found then raise exception 'Pedido no encontrado.'; end if;
    if action in ('confirm','reassign') then
      if (action='confirm' and customer_order.status <> 'pendiente')
        or (action='reassign' and customer_order.status not in ('confirmado','en_produccion')) then
        raise exception 'El pedido no se puede confirmar o reasignar en este estado.';
      end if;
      expected:=(data->>'date')::date;
      if expected is null or expected<business_date then raise exception 'Selecciona una fecha de entrega válida.'; end if;
      if action='reassign' then
        insert into fruyaki.inventory_log(lot_id,delta,kind,reference,actor)
          select a.lot_id,a.qty,'reserva_liberada',row_id,person from fruyaki.allocations a
          join fruyaki.lines li on li.id=a.line_id where li.order_id=row_id;
        delete from fruyaki.allocations a using fruyaki.lines li where a.line_id=li.id and li.order_id=row_id;
      end if;
      state:='confirmado';
      for item in select * from fruyaki.lines where order_id=row_id order by id loop
        remaining:=item.qty;
        for lot in
          select id,number,recipe_id,product_id,material_id,planned,actual,packed,date,responsible,status,required,
            actual_inputs,created_at,finished_at,cost
          from fruyaki.lot_stock l where l.product_id=item.product_id
          and (l.available>0 or (l.date between business_date and expected and
            (case when l.status='elaborado' then l.actual else l.planned end)>greatest(l.packed,l.reserved)))
          order by (l.available>0) desc,l.date,l.number
        loop
          select reserved into allocated from fruyaki.lot_stock where id=lot.id;
          packed_to_date:=greatest(lot.packed-allocated,0);
          quantity:=least(remaining,greatest(packed_to_date,
            case when lot.date between business_date and expected
              then (case when lot.status='elaborado' then lot.actual else lot.planned end)-allocated
              else 0 end));
          if quantity<=0 then continue; end if;
          if quantity>packed_to_date then state:='en_produccion'; end if;
          insert into fruyaki.allocations(line_id,lot_id,qty) values(item.id,lot.id,quantity);
          insert into fruyaki.inventory_log(lot_id,delta,kind,reference,actor)
            values(lot.id,-quantity,'reserva',row_id,person);
          remaining:=remaining-quantity;
          exit when remaining=0;
        end loop;
        if remaining>0 then raise exception 'Faltan % unidades de % para esa fecha.',remaining,item.name; end if;
      end loop;
      update fruyaki.orders set due=expected where id=row_id;
      if action='confirm' and state='en_produccion' then
        perform fruyaki.set_order(customer_order,'confirmado',person);
      end if;
      perform fruyaki.set_order(customer_order,state,person);
    elsif action='status' then
      state:=data->>'status';
      if not coalesce(case state
        when 'en_produccion' then customer_order.status='confirmado'
        when 'listo' then customer_order.status in ('confirmado','en_produccion')
        when 'en_entrega' then customer_order.status='listo' and customer_order.method='domicilio'
        when 'entregado' then (customer_order.status='listo' and customer_order.method='retiro') or customer_order.status='en_entrega'
        when 'rechazado' then customer_order.status='pendiente'
        when 'cancelado' then customer_order.status in ('pendiente','confirmado','en_produccion','listo')
        else false end,false) then raise exception 'Ese cambio de estado no está disponible.'; end if;
      if state='listo' and exists (
        select 1 from fruyaki.lines li join fruyaki.allocations a on a.line_id=li.id
        join fruyaki.lot_stock l on l.id=a.lot_id
        where li.order_id=row_id and l.packed<l.reserved
      ) then raise exception 'Todavía faltan unidades empacadas en un lote reservado.'; end if;
      if state='cancelado' and exists(select 1 from fruyaki.payments where order_id=row_id) then
        raise exception 'Este pedido tiene un pago registrado. No se puede cancelar desde esta versión.';
      end if;
      if state='cancelado' then
        insert into fruyaki.inventory_log(lot_id,delta,kind,reference,actor)
          select a.lot_id,a.qty,'reserva_liberada',row_id,person from fruyaki.allocations a
          join fruyaki.lines li on li.id=a.line_id where li.order_id=row_id;
      end if;
      perform fruyaki.set_order(customer_order,state,person);
    else
      if customer_order.status not in ('confirmado','en_produccion','listo','en_entrega','entregado') then
        raise exception 'Confirma el pedido antes de registrar el pago.';
      end if;
      if exists(select 1 from fruyaki.payments where order_id=row_id) then raise exception 'El pago ya está registrado.'; end if;
      amount:=fruyaki.money(data->>'amount');
      if amount<>customer_order.total then raise exception 'El pago debe ser por el importe completo del pedido.'; end if;
      insert into fruyaki.payments(order_id,method,amount,reference,actor)
      values(row_id,data->>'method',amount,trim(coalesce(data->>'reference','')),person);
    end if;
  end case;
  return result;
end;
$$;
