/* registro51.js — Lógica pura del contrato de 51 columnas de Captura de No Conformancias.
   Sin dependencias del DOM: funciona en el navegador y en Node (para pruebas).
   Contrato (orden): ver reordenar-hoja-51col-v19-2026-12-03.md.
   - Col 1 captura, 2 Tipo de orden, 3 Orden, 4 numero de parte, 5 QTY,
     6 No conformancia, 7 Fecha etiqueta, 8 Inspector, 9 almacen origen,
     10 nombre almacen, 11 Carpeta de evidencias, 12 qty rack, 13 buenas,
     14 malas, 15 pendientes, 16 historial cambios, 17-21 porqués,
     22 categoria del defecto, 23 Almacen que origina el defecto, 24 Estampa,
     25 comentarios, 26 Operador, 27 Causa raiz, 28 Disposicion,
     29 qty recibida, 30 buenas, 31 malas 2, 32 pendientes3, 33 retrabajos,
     34 scrap, 35 usar asi, 36 Fecha retrabajo terminado, 37 Inspector Entrega,
     38 Almacen Destino, 39 Fecha Boleta, 40 Descripcion Parte,
     41 Detalle Causa Raiz, 42 Inspector Dispone, 43 Buenas Acumuladas,
     44 Malas Acumuladas, 45 Ultima Causa Raiz, 46 Disposicion Terminada,
     47 Status Automatico, 48 Retornar al Proveedor, 49 Detalle de la Disposicion,
     50 Codigo Plato, 51 Area que Origina el Defecto.
   Reglas:
   - Registrar (paso 1) guarda con la disposición en blanco y pendientes = QTY,
     status «Pendiente por disposición».
   - Disposición simple: retrabajo = lote − scrap − usar así − retornar (solo
     lectura); buenas de disposición = 0; malas 2 = lote − buenas; pendientes3 =
     QTY − lote; Disposición = tipo único o «Mixta» si hay dos o más.
   - Contención: pendientes = qty rack − buenas − malas (0 si la suma supera el rack).
     Si el rack es 0, buenas, malas y pendientes quedan en 0: la contención es
     aparte de lo recibido (QTY).
   - Status (col 47), primera parte que falte en orden: pendientes3 > 0 →
     «Pendiente por disposición»; falta algún porqué (1–5) o la causa raíz →
     «Pendiente por 5 porqués»; falta el detalle de causa raíz o el inspector
     que dispone → «Pendiente por análisis»; nada falta → «Completado».
   - Disposición Terminada (col 46) = «SI» solo si pendientes3 = 0.
   - Inspector Entrega (col 37) = Inspector (col 8); Almacén Destino (col 38) =
     almacén origen (col 9). El catálogo de partes no trae descripciones:
     Descripcion Parte (col 40) conserva lo que el registro ya traiga.
   - Historial (col 16): «Creado por X el fecha y hora» al crear; al editar se
     agrega sin borrar y nunca queda vacío. */
