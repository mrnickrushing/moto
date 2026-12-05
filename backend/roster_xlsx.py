"""The rider roster and sponsor list as an Excel workbook for the organizer.

Three sheets: the roster by class (one row per class entry, the same order as
the printed roster PDF), one row per rider, and the sponsors.
"""

from datetime import datetime
from io import BytesIO

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

_HEADER_FILL = PatternFill("solid", fgColor="111111")
_HEADER_FONT = Font(bold=True, color="FACC15")
_PAID_FONT = Font(bold=True, color="15803D")
_UNPAID_FONT = Font(bold=True, color="B91C1C")
_TOTAL_FONT = Font(bold=True)
_MONEY = '"$"#,##0'

_PAID_WITH = {
    "venmo": "Venmo",
    "paypal": "PayPal",
    "card": "Card (via PayPal)",
    "stripe": "Card",
    "venmo_cash": "Venmo / Cash",
}


def _paid(doc: dict) -> bool:
    return doc.get("payment_status") == "paid"


def _status(doc: dict) -> str:
    if _paid(doc):
        return "Paid"
    # An online payment PayPal is still processing (e.g. an eCheck).
    if (
        doc.get("payment_status") == "pending"
        and doc.get("status") == "confirmed"
        and doc.get("payment_method") in ("venmo", "paypal", "card")
    ):
        return "Clearing"
    return "Unpaid"


def _method(doc: dict) -> str:
    return _PAID_WITH.get(doc.get("payment_method"), "PayPal")


def _total(doc: dict) -> float:
    try:
        return float(doc.get("total") or 0)
    except (TypeError, ValueError):
        return 0.0


def _date(value) -> str:
    if not value:
        return ""
    try:
        return datetime.fromisoformat(str(value).replace("Z", "+00:00")).strftime("%m/%d/%Y")
    except ValueError:
        return str(value)


def _waiver(doc: dict) -> str:
    return "Signed" if doc.get("waiver_signed") else "Not on file"


def _teammate(doc: dict) -> str:
    """The second Ranch Wrangler participant, and whether they have signed."""
    name = doc.get("teammate_name") or ""
    if not name:
        return ""
    return f"{name} (signed)" if doc.get("teammate_signed") else f"{name} (signs at check-in)"


def _by_name(doc: dict) -> str:
    return (doc.get("rider_name") or "").casefold()


def _sheet(wb: Workbook, title: str, headers: list[tuple[str, int]], rows: list[list], first: bool = False):
    ws = wb.active if first else wb.create_sheet()
    ws.title = title
    for col, (name, width) in enumerate(headers, start=1):
        cell = ws.cell(row=1, column=col, value=name)
        cell.fill = _HEADER_FILL
        cell.font = _HEADER_FONT
        cell.alignment = Alignment(vertical="center")
        ws.column_dimensions[get_column_letter(col)].width = width
    for r, values in enumerate(rows, start=2):
        for c, value in enumerate(values, start=1):
            cell = ws.cell(row=r, column=c)
            cell.value = value
            if isinstance(value, str):
                # Whatever someone typed into a public form stays text: a value
                # starting with "=" must never become a formula.
                cell.data_type = "s"
            cell.alignment = Alignment(vertical="top", wrap_text=True)
    ws.freeze_panes = "A2"
    if rows:
        ws.auto_filter.ref = f"A1:{get_column_letter(len(headers))}{len(rows) + 1}"
    ws.row_dimensions[1].height = 20
    return ws


def _style_column(ws, header: str, rows: int, *, money: bool = False, status: bool = False):
    col = next(c.column for c in ws[1] if c.value == header)
    for r in range(2, rows + 2):
        cell = ws.cell(row=r, column=col)
        if money:
            cell.number_format = _MONEY
        if status:
            cell.font = _PAID_FONT if cell.value == "Paid" else _UNPAID_FONT


