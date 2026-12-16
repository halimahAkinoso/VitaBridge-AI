"""Multi-clinic access: clinic scoping, the four ways a patient links to a
clinic, consent, withdrawal, guardians with several children and guardian
verification. All data is synthetic.
"""

from datetime import date
from uuid import uuid4

from fastapi.testclient import TestClient

from app.core.database import SessionLocal
from app.core.security import hash_password
from app.main import app
from app.models import ClinicalAuditLog, PatientClinicLink, User

client = TestClient(app)
PASSWORD = "Synthetic-Password-123"


def unique_email(prefix: str) -> str:
    return f"{prefix}.{uuid4().hex[:10]}@example.com"


def auth(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


def register(role: str, name: str = "Synthetic User") -> tuple[str, str]:
    email = unique_email(role)
    response = client.post(
        "/api/auth/register",
        json={"name": name, "email": email, "password": PASSWORD, "role": role},
    )
    assert response.status_code == 201, response.text
    return response.json()["token"], email


def make_staff(role: str) -> tuple[str, str]:
    email = unique_email(role)
    db = SessionLocal()
    try:
        db.add(
            User(
                name=f"Synthetic {role.title()}",
                email=email,
                role=role,
                password_hash=hash_password(PASSWORD),
            )
        )
        db.commit()
    finally:
        db.close()
    response = client.post("/api/auth/login", json={"email": email, "password": PASSWORD})
    assert response.status_code == 200, response.text
    return response.json()["token"], email


ADMIN, _ = None, None


def admin_token() -> str:
    global ADMIN
    if ADMIN is None:
        ADMIN, _ = make_staff("admin")
    return ADMIN


def new_clinic(name: str = "Synthetic Clinic") -> int:
    response = client.post(
        "/api/clinics",
        headers=auth(admin_token()),
        json={"name": f"{name} {uuid4().hex[:5]}", "location": "Synthetic City"},
    )
    assert response.status_code == 201, response.text
    return response.json()["id"]


def clinician_in(*clinic_ids: int, role: str = "CLINICIAN") -> str:
    token, email = make_staff("doctor")
    for clinic_id in clinic_ids:
        added = client.post(
            f"/api/clinics/{clinic_id}/members",
            headers=auth(admin_token()),
            json={"email": email, "role": role},
        )
        assert added.status_code == 201, added.text
    return token


def years_ago(years: int) -> str:
    today = date.today()
    return date(today.year - years, 1, 15).isoformat()


def months_ago(months: int) -> str:
    today = date.today()
    total = today.year * 12 + (today.month - 1) - months
    return date(total // 12, total % 12 + 1, 1).isoformat()


def child_payload(name: str, months: int = 24) -> dict:
    return {
        "profile_type": "child",
        "name": name,
        "date_of_birth": months_ago(months),
        "sex": "Female",
        "phone": "+971500000000",
        "consent": True,
        "guardian_name": "Synthetic Guardian",
        "relationship": "Mother",
    }


BASELINE = {
    "health_conditions": ["None"],
    "blood_pressure_history": "Normal",
    "sleep_quality": "Good",
    "physical_activity": "Moderate",
    "social_engagement": "Weekly",
    "mood": "Mostly positive",
    "memory_concerns": "None",
}


def adult_with_baseline(name: str = "Synthetic Adult") -> tuple[str, int, str]:
    token, email = register("adult", name)
    saved = client.put(
        "/api/screening/adult/profile",
        headers=auth(token),
        json={"name": name, "dob": years_ago(60), "sex": "Female", "language": "en"},
    )
    assert saved.status_code == 200, saved.text
    assert client.post(
        "/api/screening/adult/baseline", headers=auth(token), json=BASELINE
    ).status_code == 200
    return token, saved.json()["profile"]["id"], email


def connect_by_code(clinician: str, clinic_id: int, patient: str, profile_type: str,
                    person_id=None) -> dict:
    invite = client.post(
        f"/api/clinics/{clinic_id}/invitations",
        headers=auth(clinician),
        json={"profile_type": profile_type},
    )
    assert invite.status_code == 201, invite.text
    body = {"code": invite.json()["code"], "consent": True}
    if person_id is not None:
        body["person_id"] = person_id
    redeemed = client.post("/api/clinics/invitations/redeem", headers=auth(patient), json=body)
    assert redeemed.status_code == 200, redeemed.text
    return redeemed.json()


def queue_ids(token: str) -> set[int]:
    response = client.get(
        "/api/doctor/review-queue", headers=auth(token), params={"status": "all"}
    )
    assert response.status_code == 200, response.text
    return {item["person_id"] for item in response.json()["items"]}


# ---------------------------------------------------------------- scoping


def test_clinician_sees_only_patients_of_their_clinics():
    clinic_a, clinic_b = new_clinic("Clinic A"), new_clinic("Clinic B")
    doctor_a = clinician_in(clinic_a)
    doctor_b = clinician_in(clinic_b)
    doctor_both = clinician_in(clinic_a, clinic_b)
    patient, person_id, _ = adult_with_baseline("Synthetic Scoped Adult")

    # Before any link, nobody sees the patient.
    assert person_id not in queue_ids(doctor_a)
    review_body = {
        "decision": "FOLLOW_UP",
        "risk": "NOT_ASSESSED",
        "note": "Synthetic note.",
        "next_action": "Synthetic next step.",
    }
    assert client.post(
        f"/api/screening/clinician/adult-review/{person_id}",
        headers=auth(doctor_a),
        json=review_body,
    ).status_code == 404

    connect_by_code(doctor_b, clinic_b, patient, "adult")

    assert person_id not in queue_ids(doctor_a)
    assert person_id in queue_ids(doctor_b)
    assert person_id in queue_ids(doctor_both)  # member of two clinics
    assert client.post(
        f"/api/screening/clinician/adult-review/{person_id}",
        headers=auth(doctor_a),
        json=review_body,
    ).status_code == 404
    assert client.post(
        f"/api/screening/clinician/adult-review/{person_id}",
        headers=auth(doctor_b),
        json=review_body,
    ).status_code == 200

    stats_a = client.get("/api/doctor/dashboard", headers=auth(doctor_a)).json()["stats"]
    stats_b = client.get("/api/doctor/dashboard", headers=auth(doctor_b)).json()["stats"]
    assert stats_a["total_patients"] == 0
    assert stats_b["total_patients"] == 1


def test_child_records_and_referrals_are_clinic_scoped():
    clinic = new_clinic()
    insider = clinician_in(clinic)
    outsider = clinician_in(new_clinic())
    parent, _ = register("parent")
    assert client.post(
        "/api/users/profile", headers=auth(parent), json=child_payload("Synthetic Scoped Child")
    ).status_code == 200
    submitted = client.post(
        "/api/screening/child",
        headers=auth(parent),
        json={"answers": {"motor_1": "Yes"}, "submission_id": uuid4().hex},
    )
    screening_id = submitted.json()["screening"]["id"]
    child_id = submitted.json()["screening"]["person_id"]
    connect_by_code(insider, clinic, parent, "child", person_id=child_id)

    assert client.get(f"/api/doctor/screening/{screening_id}", headers=auth(outsider)).status_code == 404
    assert client.get(f"/api/doctor/screening/{screening_id}", headers=auth(insider)).status_code == 200
    outsider_queue = client.get("/api/screening/clinician/child-queue", headers=auth(outsider)).json()
    assert all(item["id"] != screening_id for item in outsider_queue["queue"])
    assert client.post(
        f"/api/doctor/referral/{child_id}",
        headers=auth(outsider),
        json={"specialty": "Speech", "reason": "Synthetic reason."},
    ).status_code == 404


def test_platform_admin_manages_clinics_but_cannot_read_records():
    admin = admin_token()
    assert client.get("/api/doctor/dashboard", headers=auth(admin)).status_code == 403
    assert client.get("/api/doctor/review-queue", headers=auth(admin)).status_code == 403
    clinic = new_clinic()
    parent, parent_email = register("parent")
    not_staff = client.post(
        f"/api/clinics/{clinic}/members",
        headers=auth(admin),
        json={"email": parent_email, "role": "CLINICIAN"},
    )
    assert not_staff.status_code == 422
    listed = client.get("/api/clinics", headers=auth(admin)).json()["clinics"]
    assert any(c["id"] == clinic for c in listed)
    # Patients cannot create clinics.
    assert client.post(
        "/api/clinics", headers=auth(parent), json={"name": "Not allowed"}
    ).status_code == 403


def test_clinic_admin_manages_members_and_clinician_cannot():
    clinic = new_clinic()
    lead = clinician_in(clinic, role="CLINIC_ADMIN")
    member = clinician_in(clinic)
    _, new_doctor_email = make_staff("doctor")
    assert client.post(
        f"/api/clinics/{clinic}/members",
        headers=auth(member),
        json={"email": new_doctor_email},
    ).status_code == 403
    assert client.post(
        f"/api/clinics/{clinic}/members",
        headers=auth(lead),
        json={"email": new_doctor_email},
    ).status_code == 201
    members = client.get(f"/api/clinics/{clinic}/members", headers=auth(lead)).json()["members"]
    lead_id = next(m["user_id"] for m in members if m["role"] == "CLINIC_ADMIN")
    # The only clinic administrator cannot remove themselves.
    assert client.patch(
        f"/api/clinics/{clinic}/members/{lead_id}",
        headers=auth(lead),
        json={"is_active": False},
    ).status_code == 409
    mine = client.get("/api/clinics", headers=auth(lead)).json()["clinics"]
    assert len(mine) == 1
    assert {k: mine[0][k] for k in ("id", "location", "is_active", "my_role", "my_status")} == {
        "id": clinic, "location": "Synthetic City", "is_active": True,
        "my_role": "CLINIC_ADMIN", "my_status": "ACTIVE",
    }
    # Clinic administrators are non-clinical: no record permissions.
    assert "records.view" not in mine[0]["my_permissions"]


# ---------------------------------------------- 1 & 2: clinic registration


def test_clinic_registers_child_and_guardian_claims_profile():
    clinic = new_clinic()
    lead = clinician_in(clinic, role="CLINIC_ADMIN")
    no_consent = client.post(
        f"/api/clinics/{clinic}/patients",
        headers=auth(lead),
        json={
            "profile_type": "child", "name": "Synthetic Registered Child",
            "date_of_birth": months_ago(20), "sex": "Male",
            "guardian_name": "Synthetic Guardian", "relationship": "Father",
            "consent_attested": False,
        },
    )
    assert no_consent.status_code == 400
    registered = client.post(
        f"/api/clinics/{clinic}/patients",
        headers=auth(lead),
        json={
            "profile_type": "child", "name": "Synthetic Registered Child",
            "date_of_birth": months_ago(20), "sex": "Male",
            "guardian_name": "Synthetic Guardian", "relationship": "Father",
            "consent_attested": True,
        },
    )
    assert registered.status_code == 201, registered.text
    code = registered.json()["claim_code"]
    child_id = registered.json()["person_id"]

    patients = client.get(f"/api/clinics/{clinic}/patients", headers=auth(lead)).json()["patients"]
    entry = next(p for p in patients if p["person_id"] == child_id)
    assert entry["source"] == "CLINIC_REGISTRATION"
    assert entry["claimed"] is False

    # An adult account cannot claim a child's profile, and the code survives.
    adult, _ = register("adult")
    wrong = client.post(
        "/api/clinics/invitations/redeem",
        headers=auth(adult),
        json={"code": code, "consent": True},
    )
    assert wrong.status_code == 409

    guardian, _ = register("parent", "Synthetic Claiming Guardian")
    claimed = client.post(
        "/api/clinics/invitations/redeem",
        headers=auth(guardian),
        json={"code": code.lower().replace("-", ""), "consent": True},
    )
    assert claimed.status_code == 200, claimed.text
    assert claimed.json()["status"] == "CLAIMED"

    children = client.get("/api/users/children", headers=auth(guardian)).json()["children"]
    assert [c["id"] for c in children] == [child_id]
    assert children[0]["guardian_verification"]["status"] == "SELF_DECLARED"

    # Single use.
    other, _ = register("parent")
    assert client.post(
        "/api/clinics/invitations/redeem",
        headers=auth(other),
        json={"code": code, "consent": True},
    ).status_code == 404

    db = SessionLocal()
    try:
        link = db.query(PatientClinicLink).filter_by(person_id=child_id, clinic_id=clinic).one()
        assert link.consent_basis == "GUARDIAN_ACCEPTED"
        actions = {
            row.action
            for row in db.query(ClinicalAuditLog).filter_by(person_id=child_id)
        }
        assert {"patient.registered", "profile.claimed"} <= actions
    finally:
        db.close()

    # The clinician can now verify the guardian in person.
    verified = client.post(
        f"/api/clinics/{clinic}/patients/{child_id}/guardian-verification",
        headers=auth(lead),
        json={"method": "IN_PERSON_ID_CHECK", "confirmed": True},
    )
    assert verified.status_code == 200, verified.text
    child = client.get("/api/users/children", headers=auth(guardian)).json()["children"][0]
    assert child["guardian_verification"]["status"] == "VERIFIED_BY_CLINIC"


def test_guardian_verification_requires_a_claimed_profile():
    clinic = new_clinic()
    doctor = clinician_in(clinic)
    registered = client.post(
        f"/api/clinics/{clinic}/patients",
        headers=auth(doctor),
        json={
            "profile_type": "child", "name": "Synthetic Unclaimed Child",
            "date_of_birth": months_ago(10), "sex": "Female",
            "guardian_name": "Synthetic Guardian", "relationship": "Mother",
            "consent_attested": True,
        },
    ).json()
    response = client.post(
        f"/api/clinics/{clinic}/patients/{registered['person_id']}/guardian-verification",
        headers=auth(doctor),
        json={"method": "IN_PERSON_ID_CHECK", "confirmed": True},
    )
    assert response.status_code == 409


def test_clinician_registration_of_adult_and_claim_rules():
    clinic = new_clinic()
    doctor = clinician_in(clinic)
    registered = client.post(
        f"/api/clinics/{clinic}/patients",
        headers=auth(doctor),
        json={
            "profile_type": "adult", "name": "Synthetic Registered Adult",
            "date_of_birth": years_ago(64), "sex": "Female", "consent_attested": True,
        },
    )
    assert registered.status_code == 201
    code = registered.json()["claim_code"]
    patients = client.get(f"/api/clinics/{clinic}/patients", headers=auth(doctor)).json()["patients"]
    assert next(p for p in patients if p["person_id"] == registered.json()["person_id"])[
        "source"
    ] == "CLINICIAN_REGISTRATION"

    # An adult who already has a profile is told to use a connection code.
    existing, _, _ = adult_with_baseline()
    blocked = client.post(
        "/api/clinics/invitations/redeem",
        headers=auth(existing),
        json={"code": code, "consent": True},
    )
    assert blocked.status_code == 409

    fresh, _ = register("adult")
    assert client.post(
        "/api/clinics/invitations/redeem",
        headers=auth(fresh),
        json={"code": code, "consent": True},
    ).status_code == 200
    me = client.get("/api/users/me", headers=auth(fresh)).json()
    assert me["profile_complete"] is True
    assert me["profile"]["id"] == registered.json()["person_id"]


def test_redeeming_requires_consent_and_bad_codes_are_throttled():
    patient, _ = register("adult")
    assert client.post(
        "/api/clinics/invitations/redeem",
        headers=auth(patient),
        json={"code": "AAAAA-BBBBB", "consent": False},
    ).status_code == 400
    statuses = [
        client.post(
            "/api/clinics/invitations/redeem",
            headers=auth(patient),
            json={"code": f"ZZZZZ-{i:05d}", "consent": True},
        ).status_code
        for i in range(11)
    ]
    assert statuses[:10] == [404] * 10
    assert statuses[10] == 429


# ----------------------------------------------------- 3: invitations


def test_addressed_invitation_appears_in_app_and_guardian_picks_child():
    clinic = new_clinic()
    doctor = clinician_in(clinic)
    guardian, guardian_email = register("parent")
    first = client.post("/api/users/profile", headers=auth(guardian), json=child_payload("Synthetic First"))
    second = client.post("/api/users/children", headers=auth(guardian), json=child_payload("Synthetic Second", 40))
    assert second.status_code == 201, second.text
    second_id = second.json()["profile"]["id"]

    addressed = client.post(
        f"/api/clinics/{clinic}/invitations",
        headers=auth(doctor),
        json={"profile_type": "child", "email": guardian_email},
    )
    unknown = client.post(
        f"/api/clinics/{clinic}/invitations",
        headers=auth(doctor),
        json={"profile_type": "child", "email": unique_email("nobody")},
    )
    # Same response whether or not the email has an account.
    assert addressed.status_code == unknown.status_code == 201
    assert addressed.json()["message"] == unknown.json()["message"]
    assert set(addressed.json()) == set(unknown.json())

    overview = client.get("/api/clinics/mine/overview", headers=auth(guardian)).json()
    request = next(r for r in overview["requests"] if r["id"] == addressed.json()["id"])

    assert client.post(
        f"/api/clinics/invitations/{request['id']}/accept",
        headers=auth(guardian),
        json={"consent": True},
    ).status_code == 422  # must choose a child
    accepted = client.post(
        f"/api/clinics/invitations/{request['id']}/accept",
        headers=auth(guardian),
        json={"consent": True, "person_id": second_id},
    )
    assert accepted.status_code == 200, accepted.text

    overview = client.get("/api/clinics/mine/overview", headers=auth(guardian)).json()
    by_id = {p["id"]: p for p in overview["profiles"]}
    assert by_id[second_id]["clinics"][0]["status"] == "ACTIVE"
    assert by_id[first.json()["profile"]["id"]]["clinics"] == []
    assert overview["requests"] == []

    # Another family cannot accept an invitation addressed to this guardian.
    other, _ = register("parent")
    assert client.post(
        f"/api/clinics/invitations/{request['id']}/accept",
        headers=auth(other),
        json={"consent": True, "person_id": second_id},
    ).status_code == 404


def test_patient_can_end_a_clinic_connection():
    clinic = new_clinic()
    doctor = clinician_in(clinic)
    patient, person_id, _ = adult_with_baseline()
    connect_by_code(doctor, clinic, patient, "adult")
    assert person_id in queue_ids(doctor)

    link = client.get("/api/clinics/mine/overview", headers=auth(patient)).json()[
        "profiles"
    ][0]["clinics"][0]
    stranger, _ = register("adult")
    assert client.post(f"/api/clinics/links/{link['link_id']}/end", headers=auth(stranger)).status_code == 404
    assert client.post(f"/api/clinics/links/{link['link_id']}/end", headers=auth(patient)).status_code == 200
    assert person_id not in queue_ids(doctor)


# ------------------------------------------------------- 4: referrals


def test_referral_gives_access_only_after_receiving_clinic_accepts():
    sending, receiving = new_clinic("Sending"), new_clinic("Receiving")
    referrer = clinician_in(sending)
    receiver = clinician_in(receiving)
    outsider = clinician_in(new_clinic())
    patient, person_id, _ = adult_with_baseline()
    connect_by_code(referrer, sending, patient, "adult")

    body = {
        "person_id": person_id,
        "to_clinic_id": receiving,
        "reason": "Synthetic reason: hearing assessment.",
        "specialty": "Audiology",
        "consent_attested": False,
    }
    assert client.post(f"/api/clinics/{sending}/referrals", headers=auth(referrer), json=body).status_code == 400
    body["consent_attested"] = True
    # A clinician cannot refer a patient who is not linked to their clinic.
    assert client.post(f"/api/clinics/{receiving}/referrals", headers=auth(receiver), json=body).status_code == 404
    created = client.post(f"/api/clinics/{sending}/referrals", headers=auth(referrer), json=body)
    assert created.status_code == 201, created.text
    assert client.post(f"/api/clinics/{sending}/referrals", headers=auth(referrer), json=body).status_code == 409

    assert person_id not in queue_ids(receiver)
    incoming = client.get("/api/clinics/referrals/list", headers=auth(receiver)).json()["referrals"]
    assert [r["id"] for r in incoming] == [created.json()["id"]]
    assert client.post(
        f"/api/clinics/referrals/{created.json()['id']}/accept", headers=auth(outsider)
    ).status_code == 404

    accepted = client.post(f"/api/clinics/referrals/{created.json()['id']}/accept", headers=auth(receiver))
    assert accepted.status_code == 200
    assert person_id in queue_ids(receiver)
    assert person_id in queue_ids(referrer)  # one patient, two clinics

    overview = client.get("/api/clinics/mine/overview", headers=auth(patient)).json()
    clinics = {c["clinic_id"]: c for c in overview["profiles"][0]["clinics"]}
    assert clinics[receiving]["source"] == "REFERRAL"
    assert overview["referrals"][0]["status"] == "ACCEPTED"
    assert "reason" not in overview["referrals"][0]

    db = SessionLocal()
    try:
        rows = db.query(ClinicalAuditLog).filter_by(person_id=person_id).all()
        assert {"clinic_referral.created", "clinic_referral.accepted"} <= {r.action for r in rows}
        assert all("Synthetic reason" not in str(r.details) for r in rows)
    finally:
        db.close()


def test_declined_referral_gives_no_access():
    sending, receiving = new_clinic(), new_clinic()
    referrer = clinician_in(sending)
    receiver = clinician_in(receiving)
    patient, person_id, _ = adult_with_baseline()
    connect_by_code(referrer, sending, patient, "adult")
    created = client.post(
        f"/api/clinics/{sending}/referrals",
        headers=auth(referrer),
        json={"person_id": person_id, "to_clinic_id": receiving,
              "reason": "Synthetic reason.", "consent_attested": True},
    ).json()
    assert client.post(f"/api/clinics/referrals/{created['id']}/decline", headers=auth(receiver)).status_code == 200
    assert person_id not in queue_ids(receiver)


# ---------------------------------------------- guardians with many children


def test_guardian_with_several_children_submits_for_the_chosen_child():
    guardian, _ = register("parent")
    first = client.post("/api/users/profile", headers=auth(guardian), json=child_payload("Synthetic Elder", 50))
    second = client.post("/api/users/children", headers=auth(guardian), json=child_payload("Synthetic Younger", 14))
    first_id, second_id = first.json()["profile"]["id"], second.json()["profile"]["id"]

    me = client.get("/api/users/me", headers=auth(guardian)).json()
    assert [c["id"] for c in me["children"]] == [first_id, second_id]

    submitted = client.post(
        "/api/screening/child",
        headers=auth(guardian),
        json={"child_id": second_id, "answers": {"motor_1": "Yes"}, "submission_id": uuid4().hex},
    )
    assert submitted.status_code == 200, submitted.text
    assert submitted.json()["screening"]["person_id"] == second_id

    second_history = client.get("/api/screening/history", headers=auth(guardian), params={"child_id": second_id}).json()
    first_history = client.get("/api/screening/history", headers=auth(guardian), params={"child_id": first_id}).json()
    assert second_history["screening_count"] == 1
    assert first_history["screening_count"] == 0

    # Editing one child leaves the other untouched.
    edited = dict(child_payload("Synthetic Younger Renamed", 14), child_id=second_id)
    assert client.post("/api/users/profile", headers=auth(guardian), json=edited).status_code == 200
    names = {c["id"]: c["name"] for c in client.get("/api/users/children", headers=auth(guardian)).json()["children"]}
    assert names == {first_id: "Synthetic Elder", second_id: "Synthetic Younger Renamed"}

    # Another guardian cannot use these child ids.
    other, _ = register("parent")
    client.post("/api/users/profile", headers=auth(other), json=child_payload("Synthetic Other"))
    assert client.post(
        "/api/screening/child",
        headers=auth(other),
        json={"child_id": second_id, "answers": {"motor_1": "Yes"}, "submission_id": uuid4().hex},
    ).status_code == 404
    assert client.get(
        "/api/screening/history", headers=auth(other), params={"child_id": second_id}
    ).status_code == 404
    assert client.post("/api/users/profile", headers=auth(other), json=edited).status_code == 404


def test_only_guardian_accounts_add_children():
    adult, _ = register("adult")
    assert client.post("/api/users/children", headers=auth(adult), json=child_payload("Synthetic")).status_code == 403
