package com.embobinados.apugen_backend.config;

import com.embobinados.apugen_backend.utilz.ProcessStatusUtil;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

@Slf4j
@Component
@RequiredArgsConstructor
public class ProcessStatusInitializer implements ApplicationRunner {

    private final JdbcTemplate jdbcTemplate;

    @Override
    public void run(ApplicationArguments args) {
        int updated = jdbcTemplate.update(
                "UPDATE processes SET status = ? WHERE status IS NULL OR TRIM(status) = ''",
                ProcessStatusUtil.DEFAULT_STATUS
        );
        if (updated > 0) {
            log.info(
                    "status inicializado a '{}' en {} procesos existentes.",
                    ProcessStatusUtil.DEFAULT_STATUS, updated
            );
        }
    }
}
