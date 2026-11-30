package com.embobinados.apugen_backend.config;

import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.config.BeanDefinition;
import org.springframework.beans.factory.config.BeanFactoryPostProcessor;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import javax.sql.DataSource;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;

/**
 * Migración idempotente previa a Hibernate para convertir las llaves primarias manuales
 * de companies, materials, equipments, labors, processes y process_services en UUIDs,
 * preservando el valor anterior en la columna única `code` y actualizando todas las
 * llaves foráneas existentes.
 */
@Slf4j
@Configuration
public class UuidPrimaryKeyMigrationConfig {

    public static final String MIGRATION_BEAN_NAME = "uuidPrimaryKeySchemaMigration";

    @Bean
    public static BeanFactoryPostProcessor uuidMigrationEntityManagerDependencyPostProcessor() {
        return beanFactory -> {
            if (beanFactory.containsBeanDefinition("entityManagerFactory")) {
                BeanDefinition emf = beanFactory.getBeanDefinition("entityManagerFactory");
                Set<String> dependsOn = new LinkedHashSet<>();
                if (emf.getDependsOn() != null) {
                    dependsOn.addAll(Arrays.asList(emf.getDependsOn()));
                }
                dependsOn.add(MIGRATION_BEAN_NAME);
                emf.setDependsOn(dependsOn.toArray(String[]::new));
            }
        };
    }

    @Bean(name = MIGRATION_BEAN_NAME)
    public Object uuidPrimaryKeySchemaMigration(DataSource dataSource) {
        try (Connection connection = dataSource.getConnection()) {
            String productName = connection.getMetaData().getDatabaseProductName();
            if (productName == null || !productName.toLowerCase().contains("postgresql")) {
                return new Object();
            }

            boolean needsCompanies = tableExists(connection, "companies") && !columnExists(connection, "companies", "code");
            boolean needsMaterials = tableExists(connection, "materials") && !columnExists(connection, "materials", "code");
            boolean needsEquipments = tableExists(connection, "equipments") && !columnExists(connection, "equipments", "code");
            boolean needsLabors = tableExists(connection, "labors") && !columnExists(connection, "labors", "code");
            boolean needsProcesses = tableExists(connection, "processes")
                    && columnExists(connection, "processes", "service_request")
                    && !columnExists(connection, "processes", "code");
            boolean needsProcessServices = tableExists(connection, "process_services")
                    && !columnExists(connection, "process_services", "code");

            if (!needsCompanies && !needsMaterials && !needsEquipments
                    && !needsLabors && !needsProcesses && !needsProcessServices) {
                return new Object();
            }

            log.info("Detectado esquema anterior con IDs manuales. Iniciando migración automática a UUID + code...");
            boolean previousAutoCommit = connection.getAutoCommit();
            connection.setAutoCommit(false);

            try {
                dropForeignKeysReferencingTables(connection, List.of(
                        "companies", "materials", "equipments", "labors", "processes", "process_services"
                ));

                if (needsCompanies) {
                    migrateManualIdTable(connection, "companies", 100, List.of(new ChildFk("processes", "company_id")));
                }
                if (needsMaterials) {
                    migrateManualIdTable(connection, "materials", 100, List.of(new ChildFk("service_materials", "material_id")));
                }
                if (needsEquipments) {
                    migrateManualIdTable(connection, "equipments", 100, List.of(new ChildFk("service_equipments", "equipment_id")));
                }
                if (needsLabors) {
                    migrateManualIdTable(connection, "labors", 100, List.of(new ChildFk("service_labors", "labor_id")));
                }
                if (needsProcesses) {
                    migrateProcessesTable(connection);
                }
                if (needsProcessServices) {
                    migrateManualIdTable(connection, "process_services", 40, List.of(
                            new ChildFk("service_materials", "service_id"),
                            new ChildFk("service_equipments", "service_id"),
                            new ChildFk("service_labors", "service_id")
                    ));
                }

                connection.commit();
                log.info("Migración automática a UUID + code completada exitosamente.");
            } catch (Exception ex) {
                connection.rollback();
                throw new IllegalStateException("Error ejecutando la migración de esquema a UUID + code: " + ex.getMessage(), ex);
            } finally {
                connection.setAutoCommit(previousAutoCommit);
            }
        } catch (SQLException ex) {
            throw new IllegalStateException("Error conectando a la base de datos para migración UUID + code: " + ex.getMessage(), ex);
        }

        return new Object();
    }

