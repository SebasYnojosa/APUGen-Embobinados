package com.embobinados.apugen_backend.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import javax.sql.DataSource;
import java.nio.charset.StandardCharsets;
import java.sql.Array;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.ResultSetMetaData;
import java.sql.SQLException;
import java.sql.Statement;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Deque;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.concurrent.Semaphore;

@Service
public class DatabaseBackupService {

    private static final Logger log = LoggerFactory.getLogger(DatabaseBackupService.class);
    private static final DateTimeFormatter FILE_TIMESTAMP_FORMAT = DateTimeFormatter.ofPattern("yyyyMMdd_HHmmss");
    private static final long MAX_RESTORE_BYTES = 50L * 1024L * 1024L;
    private static final int MAX_RESTORE_STATEMENTS = 250_000;
    private static final int STATEMENT_TIMEOUT_SECONDS = 180;
    private static final int STATEMENT_TIMEOUT_MS = STATEMENT_TIMEOUT_SECONDS * 1000;

    private final DataSource dataSource;
    private final Semaphore backupLock = new Semaphore(1);

    public record BackupResult(byte[] content, String filename, String method) {
    }

    public record RestoreResult(String message, String method, int statementsExecuted, LocalDateTime restoredAt) {
    }

    public DatabaseBackupService(DataSource dataSource) {
        this.dataSource = dataSource;
    }

    public BackupResult generateSqlBackup() {
        if (!backupLock.tryAcquire()) {
            throw new IllegalStateException(
                    "Ya hay una operación de respaldo o restauración en progreso. Intenta nuevamente en unos segundos."
            );
        }

        try {
            String timestamp = LocalDateTime.now().format(FILE_TIMESTAMP_FORMAT);
            String filename = "apugen_backup_" + timestamp + ".sql";

            byte[] jdbcBytes = generateJdbcSqlBackup();
            log.info("Respaldo SQL generado mediante respaldo JDBC ({} bytes).", jdbcBytes.length);
            return new BackupResult(jdbcBytes, filename, "jdbc-sql");
        } finally {
            backupLock.release();
        }
    }

    public RestoreResult restoreSqlBackup(byte[] sqlBytes, String originalFilename) {
        if (sqlBytes == null || sqlBytes.length == 0) {
            throw new RuntimeException("El archivo de respaldo está vacío.");
        }
        if (sqlBytes.length > MAX_RESTORE_BYTES) {
            throw new RuntimeException("El archivo de respaldo excede el tamaño máximo permitido (50 MB).");
        }
        if (originalFilename != null && !originalFilename.isBlank()
                && !originalFilename.toLowerCase(Locale.ROOT).endsWith(".sql")) {
            throw new RuntimeException("Solo se permiten archivos de respaldo con extensión .sql.");
        }
        for (byte b : sqlBytes) {
            if (b == 0) {
                throw new RuntimeException("El archivo no es un respaldo SQL en texto plano válido.");
            }
        }

        String sqlText = new String(sqlBytes, StandardCharsets.UTF_8);
        if (sqlText.startsWith("\uFEFF")) {
            sqlText = sqlText.substring(1);
        }
        if (sqlText.isBlank()) {
            throw new RuntimeException("El archivo SQL no contiene sentencias para restaurar.");
        }

        if (!backupLock.tryAcquire()) {
            throw new IllegalStateException(
                    "Ya hay una operación de respaldo o restauración en progreso. Intenta nuevamente en unos segundos."
            );
        }

        try {
            RestoreResult jdbcResult = restoreWithJdbcStrict(sqlText);
            log.warn("Base de datos restaurada correctamente mediante JDBC estricto ({} sentencias, archivo: '{}').",
                    jdbcResult.statementsExecuted(), originalFilename);
            return jdbcResult;
        } finally {
            backupLock.release();
        }
    }

