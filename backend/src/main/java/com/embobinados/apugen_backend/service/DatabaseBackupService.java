package com.embobinados.apugen_backend.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import javax.sql.DataSource;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URI;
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
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;

@Service
public class DatabaseBackupService {

    private static final Logger log = LoggerFactory.getLogger(DatabaseBackupService.class);
    private static final DateTimeFormatter FILE_TIMESTAMP_FORMAT = DateTimeFormatter.ofPattern("yyyyMMdd_HHmmss");
    private static final long PG_DUMP_TIMEOUT_SECONDS = 120L;
    private static final long PSQL_RESTORE_TIMEOUT_SECONDS = 180L;
    private static final long MAX_RESTORE_BYTES = 50L * 1024L * 1024L;
    private static final Pattern TRANSACTION_CONTROL_PATTERN = Pattern.compile(
            "^(?:BEGIN|START\\s+TRANSACTION|COMMIT|END)(?:\\s+(?:WORK|TRANSACTION))?$",
            Pattern.CASE_INSENSITIVE
    );
    private static final Pattern COPY_FROM_STDIN_PATTERN = Pattern.compile(
            "(?im)^\\s*COPY\\s+.+?\\s+FROM\\s+stdin\\b"
    );

    private final DataSource dataSource;
    private final String datasourceUrl;
    private final String datasourceUsername;
    private final String datasourcePassword;
    private final String pgDumpPath;
    private final String psqlPath;
    private final Semaphore backupLock = new Semaphore(1);

    public record BackupResult(byte[] content, String filename, String method) {
    }

    public record RestoreResult(String message, String method, int statementsExecuted, LocalDateTime restoredAt) {
    }

    public DatabaseBackupService(
            DataSource dataSource,
            @Value("${spring.datasource.url}") String datasourceUrl,
            @Value("${spring.datasource.username}") String datasourceUsername,
            @Value("${spring.datasource.password:}") String datasourcePassword,
            @Value("${app.backup.pg-dump-path:pg_dump}") String pgDumpPath,
            @Value("${app.backup.psql-path:psql}") String psqlPath
    ) {
        this.dataSource = dataSource;
        this.datasourceUrl = datasourceUrl;
        this.datasourceUsername = datasourceUsername;
        this.datasourcePassword = datasourcePassword;
        this.pgDumpPath = pgDumpPath;
        this.psqlPath = psqlPath;
    }

    public BackupResult generateSqlBackup() {
        if (!backupLock.tryAcquire()) {
            throw new IllegalStateException("Ya hay una operación de respaldo o restauración en progreso. Intenta nuevamente en unos segundos.");
        }

        try {
            String timestamp = LocalDateTime.now().format(FILE_TIMESTAMP_FORMAT);
            String filename = "apugen_backup_" + timestamp + ".sql";

            byte[] pgDumpBytes = tryPgDump();
            if (pgDumpBytes != null && pgDumpBytes.length > 0) {
                log.info("Respaldo SQL generado mediante pg_dump ({} bytes).", pgDumpBytes.length);
                return new BackupResult(pgDumpBytes, filename, "pg_dump");
            }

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
            throw new IllegalStateException("Ya hay una operación de respaldo o restauración en progreso. Intenta nuevamente en unos segundos.");
        }

        try {
            RestoreResult psqlResult = tryPsqlRestore(sqlText);
            if (psqlResult != null) {
                log.warn("Base de datos restaurada correctamente mediante psql (archivo: '{}').", originalFilename);
                return psqlResult;
            }

            RestoreResult jdbcResult = restoreWithJdbc(sqlText);
            log.warn("Base de datos restaurada correctamente mediante JDBC ({} sentencias, archivo: '{}').",
                    jdbcResult.statementsExecuted(), originalFilename);
            return jdbcResult;
        } finally {
            backupLock.release();
        }
    }

