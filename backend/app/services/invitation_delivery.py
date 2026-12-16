"""How invitation codes reach people.

Every code VitaBridge generates goes through `deliver()`. Today only
IN_PERSON is available: the code is returned once to the staff member, who
hands it over. EMAIL and SMS are defined channels, so adding a provider
later means implementing `_send_email` / `_send_sms` here (and configuring
it), not changing the onboarding flow, the database or the API.

No external email or SMS provider is configured or called. Adding one is a
paid third-party service and needs the project owner's approval.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Literal, Optional

from app.models import ClinicInvitation, User

Channel = Literal["IN_PERSON", "EMAIL", "SMS"]
CHANNELS: tuple[str, ...] = ("IN_PERSON", "EMAIL", "SMS")


class DeliveryNotConfigured(Exception):
    """The requested channel has no approved, configured provider."""


# Set a channel to True only once its provider is implemented, approved and
# configured.
_IMPLEMENTED = {"IN_PERSON": True, "EMAIL": False, "SMS": False}


def channel_available(channel: str) -> bool:
    return _IMPLEMENTED.get(channel, False)


def available_channels() -> list[str]:
    return [c for c in CHANNELS if channel_available(c)]


def _send_email(invitation: ClinicInvitation, code: str) -> None:  # pragma: no cover
    raise DeliveryNotConfigured(
        "Email invitations are not set up. Hand the code over in person."
    )


def _send_sms(invitation: ClinicInvitation, code: str) -> None:  # pragma: no cover
    raise DeliveryNotConfigured(
        "SMS invitations are not set up. Hand the code over in person."
    )


def deliver(
    invitation: ClinicInvitation,
    code: str,
    channel: str,
    issued_by: User,
) -> Optional[str]:
    """Issue the code through `channel` and record who issued it.

    Returns the code when the staff member must hand it over themselves
    (IN_PERSON); returns None when a provider sent it. Raises
    DeliveryNotConfigured before recording anything if the channel is not
    available, so the caller can roll back.
    """
    if channel not in CHANNELS or not channel_available(channel):
        raise DeliveryNotConfigured(
            f"{channel.replace('_', ' ').title()} delivery is not available. "
            "Hand the code over in person."
        )
    if channel == "EMAIL":
        _send_email(invitation, code)
    elif channel == "SMS":
        _send_sms(invitation, code)
    invitation.delivery_channel = channel
    invitation.issued_by = issued_by.id
    invitation.issued_at = datetime.now(timezone.utc)
    return code if channel == "IN_PERSON" else None