    private RestoreResult restoreWithJdbcStrict(String sqlText) {
        int executed = 0;
        try (Connection connection = dataSource.getConnection()) {
            // 1. Cargar metadatos reales del esquema public y validar TODAS las sentencias antes de modificar datos
            StrictBackupSqlValidator.SchemaMetadata schemaMetadata = loadPublicSchemaMetadata(connection);
            List<String> executableStatements =
                    StrictBackupSqlValidator.parseAndValidate(sqlText, schemaMetadata, MAX_RESTORE_STATEMENTS);

            boolean originalAutoCommit = connection.getAutoCommit();
            boolean committed = false;
            try {
                connection.setAutoCommit(false);

                // Limitar tiempo máximo de ejecución por sentencia dentro de la transacción
                try (Statement timeoutStmt = connection.createStatement()) {
                    timeoutStmt.execute("SET LOCAL statement_timeout = " + STATEMENT_TIMEOUT_MS);
                }

                // 2. Ejecutar sentencias validadas dentro de una única transacción atómica
                for (String sql : executableStatements) {
                    try (Statement stmt = connection.createStatement()) {
                        stmt.setQueryTimeout(STATEMENT_TIMEOUT_SECONDS);
                        stmt.execute(sql);
                        executed++;
                    }
                }

                // 3. Verificación pre-commit: asegurar al menos un administrador activo
                verifyActiveAdminExists(connection);

                connection.commit();
                committed = true;
            } catch (SQLException ex) {
                rollbackQuietly(connection);
                log.error("Error SQL durante restauración JDBC en la sentencia #{}: {}", executed + 1, ex.getMessage());
                throw new RuntimeException(
                        "Error al restaurar la base de datos (se revirtieron todos los cambios): " + ex.getMessage(),
                        ex
                );
            } catch (RuntimeException ex) {
                rollbackQuietly(connection);
                log.warn("Restauración JDBC cancelada y revertida: {}", ex.getMessage());
                throw ex;
            } finally {
                if (!committed) {
                    rollbackQuietly(connection);
                }
                try {
                    connection.setAutoCommit(true);
                    try (Statement resetStmt = connection.createStatement()) {
                        resetStmt.execute("RESET ALL");
                    }
                } catch (SQLException ignored) {
                }
                try {
                    connection.setAutoCommit(originalAutoCommit);
                } catch (SQLException ignored) {
                }
            }
        } catch (SQLException ex) {
            throw new RuntimeException("Error de conexión al restaurar la base de datos: " + ex.getMessage(), ex);
        }

        return new RestoreResult(
                "Base de datos restaurada correctamente.",
                "jdbc-sql",
                executed,
                LocalDateTime.now()
        );
    }

    private void rollbackQuietly(Connection connection) {
        try {
            if (!connection.getAutoCommit()) {
                connection.rollback();
            }
        } catch (SQLException rollbackEx) {
            log.error("Error al revertir la transacción de restauración: {}", rollbackEx.getMessage());
        }
    }

    private void verifyActiveAdminExists(Connection connection) throws SQLException {
        String query = "SELECT COUNT(*) FROM \"public\".\"users\" WHERE UPPER(role) = 'ADMIN' AND active = TRUE";
        try (PreparedStatement ps = connection.prepareStatement(query);
             ResultSet rs = ps.executeQuery()) {
            long activeAdmins = rs.next() ? rs.getLong(1) : 0L;
            if (activeAdmins <= 0L) {
                throw new RuntimeException(
                        "Restauración cancelada: el respaldo debe contener al menos un usuario administrador (ADMIN) activo."
                );
            }
        }
    }

