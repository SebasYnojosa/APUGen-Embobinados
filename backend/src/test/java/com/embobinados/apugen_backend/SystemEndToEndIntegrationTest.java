package com.embobinados.apugen_backend;

import com.embobinados.apugen_backend.entity.User;
import com.embobinados.apugen_backend.repository.BrandRepository;
import com.embobinados.apugen_backend.repository.CatalogCodificationRepository;
import com.embobinados.apugen_backend.repository.CompanyRepository;
import com.embobinados.apugen_backend.repository.EquipmentRepository;
import com.embobinados.apugen_backend.repository.LaborRepository;
import com.embobinados.apugen_backend.repository.MaterialRepository;
import com.embobinados.apugen_backend.repository.PowerRepository;
import com.embobinados.apugen_backend.repository.ProcessRepository;
import com.embobinados.apugen_backend.repository.UserRepository;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.io.ByteArrayOutputStream;
import java.math.BigDecimal;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.regex.Pattern;

import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class SystemEndToEndIntegrationTest {

    private static final Pattern UUID_PATTERN = Pattern.compile(
            "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$",
            Pattern.CASE_INSENSITIVE
    );

    @LocalServerPort
    private int port;

    @Autowired
    private UserRepository userRepository;
    @Autowired
    private PasswordEncoder passwordEncoder;
    @Autowired
    private CompanyRepository companyRepository;
    @Autowired
    private MaterialRepository materialRepository;
    @Autowired
    private EquipmentRepository equipmentRepository;
    @Autowired
    private LaborRepository laborRepository;
    @Autowired
    private CatalogCodificationRepository codificationRepository;
    @Autowired
    private BrandRepository brandRepository;
    @Autowired
    private PowerRepository powerRepository;
    @Autowired
    private ProcessRepository processRepository;

    private final HttpClient http = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(10))
            .build();
    private final ObjectMapper mapper = new ObjectMapper();

    private String baseUrl(String path) {
        return "http://localhost:" + port + path;
    }

    private String encode(String value) {
        return URLEncoder.encode(value, StandardCharsets.UTF_8);
    }

    private HttpResponse<String> sendJson(String method, String path, String token, String jsonBody) throws Exception {
        HttpRequest.Builder builder = HttpRequest.newBuilder()
                .uri(URI.create(baseUrl(path)))
                .timeout(Duration.ofSeconds(30))
                .header("Accept", "application/json");
        if (token != null) {
            builder.header("Authorization", "Bearer " + token);
        }
        if (jsonBody != null) {
            builder.header("Content-Type", "application/json");
            builder.method(method, HttpRequest.BodyPublishers.ofString(jsonBody, StandardCharsets.UTF_8));
        } else {
            builder.method(method, HttpRequest.BodyPublishers.noBody());
        }
        return http.send(builder.build(), HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
    }

    private HttpResponse<byte[]> sendBytes(String method, String path, String token) throws Exception {
        HttpRequest.Builder builder = HttpRequest.newBuilder()
                .uri(URI.create(baseUrl(path)))
                .timeout(Duration.ofSeconds(60))
                .method(method, HttpRequest.BodyPublishers.noBody());
        if (token != null) {
            builder.header("Authorization", "Bearer " + token);
        }
        return http.send(builder.build(), HttpResponse.BodyHandlers.ofByteArray());
    }

    private HttpResponse<String> sendMultipartRestore(String token, String filename, byte[] fileBytes, String password) throws Exception {
        String boundary = "----ApuGenE2EBoundary" + UUID.randomUUID().toString().replace("-", "");
        ByteArrayOutputStream out = new ByteArrayOutputStream();

        out.write(("--" + boundary + "\r\n").getBytes(StandardCharsets.UTF_8));
        out.write(("Content-Disposition: form-data; name=\"file\"; filename=\"" + filename + "\"\r\n").getBytes(StandardCharsets.UTF_8));
        out.write("Content-Type: application/sql\r\n\r\n".getBytes(StandardCharsets.UTF_8));
        out.write(fileBytes);
        out.write("\r\n".getBytes(StandardCharsets.UTF_8));

        out.write(("--" + boundary + "\r\n").getBytes(StandardCharsets.UTF_8));
        out.write("Content-Disposition: form-data; name=\"password\"\r\n\r\n".getBytes(StandardCharsets.UTF_8));
        out.write(password.getBytes(StandardCharsets.UTF_8));
        out.write(("\r\n--" + boundary + "--\r\n").getBytes(StandardCharsets.UTF_8));

        HttpRequest.Builder builder = HttpRequest.newBuilder()
                .uri(URI.create(baseUrl("/api/admin/backup/restore")))
                .timeout(Duration.ofSeconds(60))
                .header("Content-Type", "multipart/form-data; boundary=" + boundary)
                .POST(HttpRequest.BodyPublishers.ofByteArray(out.toByteArray()));
        if (token != null) {
            builder.header("Authorization", "Bearer " + token);
        }
        return http.send(builder.build(), HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
    }

    private User createTempAdmin(String username, String rawPassword) {
        User admin = new User();
        admin.setUsername(username);
        admin.setFullName("QA Admin Temporal");
        admin.setPassword(passwordEncoder.encode(rawPassword));
        admin.setRole("ADMIN");
        admin.setActive(true);
        admin.setMustChangePassword(false);
        return userRepository.save(admin);
    }

    private String loginAndGetToken(String username, String password) throws Exception {
        String body = mapper.createObjectNode()
                .put("username", username)
                .put("password", password)
                .toString();
        HttpResponse<String> resp = sendJson("POST", "/api/auth/login", null, body);
        assertEquals(200, resp.statusCode(), "Login falló: " + resp.body());
        JsonNode json = mapper.readTree(resp.body());
        assertNotNull(json.get("token").asText());
        return json.get("token").asText();
    }

    private void assertUuid(String value, String label) {
        assertNotNull(value, label + " no debe ser null");
        assertTrue(UUID_PATTERN.matcher(value).matches(), label + " debe ser UUID válido, recibido: " + value);
    }

    @Test
    void healthEndpointCorsAndUnauthenticatedProtection() throws Exception {
        HttpResponse<String> health = sendJson("GET", "/api/health", null, null);
        assertEquals(200, health.statusCode());
        assertEquals("UP", mapper.readTree(health.body()).get("status").asText());

        assertEquals(401, sendJson("GET", "/api/apus", null, null).statusCode());
        assertEquals(401, sendJson("GET", "/api/catalogos/empresas", null, null).statusCode());
        assertEquals(401, sendJson("GET", "/api/usuarios", null, null).statusCode());
        assertEquals(401, sendBytes("GET", "/api/admin/backup", null).statusCode());
        assertEquals(401, sendMultipartRestore(null, "test.sql", "SELECT 1;".getBytes(StandardCharsets.UTF_8), "pass").statusCode());

        // Preflight CORS
        HttpRequest corsReq = HttpRequest.newBuilder()
                .uri(URI.create(baseUrl("/api/admin/backup")))
                .header("Origin", "http://localhost:5173")
                .header("Access-Control-Request-Method", "GET")
                .method("OPTIONS", HttpRequest.BodyPublishers.noBody())
                .build();
        HttpResponse<String> corsResp = http.send(corsReq, HttpResponse.BodyHandlers.ofString());
        assertEquals(200, corsResp.statusCode());
        assertEquals("http://localhost:5173", corsResp.headers().firstValue("Access-Control-Allow-Origin").orElse(""));
    }

    @Test
    void authenticationRbacAndUserLifecycle() throws Exception {
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        String adminUsername = "qa_admin_" + suffix;
        String adminPass = "AdminPass123!";
        String userUsername = "qa_user_" + suffix;
        String userInitialPass = "UserPass123!";
        String userNewPass = "UserNewPass456!";

        User tempAdmin = createTempAdmin(adminUsername, adminPass);
        String createdUserId = null;

        try {
            // Login fallido con contraseña incorrecta
            String badLogin = mapper.createObjectNode()
                    .put("username", adminUsername)
                    .put("password", "WrongPass!")
                    .toString();
            assertEquals(401, sendJson("POST", "/api/auth/login", null, badLogin).statusCode());

            // Login ADMIN y /api/auth/me
            String adminToken = loginAndGetToken(adminUsername, adminPass);
            HttpResponse<String> meResp = sendJson("GET", "/api/auth/me", adminToken, null);
            assertEquals(200, meResp.statusCode());
            assertEquals(adminUsername, mapper.readTree(meResp.body()).get("username").asText());
            assertEquals("ADMIN", mapper.readTree(meResp.body()).get("role").asText());

            // ADMIN crea usuario con rol USER
            String createUserJson = mapper.createObjectNode()
                    .put("username", userUsername)
                    .put("fullName", "Usuario QA Temporal")
                    .put("password", userInitialPass)
                    .put("role", "USER")
                    .put("mustChangePassword", true)
                    .toString();
            HttpResponse<String> createResp = sendJson("POST", "/api/usuarios", adminToken, createUserJson);
            assertEquals(200, createResp.statusCode(), createResp.body());
            JsonNode createdUser = mapper.readTree(createResp.body());
            createdUserId = createdUser.get("id").asText();
            assertUuid(createdUserId, "User.id");
            assertTrue(createdUser.get("mustChangePassword").asBoolean());

            // Login USER
            String userToken = loginAndGetToken(userUsername, userInitialPass);

            // USER accede a endpoints generales
            assertEquals(200, sendJson("GET", "/api/apus", userToken, null).statusCode());
            assertEquals(200, sendJson("GET", "/api/catalogos/empresas", userToken, null).statusCode());

            // RBAC: USER bloqueado en endpoints ADMIN (403)
            assertEquals(403, sendJson("GET", "/api/usuarios", userToken, null).statusCode());
            assertEquals(403, sendJson("POST", "/api/usuarios", userToken, createUserJson).statusCode());
            assertEquals(403, sendBytes("GET", "/api/admin/backup", userToken).statusCode());
            assertEquals(403, sendMultipartRestore(
                    userToken, "test.sql", "SELECT 1;".getBytes(StandardCharsets.UTF_8), userInitialPass
            ).statusCode());

            // USER cambia su propia contraseña
            String changePassJson = mapper.createObjectNode()
                    .put("currentPassword", userInitialPass)
                    .put("newPassword", userNewPass)
                    .toString();
            HttpResponse<String> cpResp = sendJson("PUT", "/api/auth/cambiar-password", userToken, changePassJson);
            assertEquals(200, cpResp.statusCode(), cpResp.body());
            assertFalse(mapper.readTree(cpResp.body()).get("mustChangePassword").asBoolean());

            // Nueva contraseña funciona y la anterior falla
            assertNotNull(loginAndGetToken(userUsername, userNewPass));
            String oldPassLogin = mapper.createObjectNode()
                    .put("username", userUsername)
                    .put("password", userInitialPass)
                    .toString();
            assertEquals(401, sendJson("POST", "/api/auth/login", null, oldPassLogin).statusCode());

            // ADMIN actualiza nombre, desactiva usuario, verifica rechazo de login y reactiva
            String updateUserJson = mapper.createObjectNode()
                    .put("fullName", "Usuario QA Actualizado")
                    .put("role", "USER")
                    .toString();
            HttpResponse<String> updResp = sendJson("PUT", "/api/usuarios/" + createdUserId, adminToken, updateUserJson);
            assertEquals(200, updResp.statusCode());
            assertEquals("Usuario QA Actualizado", mapper.readTree(updResp.body()).get("fullName").asText());

            HttpResponse<String> deactivateResp = sendJson("PATCH", "/api/usuarios/" + createdUserId + "/estado",
                    adminToken, "{\"active\":false}");
            assertEquals(200, deactivateResp.statusCode());
            assertFalse(mapper.readTree(deactivateResp.body()).get("active").asBoolean());

            String disabledLogin = mapper.createObjectNode()
                    .put("username", userUsername)
                    .put("password", userNewPass)
                    .toString();
            assertEquals(401, sendJson("POST", "/api/auth/login", null, disabledLogin).statusCode());

            // Reset password por ADMIN y reactivación
            HttpResponse<String> resetResp = sendJson("PUT", "/api/usuarios/" + createdUserId + "/reset-password",
                    adminToken, "{\"newPassword\":\"ResetPass789!\",\"mustChangePassword\":true}");
            assertEquals(200, resetResp.statusCode());
            assertEquals(200, sendJson("PATCH", "/api/usuarios/" + createdUserId + "/estado",
                    adminToken, "{\"active\":true}").statusCode());
            assertNotNull(loginAndGetToken(userUsername, "ResetPass789!"));
        } finally {
            if (createdUserId != null) {
                userRepository.deleteById(createdUserId);
            }
            userRepository.deleteById(tempAdmin.getId());
        }
    }

    @Test
    void allSevenCatalogsCrudUuidAndValidations() throws Exception {
        String suffix = UUID.randomUUID().toString().substring(0, 6).toUpperCase();
        String adminUsername = "qa_cat_" + suffix.toLowerCase();
        User tempAdmin = createTempAdmin(adminUsername, "AdminCat123!");

        String companyId = null;
        String materialId = null;
        String equipmentId = null;
        String laborId = null;
        String codificationId = null;
        String brandId = null;
        String powerId = null;

        try {
            String token = loginAndGetToken(adminUsername, "AdminCat123!");

            // 1. Empresas (RIF obligatorio)
            assertEquals(400, sendJson("POST", "/api/catalogos/empresas", token,
                    "{\"code\":\"QA-EMP-" + suffix + "\",\"name\":\"Empresa Sin RIF\"}").statusCode());
            assertEquals(400, sendJson("POST", "/api/catalogos/empresas", token,
                    "{\"code\":\"QA-EMP-" + suffix + "\",\"name\":\"Empresa RIF Blanco\",\"rif\":\"   \"}").statusCode());

            String compBody = "{\"code\":\"QA-EMP-" + suffix + "\",\"name\":\"Empresa Técnica QA\",\"rif\":\"j-30022544-5\"}";
            HttpResponse<String> compResp = sendJson("POST", "/api/catalogos/empresas", token, compBody);
            assertEquals(200, compResp.statusCode(), compResp.body());
            JsonNode compJson = mapper.readTree(compResp.body());
            companyId = compJson.get("id").asText();
            assertUuid(companyId, "Company.id");
            assertEquals("J-30022544-5", compJson.get("rif").asText());
            assertEquals(400, sendJson("POST", "/api/catalogos/empresas", token, compBody).statusCode());
            // Búsqueda sin acento debe encontrar "Técnica"
            HttpResponse<String> compSearch = sendJson("GET", "/api/catalogos/empresas/porNombre?nombre=Tecnica", token, null);
            assertEquals(200, compSearch.statusCode());
            assertTrue(compSearch.body().contains(companyId));
            assertEquals(400, sendJson("PUT", "/api/catalogos/empresas?id=" + encode(companyId), token,
                    "{\"code\":\"QA-EMP-" + suffix + "\",\"name\":\"Empresa QA Editada\"}").statusCode());
            HttpResponse<String> compUpdateResp = sendJson("PUT", "/api/catalogos/empresas?id=" + encode(companyId), token,
                    "{\"code\":\"QA-EMP-" + suffix + "\",\"name\":\"Empresa QA Editada\",\"rif\":\"j-40012345-6\"}");
            assertEquals(200, compUpdateResp.statusCode(), compUpdateResp.body());
            assertEquals("J-40012345-6", mapper.readTree(compUpdateResp.body()).get("rif").asText());

            // 2. Materiales
            String matBody = "{\"code\":\"QA-MAT-" + suffix + "\",\"description\":\"Alambre Esmaltado QA\",\"unit\":\"Kg\",\"baseCost\":18.50,\"paraTipoM\":\"pequeño\"}";
            HttpResponse<String> matResp = sendJson("POST", "/api/catalogos/materiales", token, matBody);
            assertEquals(200, matResp.statusCode(), matResp.body());
            materialId = mapper.readTree(matResp.body()).get("id").asText();
            assertUuid(materialId, "Material.id");
            assertEquals(400, sendJson("POST", "/api/catalogos/materiales", token, matBody).statusCode());
            assertEquals(200, sendJson("PUT", "/api/catalogos/materiales?id=" + encode(materialId), token,
                    "{\"code\":\"QA-MAT-" + suffix + "\",\"description\":\"Alambre QA Editado\",\"unit\":\"Kg\",\"baseCost\":20.00,\"paraTipoM\":\"pequeño,mediano,grande\"}").statusCode());

            // 3. Equipos (+ validación depreciationFactor <= 0)
            assertEquals(400, sendJson("POST", "/api/catalogos/equipos", token,
                    "{\"code\":\"QA-EQ0-" + suffix + "\",\"description\":\"Invalido\",\"baseValue\":500,\"depreciationFactor\":0,\"paraTipoM\":\"pequeño,mediano,grande\"}").statusCode());
            assertEquals(400, sendJson("POST", "/api/catalogos/equipos", token,
                    "{\"code\":\"QA-EQN-" + suffix + "\",\"description\":\"Negativo\",\"baseValue\":500,\"depreciationFactor\":-0.01,\"paraTipoM\":\"pequeño,mediano,grande\"}").statusCode());
            String eqBody = "{\"code\":\"QA-EQU-" + suffix + "\",\"description\":\"Horno QA\",\"baseValue\":1200.00,\"depreciationFactor\":0.025,\"paraTipoM\":\"pequeño,mediano,grande\"}";
            HttpResponse<String> eqResp = sendJson("POST", "/api/catalogos/equipos", token, eqBody);
            assertEquals(200, eqResp.statusCode(), eqResp.body());
            equipmentId = mapper.readTree(eqResp.body()).get("id").asText();
            assertUuid(equipmentId, "Equipment.id");

            // 4. Mano de Obra (Cargos)
            String labBody = "{\"code\":\"QA-MDO-" + suffix + "\",\"description\":\"Técnico Embobinador QA\",\"baseDailyWage\":45.00,\"paraTipoM\":\"pequeño,mediano,grande\"}";
            HttpResponse<String> labResp = sendJson("POST", "/api/catalogos/cargos", token, labBody);
            assertEquals(200, labResp.statusCode(), labResp.body());
            laborId = mapper.readTree(labResp.body()).get("id").asText();
            assertUuid(laborId, "Labor.id");

            // 5. Codificaciones (+ validaciones 3 caracteres y tipo)
            assertEquals(400, sendJson("POST", "/api/catalogos/codificaciones", token,
                    "{\"code\":\"AB\",\"description\":\"Corto\",\"type\":\"mat\"}").statusCode());
            assertEquals(400, sendJson("POST", "/api/catalogos/codificaciones", token,
                    "{\"code\":\"QAZ\",\"description\":\"Tipo malo\",\"type\":\"xyz\"}").statusCode());
            String codCode = "Q" + suffix.substring(0, 2);
            HttpResponse<String> codResp = sendJson("POST", "/api/catalogos/codificaciones", token,
                    "{\"code\":\"" + codCode + "\",\"description\":\"Codificación QA\",\"type\":\"mat\"}");
            assertEquals(200, codResp.statusCode(), codResp.body());
            codificationId = mapper.readTree(codResp.body()).get("id").asText();
            assertUuid(codificationId, "CatalogCodification.id");
            HttpResponse<String> codFilter = sendJson("GET", "/api/catalogos/codificaciones?tipo=mat", token, null);
            assertEquals(200, codFilter.statusCode());
            assertTrue(codFilter.body().contains(codificationId));

            // 6. Marcas
            HttpResponse<String> brandResp = sendJson("POST", "/api/catalogos/marcas", token,
                    "{\"name\":\"QA-BRAND-" + suffix + "\"}");
            assertEquals(200, brandResp.statusCode(), brandResp.body());
            brandId = mapper.readTree(brandResp.body()).get("id").asText();
            assertUuid(brandId, "Brand.id");
            assertEquals(400, sendJson("POST", "/api/catalogos/marcas", token,
                    "{\"name\":\"QA-BRAND-" + suffix + "\"}").statusCode());

            // 7. Potencias
            HttpResponse<String> powerResp = sendJson("POST", "/api/catalogos/potencias", token,
                    "{\"name\":\"QA-" + suffix + "HP\"}");
            assertEquals(200, powerResp.statusCode(), powerResp.body());
            powerId = mapper.readTree(powerResp.body()).get("id").asText();
            assertUuid(powerId, "Power.id");

            // Eliminar vía API todos los recursos creados
            assertEquals(204, sendJson("DELETE", "/api/catalogos/potencias?id=" + encode(powerId), token, null).statusCode());
            powerId = null;
            assertEquals(204, sendJson("DELETE", "/api/catalogos/marcas?id=" + encode(brandId), token, null).statusCode());
            brandId = null;
            assertEquals(204, sendJson("DELETE", "/api/catalogos/codificaciones?id=" + encode(codificationId), token, null).statusCode());
            codificationId = null;
            assertEquals(204, sendJson("DELETE", "/api/catalogos/cargos?id=" + encode(laborId), token, null).statusCode());
            laborId = null;
            assertEquals(204, sendJson("DELETE", "/api/catalogos/equipos?id=" + encode(equipmentId), token, null).statusCode());
            equipmentId = null;
            assertEquals(204, sendJson("DELETE", "/api/catalogos/materiales?id=" + encode(materialId), token, null).statusCode());
            materialId = null;
            assertEquals(204, sendJson("DELETE", "/api/catalogos/empresas?id=" + encode(companyId), token, null).statusCode());
            companyId = null;
        } finally {
            if (powerId != null) powerRepository.deleteById(powerId);
            if (brandId != null) brandRepository.deleteById(brandId);
            if (codificationId != null) codificationRepository.deleteById(codificationId);
            if (laborId != null) laborRepository.deleteById(laborId);
            if (equipmentId != null) equipmentRepository.deleteById(equipmentId);
            if (materialId != null) materialRepository.deleteById(materialId);
            if (companyId != null) companyRepository.deleteById(companyId);
            userRepository.deleteById(tempAdmin.getId());
        }
    }

    @Test
    void processAndServiceLifecycleCalculationsCascadeAndIntegrity() throws Exception {
        String suffix = UUID.randomUUID().toString().substring(0, 6).toUpperCase();
        String adminUsername = "qa_apu_" + suffix.toLowerCase();
        User tempAdmin = createTempAdmin(adminUsername, "AdminApu123!");

        String companyId = null;
        String matSmallId = null;
        String matLargeId = null;
        String eqId = null;
        String labId = null;
        String processId = null;
        String brandName = "QA-MOTOR-" + suffix;
        String powerName = "QA-999HP-" + suffix;

        try {
            String token = loginAndGetToken(adminUsername, "AdminApu123!");

            companyId = mapper.readTree(sendJson("POST", "/api/catalogos/empresas", token,
                    "{\"code\":\"QA-C-" + suffix + "\",\"name\":\"Industrias Eléctricas QA\",\"rif\":\"J-30111222-3\"}").body()).get("id").asText();
            matSmallId = mapper.readTree(sendJson("POST", "/api/catalogos/materiales", token,
                    "{\"code\":\"QA-MPQ-" + suffix + "\",\"description\":\"Cobre Pequeño QA\",\"unit\":\"Kg\",\"baseCost\":25.00,\"paraTipoM\":\"pequeño\"}").body()).get("id").asText();
            matLargeId = mapper.readTree(sendJson("POST", "/api/catalogos/materiales", token,
                    "{\"code\":\"QA-MGR-" + suffix + "\",\"description\":\"Aislante Grande QA\",\"unit\":\"Und\",\"baseCost\":10.00,\"paraTipoM\":\"grande\"}").body()).get("id").asText();
            eqId = mapper.readTree(sendJson("POST", "/api/catalogos/equipos", token,
                    "{\"code\":\"QA-E-" + suffix + "\",\"description\":\"Prensa QA\",\"baseValue\":1000.00,\"depreciationFactor\":0.05,\"paraTipoM\":\"pequeño,mediano,grande\"}").body()).get("id").asText();
            labId = mapper.readTree(sendJson("POST", "/api/catalogos/cargos", token,
                    "{\"code\":\"QA-L-" + suffix + "\",\"description\":\"Operador QA\",\"baseDailyWage\":40.00,\"paraTipoM\":\"pequeño,mediano,grande\"}").body()).get("id").asText();

            // Crear Proceso (Obra) para motor tipo "pequeño"
            String procCode = "QA-" + suffix;
            String procBody = String.format(
                    "{\"code\":\"%s\",\"companyId\":\"%s\",\"mainProcess\":\"Rebobinado Eléctrico QA\",\"power\":\"%s\",\"tipoM\":\"pequeño\",\"serial\":\"SN-%s\",\"brand\":\"%s\",\"location\":\"Taller Central\"}",
                    procCode, companyId, powerName, suffix, brandName
            );
            HttpResponse<String> procResp = sendJson("POST", "/api/apus", token, procBody);
            assertEquals(200, procResp.statusCode(), procResp.body());
            JsonNode procNode = mapper.readTree(procResp.body());
            processId = procNode.get("id").asText();
            assertUuid(processId, "Process.id");
            assertEquals(procCode, procNode.get("code").asText());
            assertEquals("en espera", procNode.get("status").asText());

            // Código duplicado de proceso debe rechazarse
            assertEquals(400, sendJson("POST", "/api/apus", token, procBody).statusCode());

            // Estado inválido o distinto de "en espera" en creación, y estado inválido en PATCH, deben rechazarse (400)
            String invalidStatusProcBody = String.format(
                    "{\"code\":\"QA-INV-%s\",\"companyId\":\"%s\",\"mainProcess\":\"Estado Inválido\",\"status\":\"cancelado\"}",
                    suffix, companyId
            );
            String approvedOnCreateProcBody = String.format(
                    "{\"code\":\"QA-APR-%s\",\"companyId\":\"%s\",\"mainProcess\":\"Aprobado Al Crear\",\"status\":\"aprobado\"}",
                    suffix, companyId
            );
            String expiredOnCreateProcBody = String.format(
                    "{\"code\":\"QA-VEN-%s\",\"companyId\":\"%s\",\"mainProcess\":\"Vencido Al Crear\",\"status\":\"vencido\"}",
                    suffix, companyId
            );
            assertEquals(400, sendJson("POST", "/api/apus", token, invalidStatusProcBody).statusCode());
            assertEquals(400, sendJson("POST", "/api/apus", token, approvedOnCreateProcBody).statusCode());
            assertEquals(400, sendJson("POST", "/api/apus", token, expiredOnCreateProcBody).statusCode());
            assertEquals(400, sendJson("PATCH", "/api/apus/estado?id=" + encode(processId), token, "{\"status\":\"cancelado\"}").statusCode());

            // Búsqueda por código y búsqueda sin acentos
            assertEquals(200, sendJson("GET", "/api/apus/porCodigo?code=" + encode(procCode), token, null).statusCode());
            HttpResponse<String> searchResp = sendJson("GET", "/api/apus/buscar?mainProcess=Electrico", token, null);
            assertEquals(200, searchResp.statusCode());
            assertTrue(searchResp.body().contains(processId));

            // Incompatibilidad de tipo de motor (Material 'grande' en obra 'pequeño' debe dar 400)
            String invalidLargeServiceBody = String.format(
                    "{\"description\":\"Invalido Grande\",\"itemQuantity\":1,\"performance\":1,\"socialLawsPercentage\":0.25,\"adminPercentage\":0.10,\"utilityContingencyPercentage\":0.20,\"materials\":[{\"materialId\":\"%s\",\"quantity\":1}],\"equipments\":[],\"labors\":[]}",
                    matLargeId
            );
            assertEquals(400, sendJson("POST", "/api/apus/servicios?processId=" + encode(processId), token, invalidLargeServiceBody).statusCode());

            // Crear Servicio #1 y validar cálculos exactos
            String srv1Body = String.format(
                    "{\"description\":\"Servicio QA 1\",\"itemQuantity\":1,\"performance\":2,\"socialLawsPercentage\":0.25,\"adminPercentage\":0.10,\"utilityContingencyPercentage\":0.20,\"materials\":[{\"materialId\":\"%s\",\"quantity\":4}],\"equipments\":[{\"equipmentId\":\"%s\",\"quantity\":1}],\"labors\":[{\"laborId\":\"%s\",\"dotation\":2}]}",
                    matSmallId, eqId, labId
            );
            HttpResponse<String> srv1Resp = sendJson("POST", "/api/apus/servicios?processId=" + encode(processId), token, srv1Body);
            assertEquals(200, srv1Resp.statusCode(), srv1Resp.body());
            JsonNode srv1 = mapper.readTree(srv1Resp.body());
            String srv1Id = srv1.get("id").asText();
            assertUuid(srv1Id, "ProcessService.id");
            assertEquals(procCode + "-0", srv1.get("code").asText());
            assertEquals(0, new BigDecimal("100.00").compareTo(srv1.get("materialUnitCost").decimalValue()));
            assertEquals(0, new BigDecimal("25.00").compareTo(srv1.get("equipmentUnitCost").decimalValue()));
            assertEquals(0, new BigDecimal("50.00").compareTo(srv1.get("laborUnitCost").decimalValue()));
            assertEquals(0, new BigDecimal("175.00").compareTo(srv1.get("directUnitCost").decimalValue()));
            assertEquals(0, new BigDecimal("17.50").compareTo(srv1.get("adminCostValue").decimalValue()));
            assertEquals(0, new BigDecimal("192.50").compareTo(srv1.get("totalUnitCost").decimalValue()));
            assertEquals(0, new BigDecimal("38.50").compareTo(srv1.get("utilityCostValue").decimalValue()));
            assertEquals(0, new BigDecimal("231.00").compareTo(srv1.get("calculatedUnitPrice").decimalValue()));
            assertEquals(231, srv1.get("proposedUnitPrice").asInt());

            // Crear Servicio #2 y validar secuencia automática
            HttpResponse<String> srv2Resp = sendJson("POST", "/api/apus/servicios?processId=" + encode(processId), token,
                    "{\"description\":\"Servicio QA 2\",\"itemQuantity\":1,\"performance\":1,\"socialLawsPercentage\":0.25,\"adminPercentage\":0.10,\"utilityContingencyPercentage\":0.20,\"materials\":[],\"equipments\":[],\"labors\":[]}");
            assertEquals(200, srv2Resp.statusCode(), srv2Resp.body());
            JsonNode srv2 = mapper.readTree(srv2Resp.body());
            assertEquals(procCode + "-1", srv2.get("code").asText());

            // Cambiar código de la obra (sigue en "en espera") -> cascada en códigos de servicios hijos
            String newProcCode = "QAN-" + suffix;
            String procUpdBody = String.format(
                    "{\"code\":\"%s\",\"companyId\":\"%s\",\"mainProcess\":\"Rebobinado Eléctrico QA\",\"power\":\"%s\",\"tipoM\":\"pequeño\",\"serial\":\"SN-%s\",\"brand\":\"%s\",\"location\":\"Taller Central\",\"status\":\"en espera\"}",
                    newProcCode, companyId, powerName, suffix, brandName
            );
            HttpResponse<String> procUpdResp = sendJson("PUT", "/api/apus?id=" + encode(processId), token, procUpdBody);
            assertEquals(200, procUpdResp.statusCode(), procUpdResp.body());
            assertEquals("en espera", mapper.readTree(procUpdResp.body()).get("status").asText());

            HttpResponse<String> procDetailResp = sendJson("GET", "/api/apus/porId?id=" + encode(processId), token, null);
            assertEquals(200, procDetailResp.statusCode());
            JsonNode procDetail = mapper.readTree(procDetailResp.body());
            assertEquals("en espera", procDetail.get("process").get("status").asText());
            List<String> childCodes = new ArrayList<>();
            procDetail.get("services").forEach(n -> childCodes.add(n.get("code").asText()));
            assertEquals(List.of(newProcCode + "-0", newProcCode + "-1"), childCodes);

            // Integridad referencial: no se puede borrar empresa/material/equipo/cargo mientras estén en uso
            assertEquals(400, sendJson("DELETE", "/api/catalogos/empresas?id=" + encode(companyId), token, null).statusCode());
            assertEquals(400, sendJson("DELETE", "/api/catalogos/materiales?id=" + encode(matSmallId), token, null).statusCode());
            assertEquals(400, sendJson("DELETE", "/api/catalogos/equipos?id=" + encode(eqId), token, null).statusCode());
            assertEquals(400, sendJson("DELETE", "/api/catalogos/cargos?id=" + encode(labId), token, null).statusCode());

            // Actualizar Servicio #1 (itemQuantity = 2 -> materialUnitCost = 200, direct = 275, admin = 27.50, total = 302.50, util = 60.50, calc = 363.00)
            String srv1UpdBody = String.format(
                    "{\"description\":\"Servicio QA 1 Editado\",\"itemQuantity\":2,\"performance\":2,\"socialLawsPercentage\":0.25,\"adminPercentage\":0.10,\"utilityContingencyPercentage\":0.20,\"materials\":[{\"materialId\":\"%s\",\"quantity\":4}],\"equipments\":[{\"equipmentId\":\"%s\",\"quantity\":1}],\"labors\":[{\"laborId\":\"%s\",\"dotation\":2}]}",
                    matSmallId, eqId, labId
            );
            HttpResponse<String> srv1UpdResp = sendJson("PUT", "/api/apus/servicios?serviceId=" + encode(srv1Id), token, srv1UpdBody);
            assertEquals(200, srv1UpdResp.statusCode(), srv1UpdResp.body());
            JsonNode srv1Upd = mapper.readTree(srv1UpdResp.body());
            assertEquals(0, new BigDecimal("200.00").compareTo(srv1Upd.get("materialUnitCost").decimalValue()));
            assertEquals(0, new BigDecimal("363.00").compareTo(srv1Upd.get("calculatedUnitPrice").decimalValue()));

            // Eliminar servicio #2 mientras la obra sigue "en espera"
            assertEquals(204, sendJson("DELETE", "/api/apus/servicios?serviceId=" + encode(srv2.get("id").asText()), token, null).statusCode());

            // Aprobar la obra -> bloquea toda edición de la obra, cambio de estado y mutaciones de servicios
            HttpResponse<String> approveResp = sendJson("PATCH", "/api/apus/estado?id=" + encode(processId), token, "{\"status\":\"aprobado\"}");
            assertEquals(200, approveResp.statusCode(), approveResp.body());
            assertEquals("aprobado", mapper.readTree(approveResp.body()).get("status").asText());

            HttpResponse<String> searchApprovedResp = sendJson("GET", "/api/apus/buscar?status=aprobado", token, null);
            assertEquals(200, searchApprovedResp.statusCode());
            assertTrue(searchApprovedResp.body().contains(processId));

            HttpResponse<String> searchExpiredResp = sendJson("GET", "/api/apus/buscar?status=vencido&mainProcess=" + encode("Rebobinado Eléctrico QA"), token, null);
            assertEquals(200, searchExpiredResp.statusCode());
            assertFalse(searchExpiredResp.body().contains(processId));

            // Bloqueo total de edición en estado "aprobado"
            assertEquals(400, sendJson("PUT", "/api/apus?id=" + encode(processId), token, procUpdBody).statusCode());
            assertEquals(400, sendJson("PATCH", "/api/apus/estado?id=" + encode(processId), token, "{\"status\":\"en espera\"}").statusCode());
            assertEquals(400, sendJson("PATCH", "/api/apus/estado?id=" + encode(processId), token, "{\"status\":\"vencido\"}").statusCode());
            assertEquals(400, sendJson("POST", "/api/apus/servicios?processId=" + encode(processId), token,
                    "{\"description\":\"No permitido\",\"itemQuantity\":1,\"performance\":1,\"socialLawsPercentage\":0.25,\"adminPercentage\":0.10,\"utilityContingencyPercentage\":0.20,\"materials\":[],\"equipments\":[],\"labors\":[]}").statusCode());
            assertEquals(400, sendJson("PUT", "/api/apus/servicios?serviceId=" + encode(srv1Id), token, srv1UpdBody).statusCode());
            assertEquals(400, sendJson("DELETE", "/api/apus/servicios?serviceId=" + encode(srv1Id), token, null).statusCode());

            // Eliminar la obra aprobada SÍ debe estar permitido (204)
            assertEquals(204, sendJson("DELETE", "/api/apus?id=" + encode(processId), token, null).statusCode());
            processId = null;

            // Validar bloqueo equivalente para estado "vencido"
            String expProcBody = String.format(
                    "{\"code\":\"QAV-%s\",\"companyId\":\"%s\",\"mainProcess\":\"Obra Vencida QA\",\"power\":\"%s\",\"tipoM\":\"pequeño\"}",
                    suffix, companyId, powerName
            );
            HttpResponse<String> expProcResp = sendJson("POST", "/api/apus", token, expProcBody);
            assertEquals(200, expProcResp.statusCode(), expProcResp.body());
            processId = mapper.readTree(expProcResp.body()).get("id").asText();

            HttpResponse<String> expireResp = sendJson("PATCH", "/api/apus/estado?id=" + encode(processId), token, "{\"status\":\"vencido\"}");
            assertEquals(200, expireResp.statusCode(), expireResp.body());
            assertEquals("vencido", mapper.readTree(expireResp.body()).get("status").asText());

            assertEquals(400, sendJson("PUT", "/api/apus?id=" + encode(processId), token, expProcBody).statusCode());
            assertEquals(400, sendJson("PATCH", "/api/apus/estado?id=" + encode(processId), token, "{\"status\":\"aprobado\"}").statusCode());
            assertEquals(400, sendJson("POST", "/api/apus/servicios?processId=" + encode(processId), token,
                    "{\"description\":\"No permitido vencido\",\"itemQuantity\":1,\"performance\":1,\"socialLawsPercentage\":0.25,\"adminPercentage\":0.10,\"utilityContingencyPercentage\":0.20,\"materials\":[],\"equipments\":[],\"labors\":[]}").statusCode());

            // Eliminar la obra vencida SÍ debe estar permitido (204)
            assertEquals(204, sendJson("DELETE", "/api/apus?id=" + encode(processId), token, null).statusCode());
            processId = null;
        } finally {
            if (processId != null && processRepository.existsById(processId)) {
                processRepository.deleteById(processId);
            }
            if (matSmallId != null && materialRepository.existsById(matSmallId)) materialRepository.deleteById(matSmallId);
            if (matLargeId != null && materialRepository.existsById(matLargeId)) materialRepository.deleteById(matLargeId);
            if (eqId != null && equipmentRepository.existsById(eqId)) equipmentRepository.deleteById(eqId);
            if (labId != null && laborRepository.existsById(labId)) laborRepository.deleteById(labId);
            if (companyId != null && companyRepository.existsById(companyId)) companyRepository.deleteById(companyId);
            brandRepository.findByNameIgnoreCase(brandName).ifPresent(b -> brandRepository.deleteById(b.getId()));
            powerRepository.findByNameIgnoreCase(powerName).ifPresent(p -> powerRepository.deleteById(p.getId()));
            userRepository.deleteById(tempAdmin.getId());
        }
    }

    @Test
    void adminBackupAndRestoreHttpEndpointsEndToEnd() throws Exception {
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        String adminUsername = "qa_bkp_" + suffix;
        String adminPass = "AdminBkp123!";
        User tempAdmin = createTempAdmin(adminUsername, adminPass);

        try {
            String adminToken = loginAndGetToken(adminUsername, adminPass);
            long usersBefore = userRepository.count();

            // 1. Descargar respaldo SQL
            HttpResponse<byte[]> backupResp = sendBytes("GET", "/api/admin/backup", adminToken);
            assertEquals(200, backupResp.statusCode());
            String contentDisposition = backupResp.headers().firstValue("Content-Disposition").orElse("");
            assertTrue(contentDisposition.contains(".sql"), "Content-Disposition debe incluir .sql: " + contentDisposition);
            assertEquals("jdbc-sql", backupResp.headers().firstValue("X-Backup-Method").orElse(""), "Debe usar respaldo JDBC");
            byte[] sqlBytes = backupResp.body();
            assertTrue(sqlBytes.length > 0);

            // 2. Restauración con contraseña incorrecta -> 400
            HttpResponse<String> wrongPassResp = sendMultipartRestore(adminToken, "backup.sql", sqlBytes, "ClaveIncorrecta!");
            assertEquals(400, wrongPassResp.statusCode());
            assertTrue(wrongPassResp.body().contains("incorrecta"));

            // 3. Restauración con extensión inválida (.txt) -> 400
            HttpResponse<String> wrongExtResp = sendMultipartRestore(adminToken, "backup.txt", sqlBytes, adminPass);
            assertEquals(400, wrongExtResp.statusCode());

            // 4. Restauración con SQL inválido o metacomandos -> 400 y rollback atómico intacto
            byte[] badSql = "BEGIN;\nDELETE FROM \"public\".\"users\";\nSELECT * FROM tabla_inexistente_qa;\nCOMMIT;\n"
                    .getBytes(StandardCharsets.UTF_8);
            HttpResponse<String> badSqlResp = sendMultipartRestore(adminToken, "invalid.sql", badSql, adminPass);
            assertEquals(400, badSqlResp.statusCode());
            assertEquals(usersBefore, userRepository.count(), "Rollback atómico HTTP debe preservar todos los registros");

            byte[] metacommandSql = "\\! id\nDELETE FROM \"public\".\"users\";\n".getBytes(StandardCharsets.UTF_8);
            HttpResponse<String> metaResp = sendMultipartRestore(adminToken, "meta.sql", metacommandSql, adminPass);
            assertEquals(400, metaResp.statusCode());
            assertEquals(usersBefore, userRepository.count());

            // 5. Restauración real con el respaldo recién descargado -> 200 OK
            HttpResponse<String> restoreResp = sendMultipartRestore(adminToken, "apugen_backup_qa.sql", sqlBytes, adminPass);
            assertEquals(200, restoreResp.statusCode(), restoreResp.body());
            JsonNode restoreJson = mapper.readTree(restoreResp.body());
            assertEquals("jdbc-sql", restoreJson.get("method").asText());
            assertNotNull(restoreJson.get("restoredAt").asText());
            assertEquals(usersBefore, userRepository.count());
        } finally {
            userRepository.deleteById(tempAdmin.getId());
        }
    }

    @Test
    void catalogEditorRoleCanManageCatalogsButCannotModifyProcessesOrServices() throws Exception {
        String suffix = UUID.randomUUID().toString().substring(0, 6).toUpperCase();
        String adminUsername = "qa_adm_ce_" + suffix.toLowerCase();
        String editorUsername = "qa_ce_" + suffix.toLowerCase();
        String editorPass = "CatalogPass123!";
        User tempAdmin = createTempAdmin(adminUsername, "AdminCe123!");

        String editorUserId = null;
        String companyId = null;
        String materialId = null;
        String processId = null;

        try {
            String adminToken = loginAndGetToken(adminUsername, "AdminCe123!");

            // ADMIN crea usuario con rol CATALOG_EDITOR
            String createEditorJson = mapper.createObjectNode()
                    .put("username", editorUsername)
                    .put("fullName", "Editor de Catálogos QA")
                    .put("password", editorPass)
                    .put("role", "CATALOG_EDITOR")
                    .put("mustChangePassword", false)
                    .toString();
            HttpResponse<String> createResp = sendJson("POST", "/api/usuarios", adminToken, createEditorJson);
            assertEquals(200, createResp.statusCode(), createResp.body());
            JsonNode createdEditor = mapper.readTree(createResp.body());
            editorUserId = createdEditor.get("id").asText();
            assertEquals("CATALOG_EDITOR", createdEditor.get("role").asText());

            String editorToken = loginAndGetToken(editorUsername, editorPass);

            // 1. CATALOG_EDITOR SÍ puede crear, editar y borrar en catálogos
            HttpResponse<String> compResp = sendJson("POST", "/api/catalogos/empresas", editorToken,
                    "{\"code\":\"QA-CE-" + suffix + "\",\"name\":\"Empresa Editor QA\",\"rif\":\"J-30999888-7\"}");
            assertEquals(200, compResp.statusCode(), compResp.body());
            companyId = mapper.readTree(compResp.body()).get("id").asText();

            HttpResponse<String> matResp = sendJson("POST", "/api/catalogos/materiales", editorToken,
                    "{\"code\":\"QA-CEM-" + suffix + "\",\"description\":\"Material Editor QA\",\"unit\":\"Kg\",\"baseCost\":15.00,\"paraTipoM\":\"pequeño\"}");
            assertEquals(200, matResp.statusCode(), matResp.body());
            materialId = mapper.readTree(matResp.body()).get("id").asText();

            assertEquals(200, sendJson("PUT", "/api/catalogos/materiales?id=" + encode(materialId), editorToken,
                    "{\"code\":\"QA-CEM-" + suffix + "\",\"description\":\"Material Editor Editado\",\"unit\":\"Kg\",\"baseCost\":19.00,\"paraTipoM\":\"pequeño\"}").statusCode());

            // 2. ADMIN crea un proceso temporal para validar lectura vs escritura
            String procCode = "QACE-" + suffix;
            String procBody = String.format(
                    "{\"code\":\"%s\",\"companyId\":\"%s\",\"mainProcess\":\"Proceso QA CE\",\"power\":\"10HP\",\"tipoM\":\"pequeño\"}",
                    procCode, companyId
            );
            HttpResponse<String> adminProcResp = sendJson("POST", "/api/apus", adminToken, procBody);
            assertEquals(200, adminProcResp.statusCode(), adminProcResp.body());
            processId = mapper.readTree(adminProcResp.body()).get("id").asText();

            // 3. CATALOG_EDITOR SÍ puede consultar procesos (solo lectura)
            assertEquals(200, sendJson("GET", "/api/apus", editorToken, null).statusCode());
            assertEquals(200, sendJson("GET", "/api/apus/porId?id=" + encode(processId), editorToken, null).statusCode());

            // 4. CATALOG_EDITOR NO puede crear, editar ni eliminar procesos ni servicios (403 Forbidden)
            assertEquals(403, sendJson("POST", "/api/apus", editorToken, procBody).statusCode());
            assertEquals(403, sendJson("PUT", "/api/apus?id=" + encode(processId), editorToken, procBody).statusCode());
            assertEquals(403, sendJson("PATCH", "/api/apus/estado?id=" + encode(processId), editorToken, "{\"status\":\"aprobado\"}").statusCode());
            assertEquals(403, sendJson("DELETE", "/api/apus?id=" + encode(processId), editorToken, null).statusCode());

            String srvBody = "{\"description\":\"Intento Servicio CE\",\"itemQuantity\":1,\"performance\":1,\"socialLawsPercentage\":0.25,\"adminPercentage\":0.10,\"utilityContingencyPercentage\":0.20,\"materials\":[],\"equipments\":[],\"labors\":[]}";
            assertEquals(403, sendJson("POST", "/api/apus/servicios?processId=" + encode(processId), editorToken, srvBody).statusCode());
            assertEquals(403, sendJson("PUT", "/api/apus/servicios?serviceId=" + encode(UUID.randomUUID().toString()), editorToken, srvBody).statusCode());
            assertEquals(403, sendJson("DELETE", "/api/apus/servicios?serviceId=" + encode(UUID.randomUUID().toString()), editorToken, null).statusCode());

            // 5. CATALOG_EDITOR NO puede acceder a endpoints ADMIN (403 Forbidden)
            assertEquals(403, sendJson("GET", "/api/usuarios", editorToken, null).statusCode());
            assertEquals(403, sendBytes("GET", "/api/admin/backup", editorToken).statusCode());

            // 6. CATALOG_EDITOR puede eliminar sus catálogos no usados
            assertEquals(204, sendJson("DELETE", "/api/catalogos/materiales?id=" + encode(materialId), editorToken, null).statusCode());
            materialId = null;
        } finally {
            if (processId != null && processRepository.existsById(processId)) processRepository.deleteById(processId);
            if (materialId != null && materialRepository.existsById(materialId)) materialRepository.deleteById(materialId);
            if (companyId != null && companyRepository.existsById(companyId)) companyRepository.deleteById(companyId);
            if (editorUserId != null && userRepository.existsById(editorUserId)) userRepository.deleteById(editorUserId);
            userRepository.deleteById(tempAdmin.getId());
        }
    }
}
