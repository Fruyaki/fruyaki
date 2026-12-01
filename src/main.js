import './style.css';
import { client, message, rpc, unwrap } from './api.js';
import { button, escape, usd } from './format.js';
import { componentRow, operation, prepareOperation, updateEstimate } from './operations.js';
import { productPhoto } from './photo.js';
import { noticeList, orderDetail, panel } from './panel.js';
import { authForm, cartForm, deliveryFee, store } from './store.js';

const root = document.querySelector('#app');
const modal = document.querySelector('#modal');
const feedback = document.querySelector('#feedback');
const staffPages = ['dashboard','supply','production','orders','configuration','notices'];
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

function readCart() {
  try {
    const raw = JSON.parse(localStorage.getItem('fruyaki-cart') || '{}');
    return Object.fromEntries(Object.entries(raw).filter(([id,qty]) => uuid.test(id) && Number.isInteger(qty) && qty>0 && qty<=1000));
  } catch {
    return {};
  }
}

function storeCart() {
  try { localStorage.setItem('fruyaki-cart',JSON.stringify(state.cart)); } catch { /* El carrito sigue disponible en esta pestaña. */ }
}

const state = {
  page:'shop', tab:'', catalog:{products:[],zones:[]}, dashboard:null,
  user:null, cart:readCart(), checkout:{method:'retiro',zone:'',address:''},
  loading:Boolean(client), catalogError:false, returnToCart:false, routeToAccount:false
};
let confirmationTimer;
let accountVersion = 0;
let recovery = new URLSearchParams(location.hash.slice(1)).get('type') === 'recovery'
  || new URLSearchParams(location.hash.slice(1)).get('type') === 'invite';
let busy = false;
let retryable;
const authTitles = {login:'Iniciar sesión',signup:'Crear cuenta',reset:'Recuperar contraseña',newPassword:'Crea tu contraseña'};

function render() {
  root.innerHTML = staffPages.includes(state.page) && state.dashboard?.profile.role !== 'cliente' && state.dashboard
    ? panel(state)
    : store(state);
}

function open(title,body,identity='') {
  modal.dataset.identity = identity;
  modal.innerHTML = `<div class="dialog-top"><h2 id="dialog-title">${escape(title)}</h2>
    <button type="button" class="button close-button" aria-label="Cerrar ventana" data-action="close">×</button></div>
    <div class="dialog-body">${body}</div>`;
  if (!modal.open) modal.showModal();
  else modal.querySelector('input:not([type=hidden]),select,button').focus();
}

function notify(text) {
  clearTimeout(confirmationTimer);
  feedback.textContent = text;
  feedback.classList.add('visible');
  confirmationTimer = setTimeout(() => feedback.classList.remove('visible'),4700);
}

function navigate(page,tab='') {
  state.page=page;
  state.tab=tab;
  render();
  window.scrollTo(0,0);
}

function toAccount() {
  const role = state.dashboard?.profile.role;
  if (!role) return;
  if (role==='cliente' && state.returnToCart) {
    state.returnToCart=false;
    navigate('shop');
    openCart();
  } else {
    navigate(role==='cliente' ? 'orders-page' : 'dashboard');
  }
}

function auth(mode) {
  if (!client) return open('Iniciar sesión','<p>La tienda todavía está en preparación. Las cuentas estarán disponibles cuando Fruyaki conecte su base de datos.</p>');
  open(authTitles[mode],authForm(mode),'auth');
}

async function loadCatalog() {
  if (!client) return;
  try {
    state.catalog = await rpc('catalog');
    state.catalogError = false;
  } catch {
    state.catalogError = true;
  } finally {
    state.loading = false;
  }
}

async function loadDashboard() {
  if (!state.user) return;
  const version = accountVersion;
  const dashboard = await rpc('dashboard');
  if (version === accountVersion) state.dashboard = dashboard;
}

async function refresh() {
  await Promise.all([loadCatalog(),loadDashboard()]);
  render();
}

async function session(session) {
  const user = session?.user;
  if (!user) {
    if (state.user) {
      accountVersion++;
      state.user=null;
      state.dashboard=null;
      state.checkout={method:'retiro',zone:'',address:''};
      retryable=null;
      navigate('shop');
    }
    return;
  }
  const version=++accountVersion;
  state.user=user;
  try {
    await loadDashboard();
    if (version!==accountVersion) return;
    if (recovery) auth('newPassword');
    else if (state.routeToAccount || state.returnToCart || state.dashboard.profile.role!=='cliente') {
      state.routeToAccount=false;
      toAccount();
    } else render();
  } catch (error) {
    if (version!==accountVersion) return;
    if (error?.code==='P0001') {
      await client.auth.signOut({scope:'local'});
      notify('Esta cuenta no tiene acceso.');
    } else {
      render();
      notify(message(error));
    }
  }
}

