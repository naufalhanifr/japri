from io import BytesIO
from zipfile import ZipFile

from openpyxl import Workbook, load_workbook

from . import audit, auth
from .db import transaction
from .errors import AppError
from .timeutil import to_db

HEADERS = ("npp", "nama", "divisi", "password sementara")
LEGACY_HEADER = ("npp", "nama", "divisi", "kata sandi sementara")  # template lama tetap diterima
COLUMN_LABELS = ("NPP", "Nama", "Divisi", "Password sementara")
MAX_BYTES = 2_000_000
MAX_ROWS = 1000
MAX_UNCOMPRESSED = 10_000_000


def template():
    workbook = Workbook()
    sheet = workbook.active
    sheet.title = "Pegawai"
    sheet.append(HEADERS)
    for column in "AD":  # teks, supaya angka 0 di depan NPP dan sandi tidak hilang
        sheet.column_dimensions[column].number_format = "@"
    output = BytesIO()
    workbook.save(output)
    return output.getvalue()


def _invalid(row, code, message):
    raise AppError(422, code, message, [{"row": row, "reason": code}])


def parse(data, divisions):
    if not data or len(data) > MAX_BYTES:
        _invalid(0, "import_file_invalid", "File Excel kosong atau terlalu besar.")
    try:
        with ZipFile(BytesIO(data)) as archive:
            if sum(item.file_size for item in archive.infolist()) > MAX_UNCOMPRESSED:
                _invalid(0, "import_file_invalid", "File Excel terlalu besar.")
        workbook = load_workbook(BytesIO(data), read_only=True, data_only=True)
    except AppError:
        raise
    except Exception:  # zip terenkripsi, kompresi tak didukung, XML rusak: apa pun jenisnya, 422 bukan 500
        _invalid(0, "import_file_invalid", "File Excel tidak valid.")
    try:
        if len(workbook.worksheets) != 1:
            _invalid(1, "import_header_invalid", "Template harus berisi satu sheet Pegawai.")
        sheet = workbook.active
        if sheet.max_column != 4 or sheet.max_row > MAX_ROWS + 1:
            _invalid(1, "import_header_invalid", "Template harus memiliki empat kolom dan maksimal 1000 pegawai.")
        rows = sheet.iter_rows(values_only=True)
        header = tuple(value.strip().casefold() if isinstance(value, str) else value for value in next(rows, ()))
        if header not in (HEADERS, LEGACY_HEADER):
            _invalid(1, "import_header_invalid", "Kolom template tidak sesuai.")
        result, seen = [], set()
        for number, values in enumerate(rows, start=2):
            if all(value is None for value in values):
                continue
            for label, value in zip(COLUMN_LABELS, values):
                if value is None or isinstance(value, str) and not value.strip():
                    _invalid(number, "import_row_invalid", f"Kolom {label} pada baris {number} wajib diisi.")
                if not isinstance(value, str):
                    _invalid(number, "import_row_invalid", f"Kolom {label} pada baris {number} harus berupa teks.")
            npp, name, division_name = (value.strip() for value in values[:3])
            password = values[3]
            division_id = divisions.get(division_name.casefold())
            if division_id is None:
                _invalid(number, "division_invalid", "Divisi tidak ditemukan atau tidak aktif.")
            try:
                npp, name, password_hash = auth.prepare_employee(npp, name, password)
            except AppError as exc:
                _invalid(number, exc.code, exc.message)
            if npp in seen:
                _invalid(number, "npp_exists", "NPP duplikat dalam file.")
            seen.add(npp)
            result.append((number, npp, name, division_id, password_hash))
        if not result:
            raise AppError(422, "import_row_invalid", "File tidak berisi pegawai.")
        return result
    except AppError:
        raise
    except Exception:  # XML terpotong baru ketahuan saat baris dibaca
        _invalid(0, "import_file_invalid", "File Excel tidak valid.")
    finally:
        workbook.close()


def import_file(conn, data, now, actor):
    divisions = {row["name"].casefold(): row["id"] for row in conn.execute(
        "SELECT id, name FROM division WHERE is_active = 1"
    )}
    rows = parse(data, divisions)
    with transaction(conn):
        for number, npp, name, division_id, password_hash in rows:
            if auth.npp_taken(conn, npp):
                _invalid(number, "npp_exists", "NPP sudah terdaftar.")
            cur = conn.execute(
                "INSERT INTO admin (email, npp, password_hash, display_name, role, division_id, must_change_password, created_at) "
                "VALUES (?, ?, ?, ?, 'employee', ?, 1, ?)",
                (auth.employee_internal_email(), npp, password_hash, name, division_id, to_db(now)),
            )
            audit.write(conn, actor=actor, entity_type="account", entity_id=cur.lastrowid, action="create", now=now,
                        after={"npp": npp, "display_name": name, "division_id": division_id, "is_active": True})
    return {"created": len(rows)}
