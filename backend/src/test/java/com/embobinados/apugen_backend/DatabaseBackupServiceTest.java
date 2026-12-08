package com.embobinados.apugen_backend;

import com.embobinados.apugen_backend.repository.UserRepository;
import com.embobinados.apugen_backend.service.DatabaseBackupService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;

import java.nio.charset.StandardCharsets;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest
class DatabaseBackupServiceTest {

    @Autowired
    private DatabaseBackupService databaseBackupService;

    @Autowired
    private UserRepository userRepository;

    @Test
    void generateSqlBackupProducesNonEmptyValidSql() {
        DatabaseBackupService.BackupResult result = databaseBackupService.generateSqlBackup();

        assertNotNull(result);
        assertEquals("jdbc-sql", result.method());
        assertNotNull(result.filename());
        assertTrue(result.filename().startsWith("apugen_backup_"));
        assertTrue(result.filename().endsWith(".sql"));
        assertNotNull(result.content());
        assertTrue(result.content().length > 0, "El respaldo SQL no debe estar vacío");

        String sql = new String(result.content(), StandardCharsets.UTF_8);
        assertTrue(
                sql.contains("users") && sql.contains("processes"),
                "El respaldo SQL debe incluir las tablas principales del sistema"
        );
    }

    @Test
    void backupAndRestoreRoundTripPreservesDatabase() {
        long usersBefore = userRepository.count();
        assertTrue(usersBefore > 0);

        DatabaseBackupService.BackupResult backup = databaseBackupService.generateSqlBackup();
        DatabaseBackupService.RestoreResult restore =
                databaseBackupService.restoreSqlBackup(backup.content(), backup.filename());

        assertNotNull(restore);
        assertEquals("jdbc-sql", restore.method());
        assertTrue(restore.statementsExecuted() > 0);
        assertEquals(usersBefore, userRepository.count());
    }

    @Test
    void invalidSqlRollsBackAtomicallyWithoutDataLoss() {
        long usersBefore = userRepository.count();
        assertTrue(usersBefore > 0);

        byte[] invalidSql = (
                "BEGIN;\n" +
                "DELETE FROM \"public\".\"users\";\n" +
                "SELECT * FROM tabla_que_no_existe_en_absoluto;\n" +
                "COMMIT;\n"
        ).getBytes(StandardCharsets.UTF_8);

        assertThrows(RuntimeException.class, () ->
                databaseBackupService.restoreSqlBackup(invalidSql, "invalid_backup.sql")
        );

        assertEquals(usersBefore, userRepository.count(),
                "Si la restauración falla, la transacción debe hacer rollback y preservar los datos intactos");
    }