    private StrictBackupSqlValidator.SchemaMetadata loadPublicSchemaMetadata(Connection connection) throws SQLException {
        Map<String, Set<String>> tableColumns = new LinkedHashMap<>();

        String tablesQuery = """
                SELECT table_name
                FROM information_schema.tables
                WHERE table_schema = 'public'
                  AND table_type = 'BASE TABLE'
                ORDER BY table_name
                """;
        try (PreparedStatement ps = connection.prepareStatement(tablesQuery);
             ResultSet rs = ps.executeQuery()) {
            while (rs.next()) {
                tableColumns.put(rs.getString(1), new LinkedHashSet<>());
            }
        }

        String columnsQuery = """
                SELECT table_name, column_name
                FROM information_schema.columns
                WHERE table_schema = 'public'
                ORDER BY table_name, ordinal_position
                """;
        try (PreparedStatement ps = connection.prepareStatement(columnsQuery);
             ResultSet rs = ps.executeQuery()) {
            while (rs.next()) {
                Set<String> cols = tableColumns.get(rs.getString("table_name"));
                if (cols != null) {
                    cols.add(rs.getString("column_name"));
                }
            }
        }

        Set<String> sequences = new LinkedHashSet<>();
        String seqQuery = """
                SELECT sequence_name
                FROM information_schema.sequences
                WHERE sequence_schema = 'public'
                ORDER BY sequence_name
                """;
        try (PreparedStatement ps = connection.prepareStatement(seqQuery);
             ResultSet rs = ps.executeQuery()) {
            while (rs.next()) {
                sequences.add(rs.getString(1));
            }
        }

        return new StrictBackupSqlValidator.SchemaMetadata(tableColumns, sequences);
    }

    private byte[] generateJdbcSqlBackup() {
        StringBuilder sql = new StringBuilder(65536);

        try (Connection connection = dataSource.getConnection()) {
            boolean originalAutoCommit = connection.getAutoCommit();
            boolean originalReadOnly = connection.isReadOnly();
            int originalIsolation = connection.getTransactionIsolation();

            try {
                connection.setAutoCommit(false);
                connection.setReadOnly(true);
                connection.setTransactionIsolation(Connection.TRANSACTION_REPEATABLE_READ);

                String dbName = connection.getCatalog();
                List<String> tables = getPublicTablesOrderedByDependencies(connection);

                sql.append("-- =====================================================================\n");
                sql.append("-- Respaldo SQL de Base de Datos - APU Gen\n");
                sql.append("-- Fecha de generación: ").append(LocalDateTime.now()).append("\n");
                sql.append("-- Base de datos: ").append(dbName != null ? dbName : "postgresql").append("\n");
                sql.append("-- Método: Respaldo consistente JDBC (REPEATABLE READ)\n");
                sql.append("-- Nota: Restaure sobre una instancia con el esquema creado por APU Gen.\n");
                sql.append("-- =====================================================================\n\n");

                sql.append("SET standard_conforming_strings = on;\n");
                sql.append("SET client_encoding = 'UTF8';\n\n");
                sql.append("BEGIN;\n\n");

                // 1. Limpiar tablas en orden inverso de dependencias (hijos antes que padres)
                if (!tables.isEmpty()) {
                    sql.append("-- Limpieza previa de datos (orden seguro respecto a llaves foráneas)\n");
                    List<String> reversed = new ArrayList<>(tables);
                    Collections.reverse(reversed);
                    for (String table : reversed) {
                        sql.append("DELETE FROM \"public\".").append(quoteIdentifier(table)).append(";\n");
                    }
                    sql.append("\n");
                }

                // 2. Insertar filas en orden topológico (padres antes que hijos)
                for (String table : tables) {
                    dumpTableData(connection, table, sql);
                }

                // 3. Sincronizar secuencias del esquema public si existen
                dumpSequences(connection, sql);

                sql.append("COMMIT;\n");
            } finally {
                try {
                    connection.rollback();
                } catch (SQLException ignored) {
                }
                try {
                    connection.setReadOnly(originalReadOnly);
                } catch (SQLException ignored) {
                }
                try {
                    connection.setTransactionIsolation(originalIsolation);
                } catch (SQLException ignored) {
                }
                try {
                    connection.setAutoCommit(originalAutoCommit);
                } catch (SQLException ignored) {
                }
            }
        } catch (SQLException ex) {
            throw new RuntimeException("Error al generar el respaldo SQL de la base de datos: " + ex.getMessage(), ex);
        }

        return sql.toString().getBytes(StandardCharsets.UTF_8);
    }

