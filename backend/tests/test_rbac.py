"""Role-based access inside clinics: staff titles and permissions, staff
onboarding with invitation codes, several memberships per account, clinic
switching, specialist scoping, invitation life cycle, guardian verification
records, referral-scoped access and the clinic audit trail.

All data is synthetic.
"""

import json
from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest
from sqlalchemy import create_engine, inspect, text

from app.core.database import SessionLocal
from app.core.migrations import upgrade
from app.models import ClinicalAuditLog, ClinicInvitation, User
from app.services import permissions as P
from test_clinics import (
    PASSWORD,
    admin_token,
    adult_with_baseline,
    auth,
    child_payload,
    client,
    connect_by_code,
    make_staff,
    new_clinic,
    register,
    unique_email,
)


# ---------------------------------------------------------------- helpers


def member(clinic_id: int, title: str, *, specialty=None, permissions=None,
           account: str = "staff") -> tuple[str, str]:
    """A new staff account added to the clinic with this title."""
    token, email = make_staff(account)
    body = {"email": email, "role": title, "credentials_confirmed": True}
    if specialty:
        body["specialty"] = specialty
    if permissions is not None:
        body["permissions"] = permissions
    added = client.post(f"/api/clinics/{clinic_id}/members", headers=auth(admin_token()), json=body)
    assert added.status_code == 201, added.text
    return token, email


def user_id(email: str) -> int:
    db = SessionLocal()
    try:
        return db.query(User).filter(User.email == email).one().id
    finally:
        db.close()


def submit_child_screening(parent: str, child_id: int) -> int:
    response = client.post(
        "/api/screening/child",
        headers=auth(parent),
        json={"child_id": child_id, "answers": {"motor_1": "Yes"}, "submission_id": uuid4().hex},
    )
    assert response.status_code == 200, response.text
    return response.json()["screening"]["id"]


def linked_child(clinic_id: int, inviter: str, name: str = "Synthetic Child") -> tuple[str, int]:
    """A guardian with a child profile connected to the clinic."""
    parent, _ = register("parent")
    created = client.post("/api/users/profile", headers=auth(parent), json=child_payload(name))
    assert created.status_code == 200, created.text
    child_id = created.json()["profile"]["id"]
    connect_by_code(inviter, clinic_id, parent, "child", person_id=child_id)
    return parent, child_id


def queue(token: str, clinic_header=None) -> set[int]:
    headers = auth(token)
    if clinic_header is not None:
        headers["X-Clinic-Id"] = str(clinic_header)
    response = client.get("/api/doctor/review-queue", headers=headers, params={"status": "all"})
    assert response.status_code == 200, response.text
    return {item["person_id"] for item in response.json()["items"]}


def staff_invite(clinic_id: int, token: str, **body) -> dict:
    response = client.post(f"/api/clinics/{clinic_id}/staff-invitations", headers=auth(token), json=body)
    assert response.status_code == 201, response.text
    return response.json()


def audit_rows(**filters) -> list[ClinicalAuditLog]:
    db = SessionLocal()
    try:
        return db.query(ClinicalAuditLog).filter_by(**filters).all()
    finally:
        db.close()


# ------------------------------------------------------- permission model


def test_non_clinical_titles_can_never_hold_clinical_permissions():
    for title, spec in P.TITLES.items():
        if not spec["clinical"]:
            assert not (P.default_permissions(title) & P.CLINICAL_PERMISSIONS)
            with pytest.raises(ValueError):
                P.validate_permissions(title, [P.RECORDS_VIEW])
    with pytest.raises(ValueError):
        P.validate_permissions(P.SCREENING_ASSISTANT, [P.REVIEWS_DECIDE])
    with pytest.raises(ValueError):
        P.validate_permissions(P.DOCTOR, ["made.up"])
    # Stored permissions beyond the ceiling are ignored, not honoured.
    assert P.RECORDS_VIEW not in P.effective_permissions(P.RECEPTIONIST, [P.RECORDS_VIEW])
    assert P.normalise_title("CLINICIAN") == P.DOCTOR


