// Pages Function: devuelve el correo del usuario autenticado con Cloudflare Access.
// La página la llama en mismo origen (GET /identidad) para no toparse con CORS
// al pedir la identidad al dominio del equipo (captura-nc.cloudflareaccess.com).
// Cloudflare Access ya validó la sesión antes de llegar aquí: el JWT viene en el
// encabezado Cf-Access-Jwt-Assertion o en la cookie CF_Authorization. Solo se
// decodifica el payload para leer el correo; no se verifica firma aquí porque
// Access ya lo hizo en el borde.
export async function onRequest(context) {
  var email = "";
  try {
    var jwt = context.request.headers.get("Cf-Access-Jwt-Assertion") || "";
    if (!jwt) {
      var cookie = context.request.headers.get("Cookie") || "";
      var m = cookie.match(/(?:^|;\s*)CF_Authorization=([^;]+)/);
      if (m) jwt = decodeURIComponent(m[1]);
    }
    if (jwt) {
      var parts = jwt.split(".");
      if (parts.length >= 2) {
        var b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
        while (b64.length % 4) b64 += "=";
        var payload = JSON.parse(atob(b64));
        if (payload && payload.email) email = payload.email;
      }
    }
  } catch (e) {}
  return new Response(JSON.stringify({ email: email }), {
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }
  });
}
