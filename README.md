# Jaque_line · Women collection

Web de la tienda Jaque_line (Carrer del Cardenal Tedeschini 15, Barcelona): catálogo de vestidos, jeans y complementos, y un panel para que la tienda suba las prendas desde el móvil.

- **`index.html`**: la web pública. Catálogo con filtros, ficha de cada prenda y botones para preguntar por Instagram, WhatsApp o email. Debajo, el mapa para venir a la tienda.
- **`admin.html`**: el panel de la tienda. Se entra con el correo de la tienda (llega un enlace, sin contraseña). Desde aquí se añaden prendas con fotos del móvil, se cambian precios y tallas, y se marcan como reservadas o vendidas.

Mientras `js/config.js` no tenga los datos de Supabase, la web enseña prendas de ejemplo.

## Cómo añade prendas la tienda
1. Abre `…/admin.html` en el móvil y, la primera vez, pulsa **Enviarme el enlace**. Abre el correo y pulsa el enlace en el mismo móvil.
2. **＋ Añadir prenda** → **Hacer o elegir fotos** → nombre, precio, tipo y tallas → **Guardar**.
3. Cuando se vende algo, pulsa **Vendido** en la lista. Aparece como «Agotado» al final del catálogo.
4. Para tenerlo como app: en el móvil, menú del navegador → **Añadir a pantalla de inicio**.

## Caja registradora (`caja/`)
Una caja para el portátil de la tienda: vender, inventario por talla y color, ventas del día, cierre de caja y ticket en la impresora térmica (Z58B, papel de 58 mm).
Funciona **sin internet**: todo se guarda en el portátil y se sube solo a Supabase cuando vuelve la conexión.

**Ponerla en marcha (una vez):**
1. En Supabase → **SQL Editor** pega `supabase/caja.sql` → **Run**.
2. Instala la impresora en Windows con su driver (suele llamarse *POS-58*) y ponla como **impresora predeterminada**.
3. En el portátil, con internet, descarga `caja/crear-acceso-directo.bat` y ábrelo: crea el icono **Caja Jaque_line** en el escritorio.
4. Abre la caja → **⚙️ Ajustes** → **Enviarme el enlace** → abre el correo en ese portátil y pulsa el enlace. Desde ahí ya abre sin internet.
5. En **⚙️ Ajustes** se cambia el logo, los textos, el NIF y el tamaño del ticket, con vista previa.

Si al cobrar sale la ventana de imprimir, es que el navegador ya estaba abierto: pulsa **Imprimir**, o cierra el navegador y abre la caja desde el icono.

## Puesta en marcha (una sola vez)

### 1. Supabase
1. En [supabase.com](https://supabase.com), crea un proyecto nuevo (gratis).
2. **SQL Editor** → pega `supabase/schema.sql` → **Run**. Crea las tablas, el bucket de fotos y deja como administradora el correo de la tienda.
3. **Authentication → Users → Add user → Send invitation** (o *Create new user* con *Auto confirm*) con `ch.jacqueline.store@gmail.com`.
4. **Authentication → Sign In / Providers**: desactiva **Allow new users to sign up**.
5. **Authentication → URL Configuration**: en **Site URL** y **Redirect URLs** pon la dirección de la web (paso 3), por ejemplo `https://take-ph.github.io/jaqueline/admin.html`.
6. **Settings → API Keys**: copia la URL del proyecto y la clave **publishable** en `js/config.js`.

### 2. Personalizar
Todo lo que se ve (nombre, lema, dirección, Instagram, WhatsApp, correo) está en `js/config.js`.

### 3. GitHub Pages
**Settings → Pages** → *Branch* `main`, carpeta `/ (root)` → **Save**.

## Estructura
```
index.html          catálogo público
admin.html          panel de la tienda
css/estilo.css      estilo de la web
css/admin.css       estilo del panel
js/config.js        datos de la tienda y de Supabase  ← lo único que hay que tocar
js/db.js            lee y guarda en Supabase (y prendas de ejemplo)
js/catalogo.js      lógica del catálogo
js/admin.js         lógica del panel
supabase/schema.sql tablas, fotos y seguridad
supabase/caja.sql   ventas y stock de la caja
caja/               la caja registradora
```
