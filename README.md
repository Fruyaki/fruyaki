# Fruyaki

Tienda y panel de trabajo para dorayakis de machica con mermeladas artesanales. La tienda y el panel funcionan en celular y computadora. Los datos comerciales se guardan en Supabase, una base de datos en internet. El catálogo empieza vacío.

## Primer uso

1. Entra con la cuenta administradora. En **Configuración**, registra productos, precios y fotos. Añade los barrios y las tarifas de entrega del norte de Quito. El retiro aparece desde el inicio y la entrega se ofrece cuando hay algún barrio activo.
2. En **Compras e inventario**, crea los ingredientes en gramos, las mermeladas que luego se usarán como relleno y los proveedores. Registra las compras y pulsa **Recibir compra** cuando lleguen. Si el conteo físico difiere, usa **Corregir** y explica el motivo.
3. En **Producción y empaque**, registra una receta por preparación. Indica el rendimiento de un lote y los gramos de cada ingrediente. Crea una orden con fecha, cantidad y responsable. La orden conserva el cálculo original de la receta.
4. Producción registra lo que realmente consumió y obtuvo. Una mermelada elaborada queda disponible como ingrediente. Los dorayakis elaborados se ofrecen para entrega inmediata después del empaque. Para empacar, abre el lote y registra la cantidad, la presentación y la ubicación.
5. El cliente crea su cuenta, confirma el correo, agrega sabores al carrito y elige retiro o entrega. Puede seguir el estado y los avisos en **Mis pedidos**.
6. En **Pedidos y ventas → Pedidos**, pulsa **Aceptar pedido** y confirma la fecha, o pulsa **Rechazar pedido** si no puedes atenderlo. Al aceptar, el sistema aparta unidades de lotes empacados o programados a tiempo. Si una elaboración rinde menos, usa **Reasignar disponibilidad** desde el pedido para buscar otro lote o acordar una nueva fecha. Para marcar el pedido como listo ya deben estar empacadas las unidades apartadas.
7. Usa el correo del pedido para acordar los datos de retiro, entrega o pago si hace falta. En **Pedidos y ventas → Cobros**, registra el pago cuando recibas el importe completo y consulta los cobros anteriores. Para tarjeta, Fruyaki necesita un medio de cobro externo.
8. En **Configuración → Personal**, invita a cada persona con acceso de producción o ventas. La persona elige su contraseña desde el enlace que recibe. Puedes cambiar o desactivar su acceso desde la misma lista.

Los pedidos aceptados pasan de Pendiente a Confirmado y pueden avanzar a En producción, Listo, En entrega y Entregado. En un retiro, el estado puede pasar de Listo directamente a Entregado. Solo se puede rechazar un pedido pendiente. El cliente ve el estado Rechazado en su historial y recibe un aviso en la tienda. La cancelación de un pedido sin pago libera su reserva. Los reembolsos quedan fuera de esta versión. Por eso conviene registrar el pago cuando la fecha y las unidades estén confirmadas. Si un pedido ya pagado necesita reembolso, el administrador debe atenderlo antes de operar un ajuste sobre sus registros.

## Accesos

| Acceso | Permisos |
| --- | --- |
| Administración | Productos, barrios, equipo, insumos, compras, recetas, órdenes, empaque, pedidos, pagos y movimientos. |
| Producción | Insumos, proveedores, compras y recepciones, correcciones y movimientos de inventario, recetas, órdenes, elaboración y empaque. Al empacar un producto publicado, sus unidades libres aparecen como disponibles en la tienda. |
| Ventas | Aceptación y rechazo de pedidos, fechas, reservas, seguimiento de entrega, cobros y avisos relacionados. |
| Cliente | Catálogo, carrito, pedidos propios y avisos sobre esos pedidos. |

Las correcciones y recepciones dejan un historial. El costo por gramo se calcula con el valor de las existencias y de la compra recibida. El costo de elaborar mermelada pasa al inventario de mermeladas cuando se registra su rendimiento. El resumen de ventas suma los cobros recibidos. Los pedidos pendientes quedan fuera de ese total.

## Configuración de la publicación

La puesta en marcha es guiada, desde el navegador. Fruyaki usa un repositorio privado de **GitHub** para el código, **Supabase** para cuentas, datos y fotos, y un proyecto de carga directa en **Cloudflare Pages** para mostrar la web. Una tarea de GitHub comprueba el código, aplica los cambios de base de datos pendientes y publica el sitio en ese orden. Si la actualización de la base de datos falla, la tarea se detiene antes de publicar. El flujo también puede iniciarse desde la pestaña **Actions** de GitHub con el botón **Run workflow**.

