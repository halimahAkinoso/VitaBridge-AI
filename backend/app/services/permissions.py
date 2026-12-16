"""Clinic role-based access control (RBAC).

A clinic membership has a *title* (what the person is: Doctor, Nurse,
Receptionist, ...) and a set of *permissions* (what they may do in that
clinic). Titles supply default permissions and a ceiling: a clinic
administrator can adjust a member's permissions, but only within what the
title allows. Clinical permissions are never available to non-clinical
titles, so a receptionist can never be granted access to screening results.

This module is the single source of truth. The mobile app and
docs/ROLES_AND_PERMISSIONS.md mirror it.
"""

from __future__ import annotations

from typing import Iterable, Optional

# --------------------------------------------------------------------------
# Permissions
# --------------------------------------------------------------------------

PATIENTS_DIRECTORY = "patients.view_directory"   # names, ages, link status
PATIENTS_REGISTER = "patients.register"          # register, claim and patient codes
PATIENTS_DISCHARGE = "patients.discharge"        # end a patient's link to the clinic
GUARDIANS_VERIFY = "guardians.verify"            # record an in-person guardian check
RECORDS_VIEW = "records.view"                    # screening answers, results, reviews, notes
REVIEWS_DECIDE = "reviews.decide"                # record clinical review decisions
REFERRALS_CREATE = "referrals.create"            # specialty referrals, referrals to clinics
FOLLOWUP_MANAGE = "followup.manage"              # update referral / follow-up status
SCREENING_CONDUCT = "screening.conduct"          # reserved: staff-assisted screening entry
CLINIC_REFERRALS_DECIDE = "clinic_referrals.decide"  # accept/decline incoming clinic referrals
MEMBERS_MANAGE = "members.manage"                # staff invitations, approvals, roles
AUDIT_VIEW = "audit.view"                        # the clinic's audit trail

PERMISSIONS: dict[str, dict] = {
    PATIENTS_DIRECTORY: {"label": "See the clinic's patient list", "clinical": False},
    PATIENTS_REGISTER: {"label": "Register and invite patients", "clinical": False},
    PATIENTS_DISCHARGE: {"label": "Discharge patients from the clinic", "clinical": False},
    GUARDIANS_VERIFY: {"label": "Record guardian verification", "clinical": False},
    CLINIC_REFERRALS_DECIDE: {"label": "Accept or decline referrals from other clinics", "clinical": False},
    MEMBERS_MANAGE: {"label": "Manage staff, invitations and permissions", "clinical": False},
    AUDIT_VIEW: {"label": "View the clinic's audit trail", "clinical": False},
    RECORDS_VIEW: {"label": "View screening records, results and clinical notes", "clinical": True},
    REVIEWS_DECIDE: {"label": "Record clinical review decisions", "clinical": True},
    REFERRALS_CREATE: {"label": "Make referrals", "clinical": True},
    FOLLOWUP_MANAGE: {"label": "Coordinate follow-up and referral status", "clinical": True},
    SCREENING_CONDUCT: {"label": "Conduct authorised screenings", "clinical": True},
}

CLINICAL_PERMISSIONS = frozenset(p for p, d in PERMISSIONS.items() if d["clinical"])

# --------------------------------------------------------------------------
# Titles
# --------------------------------------------------------------------------

CLINIC_ADMIN = "CLINIC_ADMIN"
DOCTOR = "DOCTOR"
NURSE = "NURSE"
SPECIALIST = "SPECIALIST"
RECEPTIONIST = "RECEPTIONIST"
SCREENING_ASSISTANT = "SCREENING_ASSISTANT"
LEGACY_CLINICIAN = "CLINICIAN"  # earlier name for DOCTOR; still accepted

_ADMINISTRATIVE = {PATIENTS_DIRECTORY, PATIENTS_REGISTER, GUARDIANS_VERIFY}

