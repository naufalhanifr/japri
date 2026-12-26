from io import BytesIO

import pytest
from openpyxl import Workbook, load_workbook

from app import employee_import
from app.errors import AppError

DIVISIONS = {"umum": 1}


def workbook(*rows):
    book = Workbook()
    sheet = book.active
    sheet.title = "Pegawai"
    sheet.append(employee_import.HEADERS)
    for row in rows:
        sheet.append(row)
    out = BytesIO()
    book.save(out)
    return out.getvalue()


def test_file_header_saja_pesan_tanpa_nomor_baris():
    with pytest.raises(AppError) as caught:
        employee_import.parse(workbook(), DIVISIONS)
    assert caught.value.message == "File tidak berisi pegawai." and not caught.value.details


def test_sel_numerik_menyebut_kolom_dan_baris():
    with pytest.raises(AppError) as caught:
        employee_import.parse(workbook(["A-1", "Ani", "Umum", "sandi-aman-123"], [12345, "Budi", "Umum", "sandi-aman-123"]),
                              DIVISIONS)
    assert caught.value.message == "Kolom NPP pada baris 3 harus berupa teks."


def test_template_kolom_npp_dan_sandi_berformat_teks():
    sheet = load_workbook(BytesIO(employee_import.template())).active
    assert sheet.column_dimensions["A"].number_format == "@" and sheet.column_dimensions["D"].number_format == "@"


def test_header_lama_kata_sandi_sementara_tetap_diterima():
    book = Workbook()
    sheet = book.active
    sheet.append(employee_import.LEGACY_HEADER)
    sheet.append(["A-1", "Ani", "Umum", "password-aman-123"])
    out = BytesIO()
    book.save(out)
    assert employee_import.parse(out.getvalue(), DIVISIONS)[0][1] == "A-1"
    assert employee_import.parse(workbook(["A-1", "Ani", "Umum", "password-aman-123"]), DIVISIONS)[0][1] == "A-1"