def test_manager_cannot_grant_clinical_permissions_to_front_desk():
    clinic = new_clinic()
    manager, _ = member(clinic, "CLINIC_ADMIN")
    _, desk_email = member(clinic, "RECEPTIONIST")
    desk_id = user_id(desk_email)
    refused = client.patch(
        f"/api/clinics/{clinic}/members/{desk_id}",
        headers=auth(manager),
        json={"permissions": ["patients.view_directory", "records.view"]},
    )
    assert refused.status_code == 422
    narrowed = client.patch(
        f"/api/clinics/{clinic}/members/{desk_id}",
        headers=auth(manager),
        json={"permissions": ["patients.view_directory"]},
    )
    assert narrowed.status_code == 200, narrowed.text
    assert narrowed.json()["permissions"] == ["patients.view_directory"]
    assert narrowed.json()["custom_permissions"] is True
    rows = audit_rows(action="clinic.member_updated", clinic_id=clinic)
    assert any(
        set(r.details.get("permissions_removed") or []) == {"guardians.verify", "patients.register"}
        for r in rows
    )


# ------------------------------------------------------- staff onboarding


def test_new_staff_member_signs_up_with_code_and_waits_for_approval():
    clinic = new_clinic()
    manager, _ = member(clinic, "CLINIC_ADMIN")
    desk, _ = member(clinic, "RECEPTIONIST")
    nurse_email = unique_email("nurse")

    assert client.post(
        f"/api/clinics/{clinic}/staff-invitations", headers=auth(desk), json={"title": "NURSE"}
    ).status_code == 403
    # No email or SMS provider is configured, so only in-person delivery works.
    assert client.post(
        f"/api/clinics/{clinic}/staff-invitations",
        headers=auth(manager),
        json={"title": "NURSE", "delivery_channel": "EMAIL", "invitee_email": nurse_email},
    ).status_code == 422

    invite = staff_invite(clinic, manager, title="NURSE", invitee_email=nurse_email)
    assert invite["status"] == "PENDING"
    assert invite["delivery_channel"] == "IN_PERSON"
    assert invite["created_by_name"] and invite["issued_by_name"]
    code = invite["code"]

    signup = {"name": "Synthetic Nurse", "email": unique_email("other"), "password": PASSWORD,
              "invitation_code": code}
    # The code is bound to one email.
    assert client.post("/api/auth/register-staff", json=signup).status_code == 404
    signup["email"] = nurse_email
    created = client.post("/api/auth/register-staff", json=signup)
    assert created.status_code == 201, created.text
    nurse = created.json()["token"]
    assert created.json()["user"]["role"] == "staff"
    assert created.json()["clinic"]["my_status"] == "PENDING_APPROVAL"

    # The code cannot be used twice.
    signup["email"] = nurse_email
    assert client.post("/api/auth/register-staff", json=signup).status_code == 404

    # Pending: no clinic access yet.
    assert client.get("/api/clinics", headers=auth(nurse)).json()["clinics"] == []
    pending = client.get("/api/clinics", headers=auth(nurse), params={"include_inactive": True}).json()
    assert pending["clinics"][0]["my_status"] == "PENDING_APPROVAL"
    assert client.get("/api/doctor/review-queue", headers=auth(nurse)).status_code == 403
    assert client.get(f"/api/clinics/{clinic}/patients", headers=auth(nurse)).status_code == 404

    nurse_id = user_id(nurse_email)
    assert client.post(f"/api/clinics/{clinic}/members/{nurse_id}/approve", headers=auth(desk), json={}).status_code == 403
    # A staff account (not a platform-created doctor) needs a credentials check.
    assert client.post(f"/api/clinics/{clinic}/members/{nurse_id}/approve", headers=auth(manager), json={}).status_code == 422
    approved = client.post(
        f"/api/clinics/{clinic}/members/{nurse_id}/approve",
        headers=auth(manager),
        json={"credentials_confirmed": True},
    )
    assert approved.status_code == 200, approved.text
    assert approved.json()["status"] == "ACTIVE"

    mine = client.get("/api/clinics", headers=auth(nurse)).json()["clinics"]
    assert [c["my_title"] for c in mine] == ["NURSE"]
    assert "records.view" in mine[0]["my_permissions"]
    assert "reviews.decide" not in mine[0]["my_permissions"]

    listed = client.get(f"/api/clinics/{clinic}/invitations", headers=auth(manager)).json()["invitations"]
    record = next(i for i in listed if i["id"] == invite["id"])
    assert record["status"] == "APPROVED"
    assert record["used_by_name"] == "Synthetic Nurse"
    assert record["approved_by_name"] and record["approved_at"]
    assert client.post("/api/auth/login", json={"email": nurse_email, "password": PASSWORD}).status_code == 200
    actions = {r.action for r in audit_rows(clinic_id=clinic)}
    assert {"invitation.created", "clinic.member_joined", "clinic.member_approved"} <= actions