(function (root) {
  "use strict";

  var COLUMNAS51 = ["captura", "Tipo de orden", "Orden", "numero de parte", "QTY",
    "No conformancia", "Fecha etiqueta", "Inspector", "almacen origen", "nombre almacen",
    "Carpeta de evidencias", "qty rack", "buenas", "malas", "pendientes",
    "historial cambios", "1 por que", "2 por que", "3 por que", "4 por que", "5 por que",
    "categoria del defecto", "Almacen que origina el defecto", "Estampa", "comentarios",
    "Operador", "Causa raiz", "Disposicion", "qty recibida", "buenas", "malas 2",
    "pendientes3", "retrabajos", "scrap", "usar asi", "Fecha retrabajo terminado",
    "Inspector Entrega", "Almacen Destino", "Fecha Boleta", "Descripcion Parte",
    "Detalle Causa Raiz", "Inspector Dispone", "Buenas Acumuladas", "Malas Acumuladas",
    "Ultima Causa Raiz", "Disposicion Terminada", "Status Automatico",
    "Retornar al Proveedor", "Detalle de la Disposicion",
    "Codigo Plato", "Area que Origina el Defecto"];

  var MAP6M = {
    "Máquina": "Máquina / Equipo",
    "Método": "Método: procedimiento, instrucciones, proceso",
    "Mano de Obra": "Mano de Obra / Personal: operador, capacitación, error humano",
    "Material": "Material: materia prima, componente, consumible",
    "Medio Ambiente": "Medio Ambiente: temperatura, humedad, iluminación, limpieza",
    "Medición": "Medición: instrumentos, calibración, sistema de inspección"
  };

  function num(v) { var n = parseInt(v, 10); return isNaN(n) ? 0 : n; }
  function txt(v) { return (v === null || v === undefined) ? "" : String(v).trim(); }

  function fechaHoraActual() {
    // DD/MM/YYYY HH:MM en America/Matamoros (zona de la hoja y de Carlos).
    var f = new Intl.DateTimeFormat("es-MX", {
      timeZone: "America/Matamoros", day: "2-digit", month: "2-digit", year: "numeric",
      hour: "2-digit", minute: "2-digit", hour12: false
    }).format(new Date());
    return f.replace(",", "");
  }
  function fechaHoyISO() {
    var p = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Matamoros", year: "numeric", month: "2-digit", day: "2-digit"
    }).formatToParts(new Date());
    var o = {}; p.forEach(function (x) { o[x.type] = x.value; });
    return o.year + "-" + o.month + "-" + o.day;
  }
  function fechaCapturaActual() {
    // Col 1: fecha y hora como la genera la página actual (es-MX, 24 h).
    return new Date().toLocaleString("es-MX", { hour12: false });
  }

  /* Sello de historial: «Creado por X el DD/MM/YYYY HH:MM». */
  function selloCreacion(identidad, fechaHora) {
    return "Creado por " + txt(identidad) + " el " + (fechaHora || fechaHoraActual());
  }
  /* Agrega una línea al historial sin borrar nada. Si estaba vacío, repone
     el sello de creación con la fecha de captura del registro. */
  function agregarAlHistorial(previo, lineaNueva, fechaCaptura) {
    var p = txt(previo);
    if (!p) {
      var base = fechaCaptura ? "Creado el " + txt(fechaCaptura) : "";
      return base ? base + "\n" + lineaNueva : lineaNueva;
    }
    return p + "\n" + lineaNueva;
  }

  /* Status (col 47) según la regla confirmada por Carlos. */
  function statusFor(f) {
    var qty = num(f.qty), lote = num(f.qtyRecibida);
    var pendientesDisp = qty - lote;
    if (qty <= 0 || pendientesDisp > 0) return "Pendiente por disposición";
    var porques = [f.porque1, f.porque2, f.porque3, f.porque4, f.porque5];
    var faltaPorque = porques.some(function (p) { return !txt(p); });
    if (faltaPorque || !txt(f.causaRaiz)) return "Pendiente por 5 porqués";
    if (!txt(f.detalleCausaRaiz) || !txt(f.inspectorDispone)) return "Pendiente por análisis";
    return "Completado";
  }

  /* «Va en la sección N de 5» según el status. */
  function seccionFor(status) {
    if (status === "Pendiente por disposición") return 2;
    if (status === "Pendiente por 5 porqués") return 4;
    if (status === "Pendiente por análisis") return 5;
    return 5; /* Completado */
  }

  /* Folio por marca de tiempo 24 h: yyyymmdd-hhmmss, único por registro.
     Estable: folio SharePoint en historial (col 16) o enlace Evidencias
     (col 11) si existe; si no, fecha/hora de captura (col 1); para un
     registro nuevo, ahora (America/Matamoros). */
  function pad2(n) { return ("0" + n).slice(-2); }
  function folioDeFecha(y, mo, d, h, mi, se) {
    return y + pad2(mo) + pad2(d) + "-" + pad2(h) + pad2(mi) + pad2(se || 0);
  }
  function folioAhora() {
    var p = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Matamoros", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false
    }).formatToParts(new Date());
    var o = {}; p.forEach(function (x) { o[x.type] = x.value; });
    return folioDeFecha(o.year, +o.month, +o.day, +o.hour % 24, +o.minute, +o.second);
  }
  function folioFor(valores) {
    if (Array.isArray(valores)) {
      var fuentes = [valores[15], valores[10]];
      for (var i = 0; i < fuentes.length; i++) {
        var m = String(fuentes[i] || "").match(/\b(20\d{6}-\d{6})\b/);
        if (m) return m[1];
      }
      var cap = String(valores[0] || "");
      var m2 = cap.match(/(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?/);
      if (m2) return folioDeFecha(m2[1], +m2[2], +m2[3], +m2[4], +m2[5], +(m2[6] || 0));
      m2 = cap.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?/);
      if (m2) return folioDeFecha(m2[3], +m2[2], +m2[1], +m2[4], +m2[5], +(m2[6] || 0));
      /* Historial «Creado el YYYY-MM-DD HH:MM» como respaldo. */
      m2 = String(valores[15] || "").match(/(\d{4})-(\d{2})-(\d{2})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?/);
      if (m2) return folioDeFecha(m2[1], +m2[2], +m2[3], +m2[4], +m2[5], +(m2[6] || 0));
    }
    return folioAhora();
  }
  /* Suma segundos a un folio para desduplicar sin perder el formato. */
  function folioMasSegundos(folio, segundos) {
    var m = String(folio).match(/^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})$/);
    if (!m) return folio;
    var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6] + segundos));
    return folioDeFecha(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(),
      d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds());
  }

  /* Tipo de disposición (col 28): tipo único o «Mixta» si hay dos o más.
     En blanco si todavía no se dispone nada (lote = 0). */
  function tipoDisposicion(f, retrabajo) {
    var lote = num(f.qtyRecibida);
    if (lote <= 0) return "";
    var tipos = [];
    if (retrabajo > 0) tipos.push("Retrabajo");
    if (num(f.scrap) > 0) tipos.push("Scrap");
    if (num(f.usarAsi) > 0) tipos.push("Usar así");
    if (num(f.retornar) > 0) tipos.push("Retornar al proveedor");
    if (tipos.length === 0) return "";
    if (tipos.length === 1) return tipos[0];
    return "Mixta";
  }

  /* Arma la fila de 51 valores en el orden de COLUMNAS51 a partir del
     formulario. Los valores derivados se calculan aquí (nunca se confía en
     lo que traiga la hoja para ellos). */
  function buildRegistro51(f) {
    f = f || {};
    var qty = num(f.qty);
    var lote = num(f.qtyRecibida);
    var scrap = num(f.scrap), usarAsi = num(f.usarAsi), retornar = num(f.retornar);
    var retrabajo = Math.max(0, lote - scrap - usarAsi - retornar);
    var dispBuenas = 0; /* modelo simple: buenas de disposición ocultas en 0 */
    var malas2 = Math.max(0, lote - dispBuenas);
    var pendientes3 = Math.max(0, qty - lote);
    var contBuenas = num(f.contBuenas), contMalas = num(f.contMalas);
    var qtyRack = num(f.qtyRack);
    var contPendientes = Math.max(0, qtyRack - contBuenas - contMalas);
    var status = statusFor(f);
    var valores = {
      "captura": txt(f.captura) || fechaCapturaActual(),
      "Tipo de orden": txt(f.tipoOrden) || "Cliente interno",
      "Orden": txt(f.orden).toUpperCase(),
      "numero de parte": txt(f.numeroParte),
      "QTY": qty,
      "No conformancia": txt(f.noConformancia),
      "Fecha etiqueta": txt(f.fechaEtiqueta),
      "Inspector": txt(f.inspector),
      "almacen origen": txt(f.almacenOrigen),
      "nombre almacen": txt(f.nombreAlmacen),
      "Carpeta de evidencias": txt(f.carpetaEvidencias),
      "qty rack": num(f.qtyRack),
      "buenas": contBuenas,
      "malas": contMalas,
      "pendientes": contPendientes,
      "historial cambios": txt(f.historial),
      "1 por que": txt(f.porque1), "2 por que": txt(f.porque2), "3 por que": txt(f.porque3),
      "4 por que": txt(f.porque4), "5 por que": txt(f.porque5),
      "categoria del defecto": txt(f.categoria6m),
      "Almacen que origina el defecto": txt(f.almacenOrigina),
      "Estampa": txt(f.estampa),
      "comentarios": txt(f.comentarios),
      "Operador": txt(f.operador),
      "Causa raiz": txt(f.causaRaiz),
      "Disposicion": tipoDisposicion(f, retrabajo),
      "qty recibida": lote,
      "buenas_disp": dispBuenas,
      "malas 2": malas2,
      "pendientes3": pendientes3,
      "retrabajos": retrabajo,
      "scrap": scrap,
      "usar asi": usarAsi,
      "Fecha retrabajo terminado": txt(f.fechaRetrabajo),
      "Inspector Entrega": txt(f.inspector),
      "Almacen Destino": txt(f.almacenOrigen),
      "Fecha Boleta": txt(f.fechaBoleta),
      "Descripcion Parte": txt(f.descripcionParte),
      "Detalle Causa Raiz": txt(f.detalleCausaRaiz),
      "Inspector Dispone": txt(f.inspectorDispone),
      "Buenas Acumuladas": txt(f.buenasAcum),
      "Malas Acumuladas": txt(f.malasAcum),
      "Ultima Causa Raiz": txt(f.ultimaCausa),
      "Disposicion Terminada": pendientes3 === 0 && qty > 0 ? "SI" : "NO",
      "Status Automatico": status,
      "Retornar al Proveedor": retornar,
      "Detalle de la Disposicion": txt(f.detalleDisposicion),
      "Codigo Plato": txt(f.codigoPlato),
      "Area que Origina el Defecto": txt(f.area)
    };
    var registro = [];
    var buenasVistas = 0;
    COLUMNAS51.forEach(function (c) {
      if (c === "buenas") {
        buenasVistas++;
        registro.push(buenasVistas === 1 ? valores["buenas"] : valores["buenas_disp"]);
        return;
      }
      registro.push(valores[c] !== undefined && valores[c] !== null ? valores[c] : "");
    });
    return registro;
  }

  /* Convierte una fila de la hoja (valores por posición, 51) al formulario. */
  function formDesdeFila(valores) {
    function g(i) { return valores[i] === undefined || valores[i] === null ? "" : valores[i]; }
    return {
      captura: g(0), tipoOrden: g(1), orden: g(2), numeroParte: g(3), qty: g(4),
      noConformancia: g(5), fechaEtiqueta: g(6), inspector: g(7),
      almacenOrigen: g(8), nombreAlmacen: g(9), carpetaEvidencias: g(10),
      qtyRack: g(11), contBuenas: g(12), contMalas: g(13), contPendientes: g(14),
      historial: g(15), porque1: g(16), porque2: g(17), porque3: g(18),
      porque4: g(19), porque5: g(20), categoria6m: g(21), almacenOrigina: g(22),
      estampa: g(23), comentarios: g(24), operador: g(25), causaRaiz: g(26),
      disposicion: g(27), qtyRecibida: g(28), dispBuenas: g(29), dispMalas: g(30),
      dispPendientes: g(31), retrabajo: g(32), scrap: g(33), usarAsi: g(34),
      fechaRetrabajo: g(35), inspectorEntrega: g(36), almacenDestino: g(37),
      fechaBoleta: g(38), descripcionParte: g(39), detalleCausaRaiz: g(40),
      inspectorDispone: g(41), buenasAcum: g(42), malasAcum: g(43),
      ultimaCausa: g(44), dispTerminada: g(45), status: g(46),
      retornar: g(47), detalleDisposicion: g(48),
      codigoPlato: g(49), area: g(50)
    };
  }

  var api = {
    COLUMNAS51: COLUMNAS51, MAP6M: MAP6M,
    buildRegistro51: buildRegistro51, formDesdeFila: formDesdeFila,
    statusFor: statusFor, seccionFor: seccionFor, folioFor: folioFor,
    folioAhora: folioAhora, folioMasSegundos: folioMasSegundos,
    selloCreacion: selloCreacion, agregarAlHistorial: agregarAlHistorial,
    fechaHoraActual: fechaHoraActual, fechaHoyISO: fechaHoyISO,
    fechaCapturaActual: fechaCapturaActual, num: num, txt: txt
  };
  root.NCR51 = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
