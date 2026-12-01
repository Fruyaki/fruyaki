import { badge, button, date, escape, field, select, statusName, usd } from './format.js';

import { publicPhoto } from './photo.js';

export const brand = `<span class="brand">Fruyaki<span class="brand-dot">.</span><small>DORAYAKIS ARTESANALES</small></span>`;

export function store(state) {
  const { catalog, user, page, dashboard } = state;
  const role = dashboard?.profile.role;
  const cartSize = Object.values(state.cart).reduce((sum,qty) => sum+qty,0);
  const navLabel = user ? (role && role !== 'cliente' ? 'Panel interno' : 'Mis pedidos') : 'Iniciar sesión';
  const navigation = user && role && role !== 'cliente' ? 'panel' : user ? 'orders-page' : 'login';
  return `<div class="shop">
    <header class="shop-header"><div class="shell header-inner">
      <button class="brand-button" data-action="shop" aria-label="Inicio de Fruyaki">${brand}</button>
      <nav aria-label="Tienda">
        <button class="nav-link" data-action="catalog">Catálogo</button>
        <button class="nav-link" data-action="about" ${page === 'about' ? 'aria-current="page"' : ''}>Sobre nosotros</button>
        ${button(navLabel,navigation,'','quiet')}
        ${button('Carrito ('+cartSize+')','cart','','basket-button')}
      </nav>
    </div></header>
    <main>${page === 'about' ? aboutPage() : page === 'orders-page' ? ordersPage(dashboard) : storefront(catalog,state.loading,state.catalogError)}</main>
    <footer class="shop-footer"><div class="shell"><div>${brand}</div><p>Quito, Ecuador<br>Retiro y entrega en el norte de Quito</p>${user ? button('Cerrar sesión','logout','','quiet') : button('Acceso del personal','login','','quiet')}</div></footer>
  </div>`;
}

function aboutPage() {
  return `<section class="about-page shell" aria-labelledby="sobre-nosotros">
    <h1 id="sobre-nosotros" tabindex="-1">Sobre nosotros</h1>
    <p>Somos Fruyaki. Elaboramos en Quito dorayakis de machica y los rellenamos con mermeladas artesanales de fruta.</p>
    <p>Puedes hacer tu pedido en línea para retirarlo o recibirlo a domicilio en el norte de Quito.</p>
    ${button('Ver catálogo','catalog','','primary')}
  </section>`;
}

function storefront(catalog, loading, error) {
  return `<section class="hero">
    <div class="shell hero-inner">
      <div class="hero-copy">
        <p class="kicker"><span></span> Hechos en Quito</p>
        <h1>Dorayakis<br>con <em>sabor a fruta.</em></h1>
        <p class="hero-description">Suaves dorayakis de machica, rellenos de mermeladas artesanales.</p>
        ${button('Ver catálogo','catalog','','hero-button')}
      </div>
      <div class="hero-art" aria-hidden="true">
        <div class="art-ring"></div><div class="art-shadow"></div>
        <div class="cake cake-one"><i></i><b></b></div><div class="cake cake-two"><i></i><b></b></div>
        <div class="berry berry-one"></div><div class="berry berry-two"></div><div class="berry berry-three"></div>
        <div class="leaf leaf-one"></div><div class="leaf leaf-two"></div>
        <div class="spark spark-a">✧</div><div class="spark spark-b">✦</div><div class="spark spark-c">✧</div>
      </div>
    </div>
  </section>
  <section class="shop-catalog shell" id="catalogo" tabindex="-1">
    <div class="catalog-heading"><div><p class="kicker">Para pedir</p><h2>Elige tus sabores</h2></div><span class="service-label">Retiro o entrega a domicilio</span></div>
    ${error ? '<p class="catalog-empty">No pudimos cargar el catálogo. Vuelve a intentarlo en un momento.</p>'
    : loading ? '<p class="catalog-empty">Cargando el catálogo…</p>'
    : catalog.products.length ? `<div class="product-grid">${catalog.products.map(productCard).join('')}</div>`
    : '<div class="catalog-empty"><span aria-hidden="true">✧</span><div><strong>El catálogo está en preparación</strong><p>Los sabores aparecerán aquí cuando estén publicados.</p></div></div>'}
  </section>`;
}

function productCard(product) {
  const available = Number(product.available) > 0;
  const photo = publicPhoto(product.photo);
  const description = product.description ? `<p>${escape(product.description)}</p>` : '';
  return `<article class="product-card">
    ${photo ? `<img src="${escape(photo)}" alt="" loading="lazy">` : ''}
    <div class="product-details">
      <p class="kicker">${escape(product.flavor)}</p><h3>${escape(product.name)}</h3>${description}
      <p class="availability ${available ? 'is-available' : ''}">${available ? gramsLabel(product.available) : product.planned ? 'Por encargo' : 'Agotado'}</p>
      <div class="product-footer"><strong>${usd(product.price)}</strong>${available || product.planned
        ? button('Añadir','add',product.id,'primary')
        : '<span class="muted">Sin existencias</span>'}</div>
    </div>
  </article>`;
}

function gramsLabel(qty) {
  return qty===1 ? '1 unidad disponible' : qty+' unidades disponibles';
}

