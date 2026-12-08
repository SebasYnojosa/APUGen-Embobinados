package com.embobinados.apugen_backend.service;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * Validador estricto por lista blanca (allowlist) para archivos SQL de respaldo/restauración vía JDBC.
 * Solo permite sentencias seguras de datos sobre el esquema {@code public}:
 * <ul>
 *     <li>Control de transacción ({@code BEGIN}, {@code START TRANSACTION}, {@code COMMIT}, {@code END})</li>
 *     <li>{@code SET standard_conforming_strings = on} y {@code SET client_encoding = 'UTF8'}</li>
 *     <li>{@code DELETE FROM "public"."<tabla>"} (sin cláusulas adicionales)</li>
 *     <li>{@code INSERT INTO "public"."<tabla>" (...) VALUES (...)} con literales puros</li>
 *     <li>{@code SELECT [pg_catalog.]setval('<secuencia>', <entero>[, true|false])}</li>
 * </ul>
 * Rechaza metacomandos de psql, dollar-quoting, DDL, COPY, DO, llamadas a funciones o subconsultas.
 */
public final class StrictBackupSqlValidator {

    private static final Pattern HEX_BYTEA_PATTERN = Pattern.compile("^\\\\x[0-9a-fA-F]*$");
    private static final Pattern INTEGER_LITERAL_PATTERN = Pattern.compile("^[0-9]+$");

    public record SchemaMetadata(
            Map<String, Set<String>> tableColumns,
            Set<String> sequences
    ) {
    }

    private enum TokenType {
        WORD,
        QUOTED_IDENT,
        STRING,
        NUMBER,
        PLUS,
        MINUS,
        DOT,
        COMMA,
        LPAREN,
        RPAREN,
        EQUALS,
        DOUBLE_COLON
    }

    private record Token(TokenType type, String value) {
    }

    private StrictBackupSqlValidator() {
    }

    public static List<String> parseAndValidate(String sqlText, SchemaMetadata schema, int maxStatements) {
        if (sqlText == null || sqlText.isBlank()) {
            throw new RuntimeException("El archivo SQL no contiene sentencias para restaurar.");
        }

        List<String> rawStatements = splitStatementsStrict(sqlText, maxStatements);
        List<String> executableStatements = new ArrayList<>(rawStatements.size());

        int statementIndex = 0;
        for (String rawStatement : rawStatements) {
            List<Token> tokens = tokenize(rawStatement, statementIndex + 1);
            if (tokens.isEmpty()) {
                continue;
            }
            statementIndex++;
            if (statementIndex > maxStatements) {
                throw new RuntimeException(
                        "El archivo SQL excede el número máximo de sentencias permitidas (" + maxStatements + ")."
                );
            }

            boolean executable = validateStatement(tokens, schema, statementIndex);
            if (executable) {
                executableStatements.add(rawStatement.trim());
            }
        }

        if (executableStatements.isEmpty()) {
            throw new RuntimeException("El archivo SQL no contiene sentencias ejecutables válidas para restaurar.");
        }

        return executableStatements;
    }

