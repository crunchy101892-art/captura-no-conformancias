// Parche 2026-12-15: carga, tableros y fotos de Evidencias NCR (SharePoint).
(function(){
'use strict';
var SP='https://marmonfoodservice.sharepoint.com/sites/QualityNCRManagement';
var EV=SP+'/Evidencias%20NCR/';
function $(id){return document.getElementById(id);}
function visible(el){return !!el&&getComputedStyle(el).display!=='none';}
function datosListos(){return !!document.querySelector('#lista-consultar article,#lista-hoy article')||(($('kpi-hoy')||{}).textContent||'0').trim()!=='0'||(visible($('view-detalle'))&&!!document.querySelector('#view-detalle h1'));}
var banner=document.createElement('div');
banner.id='cargando-registros';
banner.textContent='Cargando registros… la hoja puede tardar unos segundos.';
banner.style.cssText='position:fixed;top:64px;left:50%;transform:translateX(-50%);z-index:9999;background:#161C23;color:#fff;padding:10px 18px;border-radius:999px;font:600 14px system-ui;box-shadow:0 4px 16px rgba(0,0,0,.3)';
document.body.appendChild(banner);
function evidencias(folio){
 var sec=document.createElement('section');sec.id='evidencias-sp';
 sec.style.cssText='background:#fff;border:1px solid #E5E7EB;border-radius:16px;padding:16px;margin:16px 0';
 var h=document.createElement('h3');h.textContent='Fotos de evidencia (SharePoint · Evidencias NCR)';h.style.cssText='font:700 16px system-ui;margin:0 0 12px';sec.appendChild(h);
 var grid=document.createElement('div');grid.style.cssText='display:flex;flex-wrap:wrap;gap:12px';sec.appendChild(grid);
 var nota=document.createElement('p');nota.textContent='Buscando fotos de '+folio+'…';nota.style.cssText='font:14px system-ui;color:#555';sec.appendChild(nota);
 var cargadas=0,falladas=0;
 for(var i=1;i<=5;i++){(function(n){
  var a=document.createElement('a');a.target='_blank';a.rel='noopener';
  a.href=EV+encodeURIComponent(folio+'_foto'+n+'.jpg');
  var img=document.createElement('img');img.alt='Evidencia '+n+' de '+folio;img.loading='lazy';
  img.style.cssText='width:220px;height:165px;object-fit:cover;border-radius:12px;border:1px solid #ddd';
  img.onload=function(){cargadas++;nota.textContent=cargadas+' foto(s) de evidencia. Toca una foto para abrirla en SharePoint.';};
  img.onerror=function(){falladas++;a.remove();if(!cargadas&&falladas>=5)nota.textContent='Sin fotos en Evidencias NCR para este folio (o falta iniciar sesión en SharePoint en este navegador).';};
  img.src=a.href;a.appendChild(img);grid.appendChild(a);
 })(i);}
 var link=document.createElement('a');link.href=SP+'/Evidencias%20NCR/Forms/AllItems.aspx';link.target='_blank';link.rel='noopener';link.textContent='Abrir biblioteca Evidencias NCR';link.style.cssText='display:inline-block;margin-top:8px;font:600 14px system-ui;color:#0B57D0';sec.appendChild(link);
 return sec;
}
function ponerFotos(){
 var det=$('view-detalle'),grupos=$('detalle-grupos'),folioEl=det?det.querySelector('h1'):null;
 if(!visible(det)||!folioEl||!grupos)return;
 var folio=(folioEl.textContent||'').trim();
 if(!folio||grupos.querySelector('#evidencias-sp'))return;
 grupos.appendChild(evidencias(folio));
}
var folioParam=new URLSearchParams(location.search).get('folio');
var externoHecho=false;
function detalleExterno(){
 if(externoHecho||!folioParam||!datosListos())return;
 if(visible($('view-detalle')))return;
 if(document.body.textContent.indexOf(folioParam)>-1&&document.querySelector('.tarjeta')){
  var tarjetas=document.querySelectorAll('.tarjeta');
  for(var i=0;i<tarjetas.length;i++)if(tarjetas[i].textContent.indexOf(folioParam)>-1)return;
 }
 externoHecho=true;
 document.querySelectorAll('.view').forEach(function(v){v.hidden=true;});
 var det=$('view-detalle');if(!det)return;det.hidden=false;
 var h1=det.querySelector('h1');if(h1)h1.textContent=folioParam;
 if($('detalle-estatus'))$('detalle-estatus').textContent='En SharePoint';
 var grupos=$('detalle-grupos');
 if(grupos){grupos.innerHTML='';var p=document.createElement('p');p.textContent='Este folio está en la lista Registro NCR de SharePoint, pero todavía no baja a la hoja de captura de esta página. Se muestran sus fotos de Evidencias NCR.';p.style.cssText='font:15px system-ui;background:#FFF7E0;border:1px solid #F7BE1D;border-radius:12px;padding:14px';grupos.appendChild(p);grupos.appendChild(evidencias(folioParam));}
 var hist=$('detalle-historial');if(hist)hist.innerHTML='';
 window.scrollTo(0,0);
}
var tablerosPendiente=true;
setInterval(function(){
 if(datosListos()&&banner.parentNode)banner.remove();
 ponerFotos();detalleExterno();
 var tab=$('view-tableros'),total=$('t-total'),periodo=$('t-periodo');
 if(!visible(tab)){tablerosPendiente=true;return;}
 if(tablerosPendiente&&datosListos()&&total&&(total.textContent.trim()==='0'||total.textContent.trim()==='')&&periodo){
  periodo.dispatchEvent(new Event('change',{bubbles:true}));
  if(total.textContent.trim()!=='0')tablerosPendiente=false;
 }
},800);
setTimeout(function(){if(banner.parentNode)banner.textContent='La carga está tardando más de lo normal; espera o recarga la página.';},30000);
})();
