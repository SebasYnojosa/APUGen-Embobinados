package com.embobinados.apugen_backend.controllers;

import com.embobinados.apugen_backend.entity.User;
import com.embobinados.apugen_backend.exception.UnauthorizedException;
import com.embobinados.apugen_backend.repository.UserRepository;
import com.embobinados.apugen_backend.service.DatabaseBackupService;
import lombok.RequiredArgsConstructor;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.CacheControl;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.nio.charset.StandardCharsets;

@RestController
@RequestMapping("/api/admin/backup")
@RequiredArgsConstructor
public class BackupController {

    private static final Logger log = LoggerFactory.getLogger(BackupController.class);

    private final DatabaseBackupService databaseBackupService;
    private final UserRepository userRepository;
    private final PasswordEncoder passwordEncoder;

    @GetMapping
    public ResponseEntity<byte[]> downloadDatabaseBackup(@AuthenticationPrincipal User currentUser) {
        String requestedBy = (currentUser != null && currentUser.getUsername() != null)
                ? currentUser.getUsername()
                : "desconocido";
        log.info("El administrador '{}' solicitó una descarga de respaldo de base de datos.", requestedBy);

        DatabaseBackupService.BackupResult backup = databaseBackupService.generateSqlBackup();

        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(new MediaType("application", "sql", StandardCharsets.UTF_8));
        headers.setContentDisposition(
                ContentDisposition.attachment()
                        .filename(backup.filename(), StandardCharsets.UTF_8)
                        .build()
        );
        headers.setCacheControl(CacheControl.noStore());
        headers.add("X-Backup-Method", backup.method());

        return ResponseEntity.ok()
                .headers(headers)
                .contentLength(backup.content().length)
                .body(backup.content());
    }

    @PostMapping(value = "/restore", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<DatabaseBackupService.RestoreResult> restoreDatabaseBackup(
            @RequestParam("file") MultipartFile file,
            @RequestParam("password") String password,
            @AuthenticationPrincipal User currentUser
    ) {
        if (currentUser == null || currentUser.getUsername() == null || currentUser.getUsername().isBlank()) {
            throw new UnauthorizedException("Debes iniciar sesión como administrador para restaurar la base de datos.");
        }

        if (password == null || password.isBlank()) {
            throw new RuntimeException("Debes confirmar tu contraseña de administrador para restaurar la base de datos.");
        }

        String requestedBy = currentUser.getUsername();
        User adminUser = userRepository.findByUsernameIgnoreCase(requestedBy)
                .orElseThrow(() -> new UnauthorizedException("Usuario administrador no encontrado."));

        if (!adminUser.isActive() || !"ADMIN".equalsIgnoreCase(adminUser.getRole())) {
            throw new UnauthorizedException("No tienes permisos de administrador para realizar esta acción.");
        }

        if (!passwordEncoder.matches(password, adminUser.getPassword())) {
            throw new RuntimeException("La contraseña de administrador es incorrecta.");
        }

        if (file == null || file.isEmpty()) {
            throw new RuntimeException("Debes seleccionar un archivo de respaldo (.sql) válido.");
        }

        byte[] content;
        try {
            content = file.getBytes();
        } catch (IOException ex) {
            throw new RuntimeException("No se pudo leer el archivo de respaldo subido: " + ex.getMessage());
        }

        log.warn("El administrador '{}' inició una restauración de base de datos desde el archivo '{}' ({} bytes).",
                requestedBy, file.getOriginalFilename(), content.length);

        DatabaseBackupService.RestoreResult result =
                databaseBackupService.restoreSqlBackup(content, file.getOriginalFilename());

        return ResponseEntity.ok(result);
    }
}