    private List<String> getPublicTablesOrderedByDependencies(Connection connection) throws SQLException {
        Set<String> tables = new TreeSet<>();
        String tablesQuery = """
                SELECT table_name
                FROM information_schema.tables
                WHERE table_schema = 'public'
                  AND table_type = 'BASE TABLE'
                ORDER BY table_name
                """;
        try (PreparedStatement ps = connection.prepareStatement(tablesQuery);
             ResultSet rs = ps.executeQuery()) {
            while (rs.next()) {
                tables.add(rs.getString(1));
            }
        }

        // Mapa padre -> hijos que dependen de él
        Map<String, Set<String>> dependents = new LinkedHashMap<>();
        Map<String, Integer> inDegree = new HashMap<>();
        for (String table : tables) {
            dependents.put(table, new TreeSet<>());
            inDegree.put(table, 0);
        }

        String fkQuery = """
                SELECT DISTINCT
                    tc.table_name AS child_table,
                    ccu.table_name AS parent_table
                FROM information_schema.table_constraints tc
                JOIN information_schema.constraint_column_usage ccu
                  ON tc.constraint_name = ccu.constraint_name
                 AND tc.table_schema = ccu.table_schema
                WHERE tc.constraint_type = 'FOREIGN KEY'
                  AND tc.table_schema = 'public'
                  AND ccu.table_schema = 'public'
                """;
        try (PreparedStatement ps = connection.prepareStatement(fkQuery);
             ResultSet rs = ps.executeQuery()) {
            while (rs.next()) {
                String child = rs.getString("child_table");
                String parent = rs.getString("parent_table");
                if (tables.contains(child) && tables.contains(parent) && !child.equals(parent)) {
                    if (dependents.get(parent).add(child)) {
                        inDegree.put(child, inDegree.get(child) + 1);
                    }
                }
            }
        }

        // Orden topológico (algoritmo de Kahn) con desempate alfabético
        Deque<String> queue = new ArrayDeque<>();
        for (String table : tables) {
            if (inDegree.get(table) == 0) {
                queue.add(table);
            }
        }

        List<String> ordered = new ArrayList<>(tables.size());
        while (!queue.isEmpty()) {
            String current = queue.poll();
            ordered.add(current);

            for (String child : dependents.getOrDefault(current, Set.of())) {
                int nextDegree = inDegree.get(child) - 1;
                inDegree.put(child, nextDegree);
                if (nextDegree == 0) {
                    queue.add(child);
                }
            }
        }

        // Si hubiera alguna dependencia cíclica, agregar las tablas restantes
        if (ordered.size() < tables.size()) {
            Set<String> alreadyAdded = new HashSet<>(ordered);
            for (String table : tables) {
                if (!alreadyAdded.contains(table)) {
                    ordered.add(table);
                }
            }
        }

        return ordered;
    }

