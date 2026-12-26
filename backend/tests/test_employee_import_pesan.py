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


def test_xml_rusak_jadi_422_import_file_invalid():
    import zipfile
    good = workbook(["A-1", "Ani", "Umum", "password-aman-123"])
    for member, mutate in (("xl/worksheets/sheet1.xml", lambda b: b[:len(b) // 2]),
                           ("xl/workbook.xml", lambda b: b[:len(b) // 2]),
                           ("[Content_Types].xml", lambda b: b'<!DOCTYPE x [<!ENTITY a SYSTEM "file:///etc/passwd">]>' + b.replace(b"</Types>", b"&a;</Types>"))):
        out = BytesIO()
        with zipfile.ZipFile(BytesIO(good)) as src, zipfile.ZipFile(out, "w") as dst:
            for item in src.infolist():
                data = src.read(item.filename)
                dst.writestr(item, mutate(data) if item.filename == member else data)
        with pytest.raises(AppError) as caught:
            employee_import.parse(out.getvalue(), DIVISIONS)
        assert (caught.value.status, caught.value.code) == (422, "import_file_invalid"), member


def _zip_with_flag(data, *, flag=0, method=None):
    """Salin xlsx dengan flag/metode kompresi diubah di header zip, tanpa mengubah isinya."""
    import struct
    out = bytearray(data)
    for sig, flag_off, method_off in ((b"PK\x03\x04", 6, 8), (b"PK\x01\x02", 8, 10)):
        i = out.find(sig)
        while i != -1:
            struct.pack_into("<H", out, i + flag_off, flag)
            if method is not None:
                struct.pack_into("<H", out, i + method_off, method)
            i = out.find(sig, i + 4)
    return bytes(out)


@pytest.mark.parametrize("kwargs", [{"flag": 0x1}, {"method": 99}, {"method": 14}])
def test_zip_terenkripsi_atau_kompresi_tak_didukung_422(kwargs):
    good = workbook(["A-1", "Ani", "Umum", "password-aman-123"])
    with pytest.raises(AppError) as caught:
        employee_import.parse(_zip_with_flag(good, **kwargs), DIVISIONS)
    assert (caught.value.status, caught.value.code) == (422, "import_file_invalid")
    assert caught.value.message == "File Excel tidak valid."
