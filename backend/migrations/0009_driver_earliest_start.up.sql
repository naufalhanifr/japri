ALTER TABLE driver ADD COLUMN earliest_start_time TEXT
    CHECK (earliest_start_time IS NULL OR
           (length(earliest_start_time) = 5 AND earliest_start_time GLOB '[0-2][0-9]:[0-5][0-9]' AND earliest_start_time < '24:00'));