def test_rejected_staff_request_gives_no_access():
    clinic = new_clinic()
    invite = staff_invite(clinic, admin_token(), title="RECEPTIONIST")
    email = unique_email("desk")
    created = client.post("/api/auth/register-staff", json={
        "name": "Synthetic Desk", "email": email, "password": PASSWORD, "invitation_code": invite["code"],
    })
    assert created.status_code == 201
    rejected = client.post(f"/api/clinics/{clinic}/members/{user_id(email)}/reject", headers=auth(admin_token()))
    assert rejected.status_code == 200 and rejected.json()["status"] == "REJECTED"
    token = created.json()["token"]
    assert client.get("/api/clinics", headers=auth(token)).json()["clinics"] == []
    assert client.get(f"/api/clinics/{clinic}/patients", headers=auth(token)).status_code == 404


def test_existing_account_joins_another_clinic_with_its_own_title():
    clinic_a, clinic_b = new_clinic("Clinic A"), new_clinic("Clinic B")
    doctor, doctor_email = member(clinic_a, "DOCTOR", account="doctor")

    assert client.post(
        f"/api/clinics/{clinic_b}/staff-invitations",
        headers=auth(admin_token()),
        json={"title": "SPECIALIST"},
    ).status_code == 422  # a specialist needs a specialty
    invite = staff_invite(clinic_b, admin_token(), title="SPECIALIST", specialty="Audiology")

    joined = client.post("/api/clinics/staff-invitations/redeem", headers=auth(doctor), json={"code": invite["code"]})
    assert joined.status_code == 200, joined.text
    assert joined.json()["status"] == "PENDING_APPROVAL"
    assert client.post(
        "/api/clinics/staff-invitations/redeem", headers=auth(doctor), json={"code": invite["code"]}
    ).status_code == 404

    approved = client.post(
        f"/api/clinics/{clinic_b}/members/{user_id(doctor_email)}/approve",
        headers=auth(admin_token()),
        json={},
    )
    assert approved.status_code == 200, approved.text

    mine = {c["id"]: c for c in client.get("/api/clinics", headers=auth(doctor)).json()["clinics"]}
    assert mine[clinic_a]["my_title"] == "DOCTOR"
    assert mine[clinic_b]["my_title"] == "SPECIALIST"
    assert mine[clinic_b]["my_specialty"] == "Audiology"

    # Joining again where already active is refused; no second account.
    again = staff_invite(clinic_a, admin_token(), title="NURSE")
    assert client.post(
        "/api/clinics/staff-invitations/redeem", headers=auth(doctor), json={"code": again["code"]}
    ).status_code == 409
    assert client.post("/api/auth/register-staff", json={
        "name": "Duplicate", "email": doctor_email, "password": PASSWORD, "invitation_code": again["code"],
    }).status_code == 409
    db = SessionLocal()
    try:
        assert db.query(User).filter(User.email == doctor_email).count() == 1
    finally:
        db.close()


# ------------------------------------------------------- clinic switching


def test_clinic_header_limits_a_request_to_one_clinic():
    clinic_a, clinic_b, clinic_c = new_clinic("A"), new_clinic("B"), new_clinic("C")
    doctor, email = member(clinic_a, "DOCTOR", account="doctor")
    client.post(f"/api/clinics/{clinic_b}/members", headers=auth(admin_token()),
                json={"email": email, "role": "DOCTOR"})
    patient_a, person_a, _ = adult_with_baseline("Synthetic A")
    patient_b, person_b, _ = adult_with_baseline("Synthetic B")
    connect_by_code(doctor, clinic_a, patient_a, "adult")
    connect_by_code(doctor, clinic_b, patient_b, "adult")

    assert {person_a, person_b} <= queue(doctor)
    in_a = queue(doctor, clinic_a)
    assert person_a in in_a and person_b not in in_a
    in_b = queue(doctor, clinic_b)
    assert person_b in in_b and person_a not in in_b
    # Acting in a clinic they do not belong to (or an invalid id): no records.
    for header in (str(clinic_c), "not-a-number"):
        response = client.get("/api/doctor/review-queue",
                              headers={**auth(doctor), "X-Clinic-Id": header})
        assert response.status_code == 403

    # Acting in clinic A, the doctor cannot act for clinic B.
    headers = {**auth(doctor), "X-Clinic-Id": str(clinic_a)}
    assert client.get(f"/api/clinics/{clinic_b}/patients", headers=headers).status_code == 404
    assert client.get(f"/api/clinics/{clinic_a}/patients", headers=headers).status_code == 200
    # The clinic list still offers every clinic to switch to.
    assert {c["id"] for c in client.get("/api/clinics", headers=headers).json()["clinics"]} == {clinic_a, clinic_b}


