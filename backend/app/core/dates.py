"""Shared date-of-birth parsing and age calculation."""
from datetime import date, datetime
from typing import Optional

# ISO first. Day-first formats are accepted because that is how dates are
# written in the UAE and UK; month-first (US) is deliberately not accepted,
# because 03/04/2022 would be ambiguous.
DOB_FORMATS = ("%Y-%m-%d", "%Y/%m/%d", "%d/%m/%Y", "%d-%m-%Y", "%d.%m.%Y")


def parse_dob(value: Optional[str]) -> Optional[date]:
    if not value:
        return None
    text = str(value).strip()[:10] if "T" in str(value) else str(value).strip()
    for fmt in DOB_FORMATS:
        try:
            return datetime.strptime(text, fmt).date()
        except ValueError:
            continue
    return None


def age_in_months(dob: date, today: Optional[date] = None) -> int:
    today = today or date.today()
    months = (today.year - dob.year) * 12 + today.month - dob.month
    if today.day < dob.day:
        months -= 1
    return months


def age_in_years(dob: date, today: Optional[date] = None) -> int:
    today = today or date.today()
    years = today.year - dob.year
    if (today.month, today.day) < (dob.month, dob.day):
        years -= 1
    return years
