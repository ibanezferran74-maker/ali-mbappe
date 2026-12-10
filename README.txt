MONOPOLY ESPAÑA ONLINE — SIN FIREBASE

ESTRUCTURA DEL REPOSITORIO
Sube estos archivos directamente a la raíz del repositorio GitHub:
- index.html
- server.js
- package.json
- render.yaml
- README.txt

IMPORTANTE: esta versión funciona con index.html en la raíz (como aparece ahora mismo en tu GitHub). El servidor también acepta public/index.html, por si en otra ocasión organizas el proyecto con esa carpeta.

PUBLICAR EN RENDER
1. En Render entra en Dashboard y pulsa New + > Web Service. NO elijas Static Site.
2. Conecta GitHub y selecciona el repositorio mono, rama main.
3. Root Directory: déjalo vacío.
4. Runtime: Node.
5. Build Command: npm install
6. Start Command: npm start
7. Plan: Free (o uno de pago si lo prefieres).
8. Pulsa Create Web Service y espera a que el deploy aparezca como Live.

PRUEBA ANTES DE ABRIR EL JUEGO
Abre la URL que Render asigna al servicio y añade /healthz al final.
Debe aparecer un JSON parecido a:
{"ok":true,"websocket":"/ws","page":"index.html"}
Si aparece una página de Render, un 404, un 503 o cualquier otro resultado, el servicio no está ejecutando correctamente esta versión.

Después abre la URL principal (sin /healthz). Entra en Multijugador Online y espera a que el banner diga que está conectado. Crea una sala y abre esa misma URL en otro dispositivo o en una ventana privada para unirte con el código.

NOTAS
- El juego conserva el HTML y el diseño original; se corrige la conexión para usar WebSocket propio, sin Firebase.
- Render sí permite WebSockets en un Web Service. Un Static Site no ejecuta server.js y no puede alojar este servidor.
- En el plan gratuito el servicio puede dormirse por inactividad. Cuando vuelva a arrancar puede tardar un poco.
- Los datos de data.json se guardan en el disco local del servicio, pero el almacenamiento gratuito de Render es efímero. Las salas pueden perderse al reiniciar, desplegar o dormir el servicio. Para conservar partidas de forma fiable habría que conectar una base de datos.