def test_suspended_membership_loses_access_and_patients_stay_isolated():
    clinic_a, clinic_b = new_clinic(), new_clinic()
    doctor_a, email_a = member(clinic_a, "DOCTOR", account="doctor")
    doctor_b, _ = member(clinic_b, "DOCTOR", account="doctor")
    parent, child_id = linked_child(clinic_a, doctor_a)
    screening = submit_child_screening(parent, child_id)

    assert client.get(f"/api/clinics/{clinic_a}/patients", headers=auth(doctor_b)).status_code == 404
    assert client.get(f"/api/doctor/screening/{screening}", headers=auth(doctor_b)).status_code == 404
    assert client.get(f"/api/doctor/screening/{screening}", headers=auth(doctor_a)).status_code == 200

    suspended = client.patch(
        f"/api/clinics/{clinic_a}/members/{user_id(email_a)}",
        headers=auth(admin_token()),
        json={"status": "SUSPENDED"},
    )
    assert suspended.status_code == 200 and suspended.json()["status"] == "SUSPENDED"
    assert client.get(f"/api/doctor/screening/{screening}", headers=auth(doctor_a)).status_code == 404
    assert client.get("/api/clinics", headers=auth(doctor_a)).json()["clinics"] == []
    assert audit_rows(action="clinic.member_suspended", clinic_id=clinic_a)


# --------------------------------------------- what each title can reach


def test_front_desk_and_administrators_never_see_clinical_information():
    clinic = new_clinic()
    doctor, _ = member(clinic, "DOCTOR", account="doctor")
    desk, _ = member(clinic, "RECEPTIONIST")
    clinic_admin, _ = member(clinic, "CLINIC_ADMIN")
    assistant, _ = member(clinic, "SCREENING_ASSISTANT")
    parent, child_id = linked_child(clinic, doctor)
    screening = submit_child_screening(parent, child_id)

    for token in (desk, clinic_admin, assistant):
        assert client.get(f"/api/doctor/screening/{screening}", headers=auth(token)).status_code == 404
        assert client.get("/api/doctor/review-queue", headers=auth(token)).status_code == 403
        assert client.get("/api/doctor/dashboard", headers=auth(token)).status_code == 403
        child_queue = client.get("/api/screening/clinician/child-queue", headers=auth(token))
        assert child_queue.status_code in (200, 403)
        if child_queue.status_code == 200:
            assert all(item["id"] != screening for item in child_queue.json()["queue"])
        assert client.post(
            f"/api/screening/clinician/child-review/{screening}",
            headers=auth(token),
            json={"decision": "MONITOR", "clinician_note": "Synthetic.", "next_action": "Synthetic.", "risk": "NOT_ASSESSED"},
        ).status_code in (403, 404)
        assert client.post(
            f"/api/doctor/referral/{child_id}",
            headers=auth(token),
            json={"specialty": "Speech", "reason": "Synthetic reason."},
        ).status_code in (403, 404)
        referrals = client.get("/api/screening/referrals", headers=auth(token))
        assert referrals.status_code in (200, 403)

    # The directory shows administrative details only.
    directory = client.get(f"/api/clinics/{clinic}/patients", headers=auth(desk))
    assert directory.status_code == 200
    row = next(p for p in directory.json()["patients"] if p["person_id"] == child_id)
    assert not {"risk", "scores", "status", "answers", "ai_summary"} & set(row)
    assert client.post(
        f"/api/clinics/{clinic}/referrals",
        headers=auth(desk),
        json={"person_id": child_id, "to_clinic_id": new_clinic(), "reason": "Synthetic.",
              "consent_attested": True},
    ).status_code == 403

    # Registration source depends on whether the title is clinical.
    def register_patient(token):
        response = client.post(f"/api/clinics/{clinic}/patients", headers=auth(token), json={
            "profile_type": "adult", "name": "Synthetic Registered", "date_of_birth": "1960-01-15",
            "sex": "Female", "consent_attested": True,
        })
        assert response.status_code == 201, response.text
        return response.json()["person_id"]

    desk_patient, doctor_patient = register_patient(desk), register_patient(doctor)
    sources = {p["person_id"]: p["source"] for p in
               client.get(f"/api/clinics/{clinic}/patients", headers=auth(desk)).json()["patients"]}
    assert sources[desk_patient] == "CLINIC_REGISTRATION"
    assert sources[doctor_patient] == "CLINICIAN_REGISTRATION"


