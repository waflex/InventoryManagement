# InventoryManagement

Proyecto de gestión de inventario en Node.js y Express.

Características principales:
- Gestión de productos
- Solicitudes de elementos
- Autenticación con Passport

Requisitos
- Node.js (recomendado 22.14.0)
- Docker (opcional)

Configuración
1. Copia `.env.example` a `.env` y ajusta las variables de entorno (DB_HOST, DB_USER, etc.).

Desarrollo local
1. Instala dependencias:

```powershell
npm install
```

2. Levanta la aplicación:

```powershell
npm run dev
```

Uso con Docker (MySQL + App)
1. Crea un archivo `.env` (o usa el `.env.example`) con las variables necesarias.
2. Levanta con docker-compose:

```powershell
docker compose up --build
```

La app quedará expuesta en http://localhost:4000

Notas
- No comites tu `.env` con credenciales.
- Recomendado: migrar `Id_Solicitud` a una columna auto-increment para evitar colisiones en alta concurrencia.
