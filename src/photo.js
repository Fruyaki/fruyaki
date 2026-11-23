import { client } from './api.js';

const extensions = {'image/jpeg':'jpg','image/png':'png','image/webp':'webp'};

export async function productPhoto(file) {
  if (!file?.size) return null;
  if (!extensions[file.type] || file.size>5242880) {
    throw new Error('Selecciona una imagen JPG, PNG o WebP de hasta 5 MB.');
  }
  const hash = await crypto.subtle.digest('SHA-256',await file.arrayBuffer());
  const path = Array.from(new Uint8Array(hash),byte => byte.toString(16).padStart(2,'0')).join('')+'.'+extensions[file.type];
  const bucket = client.storage.from('fotos-productos');
  const result = await bucket.upload(path,file,{contentType:file.type});
  if (result.error && !['409','Duplicate','ResourceAlreadyExists'].some(code =>
    code===String(result.error.status) || code===String(result.error.statusCode) || code===result.error.error)) {
    throw new Error('No se pudo guardar la foto. Revisa tu conexión y vuelve a intentarlo.');
  }
  return 'fotos-productos/'+path;
}

export function publicPhoto(path) {
  if (path?.startsWith('https://')) return path;
  if (client && path?.startsWith('fotos-productos/')) {
    return client.storage.from('fotos-productos').getPublicUrl(path.slice('fotos-productos/'.length)).data.publicUrl;
  }
  return '';
}