TITLES: dict[str, dict] = {
    CLINIC_ADMIN: {
        "label": "Clinic administrator",
        "clinical": False,
        "defaults": _ADMINISTRATIVE
        | {PATIENTS_DISCHARGE, MEMBERS_MANAGE, AUDIT_VIEW, CLINIC_REFERRALS_DECIDE},
        "allowed": _ADMINISTRATIVE
        | {PATIENTS_DISCHARGE, MEMBERS_MANAGE, AUDIT_VIEW, CLINIC_REFERRALS_DECIDE},
    },
    DOCTOR: {
        "label": "Doctor / clinician",
        "clinical": True,
        "defaults": _ADMINISTRATIVE
        | {RECORDS_VIEW, REVIEWS_DECIDE, REFERRALS_CREATE, FOLLOWUP_MANAGE,
           SCREENING_CONDUCT, CLINIC_REFERRALS_DECIDE},
        "allowed": set(PERMISSIONS),
    },
    SPECIALIST: {
        "label": "Specialist",
        "clinical": True,
        # Record access is further limited to cases in the specialty.
        "defaults": {PATIENTS_DIRECTORY, RECORDS_VIEW, REVIEWS_DECIDE,
                     REFERRALS_CREATE, FOLLOWUP_MANAGE},
        "allowed": set(PERMISSIONS),
    },
    NURSE: {
        "label": "Nurse",
        "clinical": True,
        "defaults": _ADMINISTRATIVE | {RECORDS_VIEW, FOLLOWUP_MANAGE, SCREENING_CONDUCT},
        "allowed": _ADMINISTRATIVE
        | {RECORDS_VIEW, FOLLOWUP_MANAGE, SCREENING_CONDUCT, CLINIC_REFERRALS_DECIDE,
           PATIENTS_DISCHARGE, AUDIT_VIEW},
    },
    RECEPTIONIST: {
        "label": "Receptionist / front desk",
        "clinical": False,
        "defaults": set(_ADMINISTRATIVE),
        "allowed": set(_ADMINISTRATIVE),
    },
    SCREENING_ASSISTANT: {
        "label": "Screening assistant",
        "clinical": True,
        # Supports screening workflows; no access to results or decisions.
        "defaults": {PATIENTS_DIRECTORY, SCREENING_CONDUCT},
        "allowed": {PATIENTS_DIRECTORY, SCREENING_CONDUCT, GUARDIANS_VERIFY},
    },
}

TITLE_CHOICES = tuple(TITLES)

# Records, decisions and clinical notes: never reachable by these titles,
# whatever permissions are stored.
for _title, _definition in TITLES.items():
    if not _definition["clinical"]:
        assert not (_definition["allowed"] & CLINICAL_PERMISSIONS), _title
assert not ({RECORDS_VIEW, REVIEWS_DECIDE} & TITLES[SCREENING_ASSISTANT]["allowed"])


def normalise_title(title: Optional[str]) -> str:
    if title == LEGACY_CLINICIAN or not title:
        return DOCTOR
    if title not in TITLES:
        raise ValueError(f"Unknown title: {title}")
    return title


def default_permissions(title: str) -> set[str]:
    return set(TITLES[normalise_title(title)]["defaults"])


def validate_permissions(title: str, permissions: Iterable[str]) -> list[str]:
    """Return the permissions sorted, or raise ValueError if any is unknown or
    above the title's ceiling."""
    title = normalise_title(title)
    requested = set(permissions)
    unknown = requested - set(PERMISSIONS)
    if unknown:
        raise ValueError(f"Unknown permissions: {', '.join(sorted(unknown))}")
    above = requested - TITLES[title]["allowed"]
    if above:
        raise ValueError(
            f"A {TITLES[title]['label'].lower()} cannot hold: {', '.join(sorted(above))}"
        )
    return sorted(requested)


def effective_permissions(title: Optional[str], stored: Optional[Iterable[str]]) -> set[str]:
    """What a membership may actually do. Stored permissions are intersected
    with the title's ceiling, so a bad row can never widen access."""
    title = normalise_title(title)
    base = default_permissions(title) if stored is None else set(stored)
    return base & TITLES[title]["allowed"]


def title_is_clinical(title: Optional[str]) -> bool:
    return bool(TITLES[normalise_title(title)]["clinical"])


def catalogue() -> dict:
    return {
        "permissions": [
            {"key": key, "label": value["label"], "clinical": value["clinical"]}
            for key, value in PERMISSIONS.items()
        ],
        "titles": [
            {
                "key": key,
                "label": value["label"],
                "clinical": value["clinical"],
                "defaults": sorted(value["defaults"]),
                "allowed": sorted(value["allowed"]),
            }
            for key, value in TITLES.items()
        ],
    }