export function cartForm(state) {
  const byId = new Map(state.catalog.products.map(product => [product.id,product]));
  const items = Object.entries(state.cart).map(([id,qty]) => ({product:byId.get(id),id,qty}));
  const subtotal = items.reduce((sum,{product,qty}) => sum+Number(product?.price || 0)*qty,0);
  const zones = state.catalog.zones.map(zone => ({id:zone.id,name:zone.name+' · '+usd(zone.fee)}));
  if (!items.length) return '<p>Tu carrito está vacío.</p>';
  return `<div class="cart-lines">${items.map(({product,id,qty}) => `<article class="cart-item">
    <div><strong>${escape(product?.name || 'Producto retirado')}</strong><p>${product ? usd(product.price)+' por unidad' : 'Retíralo para continuar.'}</p></div>
    <div class="stepper">${button('−','remove-one',id,'icon-button','Quitar una unidad de '+(product?.name || 'este producto'))}<span>${qty}</span>${product ? button('+','add-one',id,'icon-button','Añadir una unidad de '+product.name) : ''}</div>
  </article>`).join('')}</div>
  ${state.dashboard?.profile.role === 'cliente' ? `<form data-form="checkout">
    ${select('Forma de entrega','method',[{id:'retiro',name:'Retiro'},...(zones.length ? [{id:'domicilio',name:'Entrega a domicilio'}] : [])],state.checkout.method)}
    <div id="delivery-fields" ${state.checkout.method==='domicilio' ? '' : 'hidden'}>
      ${select('Barrio','zone',zones,state.checkout.zone,{required:state.checkout.method==='domicilio'})}
      ${field('Dirección de entrega','address',{value:state.checkout.address, length:350, autocomplete:'street-address',required:state.checkout.method==='domicilio'})}
    </div>
    <div class="order-total"><span>Total estimado</span><strong id="cart-total">${usd(subtotal+deliveryFee(state))}</strong></div>
    <p class="muted">Ventas confirmará la disponibilidad y te indicará cómo pagar.</p>
    <button class="button primary wide" ${items.some(item => !item.product) ? 'disabled' : ''}>Enviar pedido</button>
    <p class="form-error" role="alert"></p>
  </form>` : `<div class="order-total"><span>Subtotal</span><strong>${usd(subtotal)}</strong></div>
    ${state.user ? '<p>Los pedidos de la tienda requieren una cuenta de cliente.</p>' : button('Inicia sesión para pedir','login-cart','','primary wide')}`}`;
}
export function deliveryFee(state) {
  return state.checkout.method==='domicilio' ? Number(state.catalog.zones.find(zone => zone.id===state.checkout.zone)?.fee || 0) : 0;
}

function ordersPage(dashboard) {
  const entries = dashboard?.orders || [];
  return `<section class="shell customer-orders">
    <div class="page-title"><div><p class="kicker">Tu cuenta</p><h1>Mis pedidos</h1></div>${button('Ver avisos','customer-notices','','secondary')}</div>
    ${entries.length ? entries.map(order => `<article class="customer-order">
      <div class="order-heading"><div><h2>Pedido #${order.number}</h2><p>${date(order.created_at)} · ${escape(statusName(order.method))}</p></div>${badge(order.status)}</div>
      <ul class="line-list">${order.lines.map(line => `<li><span>${line.qty} × ${escape(line.name)}</span><strong>${usd(line.price*line.qty)}</strong></li>`).join('')}
      ${order.method==='domicilio' ? `<li><span>Entrega · ${escape(order.zone)}</span><strong>${usd(order.delivery_fee)}</strong></li>` : ''}</ul>
      ${order.due ? '<p>Fecha acordada · '+date(order.due)+'</p>' : order.status==='pendiente' ? '<p>A la espera de la confirmación de Fruyaki.</p>' : ''}
      <div class="order-total"><span>${order.payment ? 'Pago recibido' : 'Total'}</span><strong>${usd(order.total)}</strong></div>
      <details><summary>Historial del pedido</summary><ul>${order.history.map(entry => `<li>${escape(statusName(entry.status))} · ${date(entry.date)}</li>`).join('')}</ul></details>
    </article>`).join('') : '<p class="catalog-empty">Todavía no tienes pedidos.</p>'}
  </section>`;
}

export function authForm(mode, error = '') {
  const mail = field('Correo electrónico','email',{type:'email',autocomplete:'email',length:254});
  const name = field('Nombres','name',{autocomplete:'name',length:120});
  const password = field('Contraseña','password',{
    type:'password',autocomplete:mode === 'login' ? 'current-password' : 'new-password',length:128
  });
  const content = {
    login: [mail+password,'Entrar',button('Crear cuenta','signup','','quiet')+button('Olvidé mi contraseña','reset','','quiet')],
    signup: [name+mail+password,'Crear cuenta',button('Ya tengo cuenta','login','','quiet')],
    reset: [mail,'Enviar enlace',button('Volver a iniciar sesión','login','','quiet')],
    newPassword: ['<p>Elige una contraseña de al menos ocho caracteres.</p>'+password,'Guardar contraseña','']
  }[mode];
  return `<form data-form="${mode}">${content[0]}<button class="button primary wide">${content[1]}</button><p class="form-error" role="alert">${escape(error)}</p></form><div class="auth-links">${content[2]}</div>`;
}