    private RestoreResult tryPsqlRestore(String sqlText) {
        JdbcTarget target = parsePostgresJdbcUrl(datasourceUrl);
        if (target == null) {
            log.warn("No se pudo interpretar la URL JDBC para psql. Se usará restauración SQL por JDBC.");
            return null;
        }

        List<String> command = new ArrayList<>();
        command.add(psqlPath);
        command.add("--host=" + target.host());
        command.add("--port=" + target.port());
        command.add("--username=" + datasourceUsername);
        command.add("--dbname=" + target.database());
        command.add("--set=ON_ERROR_STOP=1");
        command.add("--no-psqlrc");
        command.add("--quiet");
        if (!hasExplicitTransactionBlocks(sqlText)) {
            command.add("--single-transaction");
        }

        ProcessBuilder pb = new ProcessBuilder(command);
        Map<String, String> env = pb.environment();
        if (datasourcePassword != null && !datasourcePassword.isEmpty()) {
            env.put("PGPASSWORD", datasourcePassword);
        }
        if (target.sslMode() != null && !target.sslMode().isBlank()) {
            env.put("PGSSLMODE", target.sslMode());
        }

        Process process = null;
        try {
            process = pb.start();
        } catch (IOException ex) {
            log.info("psql no disponible en el servidor ({}). Se usará restauración SQL por JDBC.", ex.getMessage());
            return null;
        }

        try {
            byte[] normalizedBytes = sqlText.getBytes(StandardCharsets.UTF_8);
            ByteArrayOutputStream stdoutBuffer = new ByteArrayOutputStream();
            ByteArrayOutputStream stderrBuffer = new ByteArrayOutputStream();

            OutputStream stdinStream = process.getOutputStream();
            InputStream stdoutStream = process.getInputStream();
            InputStream stderrStream = process.getErrorStream();

            Thread stdinWriter = new Thread(() -> {
                try (OutputStream out = stdinStream) {
                    out.write(normalizedBytes);
                    out.flush();
                } catch (IOException ignored) {
                }
            }, "psql-stdin");
            Thread stdoutReader = new Thread(() -> copyQuietly(stdoutStream, stdoutBuffer), "psql-stdout");
            Thread stderrReader = new Thread(() -> copyQuietly(stderrStream, stderrBuffer), "psql-stderr");

            stdinWriter.start();
            stdoutReader.start();
            stderrReader.start();

            boolean finished = process.waitFor(PSQL_RESTORE_TIMEOUT_SECONDS, TimeUnit.SECONDS);
            if (!finished) {
                process.destroyForcibly();
                throw new RuntimeException(
                        "La restauración excedió el tiempo máximo de espera (" + PSQL_RESTORE_TIMEOUT_SECONDS + "s)."
                );
            }

            stdinWriter.join(5000);
            stdoutReader.join(5000);
            stderrReader.join(5000);

            int exitCode = process.exitValue();
            if (exitCode != 0) {
                String stderr = stderrBuffer.toString(StandardCharsets.UTF_8).trim();
                if (stderr.length() > 600) {
                    stderr = stderr.substring(0, 600) + "...";
                }
                log.error("psql falló con código {} durante la restauración: {}", exitCode, stderr);
                throw new RuntimeException(
                        "Error al restaurar la base de datos (no se aplicaron cambios): "
                                + (stderr.isEmpty() ? "código de salida " + exitCode : stderr)
                );
            }

            int statementCount = containsCopyFromStdin(sqlText) ? 0 : countExecutableStatements(sqlText);
            return new RestoreResult(
                    "Base de datos restaurada correctamente.",
                    "psql",
                    statementCount,
                    LocalDateTime.now()
            );
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            process.destroyForcibly();
            throw new RuntimeException("La restauración de la base de datos fue interrumpida.", ex);
        }
    }