    @Test
    void strictAllowlistRejectsMaliciousAndDisallowedSqlStatements() {
        long usersBefore = userRepository.count();
        assertTrue(usersBefore > 0);

        List<String> disallowedPayloads = List.of(
                // Metacomandos de psql (RCE / lectura de archivos)
                "\\! whoami\nDELETE FROM \"public\".\"brands\";\n",
                "\\copy public.users TO PROGRAM 'id'\n",
                "\\i /etc/passwd\n",
                // COPY ... FROM/TO PROGRAM
                "COPY \"public\".\"brands\" FROM PROGRAM 'id';\n",
                // Bloques anónimos / dollar-quoting
                "DO $$ BEGIN PERFORM 1; END $$;\n",
                // DDL / privilegios / extensiones
                "DROP TABLE \"public\".\"users\";\n",
                "ALTER TABLE \"public\".\"users\" ADD COLUMN backdoor text;\n",
                "CREATE EXTENSION IF NOT EXISTS dblink;\n",
                "GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO PUBLIC;\n",
                // Parámetros SET no permitidos
                "SET ROLE postgres;\n",
                "SET session_replication_role = replica;\n",
                // DELETE con cláusulas adicionales o fuera de public
                "DELETE FROM \"public\".\"users\" WHERE active = true;\n",
                "DELETE FROM \"pg_catalog\".\"pg_authid\";\n",
                // INSERT con llamada a función, subconsulta o SELECT
                "INSERT INTO \"public\".\"brands\" (\"id\", \"name\", \"created_at\", \"updated_at\") VALUES (pg_read_file('/etc/passwd'), 'X', '2026-01-01 00:00:00', '2026-01-01 00:00:00');\n",
                "INSERT INTO \"public\".\"brands\" (\"id\", \"name\", \"created_at\", \"updated_at\") VALUES ((SELECT 'x'), 'X', '2026-01-01 00:00:00', '2026-01-01 00:00:00');\n",
                "INSERT INTO \"public\".\"brands\" (\"id\", \"name\") SELECT 'a', 'b';\n",
                // SELECT arbitrario
                "SELECT pg_sleep(1);\n",
                // Tabla o columna inexistente
                "DELETE FROM \"public\".\"tabla_inexistente\";\n",
                "INSERT INTO \"public\".\"brands\" (\"id\", \"columna_falsa\") VALUES ('1', 'x');\n",
                // Cadenas o comentarios sin cerrar
                "INSERT INTO \"public\".\"brands\" (\"id\", \"name\") VALUES ('1', 'sin cerrar);\n"
        );

        for (String payload : disallowedPayloads) {
            assertThrows(
                    RuntimeException.class,
                    () -> databaseBackupService.restoreSqlBackup(
                            payload.getBytes(StandardCharsets.UTF_8),
                            "malicious.sql"
                    ),
                    "Debe rechazar el payload SQL no permitido: " + payload
            );
        }

        assertEquals(usersBefore, userRepository.count(),
                "Ningún intento rechazado debe alterar la base de datos");
    }

    @Test
    void restoreWithoutActiveAdminIsRejectedAndRolledBack() {
        long usersBefore = userRepository.count();
        assertTrue(usersBefore > 0);

        // Caso 1: vacía la tabla users sin restaurar ningún administrador
        byte[] emptyUsersBackup = (
                "BEGIN;\n" +
                "DELETE FROM \"public\".\"users\";\n" +
                "COMMIT;\n"
        ).getBytes(StandardCharsets.UTF_8);

        RuntimeException ex1 = assertThrows(RuntimeException.class, () ->
                databaseBackupService.restoreSqlBackup(emptyUsersBackup, "no_admin.sql")
        );
        assertTrue(ex1.getMessage().contains("ADMIN"), "Debe indicar la falta de un administrador activo: " + ex1.getMessage());
        assertEquals(usersBefore, userRepository.count(), "Debe hacer rollback cuando no queda ningún usuario");

        // Caso 2: deja únicamente un ADMIN inactivo y un USER activo
        byte[] onlyInactiveAdminBackup = (
                "BEGIN;\n" +
                "DELETE FROM \"public\".\"users\";\n" +
                "INSERT INTO \"public\".\"users\" (\"id\", \"username\", \"password\", \"full_name\", \"role\", \"active\", \"must_change_password\", \"created_at\") " +
                "VALUES ('00000000-0000-0000-0000-000000000001', 'inactive_adm', '$2a$10$abcdefghijklmnopqrstuv', 'Admin Inactivo', 'ADMIN', FALSE, FALSE, '2026-01-01 00:00:00');\n" +
                "INSERT INTO \"public\".\"users\" (\"id\", \"username\", \"password\", \"full_name\", \"role\", \"active\", \"must_change_password\", \"created_at\") " +
                "VALUES ('00000000-0000-0000-0000-000000000002', 'normal_usr', '$2a$10$abcdefghijklmnopqrstuv', 'Usuario Normal', 'USER', TRUE, FALSE, '2026-01-01 00:00:00');\n" +
                "COMMIT;\n"
        ).getBytes(StandardCharsets.UTF_8);

        RuntimeException ex2 = assertThrows(RuntimeException.class, () ->
                databaseBackupService.restoreSqlBackup(onlyInactiveAdminBackup, "inactive_admin.sql")
        );
        assertTrue(ex2.getMessage().contains("ADMIN"), "Debe exigir al menos un ADMIN activo: " + ex2.getMessage());
        assertEquals(usersBefore, userRepository.count(), "Debe hacer rollback cuando ningún ADMIN queda activo");
    }
}
