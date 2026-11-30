package com.embobinados.apugen_backend;

import com.embobinados.apugen_backend.repository.UserRepository;
import com.embobinados.apugen_backend.service.DatabaseBackupService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;

import java.nio.charset.StandardCharsets;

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
        assertNotNull(restore.method());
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
}