    private RestoreResult restoreWithJdbc(String sqlText) {
        if (containsCopyFromStdin(sqlText)) {
            throw new RuntimeException(
                    "Este respaldo utiliza sentencias 'COPY ... FROM stdin', las cuales requieren la herramienta 'psql' en el servidor. "
                            + "Utiliza un respaldo generado desde el botón de descarga del sistema o con 'pg_dump --inserts'."
            );
        }

        List<String> rawStatements = splitPostgreSqlStatements(sqlText);
        List<String> executableStatements = new ArrayList<>(rawStatements.size());
        for (String stmt : rawStatements) {
            String normalized = stripLeadingCommentsAndWhitespace(stmt).trim();
            if (normalized.isEmpty()) {
                continue;
            }
            if (isTransactionControlStatement(normalized)) {
                continue;
            }
            executableStatements.add(normalized);
        }

        if (executableStatements.isEmpty()) {
            throw new RuntimeException("El archivo SQL no contiene sentencias ejecutables para restaurar.");
        }

        int executed = 0;
        try (Connection connection = dataSource.getConnection()) {
            boolean originalAutoCommit = connection.getAutoCommit();
            try {
                connection.setAutoCommit(false);

                for (String sql : executableStatements) {
                    try (Statement stmt = connection.createStatement()) {
                        stmt.execute(sql);
                        executed++;
                    }
                }

                connection.commit();
            } catch (SQLException ex) {
                try {
                    connection.rollback();
                } catch (SQLException rollbackEx) {
                    log.error("Error al revertir la transacción de restauración: {}", rollbackEx.getMessage());
                }
                log.error("Error SQL durante restauración JDBC en la sentencia #{}: {}", executed + 1, ex.getMessage());
                throw new RuntimeException(
                        "Error al restaurar la base de datos (se revirtieron todos los cambios): " + ex.getMessage(),
                        ex
                );
            } finally {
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

    private boolean hasExplicitTransactionBlocks(String sqlText) {
        List<String> statements = splitPostgreSqlStatements(sqlText);
        for (String stmt : statements) {
            String normalized = stripLeadingCommentsAndWhitespace(stmt).trim();
            if (!normalized.isEmpty() && isTransactionControlStatement(normalized)) {
                return true;
            }
        }
        return false;
    }

    private int countExecutableStatements(String sqlText) {
        int count = 0;
        for (String stmt : splitPostgreSqlStatements(sqlText)) {
            String normalized = stripLeadingCommentsAndWhitespace(stmt).trim();
            if (!normalized.isEmpty() && !isTransactionControlStatement(normalized)) {
                count++;
            }
        }
        return count;
    }

    private boolean containsCopyFromStdin(String sqlText) {
        return COPY_FROM_STDIN_PATTERN.matcher(sqlText).find();
    }

    private boolean isTransactionControlStatement(String statement) {
        String cleaned = stripTrailingCommentsAndWhitespace(statement).trim();
        return TRANSACTION_CONTROL_PATTERN.matcher(cleaned).matches();
    }

    private List<String> splitPostgreSqlStatements(String sql) {
        List<String> statements = new ArrayList<>();
        StringBuilder current = new StringBuilder();

        int len = sql.length();
        int i = 0;
        boolean inSingleQuote = false;
        boolean inEscapeString = false;
        boolean inDoubleQuote = false;
        boolean inLineComment = false;
        int blockCommentDepth = 0;
        String dollarQuoteTag = null;
        boolean atLineStart = true;

        while (i < len) {
            char c = sql.charAt(i);
            char next = (i + 1 < len) ? sql.charAt(i + 1) : '\0';

            if (inLineComment) {
                current.append(c);
                if (c == '\n') {
                    inLineComment = false;
                    atLineStart = true;
                }
                i++;
                continue;
            }

            if (blockCommentDepth > 0) {
                if (c == '/' && next == '*') {
                    blockCommentDepth++;
                    current.append("/*");
                    i += 2;
                    continue;
                }
                if (c == '*' && next == '/') {
                    blockCommentDepth--;
                    current.append("*/");
                    i += 2;
                    continue;
                }
                current.append(c);
                if (c == '\n') {
                    atLineStart = true;
                }
                i++;
                continue;
            }

            if (dollarQuoteTag != null) {
                if (c == '$' && sql.startsWith(dollarQuoteTag, i)) {
                    current.append(dollarQuoteTag);
                    i += dollarQuoteTag.length();
                    dollarQuoteTag = null;
                    atLineStart = false;
                    continue;
                }
                current.append(c);
                i++;
                continue;
            }

            if (inSingleQuote) {
                current.append(c);
                if (inEscapeString && c == '\\' && i + 1 < len) {
                    current.append(next);
                    i += 2;
                    continue;
                }
                if (c == '\'') {
                    if (next == '\'') {
                        current.append(next);
                        i += 2;
                        continue;
                    }
                    inSingleQuote = false;
                    inEscapeString = false;
                }
                i++;
                continue;
            }

            if (inDoubleQuote) {
                current.append(c);
                if (c == '"') {
                    if (next == '"') {
                        current.append(next);
                        i += 2;
                        continue;
                    }
                    inDoubleQuote = false;
                }
                i++;
                continue;
            }

            // Ignorar metacomandos de psql (como connect/restrict) al inicio de línea
            if (atLineStart && c == '\\' && stripLeadingCommentsAndWhitespace(current.toString()).isBlank()) {
                while (i < len && sql.charAt(i) != '\n') {
                    i++;
                }
                if (i < len && sql.charAt(i) == '\n') {
                    i++;
                }
                atLineStart = true;
                continue;
            }

            if (c == '-' && next == '-') {
                inLineComment = true;
                current.append("--");
                atLineStart = false;
                i += 2;
                continue;
            }

            if (c == '/' && next == '*') {
                blockCommentDepth = 1;
                current.append("/*");
                atLineStart = false;
                i += 2;
                continue;
            }

            if ((c == 'E' || c == 'e') && next == '\''
                    && (i == 0 || !isSqlIdentifierChar(sql.charAt(i - 1)))) {
                inSingleQuote = true;
                inEscapeString = true;
                current.append(c).append('\'');
                atLineStart = false;
                i += 2;
                continue;
            }

            if (c == '\'') {
                inSingleQuote = true;
                inEscapeString = false;
                current.append(c);
                atLineStart = false;
                i++;
                continue;
            }

            if (c == '"') {
                inDoubleQuote = true;
                current.append(c);
                atLineStart = false;
                i++;
                continue;
            }

            if (c == '$' && (i == 0 || !isSqlIdentifierChar(sql.charAt(i - 1)))) {
                String tag = extractDollarQuoteTag(sql, i);
                if (tag != null) {
                    dollarQuoteTag = tag;
                    current.append(tag);
                    atLineStart = false;
                    i += tag.length();
                    continue;
                }
            }

            if (c == ';') {
                String stmt = current.toString().trim();
                if (!stmt.isEmpty()) {
                    statements.add(stmt);
                }
                current.setLength(0);
                atLineStart = false;
                i++;
                continue;
            }

            current.append(c);
            if (c == '\n') {
                atLineStart = true;
            } else if (!Character.isWhitespace(c)) {
                atLineStart = false;
            }
            i++;
        }

        String trailing = current.toString().trim();
        if (!trailing.isEmpty()) {
            statements.add(trailing);
        }

        return statements;
    }

    private String extractDollarQuoteTag(String sql, int startIndex) {
        int len = sql.length();
        int j = startIndex + 1;
        if (j < len && sql.charAt(j) == '$') {
            return "$$";
        }
        if (j < len && (Character.isLetter(sql.charAt(j)) || sql.charAt(j) == '_')) {
            j++;
            while (j < len && isSqlIdentifierChar(sql.charAt(j))) {
                j++;
            }
            if (j < len && sql.charAt(j) == '$') {
                return sql.substring(startIndex, j + 1);
            }
        }
        return null;
    }

    private boolean isSqlIdentifierChar(char c) {
        return Character.isLetterOrDigit(c) || c == '_';
    }

    private String stripLeadingCommentsAndWhitespace(String sql) {
        int len = sql.length();
        int i = 0;
        while (i < len) {
            while (i < len && Character.isWhitespace(sql.charAt(i))) {
                i++;
            }
            if (i + 1 < len && sql.charAt(i) == '-' && sql.charAt(i + 1) == '-') {
                i += 2;
                while (i < len && sql.charAt(i) != '\n') {
                    i++;
                }
                continue;
            }
            if (i + 1 < len && sql.charAt(i) == '/' && sql.charAt(i + 1) == '*') {
                int depth = 1;
                i += 2;
                while (i < len && depth > 0) {
                    if (i + 1 < len && sql.charAt(i) == '/' && sql.charAt(i + 1) == '*') {
                        depth++;
                        i += 2;
                    } else if (i + 1 < len && sql.charAt(i) == '*' && sql.charAt(i + 1) == '/') {
                        depth--;
                        i += 2;
                    } else {
                        i++;
                    }
                }
                continue;
            }
            break;
        }
        return sql.substring(i);
    }

    private String stripTrailingCommentsAndWhitespace(String sql) {
        String trimmed = sql.trim();
        while (trimmed.endsWith("*/")) {
            int openIdx = trimmed.lastIndexOf("/*");
            if (openIdx < 0) {
                break;
            }
            trimmed = trimmed.substring(0, openIdx).trim();
        }
        return trimmed;
    }

    private byte[] tryPgDump() {
        JdbcTarget target = parsePostgresJdbcUrl(datasourceUrl);
        if (target == null) {
            log.warn("No se pudo interpretar la URL JDBC para pg_dump. Se usará respaldo SQL por JDBC.");
            return null;
        }

        List<String> command = new ArrayList<>();
        command.add(pgDumpPath);
        command.add("--host=" + target.host());
        command.add("--port=" + target.port());
        command.add("--username=" + datasourceUsername);
        command.add("--dbname=" + target.database());
        command.add("--format=plain");
        command.add("--encoding=UTF8");
        command.add("--no-owner");
        command.add("--no-privileges");
        command.add("--clean");
        command.add("--if-exists");
        command.add("--inserts");

        ProcessBuilder pb = new ProcessBuilder(command);
        Map<String, String> env = pb.environment();
        if (datasourcePassword != null && !datasourcePassword.isEmpty()) {
            env.put("PGPASSWORD", datasourcePassword);
        }
        if (target.sslMode() != null && !target.sslMode().isBlank()) {
            env.put("PGSSLMODE", target.sslMode());
        }

        Process process = null;
        try {
            process = pb.start();

            ByteArrayOutputStream stdoutBuffer = new ByteArrayOutputStream();
            ByteArrayOutputStream stderrBuffer = new ByteArrayOutputStream();

            InputStream stdoutStream = process.getInputStream();
            InputStream stderrStream = process.getErrorStream();

            Thread stdoutReader = new Thread(() -> copyQuietly(stdoutStream, stdoutBuffer), "pg-dump-stdout");
            Thread stderrReader = new Thread(() -> copyQuietly(stderrStream, stderrBuffer), "pg-dump-stderr");
            stdoutReader.start();
            stderrReader.start();

            boolean finished = process.waitFor(PG_DUMP_TIMEOUT_SECONDS, TimeUnit.SECONDS);
            if (!finished) {
                process.destroyForcibly();
                log.warn("pg_dump excedió el tiempo máximo de {}s. Se usará respaldo SQL por JDBC.", PG_DUMP_TIMEOUT_SECONDS);
                return null;
            }

            stdoutReader.join(5000);
            stderrReader.join(5000);

            int exitCode = process.exitValue();
            if (exitCode != 0) {
                String stderr = stderrBuffer.toString(StandardCharsets.UTF_8).trim();
                log.warn("pg_dump terminó con código {} ({}). Se usará respaldo SQL por JDBC.", exitCode, stderr);
                return null;
            }

            return stdoutBuffer.toByteArray();
        } catch (IOException ex) {
            log.info("pg_dump no disponible en el servidor ({}). Se usará respaldo SQL por JDBC.", ex.getMessage());
            return null;
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            if (process != null) {
                process.destroyForcibly();
            }
            throw new RuntimeException("La generación del respaldo fue interrumpida.", ex);
        }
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

    private void copyQuietly(InputStream in, ByteArrayOutputStream out) {
        try (InputStream source = in) {
            byte[] buffer = new byte[8192];
            int read;
            while ((read = source.read(buffer)) != -1) {
                out.write(buffer, 0, read);
            }
        } catch (IOException ignored) {
        }
    }

    private record JdbcTarget(String host, String port, String database, String sslMode) {
    }

    private JdbcTarget parsePostgresJdbcUrl(String jdbcUrl) {
        if (jdbcUrl == null || !jdbcUrl.startsWith("jdbc:postgresql://")) {
            return null;
        }
        try {
            URI uri = URI.create(jdbcUrl.substring("jdbc:".length()));
            String host = uri.getHost();
            int port = uri.getPort() > 0 ? uri.getPort() : 5432;
            String path = uri.getPath();
            String database = (path != null && path.startsWith("/")) ? path.substring(1) : path;
            if (host == null || host.isBlank() || database == null || database.isBlank()) {
                return null;
            }

            String sslMode = null;
            String query = uri.getQuery();
            if (query != null) {
                for (String param : query.split("&")) {
                    String[] kv = param.split("=", 2);
                    if (kv.length == 2 && "sslmode".equalsIgnoreCase(kv[0])) {
                        sslMode = kv[1];
                    }
                }
            }
            return new JdbcTarget(host, String.valueOf(port), database, sslMode);
        } catch (Exception ex) {
            return null;
        }
    }
}