    private record ChildFk(String table, String column) {}

    private void migrateManualIdTable(
            Connection connection,
            String table,
            int codeLength,
            List<ChildFk> childFks
    ) throws SQLException {
        execute(connection, "ALTER TABLE " + table + " ADD COLUMN code VARCHAR(" + codeLength + ")");
        execute(connection, "UPDATE " + table + " SET code = id");
        execute(connection, "ALTER TABLE " + table + " ADD COLUMN new_uuid VARCHAR(255)");

        List<String> existingIds = queryStringColumn(connection, "SELECT id FROM " + table);
        try (PreparedStatement ps = connection.prepareStatement("UPDATE " + table + " SET new_uuid = ? WHERE id = ?")) {
            for (String oldId : existingIds) {
                ps.setString(1, UUID.randomUUID().toString());
                ps.setString(2, oldId);
                ps.addBatch();
            }
            ps.executeBatch();
        }

        for (ChildFk fk : childFks) {
            if (tableExists(connection, fk.table()) && columnExists(connection, fk.table(), fk.column())) {
                execute(connection, "ALTER TABLE " + fk.table() + " ALTER COLUMN " + fk.column() + " TYPE VARCHAR(255)");
                execute(connection,
                        "UPDATE " + fk.table() + " child SET " + fk.column() + " = parent.new_uuid "
                                + "FROM " + table + " parent WHERE child." + fk.column() + " = parent.id");
            }
        }

        execute(connection, "ALTER TABLE " + table + " ALTER COLUMN id TYPE VARCHAR(255)");
        execute(connection, "UPDATE " + table + " SET id = new_uuid");
        execute(connection, "ALTER TABLE " + table + " DROP COLUMN new_uuid");
        execute(connection, "ALTER TABLE " + table + " ALTER COLUMN code SET NOT NULL");
        execute(connection, "ALTER TABLE " + table + " ADD CONSTRAINT uk_" + table + "_code UNIQUE (code)");
    }

    private void migrateProcessesTable(Connection connection) throws SQLException {
        execute(connection, "ALTER TABLE processes ADD COLUMN id VARCHAR(255)");
        execute(connection, "ALTER TABLE processes ADD COLUMN code VARCHAR(20)");
        execute(connection, "UPDATE processes SET code = service_request");

        List<String> existingCodes = queryStringColumn(connection, "SELECT service_request FROM processes");
        try (PreparedStatement ps = connection.prepareStatement("UPDATE processes SET id = ? WHERE service_request = ?")) {
            for (String oldCode : existingCodes) {
                ps.setString(1, UUID.randomUUID().toString());
                ps.setString(2, oldCode);
                ps.addBatch();
            }
            ps.executeBatch();
        }

        if (tableExists(connection, "process_services")) {
            if (!columnExists(connection, "process_services", "process_id")) {
                execute(connection, "ALTER TABLE process_services ADD COLUMN process_id VARCHAR(255)");
            }
            if (columnExists(connection, "process_services", "process_service_request")) {
                execute(connection,
                        "UPDATE process_services ps SET process_id = p.id "
                                + "FROM processes p WHERE ps.process_service_request = p.service_request");
                execute(connection, "ALTER TABLE process_services DROP COLUMN process_service_request");
            }
            execute(connection, "ALTER TABLE process_services ALTER COLUMN process_id SET NOT NULL");
        }

        String pkName = findPrimaryKeyConstraintName(connection, "processes");
        if (pkName != null) {
            execute(connection, "ALTER TABLE processes DROP CONSTRAINT \"" + pkName + "\"");
        }
        execute(connection, "ALTER TABLE processes DROP COLUMN service_request");
        execute(connection, "ALTER TABLE processes ALTER COLUMN id SET NOT NULL");
        execute(connection, "ALTER TABLE processes ALTER COLUMN code SET NOT NULL");
        execute(connection, "ALTER TABLE processes ADD PRIMARY KEY (id)");
        execute(connection, "ALTER TABLE processes ADD CONSTRAINT uk_processes_code UNIQUE (code)");
    }