def build_workbook(registrations: list[dict], sponsors: list[dict], class_order: list[str]) -> bytes:
    wb = Workbook()
    order = {name: i for i, name in enumerate(class_order)}
    riders = sorted(registrations, key=_by_name)

    # 1. Roster by class: what the organizer calls riders from.
    entries = []
    for reg in riders:
        for cls in reg.get("classes") or []:
            entries.append((order.get(cls, len(order)), cls, reg))
    entries.sort(key=lambda e: (e[0], e[1], _by_name(e[2])))
    roster_rows = []
    numbers: dict[str, int] = {}
    for _, cls, reg in entries:
        numbers[cls] = numbers.get(cls, 0) + 1
        roster_rows.append(
            [
                cls,
                numbers[cls],
                reg.get("rider_name", ""),
                reg.get("age"),
                reg.get("parent_guardian") or "",
                reg.get("phone", ""),
                reg.get("emergency_name", ""),
                reg.get("emergency_relationship", ""),
                reg.get("emergency_phone", ""),
                _status(reg),
                _method(reg),
                _waiver(reg),
                _teammate(reg),
                "",
            ]
        )
    ws = _sheet(
        wb,
        "Roster by class",
        [
            ("Class", 28), ("#", 5), ("Rider", 24), ("Age", 6), ("Parent / Guardian", 22),
            ("Phone", 16), ("Emergency contact", 22), ("Relationship", 14),
            ("Emergency phone", 16), ("Status", 10), ("Payment", 18), ("Waiver", 12),
            ("Teammate", 30), ("Checked in", 11),
        ],
        roster_rows,
        first=True,
    )
    _style_column(ws, "Status", len(roster_rows), status=True)

    # 2. One row per rider, with what they paid.
    rider_rows = [
        [
            reg.get("rider_name", ""),
            reg.get("age"),
            reg.get("date_of_birth", ""),
            "\n".join(reg.get("classes") or []),
            len(reg.get("classes") or []),
            _total(reg),
            _status(reg),
            _method(reg),
            reg.get("parent_guardian") or "",
            reg.get("email", ""),
            reg.get("phone", ""),
            reg.get("emergency_name", ""),
            reg.get("emergency_relationship", ""),
            reg.get("emergency_phone", ""),
            _waiver(reg),
            _teammate(reg),
            _date(reg.get("created_at")),
        ]
        for reg in riders
    ]
    ws = _sheet(
        wb,
        "Riders",
        [
            ("Rider", 24), ("Age", 6), ("Date of birth", 13), ("Classes", 30), ("Entries", 8),
            ("Total", 10), ("Status", 10), ("Payment", 18), ("Parent / Guardian", 22),
            ("Email", 28), ("Phone", 16), ("Emergency contact", 22), ("Relationship", 14),
            ("Emergency phone", 16), ("Waiver", 12), ("Teammate", 30), ("Registered", 12),
        ],
        rider_rows,
    )
    _style_column(ws, "Total", len(rider_rows), money=True)
    _style_column(ws, "Status", len(rider_rows), status=True)
    if rider_rows:
        last = len(rider_rows) + 2
        ws.cell(row=last, column=1, value="Total").font = _TOTAL_FONT
        ws.cell(row=last, column=5, value=f"=SUM(E2:E{last - 1})").font = _TOTAL_FONT
        total = ws.cell(row=last, column=6, value=f"=SUM(F2:F{last - 1})")
        total.font = _TOTAL_FONT
        total.number_format = _MONEY

    # 3. Sponsors.
    sponsor_rows = [
        [
            s.get("business_name", ""),
            s.get("contact_name", ""),
            s.get("email", ""),
            s.get("phone", ""),
            s.get("tier", ""),
            _total(s) or None,
            _status(s) if s.get("total") else "",
            _method(s) if _paid(s) else "",
            s.get("message") or "",
            _date(s.get("created_at")),
        ]
        for s in sorted(sponsors, key=lambda s: (s.get("business_name") or "").casefold())
    ]
    ws = _sheet(
        wb,
        "Sponsors",
        [
            ("Business", 28), ("Contact", 22), ("Email", 28), ("Phone", 16), ("Level", 18),
            ("Amount", 10), ("Status", 10), ("Payment", 18), ("Message", 40), ("Submitted", 12),
        ],
        sponsor_rows,
    )
    _style_column(ws, "Amount", len(sponsor_rows), money=True)
    _style_column(ws, "Status", len(sponsor_rows), status=True)
    if sponsor_rows:
        last = len(sponsor_rows) + 2
        ws.cell(row=last, column=1, value="Total").font = _TOTAL_FONT
        total = ws.cell(row=last, column=6, value=f"=SUM(F2:F{last - 1})")
        total.font = _TOTAL_FONT
        total.number_format = _MONEY

    out = BytesIO()
    wb.save(out)
    return out.getvalue()
