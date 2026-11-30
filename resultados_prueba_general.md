# Resultados de Prueba General del Sistema — APU Gen

- **Fecha de ejecución:** 30 de noviembre de 2026 (`15:29 – 15:39`)
- **Workspace:** `C:\Users\Ceviche\IdeaProjects\APUGen-Embobinados`
- **Stack verificado:** Java 21 · Spring Boot 4.1.2 · PostgreSQL 16 (Docker) · React 19.3.1 · Vite 8.3.5 · Tailwind CSS 4.3.3 · DaisyUI 5.7.50
- **Resultado global:** **APROBADO** (100% de las pruebas automatizadas e integrales exitosas tras corregir 1 defecto crítico detectado durante la ejecución)

---

## 1. Resumen Ejecutivo

| Área evaluada | Pruebas / Controles | Resultado | Detalle clave |
| :--- | :--- | :---: | :--- |
| **Base de Datos (PostgreSQL 16)** | Esquema, PKs UUID, extensión `unaccent`, integridad post-pruebas | **APROBADO** | 13/13 tablas íntegras; `0` IDs no-UUID; `0` códigos vacíos |
| **Backend — Arranque y Contexto** | `ApugenBackendApplicationTests` (`1` prueba) | **APROBADO** | Contexto Spring Boot + JPA + Security iniciado en `23.31 s` |
| **Backend — Servicio de Respaldo/Restauración** | `DatabaseBackupServiceTest` (`3` pruebas) | **APROBADO** | Respaldo JDBC, ciclo completo respaldo→restauración y rollback atómico (`0.64 s`) |
| **Backend — Integración HTTP End-to-End** | `SystemEndToEndIntegrationTest` (`5` pruebas) | **APROBADO** | Auth, JWT, RBAC, 7 catálogos, Procesos/APUs, matemáticas, cascada y backup/restore HTTP (`11.18 s`) |
| **Frontend — TypeScript y Build Producción** | `tsc -b && vite build` | **APROBADO** | `0` errores; `113` módulos compilados en `5.36 s` |
| **Frontend — Linter (`oxlint`)** | `npm run lint` (`36` archivos, `116` reglas) | **APROBADO** | `0` errores (`14` advertencias preexistentes) |
| **Frontend — Rutas SPA en vivo (`:5173`)** | Verificación HTTP de `10` rutas principales | **APROBADO** | `10/10` rutas respondiendo HTTP `200` |

---

## 2. Defecto Crítico Detectado y Corregido

> [!IMPORTANT]
> La prueba integral end-to-end detectó un fallo real en el endpoint `POST /api/admin/backup/restore` y un problema de auditoría en `GET /api/admin/backup` antes de que llegara a uso en producción.

