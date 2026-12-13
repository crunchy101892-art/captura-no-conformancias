/* app.js — Captura de No Conformancias (front end Google Stitch + backend v19).
   Diseńo: Marmon Industrial NCR (Stitch). Datos: catálogos completos
   (catalogos.js) y backend Apps Script v19 (51 columnas, registro51.js).
   La app NO despliega nada: es un archivo estático que se sirve tal cual.
   Flujo: asistente de 5 pasos (1 Registro, 2 Disposición, 3 Contención,
   4 5 porqués, 5 Análisis) + Revisión; REGISTRAR guarda en el paso 1 como
   Pendiente; el QR (?fila=N) reabre el registro para editarlo. */
(function () {
  "use strict";

  var APPS_SCRIPT_URL = "https://script.google.com/macros/s/AKfycbyBWzY-HPBPaANkl12ypWt0gK2EXYdEC4QiYYB5KI3zmhH_LsJf8AJD4_SBNX_b25ZWhg/exec";
  var FALLBACK_URL = "https://captura-no-conformancias.pages.dev/";

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s === null || s === undefined ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function num(v) { var n = parseInt(v, 10); return isNaN(n) ? 0 : n; }
  function txt(v) { return (v === null || v === undefined) ? "" : String(v).trim(); }

  /* ---------------- transporte al backend ---------------- */
  function postAppsScript(payload) {
    return fetch(APPS_SCRIPT_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(payload)
    }).then(function (r) {
      return r.text().then(function (t) {
        var datos = null;
        try { datos = t ? JSON.parse(t) : null; } catch (e) { /* sin JSON */ }
        if (!r.ok) throw new Error("El servicio respondió HTTP " + r.status);
        if (!datos) throw new Error("El servicio no respondió como se esperaba.");
        if (datos.ok === false) throw new Error(datos.error || "El servicio devolvió un error.");
        return datos;
      });
    });
  }

  /* ---------------- estado ---------------- */
  var state = {
    registros: [],        // [{fila, valores, folio}]
    editFila: null,       // fila en edición (null = registro nuevo)
    fotos: [],            // {blob, url, estado, nombre}
    carpetaEvidencias: "",
    tipoOrden: "Cliente interno",
    identidad: { email: "", nombre: "" },
    vistaActual: "inicio",
    tableroStatus: "",   // filtro por tarjeta KPI: "", "Pendiente", "Completado", "Scrap"
    extra: {}             // campos que el asistente no captura (se conservan al editar)
  };

  function nuevoExtra() {
    return { captura: "", historial: "", fechaRetrabajo: "", fechaBoleta: "",
             descripcionParte: "", buenasAcum: "", malasAcum: "", ultimaCausa: "" };
  }
  state.extra = nuevoExtra();

  /* ---------------- identidad (sello «Creado por X el fecha y hora») ---------------- */
  function sesionIdentidad() {
    return state.identidad.email || state.identidad.nombre || "";
  }
  function pintarSesion() {
    var sel = $("sesion-nombre");
    if (!sel) return;
    var actual = state.identidad.nombre || "";
    if (!sel.options.length) {
      var ph = document.createElement("option");
      ph.value = ""; ph.textContent = "Seleccionar quién registra…";
      sel.appendChild(ph);
      CATALOGOS.inspectores.forEach(function (i) {
        var o = document.createElement("option");
        o.value = i.nombre + " - " + i.locacion;
        o.textContent = i.nombre + " - " + i.locacion;
        sel.appendChild(o);
      });
      var otro = document.createElement("option");
      otro.value = "__otro"; otro.textContent = "Otro…";
      sel.appendChild(otro);
    }
    sel.value = actual || "";
    var otroInput = $("sesion-otro");
    if (otroInput) otroInput.style.display = (actual === "__otro") ? "" : "none";
    var em = $("sesion-email");
    if (em) {
      em.textContent = state.identidad.email
        ? "Inicio de sesión con Cloudflare Access (correo verificado): " + state.identidad.email
        : "Inicio de sesión por nombre (lo escribiste tú).";
    }
  }
  function resolverIdentidad() {
    try {
      state.identidad.nombre = localStorage.getItem("nc_sesion_nombre") || "";
    } catch (e) { state.identidad.nombre = ""; }
    pintarSesion();
    // Correo de Cloudflare Access cuando la app está servida en Pages.
    try {
      fetch("/identidad", { credentials: "same-origin" })
        .then(function (r) { return r.json(); })
        .then(function (j) {
          if (j && j.email) {
            state.identidad.email = j.email;
            pintarSesion();
          }
        })
        .catch(function () { /* sin Access: se usa el nombre elegido */ });
    } catch (e) { /* file:// u otro origen */ }
  }

  /* ---------------- vistas ---------------- */
  var VISTAS = ["inicio", "paso1", "paso2", "paso3", "paso4", "paso5",
                "revision", "consultar", "detalle", "tableros"];
  function mostrarVista(nombre) {
    VISTAS.forEach(function (v) {
      var sec = $("view-" + v);
      if (sec) sec.hidden = (v !== nombre);
    });
    state.vistaActual = nombre;
    window.scrollTo(0, 0);
    if (nombre === "inicio") renderInicio();
    if (nombre === "consultar") renderConsultar();
    if (nombre === "tableros") renderTableros();
    if (nombre === "paso2") entrarPaso2();
    if (nombre === "paso3") subtituloPaso("paso3-sub", leerFormulario());
    if (nombre === "paso4") subtituloPaso("paso4-sub", leerFormulario());
    if (nombre === "paso5") subtituloPaso("paso5-sub", leerFormulario());
    if (nombre === "revision") renderRevision();
  }
  function subtituloPaso(id, form) {
    var el = $(id);
    if (!el) return;
    var folio = state.editFila ? folioDeFila(state.editFila) : "Nuevo";
    el.textContent = folio + " · Parte " + (form.numeroParte || "—") +
      " · QTY " + (form.qty || "—");
  }

  /* ---------------- catálogos ---------------- */
  function llenarSelect(sel, items, placeholder) {
    if (!sel) return;
    sel.innerHTML = "";
    var ph = document.createElement("option");
    ph.value = ""; ph.textContent = placeholder || "Seleccionar…";
    sel.appendChild(ph);
    items.forEach(function (it) {
      var o = document.createElement("option");
      if (typeof it === "string") { o.value = it; o.textContent = it; }
      else { o.value = it.v; o.textContent = it.t; if (it.n) o.setAttribute("data-nombre", it.n); }
      sel.appendChild(o);
    });
  }
  function llenarCatalogos() {
    llenarSelect($("select-parte"), CATALOGOS.partes, "Seleccionar número de parte…");
    llenarSelect($("select-nc"), CATALOGOS.noConformancias, "Seleccionar no conformidad…");
    llenarSelect($("select-inspector"),
      CATALOGOS.inspectores.map(function (i) {
        return { v: i.nombre + " - " + i.locacion, t: i.nombre + " - " + i.locacion };
      }), "Seleccionar inspector…");
    llenarSelect($("select-almacen"),
      CATALOGOS.almacenes.map(function (a) {
        return { v: a.codigo, t: a.codigo + " — " + a.nombre, n: a.nombre };
      }), "Seleccionar almacén…");
    llenarSelect($("an-almacen"),
      CATALOGOS.almacenes.map(function (a) {
        return { v: a.codigo, t: a.codigo + " — " + a.nombre };
      }), "Seleccionar almacén…");
    llenarSelect($("an-estampa"), CATALOGOS.estampas, "Seleccionar estampa…");
    llenarSelect($("an-inspector"),
      CATALOGOS.inspectores.map(function (i) {
        return { v: i.nombre + " - " + i.locacion, t: i.nombre + " - " + i.locacion };
      }), "Seleccionar inspector que dispone…");
    // Filtros de Consultar.
    llenarSelect($("f-nc"), CATALOGOS.noConformancias, "Todas");
    llenarSelect($("f-almacen"),
      CATALOGOS.almacenes.map(function (a) { return { v: a.codigo, t: a.codigo }; }),
      "Todos");
    llenarSelect($("f-almacen-origina"),
      CATALOGOS.almacenes.map(function (a) { return { v: a.codigo, t: a.codigo }; }),
      "Todos");
    llenarSelect($("f-parte"), CATALOGOS.partes, "Todos");
    llenarSelect($("f-tipo"),
      [{ v: "Proceso", t: "Proceso" }, { v: "Cliente interno", t: "Cliente interno" }],
      "Todos");
    llenarSelect($("t-tipo"),
      [{ v: "Proceso", t: "Proceso" }, { v: "Cliente interno", t: "Cliente interno" }],
      "Todos los tipos");
    llenarSelect($("t-almacen"),
      CATALOGOS.almacenes.map(function (a) { return { v: a.codigo, t: a.codigo }; }),
      "Todos los almacenes");
    llenarSelect($("t-6m"),
      ["Máquina", "Método", "Mano de Obra", "Material", "Medio Ambiente", "Medición"],
      "Todos los 6M");
    // Meses y semanas ISO para Consultar.
    var meses = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
                 "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
    llenarSelect($("f-mes"), meses.map(function (m, i) {
      return { v: String(i + 1), t: m };
    }), "Todos");
    var sems = [];
    for (var s = 1; s <= 53; s++) sems.push("Sem " + s);
    llenarSelect($("f-semana"), sems, "Todas");
    llenarSelect($("t-periodo"),
      [{ v: "semana", t: "Semana actual" }, { v: "mes", t: "Mes actual" },
       { v: "todo", t: "Todo" }], "Periodo");
  }

  /* ---------------- formulario del asistente ---------------- */
  function leerFormulario() {
    var almacen = CATALOGOS.almacenes.filter(function (a) {
      return a.codigo === $("select-almacen").value;
    })[0];
    return {
      captura: state.extra.captura,
      tipoOrden: state.tipoOrden,
      orden: $("input-oc").value,
      fechaEtiqueta: $("input-fecha").value,
      codigoPlato: $("input-plato").value,
      qty: $("input-qty").value,
      numeroParte: $("select-parte").value,
      noConformancia: $("select-nc").value,
      inspector: $("select-inspector").value,
      almacenOrigen: $("select-almacen").value,
      nombreAlmacen: almacen ? almacen.nombre : "",
      carpetaEvidencias: state.carpetaEvidencias,
      qtyRack: $("cont-rack").value,
      contBuenas: $("cont-buenas").value,
      contMalas: $("cont-malas").value,
      historial: state.extra.historial,
      porque1: $("pq1").value, porque2: $("pq2").value, porque3: $("pq3").value,
      porque4: $("pq4").value, porque5: $("pq5").value,
      categoria6m: $("select-6m").value,
      almacenOrigina: $("an-almacen").value,
      estampa: $("an-estampa").value,
      comentarios: $("an-comentarios").value,
      operador: $("an-operador").value,
      causaRaiz: $("an-causa").value,
      qtyRecibida: $("disp-lote").value,
      scrap: $("disp-scrap").value,
      usarAsi: $("disp-usar-asi").value,
      retornar: $("disp-retornar").value,
      detalleDisposicion: $("disp-detalle").value,
      fechaRetrabajo: state.extra.fechaRetrabajo,
      fechaBoleta: state.extra.fechaBoleta,
      descripcionParte: state.extra.descripcionParte,
      detalleCausaRaiz: $("an-detalle").value,
      inspectorDispone: $("an-inspector").value,
      buenasAcum: state.extra.buenasAcum,
      malasAcum: state.extra.malasAcum,
      ultimaCausa: state.extra.ultimaCausa,
      area: $("an-area").value
    };
  }
  function llenarFormulario(f) {
    state.tipoOrden = f.tipoOrden || "Cliente interno";
    pintarTipoOrden();
    $("input-oc").value = f.orden || "";
    $("input-fecha").value = (f.fechaEtiqueta || "").slice(0, 10) || NCR51.fechaHoyISO();
    $("input-plato").value = f.codigoPlato || "";
    $("input-qty").value = f.qty === "" || f.qty === null ? "" : f.qty;
    $("select-parte").value = f.numeroParte || "";
    $("select-nc").value = f.noConformancia || "";
    $("select-inspector").value = f.inspector || "";
    $("select-almacen").value = f.almacenOrigen || "";
    actualizarNombreAlmacen();
    $("cont-rack").value = f.qtyRack === "" || f.qtyRack === null ? "" : f.qtyRack;
    $("cont-buenas").value = f.contBuenas === "" || f.contBuenas === null ? "" : f.contBuenas;
    $("cont-malas").value = f.contMalas === "" || f.contMalas === null ? "" : f.contMalas;
    $("pq1").value = f.porque1 || ""; $("pq2").value = f.porque2 || "";
    $("pq3").value = f.porque3 || ""; $("pq4").value = f.porque4 || "";
    $("pq5").value = f.porque5 || "";
    $("select-6m").value = f.categoria6m || "";
    actualizar6m();
    $("an-almacen").value = f.almacenOrigina || "";
    $("an-estampa").value = f.estampa || "";
    $("an-comentarios").value = f.comentarios || "";
    $("an-operador").value = f.operador || "";
    $("an-causa").value = f.causaRaiz || "";
    $("an-detalle").value = f.detalleCausaRaiz || "";
    $("an-inspector").value = f.inspectorDispone || "";
    $("an-area").value = f.area || "";
    $("disp-lote").value = f.qtyRecibida === "" || f.qtyRecibida === null ? "" : f.qtyRecibida;
    $("disp-scrap").value = f.scrap === "" || f.scrap === null ? "" : f.scrap;
    $("disp-usar-asi").value = f.usarAsi === "" || f.usarAsi === null ? "" : f.usarAsi;
    $("disp-retornar").value = f.retornar === "" || f.retornar === null ? "" : f.retornar;
    $("disp-detalle").value = f.detalleDisposicion || "";
    state.extra = {
      captura: f.captura || "", historial: f.historial || "",
      fechaRetrabajo: f.fechaRetrabajo || "", fechaBoleta: f.fechaBoleta || "",
      descripcionParte: f.descripcionParte || "", buenasAcum: f.buenasAcum || "",
      malasAcum: f.malasAcum || "", ultimaCausa: f.ultimaCausa || ""
    };
    state.carpetaEvidencias = f.carpetaEvidencias || "";
    state.fotos = [];
    pintarFotos();
    actualizarDisp();
    actualizarCont();
  }
  function nuevoRegistro() {
    state.editFila = null;
    state.extra = nuevoExtra();
    state.carpetaEvidencias = "";
    state.fotos = [];
    state.tipoOrden = "Cliente interno";
    pintarTipoOrden();
    var f = {
      tipoOrden: "Cliente interno", orden: "", fechaEtiqueta: NCR51.fechaHoyISO(),
      codigoPlato: "", qty: "", numeroParte: "", noConformancia: "", inspector: "",
      almacenOrigen: "", qtyRack: "", contBuenas: "", contMalas: "",
      porque1: "", porque2: "", porque3: "", porque4: "", porque5: "",
      categoria6m: "", almacenOrigina: "", estampa: "", comentarios: "",
      operador: "", causaRaiz: "", qtyRecibida: "", scrap: "", usarAsi: "",
      retornar: "", detalleDisposicion: "", area: "", detalleCausaRaiz: "",
      inspectorDispone: ""
    };
    llenarFormulario(f);
    ocultarBanner($("step1-error-banner"));
    ocultarBanner($("step1-ok-banner"));
    mostrarVista("paso1");
  }

  /* ---------------- tipo de orden / almacén / 6M ---------------- */
  function pintarTipoOrden() {
    var btns = document.querySelectorAll(".tipo-btn");
    btns.forEach(function (b) {
      var activo = b.getAttribute("data-tipo") === state.tipoOrden;
      b.className = "tipo-btn min-h-[48px] px-4 py-2.5 rounded " +
        (activo
          ? "border-2 border-light-primary bg-light-primary text-light-on-primary"
          : "border border-light-outline-variant bg-light-surface-container text-light-on-surface") +
        " font-label text-label-lg";
    });
    var ocLabel = $("oc-label");
    if (ocLabel) {
      ocLabel.textContent = state.tipoOrden === "Cliente interno"
        ? "Número de OC *" : "Número de OC (opcional)";
    }
  }
  function actualizarNombreAlmacen() {
    var sel = $("select-almacen");
    var opt = sel.options[sel.selectedIndex];
    var nombre = opt ? (opt.getAttribute("data-nombre") || "") : "";
    var el = $("almacen-nombre");
    if (el) el.textContent = "Nombre: " + (nombre || "—");
  }
  function actualizar6m() {
    var desc = $("desc-6m");
    if (desc) desc.textContent = NCR51.MAP6M[$("select-6m").value] || "";
  }

  /* ---------------- validaciones y cálculos en vivo ---------------- */
  function mostrarBanner(banner, texto) {
    if (!banner) return;
    banner.classList.remove("hidden");
    var det = banner.querySelector("#step1-error-detail, #step2-error-text");
    if (det && texto) det.textContent = texto;
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  function ocultarBanner(banner) {
    if (banner) banner.classList.add("hidden");
  }
  function validarPaso1() {
    var faltantes = [];
    if (!$("select-parte").value) faltantes.push("Número de parte");
    if (!(num($("input-qty").value) > 0)) faltantes.push("QTY mayor que 0");
    if (!$("select-nc").value) faltantes.push("No conformidad");
    if (!$("select-inspector").value) faltantes.push("Inspector");
    if (!$("select-almacen").value) faltantes.push("Almacén origen");
    var oc = $("input-oc").value.trim().toUpperCase();
    if (state.tipoOrden === "Cliente interno" && !/^OC\d{7}$/.test(oc)) {
      faltantes.push("OC con formato OC + 7 dígitos");
    }
    if (faltantes.length) {
      mostrarBanner($("step1-error-banner"),
        "Campos requeridos: " + faltantes.join(", ") + ".");
      return false;
    }
    ocultarBanner($("step1-error-banner"));
    return true;
  }
  function validarPaso2() {
    var qty = num($("input-qty").value);
    var lote = num($("disp-lote").value);
    var scrap = num($("disp-scrap").value);
    var usar = num($("disp-usar-asi").value);
    var rtv = num($("disp-retornar").value);
    var error = "";
    if (lote > qty) error = "El lote a disponer no puede superar la QTY (" + qty + ").";
    else if (scrap + usar + rtv > lote) error = "La suma de scrap + usar así + retornar no puede superar el lote (" + lote + ").";
    else if ((scrap > 0 || rtv > 0) && !$("disp-detalle").value.trim()) error = "El detalle es obligatorio cuando hay piezas en scrap o retorno al proveedor.";
    if (error) {
      mostrarBanner($("step2-error-banner"), error);
      return false;
    }
    ocultarBanner($("step2-error-banner"));
    return true;
  }
  function actualizarDisp() {
    var qty = num($("input-qty").value);
    var lote = Math.min(qty, Math.max(0, num($("disp-lote").value)));
    var scrap = Math.max(0, num($("disp-scrap").value));
    var usar = Math.max(0, num($("disp-usar-asi").value));
    var rtv = Math.max(0, num($("disp-retornar").value));
    var retrabajo = Math.max(0, lote - scrap - usar - rtv);
    $("disp-retrabajo").value = retrabajo;
    var pendientes = Math.max(0, qty - lote);
    var c = $("live-counter-text");
    if (c) {
      c.textContent = retrabajo + " a retrabajo + " + scrap + " a scrap + " + usar +
        " usar así + " + rtv + " retornar = " + lote + " · Quedan " + pendientes + " pendientes";
    }
  }
  function entrarPaso2() {
    // Cantidad a disponer con la QTY por defecto (solo si no hay disposición empezada).
    var lote = $("disp-lote").value;
    var empezada = num($("disp-scrap").value) > 0 || num($("disp-usar-asi").value) > 0 ||
      num($("disp-retornar").value) > 0 || $("disp-detalle").value.trim() !== "";
    if ((lote === "" || lote === null) && !empezada) {
      $("disp-lote").value = $("input-qty").value || "";
    }
    actualizarDisp();
    subtituloPaso("paso2-sub", leerFormulario());
  }
  function actualizarCont() {
    var rack = Math.max(0, num($("cont-rack").value));
    var b = Math.max(0, num($("cont-buenas").value));
    var m = Math.max(0, num($("cont-malas").value));
    $("cont-pendientes").value = Math.max(0, rack - b - m);
  }

  /* ---------------- fotos ---------------- */
  function pintarFotos() {
    var box = $("photo-slots");
    if (!box) return;
    box.innerHTML = "";
    state.fotos.forEach(function (f, i) {
      var d = document.createElement("div");
      d.className = "relative h-[72px] w-[72px] rounded bg-light-surface-container border border-light-outline-variant overflow-hidden shrink-0";
      var img = document.createElement("img");
      img.src = f.url; img.alt = "Foto " + (i + 1);
      img.className = "h-full w-full object-cover";
      var x = document.createElement("button");
      x.type = "button"; x.textContent = "✕";
      x.className = "absolute top-0 right-0 w-6 h-6 bg-light-error text-light-on-error text-label-sm leading-none";
      x.addEventListener("click", function () {
        URL.revokeObjectURL(f.url);
        state.fotos.splice(i, 1);
        pintarFotos();
      });
      d.appendChild(img); d.appendChild(x);
      box.appendChild(d);
    });
    var c = $("photo-count");
    if (c) c.textContent = state.fotos.length + " / 5";
  }
  function blobABase64(blob) {
    return new Promise(function (resolve, reject) {
      var lector = new FileReader();
      lector.onload = function () {
        var r = String(lector.result || "");
        resolve(r.indexOf(",") >= 0 ? r.split(",").pop() : r);
      };
      lector.onerror = function () { reject(new Error("No se pudo leer una foto.")); };
      lector.readAsDataURL(blob);
    });
  }
  function subirFoto(f, orden, indice) {
    return blobABase64(f.blob).then(function (b64) {
      var nombre = (orden || "Sin_orden") + "_foto" + (indice + 1) + ".jpg";
      return postAppsScript({
        accion: "guardarFoto",
        imagenBase64: b64,
        mimeType: f.blob.type || "image/jpeg",
        nombre: nombre,
        orden: orden
      }).then(function (r) {
        var carpeta = r.carpetaEvidencias || r.enlaceCarpeta || r.carpeta ||
          r.enlaceCarpetaEvidencias || r.folderUrl || "";
        var enlace = r.enlace || r.url || r.enlaceDescarga || "";
        if (!enlace && !carpeta) throw new Error("La foto se guardó pero no devolvió su enlace.");
        return { enlace: enlace, carpeta: carpeta };
      });
    });
  }
  function subirFotosPendientes() {
    var orden = ($("input-oc").value || "").trim().toUpperCase();
    var cadena = Promise.resolve();
    state.fotos.forEach(function (f, i) {
      if (f.estado === "ok") return;
      cadena = cadena.then(function () {
        f.estado = "subiendo";
        return subirFoto(f, orden, i).then(function (res) {
          f.estado = "ok";
          if (res.carpeta) state.carpetaEvidencias = res.carpeta;
        });
      });
    });
    return cadena;
  }

  /* ---------------- guardado ---------------- */
  function toast(msg) {
    var t = document.createElement("div");
    t.textContent = msg;
    t.className = "fixed left-1/2 bottom-6 z-50 -translate-x-1/2 px-4 py-3 rounded-md bg-light-primary text-light-on-primary font-label text-label-md shadow";
    document.body.appendChild(t);
    setTimeout(function () { t.remove(); }, 3500);
  }
  function pedirIdentidadSiFalta() {
    if (sesionIdentidad()) return true;
    var sel = $("sesion-nombre");
    toast("Elige quién registra en «Registrando como» (Inicio) antes de guardar.");
    mostrarVista("inicio");
    if (sel) sel.focus();
    return false;
  }
  function guardarActual(opts) {
    opts = opts || {};
    if (!pedirIdentidadSiFalta()) return Promise.reject(new Error("Falta la identidad."));
    return subirFotosPendientes().then(function () {
      var form = leerFormulario();
      form.carpetaEvidencias = state.carpetaEvidencias;
      form.captura = state.extra.captura || NCR51.fechaCapturaActual();
      var esNuevo = !state.editFila;
      var identidad = sesionIdentidad();
      if (esNuevo) {
        form.historial = NCR51.selloCreacion(identidad);
      } else {
        var linea = NCR51.fechaHoraActual() + " — " + identidad + ": " +
          (opts.descripcion || "Registro actualizado");
        form.historial = NCR51.agregarAlHistorial(
          state.extra.historial, linea, form.captura);
      }
      var fila = NCR51.buildRegistro51(form);
      var payload = esNuevo
        ? { accion: "guardarRegistro", registro: fila }
        : { accion: "actualizarRegistro", fila: state.editFila, registro: fila };
      return postAppsScript(payload).then(function (r) {
        var filaGuardada = esNuevo ? r.fila : state.editFila;
        state.editFila = filaGuardada;
        state.extra.historial = form.historial;
        state.extra.captura = form.captura;
        return cargarRegistros().then(function () { return filaGuardada; });
      });
    });
  }
  function registrar() {
    if (!validarPaso1()) return;
    var btn = $("btn-registrar");
    btn.disabled = true;
    guardarActual({ descripcion: "Registro creado" })
      .then(function (fila) {
        var folio = folioDeFila(fila);
        var banner = $("step1-ok-banner");
        if (banner) {
          banner.classList.remove("hidden");
          var t = banner.querySelector(".ok-text");
          if (t) t.textContent = "Registro guardado como " + folio +
            " · Pendiente por disposición. Puedes seguir a Disposición o salir; " +
            "el QR abre el registro para terminarlo.";
          var a = banner.querySelector("a");
          if (a) { a.setAttribute("data-nav", "detalle"); a.setAttribute("data-fila", String(fila)); }
        }
        toast("Registrado como " + folio + " · Pendiente por disposición");
      })
      .catch(function (e) {
        mostrarBanner($("step1-error-banner"), "No se pudo registrar: " + e.message);
      })
      .finally(function () { btn.disabled = false; });
  }

  /* ---------------- registros ---------------- */
  function cargarRegistros() {
    return postAppsScript({ accion: "leerRegistros" }).then(function (d) {
      var regs = (d.registros || []).slice().sort(function (a, b) { return a.fila - b.fila; });
      var usados = {};
      state.registros = regs.map(function (r) {
        var folio = NCR51.folioFor(r.valores);
        while (usados[folio]) folio = NCR51.folioMasSegundos(folio, 1);
        usados[folio] = true;
        return { fila: r.fila, valores: r.valores, folio: folio };
      });
      return state.registros;
    });
  }
  function registroPorFila(fila) {
    return state.registros.filter(function (r) { return r.fila === fila; })[0] || null;
  }
  function registroPorFolio(folio) {
    folio = String(folio || "").trim().toUpperCase();
    return state.registros.filter(function (r) { return r.folio === folio; })[0] || null;
  }
  function folioDeFila(fila) {
    var r = registroPorFila(fila);
    return r ? r.folio : NCR51.folioAhora();
  }
  function creadorDe(valores) {
    var hist = String(valores[15] || "");
    var lines = hist.split("\n");
    for (var i = 0; i < lines.length; i++) {
      var m = lines[i].match(/^Creado por (.+) el (\d{2}\/\d{2}\/\d{4} \d{2}:\d{2})/);
      if (m) return { quien: m[1], cuando: m[2] };
    }
    var cap = String(valores[0] || "");
    return { quien: "", cuando: cap.slice(0, 16) };
  }
  function statusDe(valores) {
    return String(valores[46] || "Pendiente por disposición");
  }
  function badgeStatus(status) {
    var cls = "px-2.5 py-1 rounded-sm font-label text-label-sm border ";
    if (status === "Completado") return cls + "bg-success-container text-on-success-container border-success/30";
    if (status === "Pendiente por 5 porqués") return cls + "bg-info-container text-on-info-container border-info/30";
    if (status === "Pendiente por análisis") return cls + "bg-light-tertiary-container text-on-tertiary-container border-light-tertiary";
    return cls + "bg-safety-container text-on-safety-container border-safety";
  }
  function fechaISODeCaptura(valores) {
    var c = String(valores[0] || "");
    var m = c.match(/(\d{4})-(\d{2})-(\d{2})/);
    if (m) return m[1] + "-" + m[2] + "-" + m[3];
    m = c.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (m) return m[3] + "-" + ("0" + m[2]).slice(-2) + "-" + ("0" + m[1]).slice(-2);
    return "";
  }
  /* Fecha del registro para Tableros: la del folio (marca de tiempo de
     creación). La captura (col. 1) se sobrescribe al sincronizar/editar
     —p. ej. folio 20261202-165000 con captura 11/12/2026—, así que
     filtrar por captura dejaba el día 2 en cero. Sin folio válido se
     usa la captura. */
  function fechaISODeRegistro(r) {
    var m = String((r && r.folio) || "").match(/^(\d{4})(\d{2})(\d{2})-\d{6}$/);
    if (m) return m[1] + "-" + m[2] + "-" + m[3];
    return fechaISODeCaptura((r && r.valores) || []);
  }
  function isoWeek(fechaISO) {
    var p = fechaISO.split("-");
    var d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]));
    var dayNum = (d.getUTCDay() + 6) % 7;
    d.setUTCDate(d.getUTCDate() - dayNum + 3);
    var firstThursday = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
    var fday = (firstThursday.getUTCDay() + 6) % 7;
    firstThursday.setUTCDate(firstThursday.getUTCDate() - fday + 3);
    return 1 + Math.round((d - firstThursday) / (7 * 24 * 3600 * 1000));
  }

  /* ---------------- QR ---------------- */
  function urlRegistro(fila) {
    var base = "";
    try {
      if (location.protocol.indexOf("http") === 0) base = location.origin + location.pathname;
    } catch (e) { /* file:// */ }
    if (!base) base = FALLBACK_URL;
    return base + "?fila=" + fila + "&folio=" + encodeURIComponent(folioDeFila(fila));
  }
  function dibujarQR(canvas, texto) {
    if (!canvas || !window.QRious) return false;
    try {
      new QRious({ element: canvas, value: texto, size: 200, level: "M" });
      return true;
    } catch (e) { return false; }
  }

  /* ---------------- tarjetas y grupos ---------------- */
  function tarjetaRegistro(r, acciones) {
    var v = r.valores;
    var creador = creadorDe(v);
    var registrado = creador.quien
      ? "Registrado por " + esc(creador.quien) + " el " + esc(creador.cuando)
      : "Registrado el " + esc(creador.cuando);
    var oc = txt(v[2]) || "(sin orden)";
    var html = '<article class="bg-light-surface border border-light-outline-variant rounded-md p-4 flex flex-col gap-3">' +
      '<header class="flex items-center justify-between gap-2">' +
      '<span class="font-mono text-mono-lg text-light-on-surface">' + esc(r.folio) + '</span>' +
      '<span class="' + badgeStatus(statusDe(v)) + '">' + esc(statusDe(v)) + '</span>' +
      '</header>' +
      '<div class="flex flex-col gap-1">' +
      '<p class="font-title text-title-md text-light-on-surface">' + esc(v[5] || "—") + '</p>' +
      '<p class="font-mono text-mono-md text-light-on-surface-variant">' + esc(oc) +
      ' · Parte ' + esc(v[3] || "—") + ' · QTY ' + esc(v[4] === "" ? "—" : v[4]) + '</p>' +
      '<p class="text-body-md text-light-on-surface-variant">Inspector: ' + esc(v[7] || "—") +
      ' · Almacén: ' + esc(v[8] || "—") + '</p>' +
      '<p class="text-label-sm text-light-outline">' + registrado + '</p>' +
      '</div>' +
      '<footer class="pt-2 border-t border-light-outline-variant flex items-center justify-end gap-2">' +
      '<a data-nav="detalle" data-fila="' + r.fila + '" class="min-h-[44px] px-4 py-2 rounded bg-light-primary text-light-on-primary font-label text-label-md inline-flex items-center gap-1.5">Ver detalle</a>';
    if (acciones === "editar") {
      html += '<a data-nav="paso1" data-fila="' + r.fila + '" class="min-h-[44px] px-4 py-2 rounded bg-safety text-on-safety font-label text-label-md inline-flex items-center gap-1.5">Editar</a>';
    }
    html += '</footer></article>';
    return html;
  }
  function grupoHTML(num, titulo, lineas, pasoDestino, fila) {
    var items = lineas.map(function (l) {
      return '<p class="text-body-md text-light-on-surface">' + l + '</p>';
    }).join("");
    return '<article class="bg-light-surface border border-light-outline-variant rounded-md p-4 flex flex-col gap-2">' +
      '<div class="flex items-center justify-between gap-2 pb-2 border-b border-light-outline-variant">' +
      '<span class="font-headline text-headline-sm text-light-on-surface">' + num + '. ' + esc(titulo) + '</span>' +
      (fila
        ? '<a data-nav="' + pasoDestino + '" data-fila="' + fila + '" class="min-h-[36px] px-3 py-1 rounded bg-light-surface-container border border-light-outline-variant font-label text-label-md text-light-on-surface inline-flex items-center gap-1"><span class="material-symbols-outlined text-label-md" aria-hidden="true">edit</span><span>Editar</span></a>'
        : '<a data-nav="' + pasoDestino + '" class="min-h-[36px] px-3 py-1 rounded bg-light-surface-container border border-light-outline-variant font-label text-label-md text-light-on-surface inline-flex items-center gap-1"><span class="material-symbols-outlined text-label-md" aria-hidden="true">edit</span><span>Corregir</span></a>') +
      '</div>' + items + '</article>';
  }
  function gruposDeFormulario(f, fila) {
    var retrabajo = Math.max(0, num(f.qtyRecibida) - num(f.scrap) - num(f.usarAsi) - num(f.retornar));
    var pendDisp = Math.max(0, num(f.qty) - num(f.qtyRecibida));
    var pendCont = Math.max(0, num(f.qtyRack) - num(f.contBuenas) - num(f.contMalas));
    var tipo = f.tipoOrden || "";
    var almacen = txt(f.almacenOrigen)
      ? txt(f.almacenOrigen) + (txt(f.nombreAlmacen) ? " — " + txt(f.nombreAlmacen) : "")
      : "—";
    var g1 = [
      "<strong>Orden:</strong> " + esc(tipo) + " · " + esc(txt(f.orden) || "(sin orden)"),
      "<strong>Parte:</strong> " + esc(txt(f.numeroParte) || "—") + " · <strong>QTY:</strong> " + esc(txt(f.qty) || "—") +
      (txt(f.codigoPlato) ? " · <strong>Plato:</strong> " + esc(f.codigoPlato) : ""),
      "<strong>No conformidad:</strong> " + esc(txt(f.noConformancia) || "—"),
      "<strong>Inspector:</strong> " + esc(txt(f.inspector) || "—") + " · <strong>Almacén:</strong> " + esc(almacen),
      "<strong>Fecha etiqueta:</strong> " + esc(txt(f.fechaEtiqueta) || "—")
    ];
    var g2 = [
      esc(retrabajo) + " retrabajo + " + esc(num(f.scrap)) + " scrap + " + esc(num(f.usarAsi)) +
      " usar así + " + esc(num(f.retornar)) + " retornar = " + esc(num(f.qtyRecibida)) +
      " · Quedan " + esc(pendDisp) + " pendientes",
      txt(f.detalleDisposicion) ? "<strong>Detalle:</strong> " + esc(f.detalleDisposicion) : "Sin detalle"
    ];
    var g3 = [
      "En rack: " + esc(txt(f.qtyRack) === "" ? "—" : f.qtyRack) + " · Buenas: " + esc(num(f.contBuenas)) +
      " · Malas: " + esc(num(f.contMalas)) + " · Pendientes: " + esc(pendCont)
    ];
    var g4 = [1, 2, 3, 4, 5].map(function (i) {
      var p = f["porque" + i];
      return txt(p) ? "<strong>Por qué " + i + ":</strong> " + esc(p) : "Por qué " + i + ": —";
    });
    var g5 = [
      "<strong>6M:</strong> " + esc(txt(f.categoria6m) || "—") +
      (txt(f.categoria6m) ? " · " + esc(NCR51.MAP6M[f.categoria6m] || "") : "") +
      " · <strong>Estampa:</strong> " + esc(txt(f.estampa) || "—"),
      "<strong>Origen:</strong> Almacén " + esc(txt(f.almacenOrigina) || "—") +
      (txt(f.area) ? " · Área " + esc(f.area) : "") +
      " · <strong>Empleado:</strong> " + esc(txt(f.operador) || "—"),
      "<strong>Causa raíz:</strong> " + esc(txt(f.causaRaiz) || "—"),
      txt(f.detalleCausaRaiz) ? "<strong>Detalle causa raíz:</strong> " + esc(f.detalleCausaRaiz) : "",
      "<strong>Inspector que dispone:</strong> " + esc(txt(f.inspectorDispone) || "—")
    ].filter(function (x) { return x !== ""; });
    return [
      grupoHTML(1, "Registro con evidencia", g1, "paso1", fila),
      grupoHTML(2, "Disposición", g2, "paso2", fila),
      grupoHTML(3, "Contención", g3, "paso3", fila),
      grupoHTML(4, "5 porqués", g4, "paso4", fila),
      grupoHTML(5, "Análisis", g5, "paso5", fila)
    ].join("");
  }
  function historialHTML(valores) {
    var hist = String(valores[15] || "");
    if (!hist.trim()) return '<p class="text-body-md text-light-on-surface-variant">Sin cambios registrados.</p>';
    return hist.split("\n").filter(function (l) { return l.trim() !== ""; }).map(function (l) {
      return '<div class="p-3 rounded bg-light-surface-container-low border border-light-outline-variant">' +
        '<span class="text-body-md text-light-on-surface">' + esc(l) + '</span></div>';
    }).join("");
  }

  /* ---------------- renders ---------------- */
  function renderInicio() {
    var hoy = NCR51.fechaHoyISO();
    var abiertos = state.registros.filter(function (r) { return statusDe(r.valores) !== "Completado"; }).length;
    var pendientes = state.registros.filter(function (r) { return statusDe(r.valores).indexOf("Pendiente") === 0; }).length;
    var hoyCount = state.registros.filter(function (r) { return fechaISODeCaptura(r.valores) === hoy; }).length;
    var ka = $("kpi-abiertos"), kp = $("kpi-pendientes"), kh = $("kpi-hoy");
    if (ka) ka.textContent = abiertos;
    if (kp) kp.textContent = pendientes;
    if (kh) kh.textContent = hoyCount;
    var lista = $("today-list");
    if (lista) {
      var deHoy = state.registros.filter(function (r) { return fechaISODeCaptura(r.valores) === hoy; });
      lista.innerHTML = deHoy.length
        ? deHoy.slice().reverse().map(function (r) { return tarjetaRegistro(r, "editar"); }).join("")
        : '<p class="text-body-md text-light-on-surface-variant">Sin registros hoy.</p>';
    }
  }
  function filtrosConsultar() {
    return {
      anio: $("f-anio").value, mes: $("f-mes").value, semana: $("f-semana").value,
      dia: $("f-dia").value, tipo: $("f-tipo").value, oc: $("f-oc").value.trim().toUpperCase(),
      nc: $("f-nc").value, almacen: $("f-almacen").value,
      almacenOrigina: $("f-almacen-origina").value, parte: $("f-parte").value,
      causa: $("f-causa").value.trim().toLowerCase(),
      quien: $("f-quien").value.trim().toLowerCase(),
      texto: $("search-folio-oc").value.trim().toUpperCase()
    };
  }
  function renderConsultar() {
    var f = filtrosConsultar();
    var lista = state.registros.filter(function (r) {
      var v = r.valores;
      var fecha = fechaISODeCaptura(v);
      if (f.texto && r.folio.indexOf(f.texto) < 0 && String(v[2] || "").toUpperCase().indexOf(f.texto) < 0) return false;
      if (f.anio && fecha.slice(0, 4) !== f.anio) return false;
      if (f.mes && fecha && +fecha.slice(5, 7) !== +f.mes) return false;
      if (f.semana && fecha && isoWeek(fecha) !== num(f.semana.replace("Sem ", ""))) return false;
      if (f.dia && fecha !== f.dia) return false;
      if (f.tipo && String(v[1] || "") !== f.tipo) return false;
      if (f.oc && String(v[2] || "").toUpperCase().indexOf(f.oc) < 0) return false;
      if (f.nc && String(v[5] || "") !== f.nc) return false;
      if (f.almacen && String(v[8] || "") !== f.almacen) return false;
      if (f.almacenOrigina && String(v[22] || "") !== f.almacenOrigina) return false;
      if (f.parte && String(v[3] || "") !== f.parte) return false;
      if (f.causa && String(v[26] || "").toLowerCase().indexOf(f.causa) < 0) return false;
      if (f.quien && String(v[25] || "").toLowerCase().indexOf(f.quien) < 0) return false;
      return true;
    });
    var box = $("lista-consultar");
    if (box) {
      box.innerHTML = lista.length
        ? lista.slice().reverse().map(function (r) { return tarjetaRegistro(r); }).join("")
        : '<p class="text-body-md text-light-on-surface-variant">Sin registros con esos filtros.</p>';
    }
  }
  function abrirDetalle(fila) {
    var r = registroPorFila(fila);
    if (!r) { toast("No se encontró el registro de la fila " + fila + "."); return; }
    var v = r.valores;
    var f = NCR51.formDesdeFila(v);
    var status = statusDe(v);
    var seccion = NCR51.seccionFor(status);
    $("det-folio").textContent = r.folio;
    $("det-seccion-sub").textContent = "Va en la sección " + seccion + " de 5";
    var st = $("det-status");
    st.textContent = status;
    st.className = badgeStatus(status);
    var qf = $("det-qr-folio");
    if (qf) qf.textContent = r.folio;
    var qs = $("det-seccion-qr");
    if (qs) qs.textContent = "Va en la sección " + seccion + " de 5";
    var url = urlRegistro(fila);
    dibujarQR($("det-qr-canvas"), url);
    var qu = $("det-qr-url");
    if (qu) qu.textContent = url;
    $("detalle-grupos").innerHTML = gruposDeFormulario(f, fila);
    $("detalle-historial").innerHTML = historialHTML(v);
    mostrarVista("detalle");
  }
  function abrirRegistro(fila, paso) {
    var r = registroPorFila(fila);
    if (!r) { toast("No se encontró el registro de la fila " + fila + "."); return; }
    var f = NCR51.formDesdeFila(r.valores);
    state.editFila = fila;
    llenarFormulario(f);
    ocultarBanner($("step1-ok-banner"));
    mostrarVista(paso || "paso1");
    if (paso === "paso2" || !paso) subtituloPaso("paso2-sub", leerFormulario());
    if (paso === "paso3") subtituloPaso("paso3-sub", leerFormulario());
    if (paso === "paso4") subtituloPaso("paso4-sub", leerFormulario());
    if (paso === "paso5") subtituloPaso("paso5-sub", leerFormulario());
  }
  function renderRevision() {
    var form = leerFormulario();
    var esNuevo = !state.editFila;
    var folio = esNuevo ? NCR51.folioAhora() : folioDeFila(state.editFila);
    $("rev-folio-sub").textContent = "Folio por marca de tiempo: " + folio;
    $("rev-folio").textContent = folio;
    var status = NCR51.statusFor(form);
    var rs = $("rev-status");
    rs.textContent = status;
    rs.className = badgeStatus(status);
    $("resumen-revision").innerHTML = gruposDeFormulario(form, null);
  }
  function topN(counter, n) {
    return Object.keys(counter).map(function (k) {
      return { k: k, c: counter[k] };
    }).sort(function (a, b) { return b.c - a.c; }).slice(0, n);
  }

  /* ---------------- Tableros: filtros ----------------
     Año, mes, día 1-31, tipo de orden, orden, defecto, almacenes
     (origen y que origina), parte y causa raíz. Los controles nuevos se
     agregan al panel existente; periodo/tipo/almacén/6M se conservan. */
  var T_FILTROS = ["t-periodo", "t-tipo", "t-almacen", "t-6m", "t-anio",
    "t-mes", "t-dia", "t-orden", "t-defecto", "t-almacen-origina",
    "t-parte", "t-causa"];
  function asegurarFiltrosTablero() {
    var panel = $("tablero-filters");
    if (!panel || $("t-anio")) return;
    var meses = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
                 "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
    var dias = [];
    for (var d = 1; d <= 31; d++) dias.push({ v: String(d), t: "Día " + d });
    var defs = [
      ["t-anio", "Año", [], "Todos los años"],
      ["t-mes", "Mes", meses.map(function (m, i) { return { v: String(i + 1), t: m }; }), "Todos los meses"],
      ["t-dia", "Día", dias, "Todos los días"],
      ["t-orden", "Orden", [], "Todas las órdenes"],
      ["t-defecto", "Defecto", CATALOGOS.noConformancias, "Todos los defectos"],
      ["t-almacen-origina", "Almacén que origina",
        CATALOGOS.almacenes.map(function (a) { return { v: a.codigo, t: a.codigo }; }),
        "Todos los almacenes"],
      ["t-parte", "Parte", CATALOGOS.partes, "Todas las partes"],
      ["t-causa", "Causa raíz", [], "Todas las causas"]
    ];
    defs.forEach(function (def) {
      var lab = document.createElement("label");
      lab.className = "flex flex-col gap-1 font-label text-label-sm text-light-on-surface-variant";
      lab.textContent = def[1];
      var sel = document.createElement("select");
      sel.id = def[0];
      sel.className = "min-h-[44px] px-2 rounded bg-light-surface border border-light-outline-variant text-body-md text-light-on-surface";
      sel.setAttribute("aria-label", def[1]);
      lab.appendChild(sel);
      panel.appendChild(lab);
      llenarSelect(sel, def[2], def[3]);
    });
    var btn = document.createElement("button");
    btn.type = "button";
    btn.id = "t-limpiar";
    btn.className = "min-h-[44px] px-3 py-2 rounded bg-safety text-on-safety font-label text-label-md self-end";
    btn.textContent = "Quitar filtros";
    panel.appendChild(btn);
    T_FILTROS.forEach(function (id) {
      var el = $(id);
      if (el) el.style.minHeight = "44px";
    });
  }
  /* Opciones que salen de los registros (años, órdenes, causas raíz),
     conservando el valor elegido. */
  function refrescarOpcionesTablero() {
    var anios = {}, ordenes = {}, causas = {};
    // Defecto, parte y almacenes: catálogo más valores reales de los
    // registros (un valor fuera de catálogo también se puede filtrar).
    var defectos = {}, partes = {}, almOrig = {};
    CATALOGOS.noConformancias.forEach(function (x) { defectos[x] = true; });
    CATALOGOS.partes.forEach(function (x) { partes[x] = true; });
    CATALOGOS.almacenes.forEach(function (a) { almOrig[a.codigo] = true; });
    state.registros.forEach(function (r) {
      var v = r.valores;
      var fecha = fechaISODeRegistro(r);
      if (fecha) anios[fecha.slice(0, 4)] = true;
      if (txt(v[2])) ordenes[txt(v[2])] = true;
      if (txt(v[26])) causas[txt(v[26])] = true;
      if (txt(v[5])) defectos[txt(v[5])] = true;
      if (txt(v[3])) partes[txt(v[3])] = true;
      if (txt(v[22])) almOrig[txt(v[22])] = true;
    });
    [["t-anio", anios, "Todos los años"], ["t-orden", ordenes, "Todas las órdenes"],
     ["t-causa", causas, "Todas las causas"],
     ["t-defecto", defectos, "Todos los defectos"],
     ["t-parte", partes, "Todas las partes"],
     ["t-almacen-origina", almOrig, "Todos los almacenes"]].forEach(function (cfg) {
      var sel = $(cfg[0]);
      if (!sel) return;
      var actual = sel.value;
      llenarSelect(sel, Object.keys(cfg[1]).sort(), cfg[2]);
      sel.value = actual;
    });
  }
  function limpiarFiltrosTablero() {
    T_FILTROS.forEach(function (id) { var el = $(id); if (el) el.value = ""; });
    state.tableroStatus = "";
    renderTableros();
  }
  function renderTableros() {
    asegurarFiltrosTablero();
    refrescarOpcionesTablero();
    var val = function (id) { var el = $(id); return el ? el.value : ""; };
    var periodo = val("t-periodo");
    var tipo = val("t-tipo");
    var almacen = val("t-almacen");
    var cat6m = val("t-6m");
    var anio = val("t-anio"), mes = val("t-mes"), dia = val("t-dia");
    var orden = val("t-orden"), defecto = val("t-defecto");
    var almacenOrigina = val("t-almacen-origina");
    var parte = val("t-parte"), causa = val("t-causa");
    var hoy = NCR51.fechaHoyISO();
    var regs = state.registros.filter(function (r) {
      var v = r.valores;
      var fecha = fechaISODeRegistro(r);
      if (periodo === "semana" && fecha && isoWeek(fecha) !== isoWeek(hoy)) return false;
      if (periodo === "semana" && !fecha) return false;
      if (periodo === "mes" && fecha.slice(0, 7) !== hoy.slice(0, 7)) return false;
      if (tipo && String(v[1] || "") !== tipo) return false;
      if (almacen && String(v[8] || "") !== almacen) return false;
      if (cat6m && String(v[21] || "") !== cat6m) return false;
      if (anio && fecha.slice(0, 4) !== anio) return false;
      if (mes && (!fecha || +fecha.slice(5, 7) !== +mes)) return false;
      if (dia && (!fecha || +fecha.slice(8, 10) !== +dia)) return false;
      if (orden && txt(v[2]) !== orden) return false;
      if (defecto && String(v[5] || "") !== defecto) return false;
      if (almacenOrigina && String(v[22] || "") !== almacenOrigina) return false;
      if (parte && String(v[3] || "") !== parte) return false;
      if (causa && txt(v[26]) !== causa) return false;
      if (state.tableroStatus === "Pendiente" &&
          statusDe(v).indexOf("Pendiente") !== 0) return false;
      if (state.tableroStatus === "Completado" &&
          statusDe(v) !== "Completado") return false;
      if (state.tableroStatus === "Scrap" && num(v[33]) <= 0) return false;
      return true;
    });
    var total = regs.length;
    var pendientes = regs.filter(function (r) { return statusDe(r.valores).indexOf("Pendiente") === 0; }).length;
    var completados = regs.filter(function (r) { return statusDe(r.valores) === "Completado"; }).length;
    var scrap = regs.reduce(function (a, r) { return a + num(r.valores[33]); }, 0);
    var t = function (id, v) { var el = $(id); if (el) el.textContent = v; };
    t("t-total", total); t("t-pendientes", pendientes);
    t("t-completados", completados); t("t-scrap", scrap);
    // Lo que se repite.
    var cNC = {}, cParte = {}, cAlm = {};
    regs.forEach(function (r) {
      var v = r.valores;
      if (txt(v[5])) cNC[v[5]] = (cNC[v[5]] || 0) + 1;
      if (txt(v[3])) cParte[v[3]] = (cParte[v[3]] || 0) + 1;
      if (txt(v[8])) cAlm[v[8]] = (cAlm[v[8]] || 0) + 1;
    });
    var topNC = topN(cNC, 1)[0], topParte = topN(cParte, 1)[0], topAlm = topN(cAlm, 1)[0];
    var rep = $("repite-box");
    if (rep) {
      var tarjetaRep = function (etiqueta, texto, filtro, valor) {
        return '<button type="button" data-tf="' + filtro + '" data-tv="' + esc(valor || "") + '" ' +
          'class="p-3 min-h-[44px] text-left rounded bg-light-surface-container-low border border-light-outline-variant flex flex-col gap-1">' +
          '<span class="font-label text-label-sm text-light-on-surface-variant">' + etiqueta + '</span>' +
          '<p class="font-mono text-mono-md text-light-on-surface">' + esc(texto) + '</p></button>';
      };
      rep.innerHTML =
        tarjetaRep("Defecto #1 · toca para filtrar",
          topNC ? topNC.k + " (" + topNC.c + ")" : "—", "t-defecto", topNC && topNC.k) +
        tarjetaRep("Parte #1 · toca para filtrar",
          topParte ? topParte.k + " (" + topParte.c + " folios)" : "—", "t-parte", topParte && topParte.k) +
        tarjetaRep("Almacén origen #1 · toca para filtrar",
          topAlm ? topAlm.k + " (" + topAlm.c + " folios)" : "—", "t-almacen", topAlm && topAlm.k);
    }
    // Contención y pendientes.
    var buenas = regs.reduce(function (a, r) { return a + num(r.valores[12]); }, 0);
    var malas = regs.reduce(function (a, r) { return a + num(r.valores[13]); }, 0);
    var pendCont = regs.reduce(function (a, r) { return a + num(r.valores[14]); }, 0);
    var totBM = buenas + malas;
    var pctB = totBM ? Math.round(buenas * 100 / totBM) : 0;
    var pctM = totBM ? 100 - pctB : 0;
    var acc = $("acc-resumen");
    if (acc) {
      acc.innerHTML =
        '<div class="p-3 rounded bg-light-surface-container-low border border-light-outline-variant flex flex-col gap-1">' +
        '<span class="font-label text-label-sm text-light-on-surface-variant">Contención (% Buenas vs Malas)</span>' +
        '<div class="w-full h-4 rounded-sm bg-light-error-container overflow-hidden flex"><div class="h-full bg-success" style="width:' + pctB + '%"></div></div>' +
        '<span class="font-mono text-mono-md text-light-on-surface tabular-nums">' + pctB + '% Buenas · ' + pctM + '% Malas</span></div>' +
        '<div class="p-3 rounded bg-light-surface-container-low border border-light-outline-variant flex flex-col gap-1">' +
        '<span class="font-label text-label-sm text-light-on-surface-variant">Pendientes de contención</span>' +
        '<span class="font-mono text-mono-md text-light-on-surface tabular-nums">' + pendCont + ' piezas</span></div>';
    }
    var accBM = $("acc-buenas-malas");
    if (accBM) {
      // Buenas y malas como porcentaje por orden, desde el QTY de la orden.
      // Buenas/malas de Contención (cols 13-14); si la orden no trae
      // contención, las de Disposición (cols 30-31).
      var porOrden = {};
      regs.forEach(function (r) {
        var v = r.valores;
        var oc = txt(v[2]) || "(sin orden)";
        var g = porOrden[oc] || (porOrden[oc] = { qty: 0, b: 0, m: 0, bd: 0, md: 0 });
        g.qty += num(v[4]);
        g.b += num(v[12]); g.m += num(v[13]);
        g.bd += num(v[29]); g.md += num(v[30]);
      });
      var filasBM = Object.keys(porOrden).sort().map(function (oc) {
        var g = porOrden[oc];
        var b = (g.b + g.m) > 0 ? g.b : g.bd;
        var m = (g.b + g.m) > 0 ? g.m : g.md;
        var pb = g.qty ? Math.round(b * 100 / g.qty) : 0;
        var pm = g.qty ? Math.round(m * 100 / g.qty) : 0;
        return '<div class="flex flex-wrap items-center justify-between gap-x-3 text-body-md">' +
          '<span class="font-mono text-mono-md">' + esc(oc) + '</span>' +
          '<span>Buenas ' + b + ' (' + pb + '% de QTY ' + g.qty + ')</span>' +
          '<span>Malas ' + m + ' (' + pm + '%)</span></div>';
      }).join("");
      accBM.innerHTML =
        '<div class="flex items-center justify-between text-body-md"><span>Buenas: ' + pctB + '%</span><span class="font-mono text-mono-md tabular-nums">' + buenas + '</span></div>' +
        '<div class="flex items-center justify-between text-body-md"><span>Malas: ' + pctM + '%</span><span class="font-mono text-mono-md tabular-nums">' + malas + '</span></div>' +
        (filasBM || '<p class="text-body-md text-light-on-surface-variant">Sin órdenes en este corte.</p>');
    }
    var accNC = $("acc-top5-nc");
    if (accNC) {
      accNC.innerHTML = topN(cNC, 5).map(function (x, i) {
        return '<div class="flex items-center justify-between text-body-md"><span>' + (i + 1) + '. ' + esc(x.k) + '</span><span class="font-mono text-mono-md tabular-nums">' + x.c + '</span></div>';
      }).join("") || '<p class="text-body-md text-light-on-surface-variant">Sin datos.</p>';
    }
    var accP = $("acc-top5-partes");
    if (accP) {
      accP.innerHTML = topN(cParte, 5).map(function (x, i) {
        return '<div class="flex items-center justify-between text-body-md"><span>' + (i + 1) + '. ' + esc(x.k) + '</span><span class="font-mono text-mono-md tabular-nums">' + x.c + '</span></div>';
      }).join("") || '<p class="text-body-md text-light-on-surface-variant">Sin datos.</p>';
    }
    var cPendAlm = {};
    regs.forEach(function (r) {
      var p = num(r.valores[14]);
      if (p > 0) cPendAlm[r.valores[8] || "—"] = (cPendAlm[r.valores[8] || "—"] || 0) + p;
    });
    var accPA = $("acc-pendientes-alm");
    if (accPA) {
      accPA.innerHTML = topN(cPendAlm, 5).map(function (x) {
        return '<div class="flex items-center justify-between text-body-md"><span>Almacén ' + esc(x.k) + '</span><span class="font-mono text-mono-md tabular-nums">' + x.c + ' pzas</span></div>';
      }).join("") || '<p class="text-body-md text-light-on-surface-variant">Sin pendientes.</p>';
    }
  }

  /* ---------------- eventos ---------------- */
  function crearBannerOkPaso1() {
    if ($("step1-ok-banner")) return;
    var banner = $("step1-error-banner");
    if (!banner) return;
    var ok = document.createElement("div");
    ok.id = "step1-ok-banner";
    ok.className = "hidden bg-success-container border-2 border-success rounded-md p-3 flex items-start gap-2.5 text-on-success-container";
    ok.innerHTML = '<span class="material-symbols-outlined shrink-0 text-success" aria-hidden="true">check_circle</span>' +
      '<div class="flex flex-col gap-0.5">' +
      '<span class="font-label text-label-md text-success">Registro guardado</span>' +
      '<span class="ok-text text-body-md"></span>' +
      '<a class="font-label text-label-md underline">Ver folio</a>' +
      '</div>';
    banner.parentNode.insertBefore(ok, banner.nextSibling);
  }
  function wireEvents() {
    // Navegación delegada: todo [data-nav] (con data-fila / data-folio).
    document.addEventListener("click", function (ev) {
      var el = ev.target.closest ? ev.target.closest("[data-nav]") : null;
      if (!el) return;
      ev.preventDefault();
      var view = el.getAttribute("data-nav");
      var fila = el.getAttribute("data-fila");
      var folio = el.getAttribute("data-folio");
      if (fila) {
        if (view === "detalle") abrirDetalle(parseInt(fila, 10));
        else abrirRegistro(parseInt(fila, 10), view);
        return;
      }
      if (folio) {
        var r = registroPorFolio(folio);
        if (r) {
          if (view === "detalle") abrirDetalle(r.fila);
          else abrirRegistro(r.fila, view);
          return;
        }
        toast("No se encontró el folio " + folio + ".");
        return;
      }
      mostrarVista(view);
    });

    // Tipo de orden.
    document.querySelectorAll(".tipo-btn").forEach(function (b) {
      b.addEventListener("click", function () {
        state.tipoOrden = b.getAttribute("data-tipo");
        pintarTipoOrden();
      });
    });
    $("select-almacen").addEventListener("change", actualizarNombreAlmacen);
    $("input-oc").addEventListener("input", function () {
      var v = $("input-oc").value.toUpperCase();
      if (v !== $("input-oc").value) $("input-oc").value = v;
    });
    ["disp-lote", "disp-scrap", "disp-usar-asi", "disp-retornar"].forEach(function (id) {
      $(id).addEventListener("input", actualizarDisp);
    });
    ["cont-rack", "cont-buenas", "cont-malas"].forEach(function (id) {
      $(id).addEventListener("input", actualizarCont);
    });
    $("select-6m").addEventListener("change", actualizar6m);

    // Fotos.
    $("input-fotos").addEventListener("change", function () {
      var files = Array.prototype.slice.call($("input-fotos").files || []);
      files.forEach(function (file) {
        if (state.fotos.length >= 5) { toast("Máximo 5 fotos por registro."); return; }
        if (!file.type || file.type.indexOf("image/") !== 0) return;
        state.fotos.push({ blob: file, url: URL.createObjectURL(file), estado: "pendiente" });
      });
      $("input-fotos").value = "";
      pintarFotos();
    });

    // Paso 1.
    $("btn-registrar").addEventListener("click", registrar);
    $("btn-siguiente").addEventListener("click", function () {
      if (validarPaso1()) mostrarVista("paso2");
    });
    // Paso 2.
    $("btn-save-disp").addEventListener("click", function () {
      if (!validarPaso2()) return;
      guardarActual({ descripcion: "Disposición actualizada" })
        .then(function () { toast("Disposición guardada."); })
        .catch(function (e) { mostrarBanner($("step2-error-banner"), "No se pudo guardar: " + e.message); });
    });
    $("btn-next-disp").addEventListener("click", function () {
      if (validarPaso2()) { mostrarVista("paso3"); subtituloPaso("paso3-sub", leerFormulario()); }
    });
    // Paso 3.
    $("btn-save-cont").addEventListener("click", function () {
      guardarActual({ descripcion: "Contención actualizada" })
        .then(function () { toast("Contención guardada."); })
        .catch(function (e) { toast("No se pudo guardar: " + e.message); });
    });
    $("btn-next-cont").addEventListener("click", function () {
      mostrarVista("paso4"); subtituloPaso("paso4-sub", leerFormulario());
    });
    // Paso 4.
    $("btn-save-pq").addEventListener("click", function () {
      guardarActual({ descripcion: "5 porqués actualizados" })
        .then(function () { toast("5 porqués guardados."); })
        .catch(function (e) { toast("No se pudo guardar: " + e.message); });
    });
    $("btn-next-pq").addEventListener("click", function () {
      mostrarVista("paso5"); subtituloPaso("paso5-sub", leerFormulario());
    });
    // Paso 5 y Revisión.
    $("btn-revisar").addEventListener("click", function () { mostrarVista("revision"); });
    $("btn-guardar-final").addEventListener("click", function () {
      var btn = $("btn-guardar-final");
      btn.disabled = true;
      guardarActual({ descripcion: "Registro guardado" })
        .then(function (fila) { abrirDetalle(fila); toast("Registro guardado."); })
        .catch(function (e) { toast("No se pudo guardar: " + e.message); })
        .finally(function () { btn.disabled = false; });
    });
    // Nueva captura.
    $("btn-nueva-captura").addEventListener("click", function () { nuevoRegistro(); });
    // Consultar: filtros y búsqueda.
    ["f-anio", "f-mes", "f-semana", "f-dia", "f-tipo", "f-oc", "f-nc",
     "f-almacen", "f-almacen-origina", "f-parte", "f-causa", "f-quien"
    ].forEach(function (id) {
      var el = $(id);
      if (el) el.addEventListener(el.tagName === "SELECT" ? "change" : "input", renderConsultar);
    });
    $("search-folio-oc").addEventListener("input", renderConsultar);
    $("btn-ver-todos").addEventListener("click", function () {
      ["f-anio", "f-mes", "f-semana", "f-dia", "f-tipo", "f-oc", "f-nc",
       "f-almacen", "f-almacen-origina", "f-parte", "f-causa", "f-quien"
      ].forEach(function (id) { var el = $(id); if (el) el.value = ""; });
      $("search-folio-oc").value = "";
      renderConsultar();
    });
    // Toggle de filtros avanzados (Consultar).
    var toggles = Array.prototype.slice.call(document.querySelectorAll("button, a, div"))
      .filter(function (el) {
        return el.textContent.indexOf("Filtros avanzados") >= 0 &&
          el.textContent.length < 80;
      });
    if (toggles.length) {
      toggles[toggles.length - 1].addEventListener("click", function () {
        var p = $("filtros-avanzados");
        if (p) p.classList.toggle("hidden");
      });
    }
    // Tableros: filtros y toggle.
    asegurarFiltrosTablero();
    T_FILTROS.forEach(function (id) {
      var el = $(id);
      if (el) el.addEventListener("change", renderTableros);
    });
    var btnLimpiar = $("t-limpiar");
    if (btnLimpiar) btnLimpiar.addEventListener("click", limpiarFiltrosTablero);
    // Tarjetas KPI de resumen: tocar filtra a ese corte; Total limpia estatus.
    [["t-total", ""], ["t-pendientes", "Pendiente"],
     ["t-completados", "Completado"], ["t-scrap", "Scrap"]].forEach(function (cfg) {
      var numEl = $(cfg[0]);
      var card = numEl && numEl.closest ? numEl.closest("button") : null;
      if (!card) return;
      card.addEventListener("click", function () {
        state.tableroStatus = cfg[1];
        renderTableros();
      });
    });
    // Tarjetas «Lo que se repite»: tocar filtra a ese valor.
    var repBox = $("repite-box");
    if (repBox) repBox.addEventListener("click", function (ev) {
      var b = ev.target.closest ? ev.target.closest("[data-tf]") : null;
      if (!b) return;
      var sel = $(b.getAttribute("data-tf"));
      if (!sel) return;
      sel.value = b.getAttribute("data-tv") || "";
      renderTableros();
    });
    var tgl = $("btn-toggle-filters");
    if (tgl) tgl.addEventListener("click", function () {
      var p = $("tablero-filters");
      if (p) p.classList.toggle("hidden");
    });
    // Modal QR (Inicio).
    var modal = $("qr-modal");
    $("btn-scan-qr").addEventListener("click", function () {
      if (modal) modal.classList.remove("hidden");
    });
    $("btn-close-qr").addEventListener("click", function () {
      if (modal) modal.classList.add("hidden");
    });
    $("btn-go-qr").addEventListener("click", function () {
      var val = ($("qr-folio-input").value || "").trim().toUpperCase();
      if (!val) { toast("Escribe un folio (20261202-165000) o una fila."); return; }
      if (modal) modal.classList.add("hidden");
      var r = registroPorFolio(val);
      if (r) { abrirDetalle(r.fila); return; }
      var fila = /^\d+$/.test(val) ? parseInt(val, 10) : 0;
      if (fila) abrirDetalle(fila);
      else toast("No se encontró el folio " + val + ".");
    });
    // Sesión (quién registra).
    var sel = $("sesion-nombre");
    if (sel) sel.addEventListener("change", function () {
      var v = sel.value;
      if (v === "__otro") {
        state.identidad.nombre = "__otro";
        var otro = $("sesion-otro");
        if (otro) { otro.style.display = ""; otro.focus(); }
        return;
      }
      state.identidad.nombre = v;
      try { localStorage.setItem("nc_sesion_nombre", v); } catch (e) { /* sin storage */ }
      var otro2 = $("sesion-otro");
      if (otro2) otro2.style.display = "none";
    });
    var otroInput = $("sesion-otro");
    if (otroInput) otroInput.addEventListener("change", function () {
      state.identidad.nombre = otroInput.value.trim();
      try { localStorage.setItem("nc_sesion_nombre", state.identidad.nombre); } catch (e) { /* sin storage */ }
    });
  }

  /* ---------------- arranque ---------------- */
  function init() {
    crearBannerOkPaso1();
    llenarCatalogos();
    pintarTipoOrden();
    resolverIdentidad();
    wireEvents();
    // Años para el filtro de Consultar (se completan al cargar registros).
    cargarRegistros().then(function () {
      var anios = {};
      state.registros.forEach(function (r) {
        var y = fechaISODeCaptura(r.valores).slice(0, 4);
        if (y) anios[y] = true;
      });
      var actual = String(new Date().getFullYear());
      anios[actual] = true;
      llenarSelect($("f-anio"), Object.keys(anios).sort(),
        "Todos");
      var params = new URLSearchParams(location.search);
      var fila = params.get("fila");
      var folio = params.get("folio");
      if (fila) { abrirDetalle(parseInt(fila, 10)); return; }
      if (folio) {
        var r = registroPorFolio(folio);
        if (r) { abrirDetalle(r.fila); return; }
      }
      mostrarVista("inicio");
    }).catch(function (e) {
      mostrarVista("inicio");
      toast("No se pudieron cargar los registros: " + e.message);
    });
  }
  init();
})();
