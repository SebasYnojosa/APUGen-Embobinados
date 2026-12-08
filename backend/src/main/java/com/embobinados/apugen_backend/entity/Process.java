package com.embobinados.apugen_backend.entity;

import com.embobinados.apugen_backend.utilz.ProcessStatusUtil;
import jakarta.persistence.*;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.EqualsAndHashCode;
import lombok.NoArgsConstructor;

import java.util.ArrayList;
import java.util.List;

@Entity
@Table(name = "processes")
@Data
@EqualsAndHashCode(callSuper = false)
@NoArgsConstructor
@AllArgsConstructor
public class Process extends AuditableEntity {
    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private String id;

    @Column(name = "code", nullable = false, unique = true, length = 20)
    private String code; // Código único de la Solicitud de Servicio / Obra

    @ManyToOne
    @JoinColumn(name = "company_id", nullable = false)
    private Company company;

    @Column(name = "main_process", nullable = false, length = 100)
    private String mainProcess;

    @Column(length = 50)
    private String power;

    @Column(name = "tipo_m", length = 20)
    private String tipoM; // "pequeño", "mediano", "grande"

    @Column(length = 100)
    private String serial;

    @Column(length = 100)
    private String brand;

    @Column(length = 100)
    private String location;

    @Column(name = "status", length = 20)
    private String status = ProcessStatusUtil.DEFAULT_STATUS; // "aprobado", "en espera", "vencido"

    @OneToMany(mappedBy = "process", cascade = CascadeType.ALL, orphanRemoval = true)
    private List<ProcessService> services = new ArrayList<>();
}