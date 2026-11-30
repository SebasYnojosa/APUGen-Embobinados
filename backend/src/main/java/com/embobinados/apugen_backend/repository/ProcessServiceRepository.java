package com.embobinados.apugen_backend.repository;

import com.embobinados.apugen_backend.entity.ProcessService;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface ProcessServiceRepository extends JpaRepository<ProcessService, String> {
    List<ProcessService> findByProcessId(String processId);

    boolean existsByCodeIgnoreCase(String code);

    Optional<ProcessService> findByCodeIgnoreCase(String code);
}