function openCart() {
  open('Tu carrito',cartForm(state),'cart');
}
function cartUpdate(id,delta) {
  const amount=(state.cart[id] || 0)+delta;
  if (amount>1000) return notify('El máximo por producto es de 1.000 unidades.');
  if (amount<=0) delete state.cart[id];
  else state.cart[id]=amount;
  storeCart();
  render();
  if (modal.dataset.identity==='cart' && modal.open) openCart();
  else if (delta>0) notify('Producto añadido al carrito.');
}

function showOrder(id) {
  const order = state.dashboard.orders.find(order => order.id===id);
  if (order) open('Pedido #'+order.number,orderDetail(state.dashboard,id),'order');
}

function updateCheckout(form) {
  state.checkout={method:form.elements.method.value,zone:form.elements.zone.value,address:form.elements.address.value};
  const show=state.checkout.method==='domicilio';
  form.querySelector('#delivery-fields').hidden=!show;
  form.elements.zone.required=show;
  form.elements.address.required=show;
  const subtotal=Object.entries(state.cart).reduce((sum,[id,qty]) =>
    sum+Number(state.catalog.products.find(p => p.id===id)?.price || 0)*qty,0);
  form.querySelector('#cart-total').textContent=usd(subtotal+deliveryFee(state));
}

async function submit(action,data) {
  const signature=JSON.stringify([action,data]);
  if (retryable?.signature!==signature) retryable={signature,token:crypto.randomUUID()};
  const token=retryable.token;
  try {
    const output=await rpc('submit',{
      action,data:action==='place_order' ? {...data,request_id:token} : data,token
    });
    retryable=null;
    return output;
  } catch(error) {
    // Un error de validación confirma que la base no procesó la solicitud.
    if (error?.code==='P0001' || /^2[23]/.test(error?.code || '')) retryable=null;
    throw error;
  }
}

document.addEventListener('input',event => {
  const form=event.target.form;
  if (form?.dataset.form==='checkout') updateCheckout(form);
  if (form?.querySelector('#recipe-estimate')) updateEstimate(form,state.dashboard);
});

document.addEventListener('click',async event => {
  const control=event.target.closest('[data-action]');
  if (!control || busy) return;
  const {action,id}=control.dataset;
  try {
    switch(action) {
      case 'shop': navigate('shop'); break;
      case 'about':
        navigate('about');
        document.querySelector('#sobre-nosotros')?.focus({preventScroll:true});
        break;
      case 'catalog':
        if (state.page!=='shop') navigate('shop');
        document.querySelector('#catalogo')?.scrollIntoView({behavior:'smooth'});
        document.querySelector('#catalogo')?.focus({preventScroll:true});
        break;
      case 'panel': navigate('dashboard'); break;
      case 'panel-page': navigate(id); break;
      case 'orders-page':
        await loadDashboard();
        if (!state.dashboard) throw new Error('La sesión todavía se está preparando.');
        toAccount();
        break;
      case 'tab': renderTab(id,control); break;
      case 'cart': openCart(); break;
      case 'add':
      case 'add-one': cartUpdate(id,1); break;
      case 'remove-one': cartUpdate(id,-1); break;
      case 'close': modal.close(); break;
      case 'login-cart': state.returnToCart=true; auth('login'); break;
      case 'login':
      case 'signup':
      case 'reset': auth(action); break;
      case 'logout':
        unwrap(await client.auth.signOut({scope:'local'}));
        notify('Sesión cerrada.');
        break;
      case 'refresh': await refresh(); notify('Información actualizada.'); break;
      case 'order-detail': showOrder(id); break;
      case 'customer-notices': open('Tus avisos',noticeList(state.dashboard),'notices'); break;
      case 'read_notice':
        await submit('read_notice',{notice:id});
        await loadDashboard();
        if (modal.open && modal.dataset.identity==='notices') open('Tus avisos',noticeList(state.dashboard),'notices');
        render();
        break;
      case 'component':
        modal.querySelector('#components').insertAdjacentHTML('beforeend',componentRow(state.dashboard.materials,true));
        modal.querySelector('.component-row:last-child select').focus();
        break;
      case 'remove-component': control.closest('.component-row').remove(); break;
      default: {
        if (!state.dashboard) return;
        const details=operation(action,id,state.dashboard);
        if (!details) return;
        open(details.title,details.body,'operation');
        const form=modal.querySelector('form');
        if (form) updateEstimate(form,state.dashboard);
      }
    }
  } catch(error) {
    notify(message(error));
  }
});

function renderTab(id,control) {
  state.tab=id;
  render();
  root.querySelector(`[data-action="tab"][data-id="${control.dataset.id}"]`)?.focus();
}

