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
import java.util.Arrays;
import java.util.LinkedHashSet;
import java.util.Set;

/**
 * Migración idempotente previa a Hibernate para incorporar la columna obligatoria `rif`
 * en `companies` sin fallar sobre registros existentes en PostgreSQL.
 */
@Slf4j
@Configuration
public class CompanyRifMigrationConfig {

    public static final String MIGRATION_BEAN_NAME = "companyRifSchemaMigration";
    private static final String DEFAULT_LEGACY_RIF = "PENDIENTE";

    @Bean
    public static BeanFactoryPostProcessor companyRifEntityManagerDependencyPostProcessor() {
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
    public Object companyRifSchemaMigration(DataSource dataSource) {
        try (Connection connection = dataSource.getConnection()) {
            String productName = connection.getMetaData().getDatabaseProductName();
            if (productName == null || !productName.toLowerCase().contains("postgresql")) {
                return new Object();
            }

            if (!tableExists(connection, "companies")) {
                return new Object();
            }

            boolean hasRifColumn = columnExists(connection, "companies", "rif");
            boolean isNullable = hasRifColumn && isColumnNullable(connection, "companies", "rif");

            if (hasRifColumn && !isNullable) {
                return new Object();
            }

            boolean previousAutoCommit = connection.getAutoCommit();
            connection.setAutoCommit(false);

            try (Statement stmt = connection.createStatement()) {
                if (!hasRifColumn) {
                    log.info("Agregando columna obligatoria `rif` a la tabla `companies`...");
                    stmt.execute("ALTER TABLE companies ADD COLUMN rif VARCHAR(30)");
                }

                try (PreparedStatement updatePs = connection.prepareStatement(
                        "UPDATE companies SET rif = ? WHERE rif IS NULL OR TRIM(rif) = ''"
                )) {
                    updatePs.setString(1, DEFAULT_LEGACY_RIF);
                    int updated = updatePs.executeUpdate();
                    if (updated > 0) {
                        log.info("RIF inicializado a '{}' en {} empresas existentes.", DEFAULT_LEGACY_RIF, updated);
                    }
                }

                stmt.execute("ALTER TABLE companies ALTER COLUMN rif SET NOT NULL");
                connection.commit();
                log.info("Migración de columna `companies.rif` completada.");
            } catch (Exception e) {
                connection.rollback();
                throw new IllegalStateException("Error durante la migración de `companies.rif`: " + e.getMessage(), e);
            } finally {
                connection.setAutoCommit(previousAutoCommit);
            }
        } catch (SQLException e) {
            throw new IllegalStateException("No se pudo verificar/migrar la columna `companies.rif`: " + e.getMessage(), e);
        }

        return new Object();
    }

    private boolean tableExists(Connection connection, String tableName) throws SQLException {
        try (PreparedStatement ps = connection.prepareStatement(
                "SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = ?"
        )) {
            ps.setString(1, tableName);
            try (ResultSet rs = ps.executeQuery()) {
                return rs.next();
            }
        }
    }

    private boolean columnExists(Connection connection, String tableName, String columnName) throws SQLException {
        try (PreparedStatement ps = connection.prepareStatement(
                "SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = ? AND column_name = ?"
        )) {
            ps.setString(1, tableName);
            ps.setString(2, columnName);
            try (ResultSet rs = ps.executeQuery()) {
                return rs.next();
            }
        }
    }

    private boolean isColumnNullable(Connection connection, String tableName, String columnName) throws SQLException {
        try (PreparedStatement ps = connection.prepareStatement(
                "SELECT is_nullable FROM information_schema.columns WHERE table_schema = 'public' AND table_name = ? AND column_name = ?"
        )) {
            ps.setString(1, tableName);
            ps.setString(2, columnName);
            try (ResultSet rs = ps.executeQuery()) {
                return rs.next() && "YES".equalsIgnoreCase(rs.getString(1));
            }
        }
    }
}
