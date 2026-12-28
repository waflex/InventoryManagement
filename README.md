# Bodega · Inventory Management

Sistema web de abastecimiento interno diseñado para que el personal solicite materiales de una sede y el almacén prepare y registre las entregas. Proyecto original de Jonathan Rojas Troncoso, Ingeniero en Informática.

## Flujo de la demostración

- **Usuario:** consulta inventario, guarda borradores, envía y modifica solicitudes activas.
- **Encargado de almacén:** revisa las solicitudes, prepara, cancela o confirma una entrega completa. No permite entregas parciales.
- **Administrador:** registra productos, configura ubicación, categoría y stock mínimo, ajusta existencias y revisa movimientos.
- Se reservan existencias al enviar; al editar se ajustan las reservas de forma atómica; al cancelar se liberan; al entregar se descuenta stock físico. El mínimo crítico es configurable y la prealerta aparece entre el mínimo y 1,5 veces este valor.
- Historial de cambios y avisos internos en cada sesión de demostración.

El entorno demo en la rama de desarrollo conserva Express, Handlebars y MySQL, con una interfaz independiente y datos ficticios. El visitante accede con cuentas públicas de prueba (usuario/usuario, encargado/encargado y admin/admin) y cambia entre perfiles autorizados en **su propio espacio aislado**. No es un sistema de autenticación institucional para uso real. Las mutaciones comprueban permisos, CSRF, cantidades y revisión de solicitud. MySQL mantiene el JSON de cada espacio en una fila bajo transacción y bloqueo, adecuado para esta demo acotada; un despliegue multiusuario real requeriría cuentas, un esquema relacional de solicitudes/líneas y revisión de seguridad.

## Prueba local

Node.js 22+ y Corepack (pnpm 11.25.0 fijado en package.json). Las instalaciones usan un lockfile congelado y no ejecutan scripts de terceros:

```bash
corepack pnpm --dir demo install --frozen-lockfile --ignore-scripts
corepack pnpm --dir demo test
DEMO_MEMORY=1 corepack pnpm --dir demo start
```

Abre http://localhost:4000. El modo memoria es exclusivamente local y nunca se permite en producción.

## Montar la demo en un VPS

Con Docker Engine y Docker Compose v2, clona la rama de desarrollo en una carpeta nueva (no reemplaza el inventario original):

```bash
git clone --branch develop https://github.com/waflex/InventoryManagement.git inventory-demo
cd inventory-demo
bash deploy-demo.sh --nginx
```

El script genera un archivo **.demo.env** local con secretos aleatorios, inicia MySQL y Express en una red privada con volumen dedicado y publica el servicio únicamente en `127.0.0.1:4015`. Puedes cambiar DEMO_PORT antes de arrancar si está ocupado. No publica MySQL ni usa los respaldos del proyecto original. El script inicia primero MySQL, obtiene únicamente su certificado CA público a través de Docker y monta esa CA en el contenedor de la aplicación para validar y cifrar la conexión. No utiliza recuperación insegura de claves RSA.

### Nginx: ruta del portafolio

El argumento `--nginx` invoca el script de configuración adaptado al vhost existente, crea un respaldo, valida la configuración y recarga Nginx (restaura el respaldo si falla). También puedes ejecutar `bash configure-nginx-demo.sh` por separado. Si prefieres configurar manualmente, agrega estas ubicaciones **dentro del bloque HTTPS existente de jrtdev.cl**, conservando sus demás rutas. El contenedor espera el prefijo /inventario; no añadas una barra final a proxy_pass.

```nginx
location = /inventario {
    return 301 /inventario/;
}
location ^~ /inventario/ {
    proxy_pass http://127.0.0.1:4015;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
}
```

Si el puerto es diferente, ajústalo en proxy_pass. Haz copia de seguridad del archivo Nginx antes de editar. Valida con `sudo nginx -t` y solo si es correcto recarga con `sudo systemctl reload nginx`. Abre https://jrtdev.cl/inventario/. La sesión en producción exige HTTPS; no abras el puerto del contenedor ni MySQL en UFW.

### Actualización

```bash
git pull --ff-only
bash deploy-demo.sh
```

La configuración generada y el volumen persisten. Las sesiones expiran después de 24 h; los espacios abandonados se limpian periódicamente. No ejecutes `docker compose down -v` salvo que quieras borrar el volumen específico de la demo.

## Alcance y próximos pasos

- Integración multiusuario real: cuentas, permisos por institución/sede, esquema relacional y flujos de administración de usuarios.
- Pruebas de integración con MySQL y Docker en un entorno que disponga de ambos.
- No usar volcados SQL históricos ni datos de la institución en la demo. Si algún dato o secreto del repositorio histórico fuese real, revisar la exposición y rotar credenciales antes de volver a publicar la aplicación institucional.
