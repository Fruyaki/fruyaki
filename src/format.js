const escapes = {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'};

export const escape = value => String(value ?? '').replace(/[&<>"']/g, char => escapes[char]);
export const usd = value => new Intl.NumberFormat('es-EC',{style:'currency',currency:'USD'}).format(Number(value) || 0);
export const grams = value => new Intl.NumberFormat('es-EC',{maximumFractionDigits:3}).format(value);
export const date = value => value ? new Intl.DateTimeFormat('es-EC',{
  dateStyle:'medium',timeZone:'America/Guayaquil'
}).format(new Date(value.length === 10 ? value + 'T12:00:00-05:00' : value)) : 'Sin fecha';
export const today = () => new Intl.DateTimeFormat('en-CA',{
  year:'numeric', month:'2-digit', day:'2-digit', timeZone:'America/Guayaquil'
}).format(new Date());
export const statusName = value => ({
  pendiente:'Pendiente', confirmado:'Confirmado', en_produccion:'En producción', elaborado:'Elaborado',
  listo:'Listo', en_entrega:'En entrega', entregado:'Entregado', cancelado:'Cancelado', rechazado:'Rechazado',
  recibido:'Recibido', administracion:'Administración', produccion:'Producción', ventas:'Ventas',
  cliente:'Cliente', inactivo:'Inactivo', transferencia:'Transferencia', tarjeta:'Tarjeta',
  domicilio:'A domicilio', retiro:'Retiro', ingrediente:'Ingrediente', mermelada:'Mermelada',
  recepcion:'Recepción de compra', correccion:'Corrección', consumo:'Consumo', empaque:'Empaque',
  reserva:'Reserva de pedido', reserva_liberada:'Reserva liberada',
  mermelada_elaborada:'Mermelada elaborada', dorayakis_elaborados:'Dorayakis elaborados'
})[value] || value;
export const badge = value => `<span class="badge badge-${escape(value)}">${escape(statusName(value))}</span>`;

export function button(label, action, id = '', className = '', accessibleName = '') {
  return `<button type="button" class="button ${className}" data-action="${action}" data-id="${escape(id)}" ${accessibleName ? `aria-label="${escape(accessibleName)}"` : ''}>${escape(label)}</button>`;
}

export function field(label, name, options = {}) {
  const {
    value = '', type = 'text', required = true,
    min, max, step, length, autocomplete, placeholder, disabled
  } = options;
  const settings = [
    required ? 'required' : '', disabled ? 'disabled' : '',
    min === undefined ? '' : `min="${min}"`, max === undefined ? '' : `max="${max}"`,
    step === undefined ? '' : `step="${step}"`, length === undefined ? '' : `maxlength="${length}"`,
    autocomplete ? `autocomplete="${autocomplete}"` : '',
    type === 'password' && name==='password' && autocomplete==='new-password' ? 'minlength="8"' : '',
    placeholder ? `placeholder="${escape(placeholder)}"` : ''
  ].join(' ');
  if (type === 'checkbox') {
    return `<label class="check"><input name="${name}" type="checkbox" ${value ? 'checked' : ''}> ${escape(label)}</label>`;
  }
  return `<label>${escape(label)}${type === 'textarea'
    ? `<textarea name="${name}" ${settings}>${escape(value)}</textarea>`
    : `<input name="${name}" type="${type}" value="${escape(value)}" ${settings}>`}</label>`;
}

export function select(label, name, options, value = '', { required = true, disabled = false } = {}) {
  return `<label>${escape(label)}<select aria-label="${escape(label)}" name="${name}" ${required ? 'required' : ''} ${disabled ? 'disabled' : ''}>
    <option value="">Selecciona una opción</option>${options.map(item =>
      `<option value="${escape(item.id)}" ${item.id === value ? 'selected' : ''}>${escape(item.name)}</option>`
    ).join('')}
  </select></label>`;
}

export function table(headers, rows, empty = 'Todavía no hay registros.') {
  return rows.length ? `<div class="table-scroll" tabindex="0"><table>
    <thead><tr>${headers.map(header => `<th scope="col">${escape(header)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(row => `<tr>${row.map(value => `<td>${value}</td>`).join('')}</tr>`).join('')}</tbody>
  </table></div>` : `<p class="empty-inline">${escape(empty)}</p>`;
}

export const list = (data,key) => data?.[key] ?? [];