def test_nurse_reads_records_but_cannot_record_clinical_decisions():
    clinic = new_clinic()
    doctor, _ = member(clinic, "DOCTOR", account="doctor")
    nurse, _ = member(clinic, "NURSE")
    parent, child_id = linked_child(clinic, doctor)
    screening = submit_child_screening(parent, child_id)
    assert client.get(f"/api/doctor/screening/{screening}", headers=auth(nurse)).status_code == 200
    assert client.post(
        f"/api/screening/clinician/child-review/{screening}",
        headers=auth(nurse),
        json={"decision": "MONITOR", "clinician_note": "Synthetic.", "next_action": "Synthetic.", "risk": "NOT_ASSESSED"},
    ).status_code == 403
    assert client.post(
        f"/api/doctor/referral/{child_id}",
        headers=auth(nurse),
        json={"specialty": "Speech", "reason": "Synthetic reason."},
    ).status_code == 403
    assert client.post(
        f"/api/screening/clinician/child-review/{screening}",
        headers=auth(doctor),
        json={"decision": "MONITOR", "clinician_note": "Synthetic.", "next_action": "Synthetic.", "risk": "NOT_ASSESSED"},
    ).status_code == 200


def test_specialist_sees_only_cases_referred_in_their_specialty():
    clinic = new_clinic()
    doctor, _ = member(clinic, "DOCTOR", account="doctor")
    speech, _ = member(clinic, "SPECIALIST", specialty="Speech", account="doctor")
    hearing, _ = member(clinic, "SPECIALIST", specialty="Audiology", account="doctor")
    parent, child_id = linked_child(clinic, doctor)
    screening = submit_child_screening(parent, child_id)

    assert client.get(f"/api/doctor/screening/{screening}", headers=auth(speech)).status_code == 404
    referred = client.post(
        f"/api/doctor/referral/{child_id}",
        headers=auth(doctor),
        json={"specialty": "Speech", "reason": "Synthetic reason."},
    )
    assert referred.status_code in (200, 201), referred.text
    assert client.get(f"/api/doctor/screening/{screening}", headers=auth(speech)).status_code == 200
    assert client.get(f"/api/doctor/screening/{screening}", headers=auth(hearing)).status_code == 404


# ------------------------------------------------- invitation life cycle


