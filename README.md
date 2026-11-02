# Estadísticas de ventas · FacturaScripts **2017**

> ⚠️ **Esta versión es solo para FacturaScripts 2017** (2017.9 o posterior, con `facturacion_base`).
> Para FacturaScripts 2025 y 2026 usa **[JosraEstadisticas2025](https://github.com/Josraso/JosraEstadisticas2025)**.

Plugin `josraestadisticas`: estadísticas de ventas a partir de las facturas de cliente.

- **Comparativa** entre dos periodos por fechas exactas: contra el año anterior, contra el periodo anterior, un mes contra otro, un trimestre contra otro o fechas a mano.
- **Medida**: unidades, base imponible (sin IVA) o total (con IVA).
- **Ingresos separados**: ventas de productos, otros ingresos (portes, ecotasa), descuentos y devoluciones (rectificativas).
- **Productos** por categoría, producto, marca y referencia, con el **catálogo de PrestaShop** (árbol de categorías con marcar y desmarcar todas).
- **Clientes**: los mejores, nuevos, los que no han vuelto a comprar y por provincia.
- **Resumen** automático y exportación a CSV.

Se abre en **Informes > Estadísticas de ventas**.

## Instalación

1. Descarga el zip: **Code > Download ZIP**.
2. Descomprímelo en la carpeta `plugins/` de FacturaScripts y renombra la carpeta a `josraestadisticas`.
3. Actívalo en **Admin > Panel de control > Plugins**.
4. En **Estadísticas de ventas > Catálogo**, pon la URL de la tienda y una clave del webservice de PrestaShop con permiso GET en `products`, `combinations`, `categories` y `manufacturers`. Luego pulsa **Actualizar catálogo**.

Requisitos: PHP 7.2 o superior, con cURL.

## Actualizaciones

El plugin lleva `version_url` y `update_url` en su `facturascripts.ini`, así que FacturaScripts 2017 lo trata como cualquier plugin:

- Cuando hay una versión nueva en este repositorio, sale el aviso de actualizaciones en la barra superior (solo para administradores).
- Se actualiza desde **Admin > Actualizador**.

El aviso salta cuando sube el número `version` del `facturascripts.ini` de la rama `main`.

Autor: josra