async function accountForm(mode,fields) {
  const redirectTo=location.origin+'/';
  if (mode==='login') {
    state.routeToAccount=true;
    try {
      const result=unwrap(await client.auth.signInWithPassword({email:fields.email.trim(),password:fields.password}));
      modal.close();
      await session(result.session);
    } catch (error) {
      state.routeToAccount=false;
      throw error;
    }
  } else if (mode==='signup') {
    if (!fields.name.trim()) throw new Error('Escribe cómo te llamas.');
    unwrap(await client.auth.signUp({
      email:fields.email.trim(),password:fields.password,options:{emailRedirectTo:redirectTo,data:{name:fields.name.trim()}}
    }));
    open('Revisa tu correo','<p>Si tu cuenta está disponible, recibirás un enlace para confirmar el correo. Revisa también la carpeta de mensajes no deseados.</p>'+button('Volver a iniciar sesión','login','','secondary'));
  } else if (mode==='reset') {
    unwrap(await client.auth.resetPasswordForEmail(fields.email.trim(),{redirectTo}));
    open('Revisa tu correo','<p>Si existe una cuenta con ese correo, recibirás un enlace para elegir otra contraseña.</p>'+button('Volver a iniciar sesión','login','','secondary'));
  } else {
    unwrap(await client.auth.updateUser({password:fields.password}));
    recovery=false;
    modal.close();
    toAccount();
    notify('Contraseña guardada.');
  }
}

document.addEventListener('submit',async event => {
  const form=event.target;
  if (!form.dataset.form) return;
  event.preventDefault();
  if (busy) return;
  busy=true;
  const submitButton=form.querySelector('button:not([type]),button[type="submit"]');
  if (submitButton) submitButton.disabled=true;
  const errorBox=form.querySelector('.form-error');
  if (errorBox) errorBox.textContent='';
  try {
    const kind=form.dataset.form;
    if (kind==='operation') {
      const action=form.dataset.operation;
      const data=prepareOperation(form);
      if (action==='product') {
        const uploaded=await productPhoto(data.upload);
        const previous=state.dashboard.products.find(product => product.id===data.id)?.photo;
        if (uploaded) data.photo=uploaded;
        else if (!data.photo && !data.remove_photo && previous?.startsWith('fotos-productos/')) data.photo=previous;
        delete data.upload;
        delete data.remove_photo;
      }
      if (action==='invite') {
        const response=await client.functions.invoke('personal',{body:data});
        if (response.error) {
          const body=await response.error.context?.json?.().catch(() => null);
          throw new Error(body?.error || 'No se pudo enviar la invitación.');
        }
        notify(response.data.kind==='existente' ? 'El acceso de la invitación ya está guardado.' : 'Invitación enviada.');
      } else {
        await submit(action,data);
        notify('Cambios guardados.');
      }
      modal.close();
      await refresh().catch(() => notify('Cambios guardados. Actualiza la página para verlos.'));
      if (['confirm','reassign','status','pay'].includes(action)) showOrder(data.id);
    } else if (kind==='checkout') {
      updateCheckout(form);
      const lines=Object.entries(state.cart).map(([id,qty]) => ({id,qty,price:state.catalog.products.find(p => p.id===id)?.price}));
      if (lines.some(line => line.price===undefined)) throw new Error('Retira del carrito los productos que ya no están disponibles.');
      const totals=lines.reduce((sum,line) => sum+Math.round(Number(line.price)*100)*line.qty,Math.round(deliveryFee(state)*100));
      const order=await submit('place_order',{...state.checkout,lines,total:(totals/100).toFixed(2)});
      state.cart={};
      state.checkout={method:'retiro',zone:'',address:''};
      storeCart();
      modal.close();
      await refresh().catch(() => {});
      navigate('orders-page');
      notify('Pedido #'+order.number+' recibido.');
    } else {
      await accountForm(kind,Object.fromEntries(new FormData(form)));
    }
  } catch (error) {
    if (errorBox?.isConnected) errorBox.textContent=message(error);
    else notify(message(error));
    if (form.dataset.form==='checkout' && error.code==='P0001' && error.message.startsWith('Cambió')) {
      await loadCatalog();
      render();
      openCart();
      modal.querySelector('.form-error').textContent=message(error);
    }
  } finally {
    if (submitButton) submitButton.disabled=false;
    busy=false;
  }
});

modal.addEventListener('cancel',event => {
  if (busy || recovery && modal.dataset.identity==='auth') event.preventDefault();
});

if (client) {
  client.auth.onAuthStateChange((event,data) => {
    if (event==='PASSWORD_RECOVERY') recovery=true;
    if (['INITIAL_SESSION','SIGNED_OUT','PASSWORD_RECOVERY'].includes(event) || event==='SIGNED_IN' && !state.user && !busy) {
      setTimeout(() => { void session(data); },0);
    }
  });
  if (new URLSearchParams(location.hash.slice(1)).has('error')) {
    notify('El enlace ya no es válido. Solicita uno nuevo.');
  }
  void loadCatalog().then(render);
}
render();