def test_codes_expire_can_be_revoked_and_regenerated_and_work_once():
    clinic = new_clinic()
    doctor, _ = member(clinic, "DOCTOR", account="doctor")
    desk, _ = member(clinic, "RECEPTIONIST")
    parent, _ = register("parent")
    child_id = client.post("/api/users/profile", headers=auth(parent),
                           json=child_payload("Synthetic Code Child")).json()["profile"]["id"]

    def redeem(code):
        return client.post("/api/clinics/invitations/redeem", headers=auth(parent),
                           json={"code": code, "person_id": child_id, "consent": True})

    first = client.post(f"/api/clinics/{clinic}/invitations", headers=auth(desk),
                        json={"profile_type": "child"}).json()
    db = SessionLocal()
    try:
        row = db.query(ClinicInvitation).get(first["id"])
        row.expires_at = datetime.now(timezone.utc) - timedelta(minutes=1)
        db.commit()
    finally:
        db.close()
    assert redeem(first["code"]).status_code == 404
    listed = {i["id"]: i for i in client.get(f"/api/clinics/{clinic}/invitations", headers=auth(desk)).json()["invitations"]}
    assert listed[first["id"]]["status"] == "EXPIRED"

    second = client.post(f"/api/clinics/{clinic}/invitations/{first['id']}/regenerate", headers=auth(desk), json={})
    assert second.status_code == 201, second.text
    second = second.json()
    assert second["regenerated_from_id"] == first["id"]
    assert second["code"] != first["code"]

    assert client.post(f"/api/clinics/{clinic}/invitations/{second['id']}/revoke", headers=auth(desk)).status_code == 200
    assert client.post(f"/api/clinics/{clinic}/invitations/{second['id']}/revoke", headers=auth(desk)).status_code == 409
    assert redeem(second["code"]).status_code == 404

    third = client.post(f"/api/clinics/{clinic}/invitations/{second['id']}/regenerate", headers=auth(desk), json={}).json()
    assert redeem(third["code"]).status_code == 200
    assert redeem(third["code"]).status_code == 404  # used
    assert client.post(
        f"/api/clinics/{clinic}/invitations/{third['id']}/regenerate", headers=auth(desk), json={}
    ).status_code == 409

    # Staff codes and patient codes are not interchangeable.
    staff_code = staff_invite(clinic, admin_token(), title="NURSE")["code"]
    assert redeem(staff_code).status_code == 404
    patient_code = client.post(f"/api/clinics/{clinic}/invitations", headers=auth(desk),
                               json={"profile_type": "child"}).json()["code"]
    assert client.post("/api/clinics/staff-invitations/redeem", headers=auth(doctor),
                       json={"code": patient_code}).status_code == 404

    # Front desk sees patient codes only; staff codes need members.manage.
    kinds = {i["kind"] for i in client.get(f"/api/clinics/{clinic}/invitations", headers=auth(desk)).json()["invitations"]}
    assert "STAFF_JOIN" not in kinds
    assert {"invitation.regenerated", "invitation.revoked"} <= {r.action for r in audit_rows(clinic_id=clinic)}


# ------------------------------------------------ guardian verification


def test_guardian_verification_is_recorded_by_staff_and_can_be_revoked():
    clinic = new_clinic()
    other_clinic = new_clinic()
    doctor, _ = member(clinic, "DOCTOR", account="doctor")
    other_doctor, _ = member(other_clinic, "DOCTOR", account="doctor")
    desk, _ = member(clinic, "RECEPTIONIST")
    assistant, _ = member(clinic, "SCREENING_ASSISTANT")
    parent, child_id = linked_child(clinic, doctor)
    connect_by_code(other_doctor, other_clinic, parent, "child", person_id=child_id)

    def guardian_status():
        children = client.get("/api/users/children", headers=auth(parent)).json()["children"]
        return next(c for c in children if c["id"] == child_id)["guardian_verification"]

    assert guardian_status()["status"] == "SELF_DECLARED"
    assert guardian_status()["self_declared"]["guardian_name"] == "Synthetic Guardian"

    url = f"/api/clinics/{clinic}/patients/{child_id}/guardian-verification"
    body = {"guardian_name": "Synthetic Guardian", "relationship": "Mother",
            "method": "IN_PERSON_ID_CHECK", "notes": "Synthetic note.", "confirmed": False}
    assert client.post(url, headers=auth(desk), json=body).status_code == 400
    body["confirmed"] = True
    assert client.post(url, headers=auth(assistant), json=body).status_code == 403
    verified = client.post(url, headers=auth(desk), json=body)
    assert verified.status_code == 200, verified.text
    status = guardian_status()
    assert status["status"] == "VERIFIED_BY_CLINIC"
    assert status["verified_by_name"] and status["verified_at"] and status["clinic_name"]
    assert status["relationship"] == "Mother"
    assert "notes" not in status

    records_url = f"/api/clinics/{clinic}/patients/{child_id}/guardian-verifications"
    records = client.get(records_url, headers=auth(desk)).json()["records"]
    assert records[0]["notes"] == "Synthetic note."
    other = client.get(
        f"/api/clinics/{other_clinic}/patients/{child_id}/guardian-verifications", headers=auth(other_doctor)
    ).json()["records"]
    assert other[0]["notes"] is None  # another clinic's notes stay private

    revoke = f"{records_url}/{records[0]['id']}/revoke"
    assert client.post(
        f"/api/clinics/{other_clinic}/patients/{child_id}/guardian-verifications/{records[0]['id']}/revoke",
        headers=auth(other_doctor), json={},
    ).status_code == 404  # only the recording clinic can withdraw it
    assert client.post(revoke, headers=auth(desk), json={"reason": "Recorded in error."}).status_code == 200
    assert client.post(revoke, headers=auth(desk), json={}).status_code == 409
    assert guardian_status()["status"] == "SELF_DECLARED"
    records = client.get(records_url, headers=auth(desk)).json()["records"]
    assert records[0]["status"] == "REVOKED" and records[0]["revoked_by_name"]
    actions = {r.action for r in audit_rows(person_id=child_id, clinic_id=clinic)}
    assert {"guardian.verified", "guardian.verification_revoked"} <= actions


