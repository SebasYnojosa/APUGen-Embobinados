package com.embobinados.apugen_backend.entity;

import com.embobinados.apugen_backend.utilz.MotorTypeUtil;
import jakarta.persistence.*;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.EqualsAndHashCode;
import lombok.NoArgsConstructor;
import java.math.BigDecimal;

@Entity
@Table(name = "equipments")
@Data
@EqualsAndHashCode(callSuper = false)
@NoArgsConstructor
@AllArgsConstructor
public class Equipment extends AuditableEntity {
    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private String id;

    @Column(name = "code", nullable = false, unique = true, length = 100)
    private String code;

    @Column(nullable = false, length = 255)
    private String description;

    @Column(name = "base_value", precision = 12, scale = 2, nullable = false)
    private BigDecimal baseValue;

    // Precisión de 5 decimales solicitada
    @Column(name = "depreciation_factor", precision = 12, scale = 5, nullable = false)
    private BigDecimal depreciationFactor;

    @Column(name = "para_tipo_m", length = 50)
    private String paraTipoM = MotorTypeUtil.ALL_MOTOR_TYPES;

    @PrePersist
    @PreUpdate
    private void ensureParaTipoM() {
        this.paraTipoM = MotorTypeUtil.normalizeParaTipoM(this.paraTipoM);
    }
}