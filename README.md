# Captura de No Conformancias

Página pública para capturar y consultar no conformancias. La guarda en
Google Sheets (hoja `tblRegistros`, 41 columnas) y las fotos en Drive
(carpeta por OC) a través de un Apps Script.

## Archivos

- `index.html` — la página. Se publica con GitHub Pages.
- `Codigo.gs` — el backend (Apps Script). Acciones: `ping`,
  `guardarFoto`, `guardarRegistro` y `leerRegistros`.

## Publicar la página

1. En el repositorio: **Settings → Pages → Source: Deploy from a branch →
   main / (root) → Save**.
2. La página queda en
   `https://crunchy101892-art.github.io/captura-no-conformancias/`.

## Conectar el backend

1. En [script.google.com](https://script.google.com) crea un proyecto y
   pega todo el `Codigo.gs`.
2. **Implementar → Nueva implementación → Tipo: Aplicación web**,
   **Ejecutar como: Yo**, **Quién tiene acceso: Cualquier usuario**.
3. Copia la URL que termina en `/exec` y escríbela en el bloque `CONFIG`
   (`APPS_SCRIPT_URL`) de `index.html`, o pégala en el campo
   «Conexión con Apps Script» de la página.

Cada cambio al `Codigo.gs` necesita una **Nueva implementación** para que
la URL `/exec` use la versión nueva.
