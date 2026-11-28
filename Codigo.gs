/**
 * Codigo.gs — Apps Script para "Archivo Apps Script con Cámara"
 *
 * 1. En https://script.google.com crea un proyecto nuevo y pega TODO este archivo.
 * 2. Cambia SHEET_ID y DRIVE_FOLDER_ID solo si usas otra hoja u otra carpeta.
 * 3. Implementar > Nueva implementación > Tipo: Aplicación web
 *    Ejecutar como: Yo | Quién tiene acceso: Cualquier usuario
 * 4. Copia la URL que termina en /exec y pégala en el HTML, en el campo
 *    "URL de tu Apps Script".
 *
 * El HTML le manda JSON con Content-Type text/plain (así Apps Script no
 * bloquea la petición) y este script responde siempre JSON.
 * Acciones: ping, guardarFoto, guardarRegistro y leerRegistros.
 */

// ---- CONFIGURACIÓN (ya viene con tu hoja y tu carpeta de Drive) ----
var SHEET_ID = '1JIfS81ZkPZcasPiAKO8PEqloNngY_gPda4gWlTVvCYo';
var SHEET_NAME = 'tblRegistros';
var DRIVE_FOLDER_ID = '1h7sWY1LBAO6wkVY78uDLCpNX2LfU2LII'; // Carpeta "No Conformancias - Fotos"

// 41 columnas de tblRegistros, en orden
var COLUMNAS = ['captura','Tipo de orden','Orden','numero de parte','QTY',
  'No conformancia','Fecha etiqueta','Inspector','almacen origen','nombre almacen',
  'foto1','foto2','foto3','foto4','foto5','qty rack','buenas','malas','pendientes',
  'historial cambios','1 por que','2 por que','3 por que','4 por que','5 por que',
  'categoria del defecto','Almacen que origina el defecto','Estampa','comentarios',
  'Operador','Causa raiz','Disposicion','qty recibida','buenas','malas 2',
  'pendientes3','retrabajos','scrap','usar asi','Fecha retrabajo terminado',
  '__PowerAppsId__'];

function doGet(e) {
  return json_({ ok: true, mensaje: 'Apps Script de No Conformancias activo' });
}

function doPost(e) {
  try {
    var datos = JSON.parse(e.postData.contents || '{}');
    if (datos.accion === 'ping') {
      return json_({ ok: true, mensaje: 'Conexión OK' });
    }
    if (datos.accion === 'guardarFoto') {
      return json_(guardarFoto_(datos));
    }
    if (datos.accion === 'guardarRegistro') {
      return json_(guardarRegistro_(datos.registro || {}));
    }
    if (datos.accion === 'leerRegistros') {
      return json_(leerRegistros_());
    }
    return json_({ ok: false, error: 'Acción no reconocida: ' + datos.accion });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  }
}

// Guarda una foto (base64) en Drive, en la subcarpeta de su OC.
// Acepta el formato que manda archivo_appscript_con_camara.html
// (imagenBase64, mimeType, nombre, nota) y también el anterior
// (fotoBase64, mime, orden), para que cualquiera de los dos funcione.
// datos: { orden?, fotoBase64?, imagenBase64?, mime?, mimeType?, nombre?, nota? }
// Devuelve { ok, enlace, url, enlaceDescarga, id, nombreArchivo }
function guardarFoto_(datos) {
  var b64 = datos.imagenBase64 || datos.fotoBase64;
  if (!b64) return { ok: false, error: 'No llegó la foto' };
  // La OC puede venir en 'orden', o al inicio del nombre del archivo
  // (el HTML usa el campo "Nombre para las fotos" como prefijo, ej. OC1234567).
  var orden = String(datos.orden || '');
  if (!orden) {
    var m = String(datos.nombre || '').match(/OC\d{7}/i);
    if (m) orden = m[0].toUpperCase();
  }
  if (!orden) orden = 'SIN-OC';
  orden = orden.replace(/[^A-Za-z0-9_-]/g, '');
  var carpetaRaiz = DriveApp.getFolderById(DRIVE_FOLDER_ID);
  var carpetaOC = carpetaPorNombre_(carpetaRaiz, orden);
  var bytes = Utilities.base64Decode(String(b64).split(',').pop());
  var blob = Utilities.newBlob(bytes, datos.mimeType || datos.mime || 'image/jpeg',
    datos.nombre || (orden + '_' + new Date().getTime() + '.jpg'));
  var archivo = carpetaOC.createFile(blob);
  archivo.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  var enlace = 'https://drive.google.com/file/d/' + archivo.getId() + '/view';
  return {
    ok: true,
    enlace: enlace,
    url: enlace,
    enlaceDescarga: 'https://drive.google.com/uc?export=download&id=' + archivo.getId(),
    id: archivo.getId(),
    nombreArchivo: archivo.getName()
  };
}

// Guarda un registro como fila nueva en tblRegistros.
// registro: arreglo con los valores en el orden de COLUMNAS (así lo
// manda el index de GitHub, para que las dos columnas "buenas" —
// Contención y Disposición — no se pisen), o un objeto con las claves
// de COLUMNAS (compatibilidad con versiones anteriores).
function guardarRegistro_(registro) {
  var hoja = SpreadsheetApp.openById(SHEET_ID).getSheetByName(SHEET_NAME);
  var fila;
  if (Array.isArray(registro)) {
    fila = COLUMNAS.map(function (col, i) { return registro[i] != null ? registro[i] : ''; });
  } else {
    fila = COLUMNAS.map(function (col) { return registro[col] || ''; });
  }
  hoja.appendRow(fila);
  return { ok: true, fila: hoja.getLastRow() };
}

// Lee tblRegistros y devuelve encabezados + filas (las más recientes
// primero), con el número de fila de cada registro en la hoja.
// Devuelve { ok, columnas, total, registros:[{fila, valores:[41]}] }.
// Máximo 500 registros por respuesta.
function leerRegistros_() {
  var hoja = SpreadsheetApp.openById(SHEET_ID).getSheetByName(SHEET_NAME);
  var valores = hoja.getDataRange().getValues();
  if (valores.length < 2) return { ok: true, columnas: COLUMNAS, total: 0, registros: [] };
  var zona = Session.getScriptTimeZone();
  var filas = [];
  for (var i = 1; i < valores.length; i++) {
    var f = valores[i];
    var vacia = true;
    for (var j = 0; j < f.length; j++) { if (String(f[j]).trim() !== '') { vacia = false; break; } }
    if (vacia) continue;
    var vals = COLUMNAS.map(function (c, k) {
      var v = f[k];
      if (v == null) return '';
      if (Object.prototype.toString.call(v) === '[object Date]') {
        return Utilities.formatDate(v, zona, 'yyyy-MM-dd HH:mm');
      }
      return String(v);
    });
    filas.push({ fila: i + 1, valores: vals });
  }
  filas.reverse();
  return { ok: true, columnas: COLUMNAS, total: filas.length, registros: filas.slice(0, 500) };
}

// Busca la subcarpeta por nombre y la crea si no existe.
function carpetaPorNombre_(padre, nombre) {
  var it = padre.getFoldersByName(nombre);
  if (it.hasNext()) return it.next();
  return padre.createFolder(nombre);
}

// Respuesta JSON (text/plain para que el HTML no tenga problemas de CORS).
function json_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