La primera puesta en marcha requiere estos pasos, que se realizan uno a la vez:

1. Crear un repositorio privado y conectar el acceso para subir el código y su historial.
2. Crear el proyecto gratuito en Supabase y preparar el correo de cuentas. Usar un correo exclusivo para el negocio, con verificación en dos pasos y una clave de aplicación, si el servicio lo permite. Esa clave se introduce en la configuración de correo de Supabase.
3. Crear el proyecto gratuito de carga directa en Cloudflare Pages y comprobar su dirección pública `pages.dev`.
4. Guardar en GitHub la configuración indicada en la tabla. Los datos privados van en **Secrets**, el espacio que GitHub reserva para credenciales. Los valores se guardan en el repositorio privado. La tarea publica cuando la variable `FRUYAKI_PUBLICAR` vale `si`.
5. Configurar en Supabase la dirección de la tienda y el enlace autorizado para confirmar cuentas. Ejecutar la primera publicación, crear la cuenta administradora con el mismo correo guardado en GitHub y confirmar el correo. Volver a ejecutar la tarea para habilitar administración. Comprobar el alta de cliente, la recuperación de contraseña y las invitaciones antes de abrir el catálogo.

| Dónde | Datos que necesita |
| --- | --- |
| Variables del repositorio en GitHub | `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLIC_KEY` identifican la base y permiten que la web llame a las operaciones públicas. `SUPABASE_PROJECT_REF` identifica el proyecto. `FRUYAKI_SITE_ORIGIN` es la dirección de la tienda sin barra final. `CLOUDFLARE_ACCOUNT_ID` y `CLOUDFLARE_PAGES_PROJECT` indican a qué cuenta y proyecto publicar. |
| Secretos de GitHub | `SUPABASE_DB_URL` es el enlace del agrupador de conexiones en modo sesión con su contraseña y conexión cifrada. `SUPABASE_ACCESS_TOKEN` autoriza publicar la función de invitación. `SUPABASE_SERVICE_KEY` usa la clave privada `service_role` y habilita la primera cuenta administradora. `FRUYAKI_ADMIN_EMAIL` es el correo de esa cuenta. `CLOUDFLARE_API_TOKEN` autoriza a publicar en Pages. |
| Ajustes de Supabase | Dirección del sitio, enlace autorizado y configuración del servicio de correo. Si se usa la opción piloto de Gmail, la clave de aplicación se guarda únicamente aquí. |

Las contraseñas de los usuarios las administra Supabase. Los correos, nombres, direcciones, historiales, datos de proveedores y claves reales se configuran o registran en sus servicios correspondientes. La tarea de GitHub publica el código, las reglas de la base de datos y el sitio. Las fotos subidas desde el panel son públicas y se deben usar para mostrar productos.

### Límites prácticos

- Cloudflare Pages Free permite hasta 500 compilaciones al mes desde Pages. La actualización preparada por este proyecto usa minutos de GitHub Actions. El dominio `pages.dev` es gratuito. [Cloudflare Pages](https://developers.cloudflare.com/pages/platform/limits/)
- GitHub Free ofrece 2.000 minutos mensuales de automatización para repositorios privados en ejecutores estándar. [Uso de GitHub Actions](https://docs.github.com/billing/concepts/product-billing/github-actions)
- Supabase Free incluye 500 MB de base de datos, 1 GB para archivos y hasta 50.000 usuarios activos al mes. El proyecto puede pausarse después de una semana de inactividad. El correo integrado se limita al equipo del proyecto. Validar la entrega del correo alternativo es un paso previo a abrir la tienda. [Supabase](https://supabase.com/pricing) · [Correo externo](https://supabase.com/docs/guides/auth/auth-smtp)
- Falta validar un cobro externo con tarjeta si el negocio elige ofrecerlo. El sitio registra cobros recibidos por transferencia o por tarjeta fuera de la app.

## Para quien mantenga el código

`src/` contiene la tienda, el panel y los formularios. `supabase/migrations/` contiene la estructura de datos y las operaciones que verifican cada permiso. `supabase/functions/personal/` implementa la invitación de personal. `.github/workflows/publicar.yml` comprueba y publica una versión. Las pruebas usan cuentas y datos reservados para pruebas con el dominio `example.invalid`.

Para desarrollo, `npm test` ejecuta la prueba de base de datos y `npm run build` comprueba que la web se puede preparar para publicar. Los ejemplos de configuración de desarrollo están en `.env.example`. La base productiva vive en Supabase y conserva los datos entre actualizaciones.
