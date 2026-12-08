package com.embobinados.apugen_backend.dto;

import lombok.Data;

@Data
public class ProcessRequestDTO {
    private String code;
    private String companyId;
    private String mainProcess;
    private String power;
    private String tipoM;
    private String serial;
    private String brand;
    private String location;
    private String status;
}