- **Archivo afectado:** [`BackupController.java`](file:///C:/Users/Ceviche/IdeaProjects/APUGen-Embobinados/backend/src/main/java/com/embobinados/apugen_backend/controllers/BackupController.java)
- **Síntoma encontrado:** Al invocar `POST /api/admin/backup/restore` autenticado con un JWT válido de administrador, el servidor respondía **HTTP `401 Unauthorized`** (`"Usuario administrador no encontrado."`) en lugar de validar la contraseña y restaurar.
- **Causa raíz:** [`JwtAuthenticationFilter.java`](file:///C:/Users/Ceviche/IdeaProjects/APUGen-Embobinados/backend/src/main/java/com/embobinados/apugen_backend/security/JwtAuthenticationFilter.java#L56-L59) coloca la entidad `User` como `principal` del token de autenticación. Al llamar a `authentication.getName()`, Spring Security invocaba `User.toString()` (de Lombok `@Data`) en lugar de `User.getUsername()`, haciendo fallar la consulta `userRepository.findByUsernameIgnoreCase(...)` y volcando los campos del objeto `User` en el log.
- **Corrección aplicada:** Se reemplazó el parámetro `Authentication` por `@AuthenticationPrincipal User currentUser` en [`downloadDatabaseBackup`](file:///C:/Users/Ceviche/IdeaProjects/APUGen-Embobinados/backend/src/main/java/com/embobinados/apugen_backend/controllers/BackupController.java#L38-L43) y [`restoreDatabaseBackup`](file:///C:/Users/Ceviche/IdeaProjects/APUGen-Embobinados/backend/src/main/java/com/embobinados/apugen_backend/controllers/BackupController.java#L60-L79), alineándolo con [`AuthController.java`](file:///C:/Users/Ceviche/IdeaProjects/APUGen-Embobinados/backend/src/main/java/com/embobinados/apugen_backend/controllers/AuthController.java) y [`UserController.java`](file:///C:/Users/Ceviche/IdeaProjects/APUGen-Embobinados/backend/src/main/java/com/embobinados/apugen_backend/controllers/UserController.java).
- **Verificación posterior:** Re-ejecución completa de la suite (`9/9` pruebas exitosas, incluyendo descarga, rechazo por contraseña incorrecta, rollback atómico y restauración completa vía HTTP).

---

## 3. Verificación de Infraestructura y Base de Datos

### Contenedores y Extensiones
- `embobinados-postgres` (PostgreSQL 16, puerto `5432`): **activo** (`Up 2 days`).
- `embobinados-pgadmin` (puerto `5050`): **activo** (`Up 2 days`).
- Extensión `unaccent` versión `1.1`: **habilitada y funcional** (verificada mediante búsquedas sin tilde en empresas y procesos).

### Integridad de Llaves Primarias UUID y Códigos Únicos

| Tabla migrada | Registros con `id` no-UUID | Registros sin `code` | Estado |
| :--- | :---: | :---: | :---: |
| `companies` | `0` | `0` | OK |
| `materials` | `0` | `0` | OK |
| `equipments` | `0` | `0` | OK |
| `labors` | `0` | `0` | OK |
| `processes` | `0` | `0` | OK |
| `process_services` | `0` | `0` | OK |

### Comparativa de Registros Antes y Después de las Pruebas
Todas las pruebas de integración limpiaron sus datos temporales en bloques `finally`, dejando la base de datos exactamente en su estado original:

| Tabla | Filas antes | Filas después | Variación |
| :--- | :---: | :---: | :---: |
| `brands` | 4 | 4 | `0` |
| `catalog_codifications` | 1 | 1 | `0` |
| `companies` | 1 | 1 | `0` |
| `equipments` | 5 | 5 | `0` |
| `labors` | 4 | 4 | `0` |
| `materials` | 8 | 8 | `0` |
| `powers` | 2 | 2 | `0` |
| `process_services` | 3 | 3 | `0` |
| `processes` | 2 | 2 | `0` |
| `service_equipments` | 6 | 6 | `0` |
| `service_labors` | 6 | 6 | `0` |
| `service_materials` | 6 | 6 | `0` |
| `users` | 2 | 2 | `0` |

---

## 4. Pruebas Automatizadas del Backend (`.\mvnw.cmd test`)

**Resumen global Maven Surefire:** `Tests run: 9, Failures: 0, Errors: 0, Skipped: 0` (`BUILD SUCCESS` en `01:03 min`).

### 4.1 [`ApugenBackendApplicationTests.java`](file:///C:/Users/Ceviche/IdeaProjects/APUGen-Embobinados/backend/src/test/java/com/embobinados/apugen_backend/ApugenBackendApplicationTests.java) (`1/1` — `23.31 s`)
- `contextLoads`: Verifica inicialización completa del contenedor Spring, migraciones/extensiones PostgreSQL, repositorios JPA y filtros de seguridad.

### 4.2 [`DatabaseBackupServiceTest.java`](file:///C:/Users/Ceviche/IdeaProjects/APUGen-Embobinados/backend/src/test/java/com/embobinados/apugen_backend/DatabaseBackupServiceTest.java) (`3/3` — `0.64 s`)
- `generateSqlBackupProducesNonEmptyValidSql`: Genera respaldo SQL consistente (vía fallback `jdbc-sql`, `18,366` bytes), verifica nombre `apugen_backup_*.sql` y presencia de tablas principales.
- `backupAndRestoreRoundTripPreservesDatabase`: Genera respaldo en vivo y lo restaura atómicamente (`65` sentencias SQL ejecutadas) verificando que el conteo de registros permanezca intacto.
- `invalidSqlRollsBackAtomicallyWithoutDataLoss`: Inyecta un script que intenta borrar `users` y falla en la siguiente sentencia; confirma que la transacción revierte por completo sin pérdida de datos.

### 4.3 [`SystemEndToEndIntegrationTest.java`](file:///C:/Users/Ceviche/IdeaProjects/APUGen-Embobinados/backend/src/test/java/com/embobinados/apugen_backend/SystemEndToEndIntegrationTest.java) (`5/5` — `11.18 s`)
Ejecutada sobre Tomcat embebido en puerto aleatorio (`WebEnvironment.RANDOM_PORT`) con peticiones HTTP reales:

1. **`healthEndpointCorsAndUnauthenticatedProtection`** — **OK**
   - `GET /api/health` responde `200 {"status":"UP"}` sin autenticación.
   - `GET /api/apus`, `GET /api/catalogos/empresas`, `GET /api/usuarios`, `GET /api/admin/backup` y `POST /api/admin/backup/restore` sin token responden `401 Unauthorized`.
   - Preflight `OPTIONS` CORS con `Origin: http://localhost:5173` responde `200` con `Access-Control-Allow-Origin`.
2. **`authenticationRbacAndUserLifecycle`** — **OK**
   - Rechazo de credenciales inválidas (`401`) y login JWT válido (`200`) + `GET /api/auth/me`.
   - Creación de usuario `USER` por `ADMIN` (`POST /api/usuarios`) con ID UUID.
   - Verificación **RBAC**: usuario `USER` accede a `/api/apus` y `/api/catalogos/empresas` (`200`), pero recibe `403 Forbidden` en `GET /api/usuarios`, `POST /api/usuarios`, `GET /api/admin/backup` y `POST /api/admin/backup/restore`.
   - Cambio de contraseña propia (`PUT /api/auth/cambiar-password`), edición de perfil, desactivación (`active=false` bloquea login con `401`), reseteo de contraseña por `ADMIN` y reactivación.
3. **`allSevenCatalogsCrudUuidAndValidations`** — **OK**
   - CRUD completo (Crear, Leer, Actualizar, Eliminar) y validación de PK UUID en los **7 catálogos**: Empresas, Materiales, Equipos, Mano de Obra (Cargos), Codificaciones, Marcas y Potencias.
   - Rechazo de códigos/nombres duplicados (`400`), búsqueda sin acentos (`unaccent`), validación de factor de depreciación `<= 0` en Equipos (`400`) y validación de longitud (3 caracteres) y tipo (`mat`/`equ`/`mdo`) en Codificaciones (`400`).
4. **`processAndServiceLifecycleCalculationsCascadeAndIntegrity`** — **OK**
   - Creación de Proceso (Obra) con UUID PK y `code` único; rechazo de duplicados (`400`); consulta por ID, por código y búsqueda sin acentos (`/api/apus/buscar`).
   - Validación de compatibilidad por tipo de motor (`pequeño`/`mediano`/`grande`): agregar material `grande` a obra `pequeño` retorna `400`.
   - Validación de **fórmulas matemáticas del APU**:
     - Materiales (`25.00 × 4 × 1` = `100.00`), Equipos (`1000.00 × 0.05 / 2` = `25.00`), Mano de Obra (`40.00 × 2 × 1.25 / 2` = `50.00`).
     - Costo directo `175.00`, Administración (`10%`) `17.50`, Subtotal `192.50`, Utilidad/Imprevistos (`20%`) `38.50`, Precio Unitario Calculado **`231.00`** y Propuesto **`231`**.
     - Recálculo al editar `itemQuantity = 2` → Material `200.00` y Precio Unitario Calculado **`363.00`**.
   - Generación secuencial automática de `ProcessService.code` (`<CODE>-0`, `<CODE>-1`) y **actualización en cascada** al modificar el código del proceso padre (`<NEW_CODE>-0`, `<NEW_CODE>-1`).
   - Integridad referencial: intento de borrar Empresa, Material, Equipo o Cargo en uso retorna `400`.
5. **`adminBackupAndRestoreHttpEndpointsEndToEnd`** — **OK**
   - `GET /api/admin/backup` retorna `200`, `Content-Disposition` con `.sql` y cabecera `X-Backup-Method`.
   - `POST /api/admin/backup/restore` rechaza contraseña incorrecta (`400`), extensión `.txt` (`400`) y SQL erróneo (`400` con rollback atómico preservando usuarios).
   - `POST /api/admin/backup/restore` con el respaldo recién descargado y contraseña válida retorna `200` y preserva la integridad de la base de datos.

---

## 5. Pruebas del Frontend

### 5.1 Compilación TypeScript y Empaquetado Producción (`npm run build`)
- Comando: `tsc -b && vite build` → **Exit code `0`** (`5.36 s`, `113` módulos transformados).
- Artefactos generados:
  - `dist/index.html` — `1.01 kB` (`gzip: 0.49 kB`)
  - `dist/assets/index-DSEME_8X.css` — `118.15 kB` (`gzip: 18.17 kB`)
  - `dist/assets/index-D2qQBUQu.js` — `530.51 kB` (`gzip: 137.93 kB`)

### 5.2 Análisis Estático (`npm run lint` / `oxlint`)
- Resultado: **`0` errores** y `14` advertencias preexistentes en `36` archivos (`327 ms`).
- Los archivos nuevos/modificados recientes ([`RestoreBackupModal.tsx`](file:///C:/Users/Ceviche/IdeaProjects/APUGen-Embobinados/frontend/src/components/RestoreBackupModal.tsx), [`backupService.ts`](file:///C:/Users/Ceviche/IdeaProjects/APUGen-Embobinados/frontend/src/services/backupService.ts), [`App.tsx`](file:///C:/Users/Ceviche/IdeaProjects/APUGen-Embobinados/frontend/src/App.tsx)) presentan **0 errores y 0 advertencias**.

### 5.3 Verificación de Rutas SPA en Servidor de Desarrollo (`http://localhost:5173`)
Todas las rutas principales responden `HTTP 200` (`1,185 bytes`):
- `/`, `/login`, `/apus`, `/apus/nuevo`
- `/catalogos/empresas`, `/catalogos/materiales`, `/catalogos/equipos`, `/catalogos/cargos`, `/catalogos/codificaciones`
- `/usuarios`

---

## 6. Observaciones y Recomendaciones

> [!WARNING]
> **Reiniciar la instancia local del backend (puerto `8080`):** El proceso Java actualmente escuchando en el puerto `8080` (PID `29192`) fue iniciado a las `11:46:01`, antes de implementar el endpoint de restauración y la corrección en [`BackupController.java`](file:///C:/Users/Ceviche/IdeaProjects/APUGen-Embobinados/backend/src/main/java/com/embobinados/apugen_backend/controllers/BackupController.java). Reinicia el servidor backend para que los cambios queden activos en tu sesión local.

1. **Code-splitting en el bundle JS:** Vite reporta que el chunk principal (`530.51 kB` sin comprimir / `137.93 kB` gzip) supera el umbral de `500 kB`. Se puede reducir fácilmente cargando las pantallas secundarias (catálogos y gestión de usuarios) con `React.lazy()`.
2. **Limpieza de advertencias de `oxlint` (`14` preexistentes):** Corresponden a llamadas iniciales de `fetch*` dentro de `useEffect` (`react(set-state-in-effect)`), `exhaustive-deps` en [`ProcessDetail.tsx`](file:///C:/Users/Ceviche/IdeaProjects/APUGen-Embobinados/frontend/src/pages/ProcessDetail.tsx) y hooks exportados junto a providers en [`AuthContext.tsx`](file:///C:/Users/Ceviche/IdeaProjects/APUGen-Embobinados/frontend/src/context/AuthContext.tsx) / [`ThemeContext.tsx`](file:///C:/Users/Ceviche/IdeaProjects/APUGen-Embobinados/frontend/src/context/ThemeContext.tsx). No bloquean producción, pero pueden limpiarse en un mantenimiento futuro.
3. **Ejecución nativa de `pg_dump` / `psql`:** En Windows local, al no estar instalados en el `PATH`, el sistema utiliza automáticamente el motor transaccional `jdbc-sql` (verificado al 100%). En despliegue Docker/Render, [`backend/Dockerfile`](file:///C:/Users/Ceviche/IdeaProjects/APUGen-Embobinados/backend/Dockerfile#L28) ya incluye `postgresql-client`, por lo que usará `pg_dump` y `psql` de forma nativa.