    private void dumpTableData(Connection connection, String tableName, StringBuilder sql) throws SQLException {
        List<String> columns = new ArrayList<>();
        String colQuery = """
                SELECT column_name
                FROM information_schema.columns
                WHERE table_schema = 'public'
                  AND table_name = ?
                ORDER BY ordinal_position
                """;
        try (PreparedStatement ps = connection.prepareStatement(colQuery)) {
            ps.setString(1, tableName);
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) {
                    columns.add(rs.getString(1));
                }
            }
        }

        if (columns.isEmpty()) {
            return;
        }

        StringBuilder colList = new StringBuilder();
        for (int i = 0; i < columns.size(); i++) {
            if (i > 0) colList.append(", ");
            colList.append(quoteIdentifier(columns.get(i)));
        }

        String selectSql = "SELECT " + colList + " FROM \"public\"." + quoteIdentifier(tableName);
        int rowCount = 0;

        sql.append("-- Tabla: ").append(tableName).append("\n");
        try (Statement stmt = connection.createStatement();
             ResultSet rs = stmt.executeQuery(selectSql)) {
            ResultSetMetaData meta = rs.getMetaData();
            int columnCount = meta.getColumnCount();

            while (rs.next()) {
                sql.append("INSERT INTO \"public\".").append(quoteIdentifier(tableName))
                        .append(" (").append(colList).append(") VALUES (");
                for (int i = 1; i <= columnCount; i++) {
                    if (i > 1) sql.append(", ");
                    sql.append(formatSqlLiteral(rs.getObject(i)));
                }
                sql.append(");\n");
                rowCount++;
            }
        }

        if (rowCount == 0) {
            sql.append("-- (sin registros)\n");
        }
        sql.append("\n");
    }

    private void dumpSequences(Connection connection, StringBuilder sql) throws SQLException {
        List<String> sequences = new ArrayList<>();
        String seqQuery = """
                SELECT sequence_name
                FROM information_schema.sequences
                WHERE sequence_schema = 'public'
                ORDER BY sequence_name
                """;
        try (PreparedStatement ps = connection.prepareStatement(seqQuery);
             ResultSet rs = ps.executeQuery()) {
            while (rs.next()) {
                sequences.add(rs.getString(1));
            }
        }

        if (sequences.isEmpty()) {
            return;
        }

        sql.append("-- Sincronización de secuencias\n");
        for (String seq : sequences) {
            String valueQuery = "SELECT last_value, is_called FROM \"public\"." + quoteIdentifier(seq);
            try (Statement stmt = connection.createStatement();
                 ResultSet rs = stmt.executeQuery(valueQuery)) {
                if (rs.next()) {
                    long lastValue = rs.getLong("last_value");
                    boolean isCalled = rs.getBoolean("is_called");
                    sql.append("SELECT setval(")
                            .append(quoteSqlString("\"public\"." + quoteIdentifier(seq)))
                            .append(", ")
                            .append(lastValue)
                            .append(", ")
                            .append(isCalled ? "true" : "false")
                            .append(");\n");
                }
            }
        }
        sql.append("\n");
    }

    private String formatSqlLiteral(Object value) throws SQLException {
        if (value == null) {
            return "NULL";
        }
        if (value instanceof Boolean b) {
            return b ? "TRUE" : "FALSE";
        }
        if (value instanceof Number n) {
            String num = n.toString();
            if ("NaN".equals(num) || "Infinity".equals(num) || "-Infinity".equals(num)) {
                return quoteSqlString(num);
            }
            return num;
        }
        if (value instanceof byte[] bytes) {
            StringBuilder hex = new StringBuilder(bytes.length * 2 + 12);
            hex.append("'\\x");
            for (byte b : bytes) {
                hex.append(String.format("%02x", b));
            }
            hex.append("'::bytea");
            return hex.toString();
        }
        if (value instanceof Array sqlArray) {
            return quoteSqlString(sqlArray.toString());
        }
        return quoteSqlString(value.toString());
    }

    private String quoteSqlString(String text) {
        boolean needsEscapeSyntax = text.indexOf('\n') >= 0
                || text.indexOf('\r') >= 0
                || text.indexOf('\\') >= 0;

        if (!needsEscapeSyntax) {
            return "'" + text.replace("'", "''") + "'";
        }

        String escaped = text
                .replace("\\", "\\\\")
                .replace("'", "''")
                .replace("\r", "\\r")
                .replace("\n", "\\n");
        return "E'" + escaped + "'";
    }

    private String quoteIdentifier(String identifier) {
        return "\"" + identifier.replace("\"", "\"\"") + "\"";
    }
}