# --------------------------------------------------- referral-scoped access


def test_referral_shares_selected_screenings_until_guardian_allows_full_history():
    sending, receiving = new_clinic("Sending"), new_clinic("Receiving")
    referrer, _ = member(sending, "DOCTOR", account="doctor")
    receiver, _ = member(receiving, "DOCTOR", account="doctor")
    receiving_admin, _ = member(receiving, "CLINIC_ADMIN")
    receiving_desk, _ = member(receiving, "RECEPTIONIST")
    parent, child_id = linked_child(sending, referrer)
    older = submit_child_screening(parent, child_id)
    shared = submit_child_screening(parent, child_id)

    body = {"person_id": child_id, "to_clinic_id": receiving, "reason": "Synthetic reason.",
            "specialty": "Speech", "consent_attested": True, "share_screening_ids": [999999]}
    assert client.post(f"/api/clinics/{sending}/referrals", headers=auth(referrer), json=body).status_code == 422
    body["share_screening_ids"] = [shared]
    created = client.post(f"/api/clinics/{sending}/referrals", headers=auth(referrer), json=body)
    assert created.status_code == 201, created.text
    referral_id = created.json()["id"]
    assert created.json()["shared_screening_count"] == 1

    # Non-clinical staff see the referral without its clinical reason.
    incoming = client.get("/api/clinics/referrals/list", headers=auth(receiving_admin)).json()["referrals"]
    assert [r["reason"] for r in incoming if r["id"] == referral_id] == [None]
    incoming = client.get("/api/clinics/referrals/list", headers=auth(receiver)).json()["referrals"]
    assert [r["reason"] for r in incoming if r["id"] == referral_id] == ["Synthetic reason."]
    assert client.post(f"/api/clinics/referrals/{referral_id}/accept", headers=auth(receiving_desk)).status_code == 403
    assert client.post(f"/api/clinics/referrals/{referral_id}/accept", headers=auth(receiver)).status_code == 200

    detail = client.get(f"/api/doctor/screening/{shared}", headers=auth(receiver))
    assert detail.status_code == 200
    assert detail.json()["access_scope"] == "REFERRAL"
    assert client.get(f"/api/doctor/screening/{older}", headers=auth(receiver)).status_code == 404
    assert client.get(f"/api/doctor/screening/{older}", headers=auth(referrer)).status_code == 200
    newer = submit_child_screening(parent, child_id)
    assert client.get(f"/api/doctor/screening/{newer}", headers=auth(receiver)).status_code == 200

    overview = client.get("/api/clinics/mine/overview", headers=auth(parent)).json()
    profile = next(p for p in overview["profiles"] if p["id"] == child_id)
    link = next(c for c in profile["clinics"] if c["clinic_id"] == receiving)
    assert link["access_scope"] == "REFERRAL"

    stranger, _ = register("parent")
    assert client.post(f"/api/clinics/links/{link['link_id']}/full-access", headers=auth(stranger),
                       json={"consent": True}).status_code == 404
    assert client.post(f"/api/clinics/links/{link['link_id']}/full-access", headers=auth(parent),
                       json={"consent": False}).status_code == 400
    assert client.post(f"/api/clinics/links/{link['link_id']}/full-access", headers=auth(parent),
                       json={"consent": True}).status_code == 200
    assert client.post(f"/api/clinics/links/{link['link_id']}/full-access", headers=auth(parent),
                       json={"consent": True}).status_code == 409
    assert client.get(f"/api/doctor/screening/{older}", headers=auth(receiver)).status_code == 200
    assert audit_rows(action="clinic_link.scope_changed", clinic_id=receiving)
    viewed = audit_rows(action="record.viewed", person_id=child_id, clinic_id=receiving)
    assert any(r.details.get("access_scope") == "REFERRAL" for r in viewed)


# ------------------------------------------------------------ audit trail