    private static List<String> splitStatementsStrict(String sql, int maxStatements) {
        List<String> statements = new ArrayList<>();
        StringBuilder current = new StringBuilder();

        int len = sql.length();
        int i = 0;
        boolean inSingleQuote = false;
        boolean inEscapeString = false;
        boolean inDoubleQuote = false;
        boolean inLineComment = false;
        int blockCommentDepth = 0;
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

            // Rechazar metacomandos de psql (\!, \copy, \i, \connect, etc.)
            if (atLineStart && c == '\\') {
                throw new RuntimeException(
                        "Respaldo rechazado: los metacomandos de psql (líneas que inician con '\\') no están permitidos."
                );
            }

            // Rechazar dollar-quoting ($tag$ / $$) fuera de cadenas y comentarios
            if (c == '$') {
                throw new RuntimeException(
                        "Respaldo rechazado: no se permite la sintaxis de dollar-quoting ('$')."
                );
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
                    && (i == 0 || !isIdentifierChar(sql.charAt(i - 1)))) {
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

            if (c == ';') {
                String stmt = current.toString().trim();
                if (!stmt.isEmpty()) {
                    statements.add(stmt);
                    if (statements.size() > maxStatements + 10) {
                        throw new RuntimeException(
                                "El archivo SQL excede el número máximo de sentencias permitidas (" + maxStatements + ")."
                        );
                    }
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

        if (inSingleQuote || inDoubleQuote || blockCommentDepth > 0) {
            throw new RuntimeException(
                    "Respaldo rechazado: el archivo SQL contiene cadenas, identificadores o comentarios sin cerrar."
            );
        }

        String trailing = current.toString().trim();
        if (!trailing.isEmpty()) {
            statements.add(trailing);
        }

        return statements;
    }

    private static List<Token> tokenize(String sql, int stmtIndex) {
        List<Token> tokens = new ArrayList<>();
        int len = sql.length();
        int i = 0;

        while (i < len) {
            char c = sql.charAt(i);
            char next = (i + 1 < len) ? sql.charAt(i + 1) : '\0';

            if (Character.isWhitespace(c)) {
                i++;
                continue;
            }

            // Comentario de línea --
            if (c == '-' && next == '-') {
                i += 2;
                while (i < len && sql.charAt(i) != '\n') {
                    i++;
                }
                continue;
            }

            // Comentario de bloque /* ... */ (anidable)
            if (c == '/' && next == '*') {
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
                if (depth > 0) {
                    throw new RuntimeException("Sentencia #" + stmtIndex + " rechazada: comentario de bloque sin cerrar.");
                }
                continue;
            }

            // Cadena de escape E'...'
            if ((c == 'E' || c == 'e') && next == '\'') {
                StringBuilder value = new StringBuilder();
                i += 2;
                boolean closed = false;
                while (i < len) {
                    char ch = sql.charAt(i);
                    if (ch == '\\') {
                        if (i + 1 >= len) {
                            throw new RuntimeException("Sentencia #" + stmtIndex + " rechazada: secuencia de escape incompleta.");
                        }
                        char escaped = sql.charAt(i + 1);
                        switch (escaped) {
                            case 'n' -> value.append('\n');
                            case 'r' -> value.append('\r');
                            case 't' -> value.append('\t');
                            case 'b' -> value.append('\b');
                            case 'f' -> value.append('\f');
                            case '\\' -> value.append('\\');
                            case '\'' -> value.append('\'');
                            default -> value.append('\\').append(escaped);
                        }
                        i += 2;
                        continue;
                    }
                    if (ch == '\'') {
                        if (i + 1 < len && sql.charAt(i + 1) == '\'') {
                            value.append('\'');
                            i += 2;
                            continue;
                        }
                        closed = true;
                        i++;
                        break;
                    }
                    value.append(ch);
                    i++;
                }
                if (!closed) {
                    throw new RuntimeException("Sentencia #" + stmtIndex + " rechazada: cadena de texto sin cerrar.");
                }
                tokens.add(new Token(TokenType.STRING, value.toString()));
                continue;
            }

            // Cadena estándar '...'
            if (c == '\'') {
                StringBuilder value = new StringBuilder();
                i++;
                boolean closed = false;
                while (i < len) {
                    char ch = sql.charAt(i);
                    if (ch == '\'') {
                        if (i + 1 < len && sql.charAt(i + 1) == '\'') {
                            value.append('\'');
                            i += 2;
                            continue;
                        }
                        closed = true;
                        i++;
                        break;
                    }
                    value.append(ch);
                    i++;
                }
                if (!closed) {
                    throw new RuntimeException("Sentencia #" + stmtIndex + " rechazada: cadena de texto sin cerrar.");
                }
                tokens.add(new Token(TokenType.STRING, value.toString()));
                continue;
            }

            // Identificador entre comillas dobles "..."
            if (c == '"') {
                StringBuilder ident = new StringBuilder();
                i++;
                boolean closed = false;
                while (i < len) {
                    char ch = sql.charAt(i);
                    if (ch == '"') {
                        if (i + 1 < len && sql.charAt(i + 1) == '"') {
                            ident.append('"');
                            i += 2;
                            continue;
                        }
                        closed = true;
                        i++;
                        break;
                    }
                    ident.append(ch);
                    i++;
                }
                if (!closed || ident.isEmpty()) {
                    throw new RuntimeException("Sentencia #" + stmtIndex + " rechazada: identificador SQL inválido.");
                }
                tokens.add(new Token(TokenType.QUOTED_IDENT, ident.toString()));
                continue;
            }

            // Número literal
            if (Character.isDigit(c)) {
                int start = i;
                while (i < len && Character.isDigit(sql.charAt(i))) {
                    i++;
                }
                if (i < len && sql.charAt(i) == '.') {
                    i++;
                    if (i >= len || !Character.isDigit(sql.charAt(i))) {
                        throw new RuntimeException("Sentencia #" + stmtIndex + " rechazada: número decimal mal formado.");
                    }
                    while (i < len && Character.isDigit(sql.charAt(i))) {
                        i++;
                    }
                }
                if (i < len && (sql.charAt(i) == 'e' || sql.charAt(i) == 'E')) {
                    i++;
                    if (i < len && (sql.charAt(i) == '+' || sql.charAt(i) == '-')) {
                        i++;
                    }
                    if (i >= len || !Character.isDigit(sql.charAt(i))) {
                        throw new RuntimeException("Sentencia #" + stmtIndex + " rechazada: notación científica mal formada.");
                    }
                    while (i < len && Character.isDigit(sql.charAt(i))) {
                        i++;
                    }
                }
                tokens.add(new Token(TokenType.NUMBER, sql.substring(start, i)));
                continue;
            }

            // Palabra reservada o identificador sin comillas
            if (Character.isLetter(c) || c == '_') {
                int start = i;
                while (i < len && isIdentifierChar(sql.charAt(i))) {
                    i++;
                }
                tokens.add(new Token(TokenType.WORD, sql.substring(start, i)));
                continue;
            }

            // Operador ::
            if (c == ':' && next == ':') {
                tokens.add(new Token(TokenType.DOUBLE_COLON, "::"));
                i += 2;
                continue;
            }

            switch (c) {
                case '+' -> {
                    tokens.add(new Token(TokenType.PLUS, "+"));
                    i++;
                }
                case '-' -> {
                    tokens.add(new Token(TokenType.MINUS, "-"));
                    i++;
                }
                case '.' -> {
                    tokens.add(new Token(TokenType.DOT, "."));
                    i++;
                }
                case ',' -> {
                    tokens.add(new Token(TokenType.COMMA, ","));
                    i++;
                }
                case '(' -> {
                    tokens.add(new Token(TokenType.LPAREN, "("));
                    i++;
                }
                case ')' -> {
                    tokens.add(new Token(TokenType.RPAREN, ")"));
                    i++;
                }
                case '=' -> {
                    tokens.add(new Token(TokenType.EQUALS, "="));
                    i++;
                }
                default -> throw new RuntimeException(
                        "Sentencia #" + stmtIndex + " rechazada: contiene sintaxis o caracteres no permitidos ('" + c + "')."
                );
            }
        }

        return tokens;
    }

    private static boolean validateStatement(List<Token> tokens, SchemaMetadata schema, int stmtIndex) {
        Token first = tokens.get(0);
        if (first.type() != TokenType.WORD) {
            throw rejectStatement(stmtIndex, "la sentencia debe iniciar con una instrucción SQL permitida.");
        }

        String keyword = first.value().toUpperCase(Locale.ROOT);
        return switch (keyword) {
            case "BEGIN", "COMMIT", "END" -> {
                validateSimpleTransactionControl(tokens, stmtIndex);
                yield false;
            }
            case "START" -> {
                if (tokens.size() != 2 || !isWord(tokens.get(1), "TRANSACTION")) {
                    throw rejectStatement(stmtIndex, "solo se permite 'START TRANSACTION'.");
                }
                yield false;
            }
            case "SET" -> {
                validateSetStatement(tokens, stmtIndex);
                yield true;
            }
            case "DELETE" -> {
                validateDeleteStatement(tokens, schema, stmtIndex);
                yield true;
            }
            case "INSERT" -> {
                validateInsertStatement(tokens, schema, stmtIndex);
                yield true;
            }
            case "SELECT" -> {
                validateSetvalStatement(tokens, schema, stmtIndex);
                yield true;
            }
            default -> throw rejectStatement(
                    stmtIndex,
                    "la instrucción '" + keyword + "' no está permitida en la restauración."
            );
        };
    }

    private static void validateSimpleTransactionControl(List<Token> tokens, int stmtIndex) {
        if (tokens.size() == 1) {
            return;
        }
        if (tokens.size() == 2 && (isWord(tokens.get(1), "WORK") || isWord(tokens.get(1), "TRANSACTION"))) {
            return;
        }
        throw rejectStatement(stmtIndex, "instrucción de control de transacción no permitida.");
    }

    private static void validateSetStatement(List<Token> tokens, int stmtIndex) {
        if (tokens.size() != 4 || tokens.get(1).type() != TokenType.WORD || tokens.get(2).type() != TokenType.EQUALS) {
            throw rejectStatement(stmtIndex, "sentencia SET no permitida.");
        }
        String param = tokens.get(1).value().toLowerCase(Locale.ROOT);
        Token val = tokens.get(3);

        if ("standard_conforming_strings".equals(param)) {
            boolean validOn = (val.type() == TokenType.WORD && "on".equalsIgnoreCase(val.value()))
                    || (val.type() == TokenType.STRING && "on".equalsIgnoreCase(val.value()));
            if (!validOn) {
                throw rejectStatement(stmtIndex, "solo se permite 'SET standard_conforming_strings = on'.");
            }
            return;
        }

        if ("client_encoding".equals(param)) {
            boolean validUtf8 = (val.type() == TokenType.STRING || val.type() == TokenType.WORD)
                    && ("UTF8".equalsIgnoreCase(val.value()) || "UTF-8".equalsIgnoreCase(val.value()));
            if (!validUtf8) {
                throw rejectStatement(stmtIndex, "solo se permite 'SET client_encoding = ''UTF8'''.");
            }
            return;
        }

        throw rejectStatement(stmtIndex, "parámetro SET '" + param + "' no permitido.");
    }

    private static void validateDeleteStatement(List<Token> tokens, SchemaMetadata schema, int stmtIndex) {
        if (tokens.size() < 3 || !isWord(tokens.get(1), "FROM")) {
            throw rejectStatement(stmtIndex, "sintaxis DELETE no permitida.");
        }
        ParsedIdent tableRef = parsePublicTableName(tokens, 2, stmtIndex);
        if (tableRef.nextIndex() != tokens.size()) {
            throw rejectStatement(stmtIndex, "DELETE solo puede limpiar la tabla completa sin cláusulas adicionales.");
        }
        if (!schema.tableColumns().containsKey(tableRef.name())) {
            throw rejectStatement(stmtIndex, "tabla desconocida o fuera del esquema public: '" + tableRef.name() + "'.");
        }
    }

    private static void validateInsertStatement(List<Token> tokens, SchemaMetadata schema, int stmtIndex) {
        int pos = 1;
        if (pos >= tokens.size() || !isWord(tokens.get(pos), "INTO")) {
            throw rejectStatement(stmtIndex, "se esperaba 'INSERT INTO'.");
        }
        pos++;

        ParsedIdent tableRef = parsePublicTableName(tokens, pos, stmtIndex);
        String tableName = tableRef.name();
        pos = tableRef.nextIndex();

        Set<String> validColumns = schema.tableColumns().get(tableName);
        if (validColumns == null) {
            throw rejectStatement(stmtIndex, "tabla desconocida o fuera del esquema public: '" + tableName + "'.");
        }

        // Lista explícita de columnas: (col1, col2, ...)
        pos = expectType(tokens, pos, TokenType.LPAREN, stmtIndex, "se esperaba la lista explícita de columnas.");
        Set<String> seenColumns = new HashSet<>();
        int columnCount = 0;

        while (true) {
            String colName = parseIdentifier(tokens, pos, stmtIndex, "nombre de columna");
            if (!validColumns.contains(colName)) {
                throw rejectStatement(
                        stmtIndex,
                        "columna desconocida '" + colName + "' en la tabla '" + tableName + "'."
                );
            }
            if (!seenColumns.add(colName)) {
                throw rejectStatement(
                        stmtIndex,
                        "columna duplicada '" + colName + "' en INSERT de '" + tableName + "'."
                );
            }
            columnCount++;
            pos++;

            if (pos < tokens.size() && tokens.get(pos).type() == TokenType.COMMA) {
                pos++;
                continue;
            }
            break;
        }
        pos = expectType(tokens, pos, TokenType.RPAREN, stmtIndex, "se esperaba ')' al final de las columnas.");

        if (pos >= tokens.size() || !isWord(tokens.get(pos), "VALUES")) {
            throw rejectStatement(stmtIndex, "INSERT solo se permite con cláusula VALUES explícita.");
        }
        pos++;

        // Uno o más grupos de valores literales: (lit1, lit2, ...)
        int tupleCount = 0;
        while (true) {
            pos = expectType(tokens, pos, TokenType.LPAREN, stmtIndex, "se esperaba '(' en VALUES.");
            int valueCount = 0;
            while (true) {
                pos = consumePureLiteral(tokens, pos, stmtIndex);
                valueCount++;
                if (pos < tokens.size() && tokens.get(pos).type() == TokenType.COMMA) {
                    pos++;
                    continue;
                }
                break;
            }
            pos = expectType(tokens, pos, TokenType.RPAREN, stmtIndex, "se esperaba ')' al cierre de VALUES.");
            if (valueCount != columnCount) {
                throw rejectStatement(
                        stmtIndex,
                        "el número de valores (" + valueCount + ") no coincide con las columnas (" + columnCount + ")."
                );
            }
            tupleCount++;

            if (pos < tokens.size() && tokens.get(pos).type() == TokenType.COMMA) {
                pos++;
                continue;
            }
            break;
        }

        if (tupleCount == 0 || pos != tokens.size()) {
            throw rejectStatement(stmtIndex, "INSERT contiene cláusulas adicionales no permitidas.");
        }
    }

    private static int consumePureLiteral(List<Token> tokens, int pos, int stmtIndex) {
        if (pos >= tokens.size()) {
            throw rejectStatement(stmtIndex, "se esperaba un valor literal en VALUES.");
        }

        Token token = tokens.get(pos);

        if (token.type() == TokenType.WORD) {
            String upper = token.value().toUpperCase(Locale.ROOT);
            if ("NULL".equals(upper) || "TRUE".equals(upper) || "FALSE".equals(upper)) {
                return pos + 1;
            }
            throw rejectStatement(
                    stmtIndex,
                    "no se permiten expresiones ni llamadas a funciones ('" + token.value() + "') en VALUES."
            );
        }

        if (token.type() == TokenType.NUMBER) {
            return pos + 1;
        }

        if (token.type() == TokenType.MINUS || token.type() == TokenType.PLUS) {
            if (pos + 1 >= tokens.size() || tokens.get(pos + 1).type() != TokenType.NUMBER) {
                throw rejectStatement(stmtIndex, "se esperaba un número literal después de '" + token.value() + "'.");
            }
            return pos + 2;
        }

        if (token.type() == TokenType.STRING) {
            if (pos + 1 < tokens.size() && tokens.get(pos + 1).type() == TokenType.DOUBLE_COLON) {
                if (pos + 2 >= tokens.size() || !isWord(tokens.get(pos + 2), "BYTEA")) {
                    throw rejectStatement(stmtIndex, "solo se permite el cast explícito '::bytea' para datos binarios hexadecimales.");
                }
                if (!HEX_BYTEA_PATTERN.matcher(token.value()).matches()) {
                    throw rejectStatement(stmtIndex, "el literal '::bytea' debe estar en formato hexadecimal válido ('\\x...').");
                }
                return pos + 3;
            }
            return pos + 1;
        }

        throw rejectStatement(stmtIndex, "solo se permiten valores literales en VALUES.");
    }

    private static void validateSetvalStatement(List<Token> tokens, SchemaMetadata schema, int stmtIndex) {
        int pos = 1;
        if (pos >= tokens.size()) {
            throw rejectStatement(stmtIndex, "sentencia SELECT no permitida.");
        }

        // Permitir setval(...) o pg_catalog.setval(...)
        if (isSchemaNamed(tokens.get(pos), "pg_catalog")
                && pos + 1 < tokens.size()
                && tokens.get(pos + 1).type() == TokenType.DOT) {
            pos += 2;
        }

        if (pos >= tokens.size() || !isWord(tokens.get(pos), "SETVAL")) {
            throw rejectStatement(stmtIndex, "solo se permite SELECT setval(...) para sincronizar secuencias.");
        }
        pos++;

        pos = expectType(tokens, pos, TokenType.LPAREN, stmtIndex, "se esperaba '(' en setval.");

        if (pos >= tokens.size() || tokens.get(pos).type() != TokenType.STRING) {
            throw rejectStatement(stmtIndex, "el nombre de la secuencia en setval debe ser una cadena literal.");
        }
        String sequenceName = extractPublicSequenceName(tokens.get(pos).value(), stmtIndex);
        if (!schema.sequences().contains(sequenceName)) {
            throw rejectStatement(stmtIndex, "secuencia desconocida o fuera del esquema public: '" + sequenceName + "'.");
        }
        pos++;

        pos = expectType(tokens, pos, TokenType.COMMA, stmtIndex, "se esperaba ',' después de la secuencia en setval.");

        // Valor entero de la secuencia (puede tener signo)
        StringBuilder numBuilder = new StringBuilder();
        if (pos < tokens.size() && (tokens.get(pos).type() == TokenType.MINUS || tokens.get(pos).type() == TokenType.PLUS)) {
            numBuilder.append(tokens.get(pos).value());
            pos++;
        }
        if (pos >= tokens.size()
                || tokens.get(pos).type() != TokenType.NUMBER
                || !INTEGER_LITERAL_PATTERN.matcher(tokens.get(pos).value()).matches()) {
            throw rejectStatement(stmtIndex, "el valor de setval debe ser un número entero.");
        }
        numBuilder.append(tokens.get(pos).value());
        try {
            Long.parseLong(numBuilder.toString());
        } catch (NumberFormatException ex) {
            throw rejectStatement(stmtIndex, "el valor numérico de setval está fuera de rango.");
        }
        pos++;

        // Tercer argumento booleano opcional (true / false)
        if (pos < tokens.size() && tokens.get(pos).type() == TokenType.COMMA) {
            pos++;
            if (pos >= tokens.size()
                    || tokens.get(pos).type() != TokenType.WORD
                    || (!"TRUE".equalsIgnoreCase(tokens.get(pos).value())
                    && !"FALSE".equalsIgnoreCase(tokens.get(pos).value()))) {
                throw rejectStatement(stmtIndex, "el tercer parámetro de setval debe ser true o false.");
            }
            pos++;
        }

        pos = expectType(tokens, pos, TokenType.RPAREN, stmtIndex, "se esperaba ')' al final de setval.");
        if (pos != tokens.size()) {
            throw rejectStatement(stmtIndex, "SELECT setval(...) contiene cláusulas adicionales no permitidas.");
        }
    }

    private record ParsedIdent(String name, int nextIndex) {
    }

    private static ParsedIdent parsePublicTableName(List<Token> tokens, int pos, int stmtIndex) {
        if (pos >= tokens.size()) {
            throw rejectStatement(stmtIndex, "se esperaba el nombre de una tabla.");
        }
        if (pos + 2 < tokens.size() && tokens.get(pos + 1).type() == TokenType.DOT) {
            if (!isSchemaNamed(tokens.get(pos), "public")) {
                throw rejectStatement(stmtIndex, "solo se permiten operaciones sobre el esquema 'public'.");
            }
            String table = parseIdentifier(tokens, pos + 2, stmtIndex, "nombre de tabla");
            return new ParsedIdent(table, pos + 3);
        }
        String table = parseIdentifier(tokens, pos, stmtIndex, "nombre de tabla");
        return new ParsedIdent(table, pos + 1);
    }

    private static String extractPublicSequenceName(String rawSeq, int stmtIndex) {
        String trimmed = rawSeq == null ? "" : rawSeq.trim();
        if (trimmed.isEmpty()) {
            throw rejectStatement(stmtIndex, "el nombre de secuencia en setval está vacío.");
        }
        List<Token> seqTokens = tokenize(trimmed, stmtIndex);
        if (seqTokens.size() == 3 && seqTokens.get(1).type() == TokenType.DOT) {
            if (!isSchemaNamed(seqTokens.get(0), "public")) {
                throw rejectStatement(stmtIndex, "solo se permiten secuencias del esquema 'public'.");
            }
            return parseIdentifier(seqTokens, 2, stmtIndex, "nombre de secuencia");
        }
        if (seqTokens.size() == 1) {
            return parseIdentifier(seqTokens, 0, stmtIndex, "nombre de secuencia");
        }
        throw rejectStatement(stmtIndex, "nombre de secuencia inválido en setval: '" + rawSeq + "'.");
    }

    private static String parseIdentifier(List<Token> tokens, int pos, int stmtIndex, String label) {
        if (pos >= tokens.size()) {
            throw rejectStatement(stmtIndex, "se esperaba " + label + ".");
        }
        Token t = tokens.get(pos);
        if (t.type() == TokenType.QUOTED_IDENT) {
            return t.value();
        }
        if (t.type() == TokenType.WORD) {
            return t.value().toLowerCase(Locale.ROOT);
        }
        throw rejectStatement(stmtIndex, "se esperaba un identificador válido para " + label + ".");
    }

    private static int expectType(List<Token> tokens, int pos, TokenType expected, int stmtIndex, String detail) {
        if (pos >= tokens.size() || tokens.get(pos).type() != expected) {
            throw rejectStatement(stmtIndex, detail);
        }
        return pos + 1;
    }

    private static boolean isWord(Token token, String expectedUpper) {
        return token.type() == TokenType.WORD && expectedUpper.equalsIgnoreCase(token.value());
    }

    private static boolean isSchemaNamed(Token token, String expectedSchema) {
        if (token.type() == TokenType.WORD) {
            return expectedSchema.equalsIgnoreCase(token.value());
        }
        if (token.type() == TokenType.QUOTED_IDENT) {
            return expectedSchema.equals(token.value());
        }
        return false;
    }

    private static boolean isIdentifierChar(char c) {
        return Character.isLetterOrDigit(c) || c == '_';
    }

    private static RuntimeException rejectStatement(int stmtIndex, String reason) {
        return new RuntimeException("Respaldo rechazado en la sentencia #" + stmtIndex + ": " + reason);
    }
}