    private void dropForeignKeysReferencingTables(Connection connection, List<String> targetTables) throws SQLException {
        String placeholders = String.join(",", targetTables.stream().map(t -> "?").toList());
        String sql = """
                SELECT conrelid::regclass::text AS table_name, conname AS constraint_name
                FROM pg_constraint c
                JOIN pg_class ref_cls ON ref_cls.oid = c.confrelid
                JOIN pg_namespace ref_ns ON ref_ns.oid = ref_cls.relnamespace
                WHERE c.contype = 'f'
                  AND ref_ns.nspname = current_schema()
                  AND ref_cls.relname IN (%s)
                """.formatted(placeholders);

        List<String[]> fks = new ArrayList<>();
        try (PreparedStatement ps = connection.prepareStatement(sql)) {
            for (int i = 0; i < targetTables.size(); i++) {
                ps.setString(i + 1, targetTables.get(i));
            }
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) {
                    fks.add(new String[]{rs.getString("table_name"), rs.getString("constraint_name")});
                }
            }
        }

        for (String[] fk : fks) {
            execute(connection, "ALTER TABLE " + fk[0] + " DROP CONSTRAINT IF EXISTS \"" + fk[1] + "\"");
        }
    }

    private String findPrimaryKeyConstraintName(Connection connection, String tableName) throws SQLException {
        String sql = """
                SELECT c.conname
                FROM pg_constraint c
                JOIN pg_class cls ON cls.oid = c.conrelid
                JOIN pg_namespace ns ON ns.oid = cls.relnamespace
                WHERE c.contype = 'p'
                  AND ns.nspname = current_schema()
                  AND cls.relname = ?
                """;
        try (PreparedStatement ps = connection.prepareStatement(sql)) {
            ps.setString(1, tableName);
            try (ResultSet rs = ps.executeQuery()) {
                return rs.next() ? rs.getString(1) : null;
            }
        }
    }

    private boolean tableExists(Connection connection, String tableName) throws SQLException {
        String sql = """
                SELECT 1
                FROM information_schema.tables
                WHERE table_schema = current_schema()
                  AND table_name = ?
                """;
        try (PreparedStatement ps = connection.prepareStatement(sql)) {
            ps.setString(1, tableName);
            try (ResultSet rs = ps.executeQuery()) {
                return rs.next();
            }
        }
    }

    private boolean columnExists(Connection connection, String tableName, String columnName) throws SQLException {
        String sql = """
                SELECT 1
                FROM information_schema.columns
                WHERE table_schema = current_schema()
                  AND table_name = ?
                  AND column_name = ?
                """;
        try (PreparedStatement ps = connection.prepareStatement(sql)) {
            ps.setString(1, tableName);
            ps.setString(2, columnName);
            try (ResultSet rs = ps.executeQuery()) {
                return rs.next();
            }
        }
    }

    private List<String> queryStringColumn(Connection connection, String sql) throws SQLException {
        List<String> values = new ArrayList<>();
        try (Statement stmt = connection.createStatement(); ResultSet rs = stmt.executeQuery(sql)) {
            while (rs.next()) {
                values.add(rs.getString(1));
            }
        }
        return values;
    }

    private void execute(Connection connection, String sql) throws SQLException {
        try (Statement stmt = connection.createStatement()) {
            stmt.execute(sql);
        }
    }
}