def test_clinic_audit_log_is_limited_to_the_clinic_and_to_audit_viewers():
    clinic_a, clinic_b = new_clinic(), new_clinic()
    manager, _ = member(clinic_a, "CLINIC_ADMIN")
    doctor, _ = member(clinic_a, "DOCTOR", account="doctor")
    desk, desk_email = member(clinic_a, "RECEPTIONIST")
    manager_b, _ = member(clinic_b, "CLINIC_ADMIN")
    parent, child_id = linked_child(clinic_a, doctor)
    screening = submit_child_screening(parent, child_id)
    assert client.get(f"/api/doctor/screening/{screening}", headers=auth(doctor)).status_code == 200
    client.patch(f"/api/clinics/{clinic_a}/members/{user_id(desk_email)}", headers=auth(manager),
                 json={"permissions": ["patients.view_directory"]})

    log = client.get(f"/api/clinics/{clinic_a}/audit-log", headers=auth(manager))
    assert log.status_code == 200
    entries = log.json()["entries"]
    assert {e["clinic_id"] for e in entries} == {clinic_a}
    actions = {e["action"] for e in entries}
    assert {"record.viewed", "clinic.member_updated", "clinic_link.consented"} <= actions
    assert client.get(f"/api/clinics/{clinic_a}/audit-log", headers=auth(desk)).status_code == 403
    assert client.get(f"/api/clinics/{clinic_a}/audit-log", headers=auth(doctor)).status_code == 403
    assert client.get(f"/api/clinics/{clinic_a}/audit-log", headers=auth(manager_b)).status_code == 404


# ------------------------------------------------------------- migrations


def test_upgrade_adds_columns_to_a_database_from_the_previous_version(tmp_path):
    engine = create_engine(f"sqlite:///{(tmp_path / 'old.db').as_posix()}")
    with engine.begin() as conn:
        conn.execute(text("CREATE TABLE users (id INTEGER PRIMARY KEY, role VARCHAR(20))"))
        conn.execute(text(
            "CREATE TABLE clinic_memberships (id INTEGER PRIMARY KEY, clinic_id INTEGER, "
            "user_id INTEGER, role VARCHAR(30), is_active BOOLEAN, created_by INTEGER, created_at DATETIME)"
        ))
        conn.execute(text(
            "CREATE TABLE patient_clinic_links (id INTEGER PRIMARY KEY, person_id INTEGER, clinic_id INTEGER)"
        ))
        conn.execute(text("INSERT INTO users VALUES (1, 'doctor'), (2, 'doctor')"))
        conn.execute(text(
            "INSERT INTO clinic_memberships VALUES (1, 1, 1, 'CLINIC_ADMIN', 1, NULL, NULL), "
            "(2, 1, 2, 'CLINICIAN', 0, NULL, NULL)"
        ))
        conn.execute(text("INSERT INTO patient_clinic_links VALUES (1, 5, 1)"))

    changes = upgrade(engine)
    assert "clinic_memberships.permissions" in changes
    assert "patient_clinic_links.access_scope" in changes
    columns = {c["name"] for c in inspect(engine).get_columns("clinic_memberships")}
    assert {"permissions", "status", "specialty", "approved_by"} <= columns

    with engine.connect() as conn:
        rows = {r.id: r for r in conn.execute(text("SELECT * FROM clinic_memberships"))}
        scope = conn.execute(text("SELECT access_scope FROM patient_clinic_links")).scalar()
    # The earlier clinic administrator was a doctor who managed members: keep both.
    assert rows[1].role == "DOCTOR"
    kept = set(json.loads(rows[1].permissions))
    assert {P.MEMBERS_MANAGE, P.RECORDS_VIEW} <= kept
    assert rows[1].status == "ACTIVE"
    assert rows[2].role == "DOCTOR" and rows[2].status == "REMOVED"
    assert scope == "FULL"

    # Running again changes nothing, and new CLINIC_ADMIN rows stay as they are.
    with engine.begin() as conn:
        conn.execute(text(
            "INSERT INTO clinic_memberships (id, clinic_id, user_id, role, is_active, status) "
            "VALUES (3, 2, 1, 'CLINIC_ADMIN', 1, 'ACTIVE')"
        ))
    assert upgrade(engine) == []
    with engine.connect() as conn:
        assert conn.execute(text("SELECT role FROM clinic_memberships WHERE id = 3")).scalar() == "CLINIC_ADMIN"
